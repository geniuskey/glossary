import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { meetingDocuments, meetingRagIndexQueue, ragIndexQueue, wikiPages, wikiRagIndexQueue } from "@glossary/db";
import { getDb } from "@/lib/db";
import { queueAllRagTerms } from "@/lib/rag/indexer";
import { queueAllMeetingDocuments } from "@/lib/rag/meeting-indexer";
import { queueAllWikiPages } from "@/lib/rag/wiki-indexer";

test("1만 건의 용어를 한 번에 재색인하고 위키·회의록의 공개 상태를 지킨다", async () => {
  const rollback = new Error("rollback fixtures");
  const marker = randomUUID();
  await expect(getDb().transaction(async (tx) => {
    await tx.execute(sql`
      with fresh as (
        insert into terms(slug, name_en)
        select ${marker} || '-' || i, 'requeue-' || i from generate_series(1, 10000) i returning id
      )
      insert into term_revisions(term_id, revision_number, snapshot)
      select id, 1, '{}' from fresh
    `);
    expect(await queueAllRagTerms(tx)).toBeGreaterThanOrEqual(10000);
    const [queued] = await tx.select({ id: ragIndexQueue.termId }).from(ragIndexQueue).limit(1);
    await tx.update(ragIndexQueue).set({ status: "failed", errorMessage: "retry" }).where(eq(ragIndexQueue.termId, queued!.id));
    expect(await queueAllRagTerms(tx)).toBeGreaterThanOrEqual(10000);
    const [again] = await tx.select().from(ragIndexQueue).where(eq(ragIndexQueue.termId, queued!.id));
    expect(again).toMatchObject({ status: "queued", errorMessage: null });

    const content = { title: marker, content: marker, contentHash: marker };
    const [draft, published] = await tx.insert(wikiPages).values([
      { ...content, slug: marker }, { ...content, slug: marker + "-public", status: "published" },
    ]).returning();
    const [archived, active] = await tx.insert(meetingDocuments).values([
      { ...content, status: "archived" }, content,
    ]).returning();
    await queueAllWikiPages(tx);
    await queueAllMeetingDocuments(tx);
    const pages = (await tx.select().from(wikiRagIndexQueue)).map((row) => row.wikiPageId);
    const meetings = (await tx.select().from(meetingRagIndexQueue)).map((row) => row.meetingDocumentId);
    expect(pages).toContain(published!.id);
    expect(pages).not.toContain(draft!.id);
    expect(meetings).toContain(active!.id);
    expect(meetings).not.toContain(archived!.id);
    throw rollback;
  })).rejects.toBe(rollback);
}, 20_000);
