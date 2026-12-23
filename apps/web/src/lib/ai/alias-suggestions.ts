import "server-only";

import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { aliasSuggestions, termRevisions, termSurfaces, terms } from "@glossary/db";
import { getDb } from "@/lib/db";
import { findDuplicates } from "@/lib/terms/create";
import type { SurfaceInput } from "@/lib/terms/schema";
import { pickExplicitSurfaces } from "@/lib/terms/surfaces";
import { currentRevisionNumber, updateTerm, type UpdateTermResult } from "@/lib/terms/update";
import { displayName } from "@/lib/ui/format";
import { ALIAS_CONFIDENT, aliasKey, aliasPrompt, isProductModelName, parseAliasProposals, storedAliasProposals, type AliasProposal, type AliasProposalKind } from "./alias-proposals";
import { loadAiConfig, runtimeAiConfig } from "./config";
import { completeAi } from "./provider";

const GENERATOR_VERSION = 1;
export const ALIAS_PAGE_SIZE = 100;
/** 로컬 모델이 용어당 4초쯤 걸린다. 한 요청이 제한 시간 안에 끝나고, 멈춰도 잃는 것이 적은 크기다. */
export const ALIAS_BATCH_SIZE = 10;
const GENERATION_TIMEOUT_MS = 180_000;
const DEFINITION_CHARS = 300;

export interface AliasCandidate extends AliasProposal {
  /** 화면의 행 키. 한 용어에 제안이 여럿일 수 있다. */
  key: string;
  termId: string;
  slug: string;
  termName: string;
  definition: string;
  revision: number;
  conflicts: string[];
  confident: boolean;
}

export interface AliasOverview {
  items: AliasCandidate[];
  total: number;
  /** 아직 AI에 묻지 않은 용어 수 */
  unasked: number;
}

type NamedTerm = Pick<typeof terms.$inferSelect, "nameEn" | "nameKo" | "fullNameEn" | "fullNameKo">;

function nameKey(term: NamedTerm): string {
  return createHash("sha256").update(JSON.stringify([term.nameEn, term.nameKo, term.fullNameEn, term.fullNameKo])).digest("hex");
}

/** 별칭이 하나도 없고, 판단할 정의나 본문이 있는 용어만 묻는다. 근거가 없으면 모델이 지어낸다. */
async function listUnasked() {
  const rows = await getDb().select({
    id: terms.id, nameEn: terms.nameEn, nameKo: terms.nameKo, fullNameEn: terms.fullNameEn, fullNameKo: terms.fullNameKo,
    askedKey: aliasSuggestions.nameKey, askedVersion: aliasSuggestions.generatorVersion,
  }).from(terms).leftJoin(aliasSuggestions, eq(aliasSuggestions.termId, terms.id)).where(and(
    isNull(terms.replacedById),
    sql`btrim(coalesce(${terms.definitionMd}, '') || coalesce(${terms.bodyMd}, '')) <> ''`,
    sql`not exists (select 1 from ${termSurfaces} where ${termSurfaces.termId} = ${terms.id} and ${termSurfaces.kind} not in ('canonical', 'full_name'))`,
  ));
  return rows.filter((row) => !isProductModelName(row) && (row.askedKey !== nameKey(row) || row.askedVersion !== GENERATOR_VERSION));
}

