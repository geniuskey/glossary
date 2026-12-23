import "server-only";

import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { aiSuggestionDecisions, surfaceKeys, termRevisions, termSurfaces, terms } from "@glossary/db";
import { recordSuggestionDisposition } from "@/lib/ai/suggestion-dispositions";
import { getDb } from "@/lib/db";
import { findDuplicates } from "./create";
import {
  planParentheticalNames,
  remainingExplicitSurfaces,
  type ParentheticalAlias,
  type ParentheticalAliasKind,
  type ParentheticalNameChange,
} from "./parenthetical-names";
import { currentRevisionNumber, updateTerm, type UpdateTermResult } from "./update";

export const PARENTHETICAL_PAGE_SIZE = 100;
const FEATURE = "parenthetical";
const GENERATOR_VERSION = 1;
const HAS_PARENTHESIS = "[(（]";

export interface ParentheticalConflict {
  text: string;
  slug: string;
}

export interface ParentheticalCandidate {
  id: string;
  slug: string;
  /** 화면에 보이는 괄호 표기. 체크박스 이름이 행에 보이는 글자와 다르면 화면 낭독기로 찾을 수 없다. */
  name: string;
  domain: string[];
  revision: number;
  names: ParentheticalNameChange[];
  aliases: ParentheticalAlias[];
  conflicts: ParentheticalConflict[];
  /** 뜻을 확인하지 않아도 되고 다른 용어와도 겹치지 않아 미리 선택해 둘 수 있다. */
  ready: boolean;
}

function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(keyOf(row), [...(groups.get(keyOf(row)) ?? []), row]);
  return groups;
}

/**
 * "괄호 유지" 판단의 키. 이름으로 만들기 때문에 본문이나 분류를 고쳐 리비전이 올라가도 판단이
 * 유지되고, 이름이 바뀌면 다시 검토한다.
 */
function dismissalId(names: readonly ParentheticalNameChange[]): string {
  return createHash("sha256").update(JSON.stringify(names.map((name) => [name.field, name.before]))).digest("hex");
}

export async function listParentheticalCandidates(limit = PARENTHETICAL_PAGE_SIZE): Promise<{ items: ParentheticalCandidate[]; total: number }> {
  const db = getDb();
  const rows = await db.select({
    id: terms.id, slug: terms.slug, domain: terms.domain,
    nameEn: terms.nameEn, nameKo: terms.nameKo, fullNameEn: terms.fullNameEn, fullNameKo: terms.fullNameKo,
  }).from(terms).where(and(
    isNull(terms.replacedById),
    or(sql`${terms.nameEn} ~ ${HAS_PARENTHESIS}`, sql`${terms.nameKo} ~ ${HAS_PARENTHESIS}`),
  ));
  if (rows.length === 0) return { items: [], total: 0 };

  const ids = rows.map((row) => row.id);
  const [surfaceRows, revisionRows, dismissedRows] = await Promise.all([
    db.select().from(termSurfaces).where(inArray(termSurfaces.termId, ids)),
    db.select({ termId: termRevisions.termId, revision: sql<number>`max(${termRevisions.revisionNumber})::int` })
      .from(termRevisions).where(inArray(termRevisions.termId, ids)).groupBy(termRevisions.termId),
    db.select({ termId: aiSuggestionDecisions.termId, suggestionId: aiSuggestionDecisions.suggestionId })
      .from(aiSuggestionDecisions).where(and(
        inArray(aiSuggestionDecisions.termId, ids),
        eq(aiSuggestionDecisions.feature, FEATURE),
        eq(aiSuggestionDecisions.generatorVersion, GENERATOR_VERSION),
        eq(aiSuggestionDecisions.disposition, "dismissed"),
      )),
  ]);
  const surfacesByTerm = groupBy(surfaceRows, (row) => row.termId);
  const revisions = new Map(revisionRows.map((row) => [row.termId, row.revision]));
  const dismissed = new Set(dismissedRows.map((row) => `${row.termId}:${row.suggestionId}`));

  const planned = rows.flatMap((row) => {
    const plan = planParentheticalNames(row, surfacesByTerm.get(row.id) ?? []);
    if (!plan || dismissed.has(`${row.id}:${dismissalId(plan.names)}`)) return [];
    // 이미 등록된 표기의 겹침은 이 정리로 생기는 문제가 아니므로 새로 생기는 표기만 견준다.
    const added = [...plan.names.map((name) => name.after), ...plan.aliases.filter((alias) => !alias.registered).map((alias) => alias.text)];
    return [{ row, plan, added }];
  });
  const matches = groupBy(
    await findDuplicates(planned.flatMap(({ added }) => added).map((text) => ({ text, lang: "neutral", kind: "alias" }))),
    (match) => match.normLoose,
  );

  const items = planned.map(({ row, plan, added }): ParentheticalCandidate => {
    const conflicts = added.flatMap((text) => (matches.get(surfaceKeys(text).normLoose) ?? [])
      .filter((match) => match.conflictingTermId !== row.id)
      .map((match) => ({ text, slug: match.conflictingSlug })));
    return {
      id: row.id,
      slug: row.slug,
      name: plan.names[0]!.before,
      domain: row.domain,
      revision: revisions.get(row.id) ?? 0,
      names: plan.names,
      aliases: plan.aliases,
      conflicts: [...new Map(conflicts.map((conflict) => [`${conflict.text}:${conflict.slug}`, conflict])).values()],
      ready: plan.certain && conflicts.length === 0,
    };
  }).sort((left, right) => Number(right.ready) - Number(left.ready) || left.name.localeCompare(right.name, "ko-KR"));
  return { items: items.slice(0, limit), total: items.length };
}

