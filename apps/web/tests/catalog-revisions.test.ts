import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { businessCategories, domains, ragIndexQueue, termRevisions, terms } from "@glossary/db";
import { getDb } from "@/lib/db";
import { createTerm } from "@/lib/terms/create";
import { updateTerm } from "@/lib/terms/update";
import { deleteDomain } from "@/lib/terms/domains";
import { deleteBusinessCategory } from "@/lib/terms/categories";

test.each(["domain", "category"] as const)("%s 삭제는 상태·이력·색인을 함께 갱신하고 오래된 저장을 거절한다", async (field) => {
  const db = getDb();
  const key = randomUUID();
  const { term } = await createTerm({
    nameEn: "Catalog test", definitionMd: "분류가 필요한 일반 용어", surfaces: [],
    domain: field === "domain" ? [key] : [], category: field === "category" ? [key] : [],
  }, null);
  try {
    expect(term.status).toBe("active");
    if (field === "domain") {
      await db.insert(domains).values({ key, label: key, color: key });
      expect(await deleteDomain(key, true)).toBe("ok");
    } else {
      await db.insert(businessCategories).values({ key, label: key });
      expect(await deleteBusinessCategory(key, true)).toBe("ok");
    }
    const [current] = await db.select().from(terms).where(eq(terms.id, term.id));
    expect(current).toMatchObject({ status: "draft", domain: [], category: [] });
    const revisions = await db.select().from(termRevisions).where(eq(termRevisions.termId, term.id)).orderBy(termRevisions.revisionNumber);
    expect(revisions).toHaveLength(2);
    expect(revisions[1]?.snapshot).toMatchObject({
      term: { status: "draft", domain: [], category: [] }, surfaces: [{ text: "Catalog test" }],
    });
    const [job] = await db.select().from(ragIndexQueue).where(eq(ragIndexQueue.termId, term.id));
    expect(job).toMatchObject({ revision: 2, status: "queued" });
    expect(await updateTerm(term.id, { bodyMd: "이전 편집" }, null, 1)).toMatchObject({ conflict: true, currentRevision: 2 });
  } finally {
    await db.delete(terms).where(eq(terms.id, term.id));
    await db.delete(domains).where(eq(domains.key, key));
    await db.delete(businessCategories).where(eq(businessCategories.key, key));
  }
});
