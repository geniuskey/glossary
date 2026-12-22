import "server-only";

import { asc, sql } from "drizzle-orm";
import {
  businessCategories,
  domains,
  termRelations,
  termRevisions,
  termSurfaces,
  terms,
} from "@glossary/db";
import { getDb } from "@/lib/db";
import {
  GLOSSARY_SNAPSHOT_FORMAT,
  GLOSSARY_SNAPSHOT_VERSION,
} from "./term-snapshot-format";

function iso(date: Date | null): string | null {
  return date?.toISOString() ?? null;
}

export async function buildGlossarySnapshot() {
  const db = getDb();
  // 여섯 조회가 서로 다른 시점을 보면 terms에 없는 용어의 표기·관계가 파일에 섞인다.
  const [termRows, surfaceRows, relationRows, revisionRows, domainRows, categoryRows] = await db.transaction((tx) => (
    Promise.all([
      tx
        .select()
        .from(terms)
        .orderBy(asc(terms.slug), asc(terms.id)),
      tx
        .select()
        .from(termSurfaces)
        .orderBy(asc(termSurfaces.termId), asc(termSurfaces.id)),
      tx
        .select()
        .from(termRelations)
        .orderBy(asc(termRelations.sourceTermId), asc(termRelations.targetTermId), asc(termRelations.id)),
      tx
        .select({
          termId: termRevisions.termId,
          revision: sql<number>`coalesce(max(${termRevisions.revisionNumber}), 0)::int`,
        })
        .from(termRevisions)
        .groupBy(termRevisions.termId)
        .orderBy(asc(termRevisions.termId)),
      tx
        .select()
        .from(domains)
        .orderBy(asc(domains.sortOrder), asc(domains.key)),
      tx
        .select()
        .from(businessCategories)
        .orderBy(asc(businessCategories.sortOrder), asc(businessCategories.key)),
    ])
  ), { isolationLevel: "repeatable read", accessMode: "read only" });

  const currentRevision = new Map(revisionRows.map((row) => [row.termId, row.revision]));

  return {
    format: GLOSSARY_SNAPSHOT_FORMAT,
    version: GLOSSARY_SNAPSHOT_VERSION,
    readOnly: true,
    exportedAt: new Date().toISOString(),
    counts: {
      terms: termRows.length,
      surfaces: surfaceRows.length,
      relations: relationRows.length,
      domains: domainRows.length,
      businessCategories: categoryRows.length,
    },
    data: {
      terms: termRows.map((term) => ({
        ...term,
        currentRevision: currentRevision.get(term.id) ?? 0,
        createdAt: term.createdAt.toISOString(),
        updatedAt: term.updatedAt.toISOString(),
      })),
      surfaces: surfaceRows,
      relations: relationRows.map((relation) => ({
        ...relation,
        createdAt: relation.createdAt.toISOString(),
        reviewedAt: iso(relation.reviewedAt),
      })),
      domains: domainRows.map((domain) => ({
        ...domain,
        createdAt: domain.createdAt.toISOString(),
        updatedAt: domain.updatedAt.toISOString(),
      })),
      businessCategories: categoryRows.map((category) => ({
        ...category,
        createdAt: category.createdAt.toISOString(),
        updatedAt: category.updatedAt.toISOString(),
      })),
    },
  };
}
