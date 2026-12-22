import { z } from "zod/v3";
import { wikiPageStatusEnum } from "@glossary/db";
import { apiError, methodStubs, withApiErrors } from "@/lib/api-error";
import { isResponse, requireAuth } from "@/lib/auth/require";
import { recordAuditEvent } from "@/lib/audit";
import { termIdsBySlug } from "@/lib/terms/query";
import { TERM_SLUG_MAX } from "@/lib/terms/limits";
import { slugify } from "@/lib/terms/slug";
import {
  getWikiPageBySlug,
  isHttpUrl,
  MAX_WIKI_CONTENT_LENGTH,
  toWikiPageWire,
  updateWikiPage,
} from "@/lib/wiki/store";
import { canSaveWikiPage } from "@/lib/wiki/permissions";
import { MAX_WIKI_TAG_LENGTH, MAX_WIKI_TAGS } from "@/lib/wiki/tags";

const ALLOWED_METHODS = ["GET", "PATCH"];
const { POST, PUT, DELETE, OPTIONS } = methodStubs(ALLOWED_METHODS);
export { POST, PUT, DELETE, OPTIONS };

const wikiSlugSchema = z.string().trim().min(1).max(120).transform(slugify).refine((value) => value.length > 0 && value !== "new" && value !== "page", "사용할 수 없는 위키 주소입니다.");
const patchSchema = z.object({
  slug: wikiSlugSchema.optional(),
  title: z.string().trim().min(1).max(240).optional(),
  summary: z.string().trim().max(600).nullable().optional(),
  sourceUrl: z.string().trim().max(2_000).refine(isHttpUrl, "출처 URL은 http 또는 https 주소여야 합니다.").nullable().optional(),
  content: z.string().trim().min(1).max(MAX_WIKI_CONTENT_LENGTH).optional(),
  domain: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  tags: z.array(z.string().trim().min(1).max(MAX_WIKI_TAG_LENGTH)).max(MAX_WIKI_TAGS).optional(),
  termSlugs: z.array(z.string().trim().min(1).max(TERM_SLUG_MAX)).max(20).optional(),
  status: z.enum(wikiPageStatusEnum.enumValues).optional(),
  expectedRevision: z.number().int().positive().optional(),
}).strict();

type RouteContext = { params: Promise<{ slug: string }> };

function decodeSlug(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function publishForbidden(): Response {
  return apiError("forbidden", "공개·보관된 위키 문서의 수정과 상태 변경은 관리자만 할 수 있습니다. 편집자와 API 키는 초안만 수정할 수 있습니다.", 403);
}

async function resolveTermIds(slugs: string[]): Promise<string[] | Response> {
  const requested = [...new Set(slugs.map((slug) => slug.trim()).filter(Boolean))];
  if (requested.length === 0) return [];
  const ids = await termIdsBySlug(requested);
  const missing = requested.filter((slug) => !ids.has(slug));
  if (missing.length > 0) return apiError("validation_failed", "연결하려는 용어를 찾을 수 없습니다.", 400, { missingTermSlugs: missing });
  return [...new Set(requested.map((slug) => ids.get(slug)!))];
}

export const GET = withApiErrors(async (_request: Request, context: RouteContext) => {
  const auth = await requireAuth(_request, "read");
  if (isResponse(auth)) return auth;
  const slug = decodeSlug((await context.params).slug);
  const page = await getWikiPageBySlug(slug);
  if (!page) return apiError("not_found", "위키 문서를 찾을 수 없습니다.", 404);
  return Response.json({ page: toWikiPageWire(page, true) });
});

export const PATCH = withApiErrors(async (request: Request, context: RouteContext) => {
  const auth = await requireAuth(request, "write");
  if (isResponse(auth)) return auth;
  const slug = decodeSlug((await context.params).slug);
  const current = await getWikiPageBySlug(slug);
  if (!current) return apiError("not_found", "위키 문서를 찾을 수 없습니다.", 404);
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("validation_failed", "위키 문서 수정 내용을 확인해 주세요.", 400, parsed.error.flatten());
  const canPublish = auth.kind === "user" && auth.user.role === "admin";
  if (!canSaveWikiPage(canPublish, current.status, parsed.data.status)) return publishForbidden();
  const termIds = parsed.data.termSlugs === undefined ? undefined : await resolveTermIds(parsed.data.termSlugs);
  if (isResponse(termIds)) return termIds;
  const { termSlugs: _termSlugs, expectedRevision, ...rest } = parsed.data;
  const updated = await updateWikiPage(current.id, {
    ...rest,
    ...(termIds !== undefined ? { termIds } : {}),
  }, auth.kind === "user" ? auth.user.id : null, auth.kind === "key" ? auth.keyId : null, { canPublish, expectedRevision });
  if (!updated) return apiError("not_found", "위키 문서를 찾을 수 없습니다.", 404);
  if ("slugConflict" in updated) return apiError("slug_conflict", "이미 사용 중인 위키 주소입니다.", 409, { field: "slug" });
  if ("publishForbidden" in updated) return publishForbidden();
  if ("conflict" in updated) return apiError("revision_conflict", "다른 사람이 먼저 수정했습니다. 다시 불러온 뒤 저장해 주세요.", 409, { currentRevision: updated.currentRevision });
  await recordAuditEvent({
    action: updated.status === "published" ? "wiki.publish" : updated.status === "archived" ? "wiki.archive" : "wiki.update",
    targetType: "wiki_page",
    targetId: updated.id,
    actor: auth.kind === "user" ? { userId: auth.user.id } : { keyId: auth.keyId },
    metadata: { status: updated.status, revision: updated.revision },
  });
  return Response.json({ page: toWikiPageWire(updated, true), indexed: false });
});
