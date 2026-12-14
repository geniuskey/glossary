import { inArray, sql } from "drizzle-orm";
import { classificationReviewSuggestions, termRevisions, termSurfaces, terms, type Db } from "@glossary/db";
import { queueAllRagTerms } from "@/lib/rag/indexer";
import { getTermQualitySettings } from "@/lib/workspace/term-quality";
import { computedStatus } from "./completion-sql";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// 분류 변경으로 잠긴 행만 다시 판정한다. 이미 열린 편집 폼이 변경을 덮지 않게
// 시스템 리비전을 남기고 표기와 검색 색인도 같은 리비전을 가리키게 한다.
export async function recordCatalogChanges(tx: Tx, changed: { id: string }[], message: string) {
  if (!changed.length) return;
  const status = computedStatus(await getTermQualitySettings(tx));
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
    await tx.delete(classificationReviewSuggestions).where(inArray(classificationReviewSuggestions.termId, ids));
    await queueAllRagTerms(tx, ids);
  }
}
