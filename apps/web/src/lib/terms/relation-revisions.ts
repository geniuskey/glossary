import { and, eq, sql, type SQL } from "drizzle-orm";
import { termRelations, termRevisions } from "@glossary/db";

export const revisionFor = (id: SQL) => sql<number>`(select coalesce(max(${termRevisions.revisionNumber}), 0)::int from ${termRevisions} where ${termRevisions.termId} = ${id})`;
export const sourceRevision = revisionFor(sql`${termRelations.sourceTermId}`);
export const targetRevision = revisionFor(sql`${termRelations.targetTermId}`);

// Both the graph and retrieval apply this predicate before expanding neighbors.
// Legacy rows with no recorded revisions retain their existing eligibility.
export function usableRelationWhere() {
  return and(
    eq(termRelations.status, "approved"),
    sql`(${termRelations.sourceRevision} is null or ${termRelations.sourceRevision} = ${sourceRevision})`,
    sql`(${termRelations.targetRevision} is null or ${termRelations.targetRevision} = ${targetRevision})`,
  );
}
