import { z } from "zod/v3";
import { validateDocument } from "@glossary/engine";
import { apiError, methodStubs, withApiErrors } from "@/lib/api-error";
import { isResponse, requireAuth } from "@/lib/auth/require";
import { loadLexiconSnapshot } from "@/lib/validation/lexicon";
import { loadDismissedCandidateTexts, recordUnregisteredCandidates } from "@/lib/validation/candidates";
import { refineCandidateGroups, refineTelemetry } from "@/lib/validation/refine";
import { groupCandidates } from "@/lib/validation/refine-values";

const ALLOWED_METHODS = ["POST"];
const { GET, PUT, PATCH, DELETE, OPTIONS } = methodStubs(ALLOWED_METHODS);
export { GET, PUT, PATCH, DELETE, OPTIONS };

const requestSchema = z.object({
  content: z.string().max(1_000_000),
  format: z.enum(["markdown", "plain"]).default("markdown"),
  path: z.string().trim().max(500).optional(),
  options: z.object({
    collectCandidates: z.boolean().default(false),
    ignoredCandidates: z.array(z.string().trim().min(1).max(120)).max(1_000).default([]),
  }).strict().default({}),
}).strict();

/**
 * 2차 점검: `/validate`가 규칙으로 뽑은 미등록 후보를 AI가 전문 용어/일반어로 가른다.
 * 후보 목록을 받지 않고 본문을 다시 검사한다 — 누적할 후보는 서버가 정해야 하고,
 * 규칙 검사는 결정적이라 `/validate`와 같은 후보가 나온다.
 */
export const POST = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "validate");
  if (isResponse(auth)) return auth;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("validation_failed", "후보 정제 요청을 확인해 주세요.", 400, parsed.error.flatten());

  const [snapshot, dismissed] = await Promise.all([loadLexiconSnapshot(), loadDismissedCandidateTexts()]);
  const result = validateDocument(parsed.data.content, snapshot.compiled, {
    format: parsed.data.format,
    ignoredCandidates: [...parsed.data.options.ignoredCandidates, ...dismissed],
    includeHighlights: true,
    lexiconVersion: snapshot.version,
  });
  const groups = groupCandidates(parsed.data.content, result.findings, result.highlights);
  const abort = new AbortController();
  request.signal?.addEventListener("abort", () => abort.abort(), { once: true });
  const outcome = await refineCandidateGroups(groups, {
    telemetry: refineTelemetry(auth, abort.signal),
    rateLimitKey: auth.kind === "user" ? `user:${auth.user.id}` : `key:${auth.keyId}`,
  });

  if (parsed.data.options.collectCandidates) {
    await recordUnregisteredCandidates({
      content: parsed.data.content,
      findings: result.findings,
      highlights: result.highlights,
      path: parsed.data.path,
      lexiconVersion: snapshot.version,
      keep: (key) => outcome.verdicts.get(key)?.keep !== false,
    });
  }

  const items = groups.map((group) => {
    const verdict = outcome.verdicts.get(group.key);
    return { text: group.text, surfaces: group.surfaces, count: group.count, keep: verdict?.keep ?? true, reason: verdict?.reason ?? null };
  });
  return Response.json({
    lexiconVersion: snapshot.version,
    mode: outcome.mode,
    notice: outcome.notice,
    stats: { candidates: items.length, kept: items.filter((item) => item.keep).length, dropped: items.filter((item) => !item.keep).length },
    items,
  });
});
