import { z } from "zod/v3";
import { ALIAS_PROPOSAL_KINDS } from "@/lib/ai/alias-proposals";
import { ALIAS_PAGE_SIZE, applyAliasSuggestions, generateAliasBatch, rejectAliasSuggestions } from "@/lib/ai/alias-suggestions";
import { AiProviderError } from "@/lib/ai/provider";
import { apiError, methodStubs, withApiErrors } from "@/lib/api-error";
import { recordAuditEvent } from "@/lib/audit";
import { isResponse, requireAuth } from "@/lib/auth/require";
import { surfaceInputSchema } from "@/lib/terms/schema";
import { updateFailure } from "@/lib/terms/update-failure";

const ALLOWED_METHODS = ["POST", "PATCH", "DELETE"];
const { GET, PUT, OPTIONS } = methodStubs(ALLOWED_METHODS);
export { GET, PUT, OPTIONS };

const surfaceText = surfaceInputSchema.innerType().shape.text;
const uniqueTerms = (items: ReadonlyArray<{ termId: string }>) => new Set(items.map((item) => item.termId)).size === items.length;

const applySchema = z.object({
  items: z.array(z.object({
    termId: z.string().uuid(),
    expectedRevision: z.number().int().positive(),
    aliases: z.array(z.object({ proposal: surfaceText, text: surfaceText, kind: z.enum(ALIAS_PROPOSAL_KINDS) }).strict()).min(1).max(10),
  }).strict()).min(1).max(ALIAS_PAGE_SIZE),
}).strict().refine(({ items }) => uniqueTerms(items), { message: "한 용어의 별칭은 한 항목에 모아 보내야 합니다.", path: ["items"] });

const rejectSchema = z.object({
  items: z.array(z.object({ termId: z.string().uuid(), texts: z.array(surfaceText).min(1).max(10) }).strict()).min(1).max(ALIAS_PAGE_SIZE),
}).strict().refine(({ items }) => uniqueTerms(items), { message: "한 용어의 별칭은 한 항목에 모아 보내야 합니다.", path: ["items"] });

export const POST = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;
  try {
    return Response.json(await generateAliasBatch());
  } catch (error) {
    if (error instanceof AiProviderError) return apiError("ai_provider_error", error.message, 502);
    if (error instanceof Error && error.message === "INVALID_ALIAS_RESPONSE") return apiError("ai_provider_error", "AI 별칭 제안을 해석하지 못했습니다. 다시 시도해 주세요.", 502);
    if (error instanceof Error && error.message === "AI_NOT_ENABLED") return apiError("ai_not_enabled", "관리자가 AI 연결을 활성화해야 합니다.", 503);
    throw error;
  }
});

/** 용어마다 따로 저장한다. 하나가 충돌했다고 사람이 확인한 나머지까지 되돌리지 않는다. */
export const PATCH = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;
  const parsed = applySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("validation_failed", "승인할 별칭을 확인해 주세요.", 400, parsed.error.flatten());

  const results = [];
  for (const item of parsed.data.items) {
    const result = await applyAliasSuggestions({
      ...item,
      authorId: auth.kind === "user" ? auth.user.id : null,
      authorKeyId: auth.kind === "key" ? auth.keyId : null,
    });
    const error = updateFailure(result);
    if (error || !("term" in result)) {
      results.push({ termId: item.termId, ok: false, error });
      continue;
    }
    await recordAuditEvent({
      action: "term.update",
      targetType: "term",
      targetId: item.termId,
      actor: auth.kind === "user" ? { userId: auth.user.id } : { keyId: auth.keyId },
      metadata: { status: result.term.status, source: "alias-suggestions", count: item.aliases.length },
    });
    results.push({ termId: item.termId, ok: true, revision: result.revision });
  }
  return Response.json({ results });
});

export const DELETE = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;
  const parsed = rejectSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("validation_failed", "제외할 별칭을 확인해 주세요.", 400, parsed.error.flatten());
  await rejectAliasSuggestions(parsed.data.items);
  return new Response(null, { status: 204 });
});