async function loadCandidates(termIds?: readonly string[]): Promise<AliasCandidate[]> {
  const db = getDb();
  const rows = await db.select({
    id: terms.id, slug: terms.slug, nameEn: terms.nameEn, nameKo: terms.nameKo, fullNameEn: terms.fullNameEn, fullNameKo: terms.fullNameKo,
    definitionMd: terms.definitionMd, nameKey: aliasSuggestions.nameKey, pending: aliasSuggestions.pending,
  }).from(aliasSuggestions).innerJoin(terms, eq(terms.id, aliasSuggestions.termId)).where(and(
    isNull(terms.replacedById),
    sql`jsonb_array_length(${aliasSuggestions.pending}) > 0`,
    termIds ? inArray(terms.id, [...termIds]) : undefined,
  ));
  const current = rows.filter((row) => row.nameKey === nameKey(row));
  if (current.length === 0) return [];
  const ids = current.map((row) => row.id);
  const [surfaces, revisions] = await Promise.all([
    db.select({ termId: termSurfaces.termId, normLoose: termSurfaces.normLoose }).from(termSurfaces).where(inArray(termSurfaces.termId, ids)),
    db.select({ termId: termRevisions.termId, revision: sql<number>`max(${termRevisions.revisionNumber})::int` })
      .from(termRevisions).where(inArray(termRevisions.termId, ids)).groupBy(termRevisions.termId),
  ]);
  const registered = new Set(surfaces.map((surface) => `${surface.termId}:${surface.normLoose}`));
  const revisionOf = new Map(revisions.map((row) => [row.termId, row.revision]));
  // 제안을 받은 뒤 사람이 직접 등록한 표기는 뺀다.
  const open = current.flatMap((row) => storedAliasProposals(row.pending)
    .filter((proposal) => !registered.has(`${row.id}:${aliasKey(proposal.text)}`))
    .map((proposal) => ({ row, proposal })));
  const conflicts = new Map<string, Array<{ termId: string; slug: string }>>();
  for (const match of await findDuplicates(open.map(({ proposal }) => ({ text: proposal.text, lang: "neutral", kind: "alias" })))) {
    conflicts.set(match.normLoose, [...(conflicts.get(match.normLoose) ?? []), { termId: match.conflictingTermId, slug: match.conflictingSlug }]);
  }
  return open.map(({ row, proposal }) => {
    const key = aliasKey(proposal.text);
    const slugs = [...new Set((conflicts.get(key) ?? []).filter((match) => match.termId !== row.id).map((match) => match.slug))];
    return {
      ...proposal,
      key: `${row.id}:${key}`,
      termId: row.id,
      slug: row.slug,
      termName: [row.nameKo, row.nameEn].filter(Boolean).join(" · ") || displayName(row),
      definition: (row.definitionMd ?? "").slice(0, 160),
      revision: revisionOf.get(row.id) ?? 0,
      conflicts: slugs,
      confident: proposal.confidence >= ALIAS_CONFIDENT && slugs.length === 0,
    };
  }).sort((left, right) => Number(right.confident) - Number(left.confident) || right.confidence - left.confidence || left.termName.localeCompare(right.termName, "ko-KR"));
}

export async function getAliasOverview(limit = ALIAS_PAGE_SIZE): Promise<AliasOverview> {
  const [items, unasked] = await Promise.all([loadCandidates(), listUnasked()]);
  return { items: items.slice(0, limit), total: items.length, unasked: unasked.length };
}

export interface AliasBatchResult {
  asked: number;
  unasked: number;
  items: AliasCandidate[];
}

let running: Promise<AliasBatchResult> | null = null;

async function generateBatch(): Promise<AliasBatchResult> {
  const saved = await loadAiConfig();
  if (!saved.enabled) throw new Error("AI_NOT_ENABLED");
  const unasked = await listUnasked();
  // 순서를 섞는다. 늘 같은 순서로 고르면 응답을 읽을 수 없는 묶음 하나가 계속 맨 앞에 와서 나머지를 막는다.
  const picked = unasked.map((term) => ({ term, order: Math.random() })).sort((left, right) => left.order - right.order).slice(0, ALIAS_BATCH_SIZE).map(({ term }) => term.id);
  if (picked.length === 0) return { asked: 0, unasked: 0, items: [] };

  const db = getDb();
  const [rows, surfaces, previous] = await Promise.all([
    db.select().from(terms).where(inArray(terms.id, picked)),
    db.select({ termId: termSurfaces.termId, normLoose: termSurfaces.normLoose }).from(termSurfaces).where(inArray(termSurfaces.termId, picked)),
    db.select({ termId: aliasSuggestions.termId, rejected: aliasSuggestions.rejected }).from(aliasSuggestions).where(inArray(aliasSuggestions.termId, picked)),
  ]);
  const known = rows.map((row) => new Set([
    ...surfaces.filter((surface) => surface.termId === row.id).map((surface) => surface.normLoose),
    ...previous.filter((item) => item.termId === row.id).flatMap((item) => item.rejected),
  ]));
  const answer = await completeAi(runtimeAiConfig(saved), aliasPrompt(rows.map((row) => ({
    nameEn: row.nameEn,
    nameKo: row.nameKo,
    fullNameEn: row.fullNameEn,
    domain: row.domain,
    definition: (row.definitionMd?.trim() || row.bodyMd || "").slice(0, DEFINITION_CHARS),
  }))), 8_000, { jsonOutput: true, thinkingLevel: "low", timeoutMs: GENERATION_TIMEOUT_MS, context: { operation: "agent.alias-suggestions" } });
  const proposals = parseAliasProposals(answer, known);
  if (!proposals) throw new Error("INVALID_ALIAS_RESPONSE");

  const now = new Date();
  await db.transaction(async (tx) => {
    // 답을 기다리는 수십 초 사이에 지워진 용어가 하나라도 있으면 외래 키 오류로 묶음 전체를 잃는다.
    const alive = new Set((await tx.select({ id: terms.id }).from(terms).where(inArray(terms.id, picked)).for("key share")).map((row) => row.id));
    const values = rows.flatMap((row, index) => alive.has(row.id)
      ? [{ termId: row.id, nameKey: nameKey(row), generatorVersion: GENERATOR_VERSION, pending: proposals[index]!, generatedAt: now }]
      : []);
    if (values.length === 0) return;
    await tx.insert(aliasSuggestions).values(values).onConflictDoUpdate({
      target: aliasSuggestions.termId,
      set: { nameKey: sql`excluded.name_key`, generatorVersion: sql`excluded.generator_version`, pending: sql`excluded.pending`, generatedAt: now },
    });
  });
  return { asked: rows.length, unasked: Math.max(0, unasked.length - rows.length), items: await loadCandidates(picked) };
}

