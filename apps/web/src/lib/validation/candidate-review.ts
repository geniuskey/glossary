import "server-only";

import { eq, desc } from "drizzle-orm";
import { isGeneralEnglish, isGeneralKorean, isGeneralTitlePhrase, validateDocument } from "@glossary/engine";
import { unregisteredCandidates } from "@glossary/db";
import { getDb } from "@/lib/db";
import { refineCandidateGroups, type RefineOptions } from "./refine";
import type { CandidateGroup, RefinementMode } from "./refine-values";

export interface CandidateCleanupProposal {
  id: string;
  text: string;
  occurrenceCount: number;
  reason: string;
  by: "rules" | "ai";
}

export interface CandidateCleanupReview {
  mode: RefinementMode;
  notice: string | null;
  reviewed: number;
  proposals: CandidateCleanupProposal[];
}

/** 지금 규칙으로 다시 뽑아도 후보가 되는가. 규칙이 강해지기 전에 쌓인 후보를 가려낸다. */
export function ruleRejection(text: string, context: string | null): string | null {
  if (isGeneralKorean(text)) return "일반 한국어 낱말";
  if (/\s/.test(text) && /^[A-Z]/.test(text) && isGeneralTitlePhrase(text)) return "일반 영문 구절";
  if (isGeneralEnglish(text)) return "일반 영문 낱말·약어";
  const document = context && context.includes(text) ? context : text;
  const extracted = validateDocument(document, [], { format: "plain" }).findings
    .some((finding) => finding.rule === "unregistered" && finding.text === text);
  return extracted ? null : "영문 문장 속 제목·이름";
}

/**
 * 열린 후보 중 무시해도 될 일반어를 고른다(쓰기 없음). 규칙으로 먼저 거르고, 남은 것을 AI에 묻는다.
 * 실제 무시는 사람이 목록을 확인한 뒤 후보별 무시 API로 한다 — 무시한 후보는 화면에서 되돌릴 수 없다.
 */
export async function reviewOpenCandidates(options: RefineOptions = {}, limit = 500): Promise<CandidateCleanupReview> {
  const rows = await getDb()
    .select({ id: unregisteredCandidates.id, text: unregisteredCandidates.text, normLoose: unregisteredCandidates.normLoose, occurrenceCount: unregisteredCandidates.occurrenceCount, sampleContext: unregisteredCandidates.sampleContext })
    .from(unregisteredCandidates)
    .where(eq(unregisteredCandidates.status, "open"))
    .orderBy(desc(unregisteredCandidates.occurrenceCount))
    .limit(limit);

  const proposals: CandidateCleanupProposal[] = [];
  const remaining: Array<{ row: typeof rows[number]; group: CandidateGroup }> = [];
  for (const row of rows) {
    const reason = ruleRejection(row.text, row.sampleContext);
    if (reason) proposals.push({ id: row.id, text: row.text, occurrenceCount: row.occurrenceCount, reason, by: "rules" });
    else remaining.push({ row, group: { key: row.normLoose, text: row.text, surfaces: [row.text], count: row.occurrenceCount, context: row.sampleContext ?? row.text } });
  }

  const outcome = await refineCandidateGroups(remaining.map((item) => item.group), options);
  for (const { row, group } of remaining) {
    const verdict = outcome.verdicts.get(group.key);
    if (verdict && !verdict.keep) proposals.push({ id: row.id, text: row.text, occurrenceCount: row.occurrenceCount, reason: verdict.reason, by: "ai" });
  }
  proposals.sort((a, b) => b.occurrenceCount - a.occurrenceCount || a.text.localeCompare(b.text));
  return { mode: outcome.mode, notice: outcome.notice, reviewed: rows.length, proposals };
}
