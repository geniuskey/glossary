import { eq, inArray, sql } from "drizzle-orm";
import { classificationReviewSuggestions, meetingDocuments, termRevisions, termSurfaces, terms, wikiPageRevisions, wikiPages, wikiPageTerms, type Db } from "@glossary/db";
import { meetingContentHash } from "@/lib/meetings/content-hash";
import { queueAllRagTerms } from "@/lib/rag/indexer";
import { queueMeetingIndex } from "@/lib/rag/meeting-indexer";
import { queueWikiIndex } from "@/lib/rag/wiki-indexer";
import { wikiContentHash } from "@/lib/wiki/content-hash";
import { wikiPageSnapshot } from "@/lib/wiki/snapshot";
import type { TermQualitySettings } from "@/lib/workspace/term-quality-values";
import { computedStatus } from "./completion-sql";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// 분류 변경으로 잠긴 행만 다시 판정한다. 이미 열린 편집 폼이 변경을 덮지 않게
// 시스템 리비전을 남기고 표기와 검색 색인도 같은 리비전을 가리키게 한다.
/** 바뀐 용어의 새 리비전 번호를 돌려준다. */
export async function recordCatalogChanges(tx: Tx, changed: { id: string }[], message: string, quality: TermQualitySettings): Promise<Map<string, number>> {
  const recorded = new Map<string, number>();
  if (!changed.length) return recorded;
  const status = computedStatus(quality);
  const batchSize = 250;
  for (let offset = 0; offset < changed.length; offset += batchSize) {
    const ids = changed.slice(offset, offset + batchSize).map((row) => row.id);
    const rows = await tx.update(terms).set({ status, updatedAt: new Date() })
      .where(inArray(terms.id, ids)).returning();
    const revisions = await tx.select({
      id: termRevisions.termId, revision: sql<number>`max(${termRevisions.revisionNumber})::int`,
    }).from(termRevisions).where(inArray(termRevisions.termId, ids)).groupBy(termRevisions.termId);
    const latest = new Map(revisions.map((row) => [row.id, row.revision]));
    const surfaces = await tx.select().from(termSurfaces).where(inArray(termSurfaces.termId, ids));
    const byTerm = new Map<string, typeof surfaces>();
    for (const surface of surfaces) {
      const group = byTerm.get(surface.termId) ?? [];
      group.push(surface);
      byTerm.set(surface.termId, group);
    }
    await tx.insert(termRevisions).values(rows.map((term) => ({
      termId: term.id,
      revisionNumber: (latest.get(term.id) ?? 0) + 1,
      snapshot: { term, surfaces: byTerm.get(term.id) ?? [] },
      message,
    })));
    for (const term of rows) recorded.set(term.id, (latest.get(term.id) ?? 0) + 1);
    await tx.delete(classificationReviewSuggestions).where(inArray(classificationReviewSuggestions.termId, ids));
    await queueAllRagTerms(tx, ids);
  }
  return recorded;
}

/**
 * 위키와 회의록도 도메인을 이름으로 들고 있고, 검색과 챗은 그 이름이 같은 것만 찾는다. 분류
 * 체계만 바꾸면 기존 문서가 도메인 필터에서 조용히 사라지므로 같은 트랜잭션에서 함께 옮긴다.
 * `to`가 null이면 도메인을 뗀다. 바뀐 위키의 새 리비전 번호를 돌려준다.
 */
export async function moveDocumentDomain(tx: Tx, from: string, to: string | null, message: string): Promise<Map<string, number>> {
  const moved = (domain: string[]) => [...new Set(domain.flatMap((label) => label !== from ? [label] : to === null ? [] : [to]))];
  const recorded = new Map<string, number>();
  const pages = await tx.select().from(wikiPages)
    .where(sql`${wikiPages.domain} @> array[${from}]::text[]`).orderBy(wikiPages.id).for("update");
  for (const page of pages) {
    const links = await tx.select({ termId: wikiPageTerms.termId }).from(wikiPageTerms).where(eq(wikiPageTerms.wikiPageId, page.id)).orderBy(wikiPageTerms.termId);
    const termIds = links.map((link) => link.termId);
    const domain = moved(page.domain);
    const revision = page.revision + 1;
    const [updated] = await tx.update(wikiPages).set({
      domain, revision, contentHash: wikiContentHash({ ...page, domain, termIds }), updatedAt: new Date(),
    }).where(eq(wikiPages.id, page.id)).returning();
    await tx.insert(wikiPageRevisions).values({ wikiPageId: page.id, revisionNumber: revision, snapshot: wikiPageSnapshot(updated!, termIds), message });
    await queueWikiIndex(tx, page.id, revision);
    recorded.set(page.id, revision);
  }
  const meetings = await tx.select().from(meetingDocuments)
    .where(sql`${meetingDocuments.domain} @> array[${from}]::text[]`).orderBy(meetingDocuments.id).for("update");
  for (const meeting of meetings) {
    const domain = moved(meeting.domain);
    const revision = meeting.revision + 1;
    await tx.update(meetingDocuments).set({ domain, revision, contentHash: meetingContentHash({ ...meeting, domain }), updatedAt: new Date() }).where(eq(meetingDocuments.id, meeting.id));
    await queueMeetingIndex(tx, meeting.id, revision);
  }
  return recorded;
}