/** 다음 묶음을 묻는다. 여러 화면이 동시에 눌러도 같은 용어를 두 번 묻지 않도록 진행 중인 요청을 함께 쓴다. */
export function generateAliasBatch(): Promise<AliasBatchResult> {
  running ??= generateBatch().finally(() => { running = null; });
  return running;
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** 처리한 제안을 뺀다. 승인과 제외가 겹쳐도 서로의 결과를 되살리지 않게 행을 잠그고 고친다. */
async function settle(tx: Tx, termId: string, keys: ReadonlySet<string>, rejected: boolean): Promise<void> {
  const [row] = await tx.select().from(aliasSuggestions).where(eq(aliasSuggestions.termId, termId)).for("update");
  if (!row) return;
  await tx.update(aliasSuggestions).set({
    pending: storedAliasProposals(row.pending).filter((proposal) => !keys.has(aliasKey(proposal.text))),
    ...(rejected ? { rejected: [...new Set([...row.rejected, ...keys])] } : {}),
  }).where(eq(aliasSuggestions.termId, termId));
}

export interface ApplyAliasesInput {
  termId: string;
  expectedRevision: number;
  /** `proposal`은 목록에 있던 원래 표기, `text`는 사람이 고친 표기다. */
  aliases: ReadonlyArray<{ proposal: string; text: string; kind: AliasProposalKind }>;
  authorId: string | null;
  authorKeyId: string | null;
}

export async function applyAliasSuggestions(input: ApplyAliasesInput): Promise<UpdateTermResult> {
  const db = getDb();
  const [term] = await db.select().from(terms).where(eq(terms.id, input.termId)).limit(1);
  if (!term) return { notFound: true };
  const surfaces = await db.select().from(termSurfaces).where(eq(termSurfaces.termId, input.termId));
  const revision = await currentRevisionNumber(input.termId);
  if (revision !== input.expectedRevision) return { conflict: true, currentRevision: revision };
  const explicit: SurfaceInput[] = pickExplicitSurfaces(term, surfaces)
    .map(({ text, lang, kind, caseSensitive }) => ({ text, lang, kind, caseSensitive }));
  return updateTerm(
    input.termId,
    { surfaces: [...explicit, ...input.aliases.map(({ text, kind }) => ({ text, kind, lang: "neutral" as const }))] },
    input.authorId,
    input.expectedRevision,
    input.authorKeyId,
    "AI 별칭 제안 승인",
    (tx) => settle(tx, input.termId, new Set(input.aliases.map((alias) => aliasKey(alias.proposal))), false),
  );
}

/** 제안을 제외한다. 용어와 리비전은 바뀌지 않는다. */
export async function rejectAliasSuggestions(items: ReadonlyArray<{ termId: string; texts: readonly string[] }>): Promise<void> {
  await getDb().transaction(async (tx) => {
    // 두 사람이 겹치는 목록을 동시에 제외해도 교착되지 않게 잠그는 순서를 맞춘다.
    for (const item of [...items].sort((left, right) => left.termId.localeCompare(right.termId))) {
      await settle(tx, item.termId, new Set(item.texts.map(aliasKey)), true);
    }
  });
}