async function loadPlan(termId: string) {
  const db = getDb();
  const [term] = await db.select().from(terms).where(eq(terms.id, termId)).limit(1);
  if (!term) return null;
  const surfaces = await db.select().from(termSurfaces).where(eq(termSurfaces.termId, termId));
  return { term, surfaces, plan: planParentheticalNames(term, surfaces) };
}

export interface ApplyParentheticalInput {
  termId: string;
  expectedRevision: number;
  /** 추가할 별칭. 비우면 이름만 정리한다. */
  aliases: ReadonlyArray<{ text: string; kind: ParentheticalAliasKind }>;
  authorId: string | null;
  authorKeyId: string | null;
}

export async function applyParentheticalName(input: ApplyParentheticalInput): Promise<UpdateTermResult> {
  const loaded = await loadPlan(input.termId);
  if (!loaded) return { notFound: true };
  const { term, surfaces, plan } = loaded;
  // 이름이 먼저 바뀐 경우다. 여기서 "괄호 없음"으로 답하면 왜 실패했는지 알 수 없다.
  const revision = await currentRevisionNumber(input.termId);
  if (revision !== input.expectedRevision) return { conflict: true, currentRevision: revision };
  if (!plan) return { invalid: true, issues: ["정리할 괄호 표기가 없습니다."] };

  const patch = Object.fromEntries(plan.names.map((name) => [name.field, name.after]));
  const explicit = remainingExplicitSurfaces(term, { ...term, ...patch }, surfaces);
  return updateTerm(
    input.termId,
    { ...patch, surfaces: [...explicit, ...input.aliases.map(({ text, kind }) => ({ text, kind, lang: "neutral" as const }))] },
    input.authorId,
    input.expectedRevision,
    input.authorKeyId,
    "괄호 표기 정리",
  );
}

export type DismissParentheticalResult = { ok: true } | { notFound: true } | { conflict: true; currentRevision: number };

/** 괄호가 이름의 일부라는 판단을 공용으로 남겨 목록에서 뺀다. */
export async function dismissParentheticalName(termId: string, expectedRevision: number): Promise<DismissParentheticalResult> {
  const loaded = await loadPlan(termId);
  if (!loaded) return { notFound: true };
  const currentRevision = await currentRevisionNumber(termId);
  if (!loaded.plan || currentRevision !== expectedRevision) return { conflict: true, currentRevision };
  await recordSuggestionDisposition({
    termId,
    revision: currentRevision,
    feature: FEATURE,
    suggestionId: dismissalId(loaded.plan.names),
    generatorVersion: GENERATOR_VERSION,
    disposition: "dismissed",
    payload: { title: "괄호 유지", value: loaded.plan.names.map((name) => name.before) },
    userId: null,
  });
  return { ok: true };
}
