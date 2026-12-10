import "server-only";

import { randomUUID } from "node:crypto";
import type { ValidationFinding, ValidationHighlight } from "@glossary/engine";
import { loadAiConfig, runtimeAiConfig } from "@/lib/ai/config";
import { parseAiJson } from "@/lib/ai/json";
import type { AiRunContext } from "@/lib/ai/observability-values";
import { AiTruncatedError, completeAi, type AiRuntimeConfig } from "@/lib/ai/provider";
import type { AuthResult } from "@/lib/auth/require";
import { consumeRateLimit } from "@/lib/rate-limit";
import { listDomains } from "@/lib/terms/domains";
import { recordUnregisteredCandidates } from "./candidates";
import {
  buildRefineMessages,
  groupCandidates,
  mergeCandidateGroups,
  parseRefineVerdicts,
  REFINE_BATCH_SIZE,
  REFINE_MAX_CANDIDATES,
  type CandidateGroup,
  type CandidateVerdict,
  type RefinementOutcome,
} from "./refine-values";

// 같은 문서를 고쳐 가며 다시 점검하면 후보 대부분이 그대로다. 로컬 모델은 배치 하나에
// 수십 초가 걸려, 이미 판정한 표기를 다시 묻지 않게 모델별로 기억한다.
const CACHE_TTL_MS = 12 * 60 * 60 * 1_000;
const CACHE_MAX = 5_000;
const verdictCache = new Map<string, { verdict: CandidateVerdict; at: number }>();

function cacheKey(config: AiRuntimeConfig, key: string): string {
  return `${config.provider}\u0000${config.model}\u0000${key}`;
}

function cached(config: AiRuntimeConfig, key: string): CandidateVerdict | null {
  const entry = verdictCache.get(cacheKey(config, key));
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    verdictCache.delete(cacheKey(config, key));
    return null;
  }
  return entry.verdict;
}

function remember(config: AiRuntimeConfig, verdict: CandidateVerdict): void {
  if (verdictCache.size >= CACHE_MAX) {
    const oldest = verdictCache.keys().next().value;
    if (oldest !== undefined) verdictCache.delete(oldest);
  }
  verdictCache.set(cacheKey(config, verdict.key), { verdict, at: Date.now() });
}

/** 테스트용. 판정 캐시가 테스트 사이에 새지 않게 비운다. */
export function clearRefinementCache(): void {
  verdictCache.clear();
}

async function judgeBatch(
  config: AiRuntimeConfig,
  batch: readonly CandidateGroup[],
  domains: readonly string[],
  context: AiRunContext,
): Promise<CandidateVerdict[]> {
  try {
    const raw = await completeAi(config, buildRefineMessages(batch, domains), 3_000, {
      jsonOutput: true,
      thinkingLevel: "minimal",
      timeoutMs: 180_000,
      context: { ...context, operation: "validate.candidate-refine" },
    });
    return parseRefineVerdicts(parseAiJson(raw), batch);
  } catch (error) {
    // 이유를 길게 쓰는 모델은 큰 배치에서 토큰 상한에 걸린다. 반으로 나눠 다시 묻는다.
    if (error instanceof AiTruncatedError && batch.length > 10) {
      const middle = Math.ceil(batch.length / 2);
      const [left, right] = await Promise.all([
        judgeBatch(config, batch.slice(0, middle), domains, context),
        judgeBatch(config, batch.slice(middle), domains, context),
      ]);
      return [...left, ...right];
    }
    throw error;
  }
}

export function refineTelemetry(auth: AuthResult, signal?: AbortSignal): AiRunContext {
  return {
    traceId: randomUUID(),
    ...(signal ? { signal } : {}),
    ...(auth.kind === "user" ? { actorId: auth.user.id } : { metadata: { apiKeyId: auth.keyId } }),
  };
}

export interface RefineOptions {
  telemetry?: AiRunContext;
  /** 사람이 화면에서 부르는 요청만 횟수를 제한한다. 넘으면 실패 대신 규칙 결과로 돌려준다. */
  rateLimitKey?: string;
}

