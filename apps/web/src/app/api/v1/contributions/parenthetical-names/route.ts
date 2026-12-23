import { z } from "zod/v3";
import { apiError, methodStubs, withApiErrors } from "@/lib/api-error";
import { recordAuditEvent } from "@/lib/audit";
import { isResponse, requireAuth } from "@/lib/auth/require";
import { PARENTHETICAL_ALIAS_KINDS } from "@/lib/terms/parenthetical-names";
import { applyParentheticalName, dismissParentheticalName, PARENTHETICAL_PAGE_SIZE } from "@/lib/terms/parenthetical-review";
import { surfaceInputSchema } from "@/lib/terms/schema";
import type { UpdateTermResult } from "@/lib/terms/update";

const ALLOWED_METHODS = ["PATCH", "DELETE"];
const { GET, POST, PUT, OPTIONS } = methodStubs(ALLOWED_METHODS);
export { GET, POST, PUT, OPTIONS };

const targetSchema = z.object({ termId: z.string().uuid(), expectedRevision: z.number().int().positive() }).strict();

const applySchema = z.object({
  items: z.array(targetSchema.extend({
    aliases: z.array(z.object({
      text: surfaceInputSchema.innerType().shape.text,
      kind: z.enum(PARENTHETICAL_ALIAS_KINDS),
    }).strict()).max(4),
  }).strict()).min(1).max(PARENTHETICAL_PAGE_SIZE),
}).strict().refine(
  ({ items }) => new Set(items.map((item) => item.termId)).size === items.length,
  { message: "같은 용어를 한 번에 두 번 정리할 수 없습니다.", path: ["items"] },
);

function failure(result: UpdateTermResult): { code: string; message: string } | null {
  if ("notFound" in result) return { code: "term_not_found", message: "용어를 찾을 수 없습니다." };
  if ("conflict" in result) return { code: "revision_conflict", message: "다른 사람이 먼저 수정했습니다. 새로고침한 뒤 다시 확인해 주세요." };
  if ("invalid" in result) return { code: "validation_failed", message: result.issues.join(" ") };
  if ("slugConflict" in result) return { code: "operation_conflict", message: "URL 충돌을 먼저 해결해 주세요." };
  return null;
}

/** 용어마다 따로 저장한다. 하나가 충돌했다고 사람이 확인한 나머지까지 되돌리지 않는다. */
export const PATCH = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;
  const parsed = applySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("validation_failed", "정리할 괄호 표기를 확인해 주세요.", 400, parsed.error.flatten());

  const results = [];
  for (const item of parsed.data.items) {
    const result = await applyParentheticalName({
      ...item,
      authorId: auth.kind === "user" ? auth.user.id : null,
      authorKeyId: auth.kind === "key" ? auth.keyId : null,
    });
    const error = failure(result);
    if (error || !("term" in result)) {
      results.push({ termId: item.termId, ok: false, error });
      continue;
    }
    await recordAuditEvent({
      action: "term.update",
      targetType: "term",
      targetId: item.termId,
      actor: auth.kind === "user" ? { userId: auth.user.id } : { keyId: auth.keyId },
      metadata: { status: result.term.status, source: "parenthetical-names" },
    });
    results.push({ termId: item.termId, ok: true, revision: result.revision });
  }
  return Response.json({ results });
});

export const DELETE = withApiErrors(async (request: Request) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;
  const parsed = targetSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("validation_failed", "괄호를 유지할 용어를 확인해 주세요.", 400, parsed.error.flatten());
  const result = await dismissParentheticalName(parsed.data.termId, parsed.data.expectedRevision);
  if ("notFound" in result) return apiError("term_not_found", "용어를 찾을 수 없습니다.", 404);
  if ("conflict" in result) return apiError("revision_conflict", "다른 사람이 먼저 수정했습니다. 새로고침한 뒤 다시 확인해 주세요.", 409, { currentRevision: result.currentRevision });
  return new Response(null, { status: 204 });
});