/**
 * 2차 정제: 규칙이 뽑은 후보를 LLM이 전문 용어/일반어로 가른다. AI가 꺼져 있거나 실패해도
 * 예외를 던지지 않고 규칙 결과(판정 없음 = 유지)로 돌아간다 — 점검 자체가 AI에 묶이면 안 된다.
 */
export async function refineCandidateGroups(groups: readonly CandidateGroup[], options: RefineOptions = {}): Promise<RefinementOutcome> {
  const verdicts = new Map<string, CandidateVerdict>();
  const row = await loadAiConfig();
  const config = runtimeAiConfig(row);
  if (!config.enabled || !config.model) {
    return { mode: "rules", notice: "AI 연결이 꺼져 있어 규칙 기반 결과만 표시합니다.", verdicts };
  }
  if (!groups.length) return { mode: "ai", notice: null, verdicts };

  const pending: CandidateGroup[] = [];
  for (const group of groups) {
    const hit = cached(config, group.key);
    if (hit) verdicts.set(group.key, hit);
    else pending.push(group);
  }
  if (!pending.length) return { mode: "ai", notice: null, verdicts };

  if (options.rateLimitKey) {
    const limit = await consumeRateLimit(`candidate-refine:${options.rateLimitKey}`, 40, 10 * 60_000);
    if (!limit.allowed) {
      return { mode: "rules", notice: `AI 정제는 10분에 40회까지입니다. ${Math.ceil(limit.retryAfterSeconds / 60)}분 뒤 다시 점검하면 AI가 걸러 줍니다.`, verdicts };
    }
  }

  const ordered = [...pending].sort((a, b) => b.count - a.count);
  const targets = ordered.slice(0, REFINE_MAX_CANDIDATES);
  const batches: CandidateGroup[][] = [];
  for (let index = 0; index < targets.length; index += REFINE_BATCH_SIZE) batches.push(targets.slice(index, index + REFINE_BATCH_SIZE));

  const domains = (await listDomains()).map((domain) => domain.label);
  let failedCandidates = 0;
  // 로컬 모델은 동시 요청을 줄 세우므로 둘씩만 보낸다.
  for (let index = 0; index < batches.length; index += 2) {
    const settled = await Promise.allSettled(batches.slice(index, index + 2).map((batch) => judgeBatch(config, batch, domains, options.telemetry ?? {})));
    settled.forEach((result, offset) => {
      if (result.status === "rejected") {
        failedCandidates += batches[index + offset]!.length;
        return;
      }
      for (const verdict of result.value) {
        verdicts.set(verdict.key, verdict);
        remember(config, verdict);
      }
    });
    if (options.telemetry?.signal?.aborted) break;
  }

  const skipped = ordered.length - targets.length;
  const notices: string[] = [];
  if (failedCandidates) notices.push(`AI 응답을 받지 못한 후보 ${failedCandidates}개는 규칙 기반 결과로 남겼습니다.`);
  if (skipped > 0) notices.push(`후보가 많아 자주 나온 ${targets.length}개만 AI로 걸렀습니다.`);
  const answered = targets.length - failedCandidates > 0;
  return { mode: answered ? "ai" : "rules", notice: notices.join(" ") || null, verdicts };
}

export interface DocumentCandidates {
  content: string;
  findings: readonly ValidationFinding[];
  highlights?: readonly ValidationHighlight[];
  path?: string | null;
}

/** 여러 문서의 후보를 한 번에 정제하고, AI가 일반어로 본 것은 빼고 후보 목록에 누적한다. */
export async function recordRefinedCandidates(
  documents: readonly DocumentCandidates[],
  lexiconVersion: string | undefined,
  options: RefineOptions = {},
): Promise<RefinementOutcome> {
  const groups = mergeCandidateGroups(documents.map((document) => groupCandidates(document.content, document.findings, document.highlights)));
  const outcome = await refineCandidateGroups(groups, options);
  const keep = (key: string) => outcome.verdicts.get(key)?.keep !== false;
  for (const document of documents) {
    await recordUnregisteredCandidates({ ...document, lexiconVersion, keep });
  }
  return outcome;
}
