import "server-only";

import { and, arrayContains, asc, desc, eq, getTableColumns, ilike, inArray, ne, or, sql, type InferSelectModel } from "drizzle-orm";
import { terms, wikiPageRevisions, wikiPages, wikiPageTerms, wikiPageStatusEnum } from "@glossary/db";
import { getDb } from "@/lib/db";
import { escapeLike } from "@/lib/sql-like";
import { canSaveWikiPage } from "./permissions";
import { wikiPageSnapshot } from "./snapshot";
import { isUniqueViolation } from "@/lib/postgres-error";
import { queueWikiIndex, scheduleWikiRagIndexing } from "@/lib/rag/wiki-indexer";
import { slugify } from "@/lib/terms/slug";
import { normalizeTags } from "@/lib/terms/tags";
import { wikiContentHash } from "./content-hash";
import { MAX_WIKI_TAG_LENGTH, MAX_WIKI_TAGS } from "./tags";

const MAX_TITLE_LENGTH = 240;
const MAX_SUMMARY_LENGTH = 600;
const MAX_SLUG_LENGTH = 120;
const MAX_DOMAIN_LENGTH = 200;
const MAX_TERM_LINKS = 20;
const MAX_SOURCE_URL_LENGTH = 2_000;
export const MAX_WIKI_CONTENT_LENGTH = 200_000;
const RESERVED_WIKI_SLUGS = new Set(["new", "page"]);

export type WikiPage = InferSelectModel<typeof wikiPages>;
export type WikiPageStatus = (typeof wikiPageStatusEnum.enumValues)[number];

export interface WikiTermLink {
  id: string;
  slug: string;
  title: string;
  domain: string[];
}

export interface WikiPageWithTerms extends WikiPage {
  terms: WikiTermLink[];
}

export interface WikiPageInput {
  slug?: string;
  title: string;
  summary: string | null;
  sourceUrl?: string | null;
  content: string;
  domain: string[];
  tags?: string[];
  termIds: string[];
  status?: WikiPageStatus;
}

export interface WikiPagePatch {
  slug?: string;
  title?: string;
  summary?: string | null;
  sourceUrl?: string | null;
  content?: string;
  domain?: string[];
  tags?: string[];
  termIds?: string[];
  status?: WikiPageStatus;
}

export interface ListWikiPagesOptions {
  query?: string;
  status?: WikiPageStatus;
  domain?: string;
  tag?: string;
  termId?: string;
  page: number;
  pageSize: number;
}

function normalized(value: string): string {
  return value.replace(/\r\n?/g, "\n").trim();
}

function normalizedSummary(value: string | null | undefined): string | null {
  const result = value === null || value === undefined ? "" : normalized(value);
  return result ? result : null;
}

function normalizedSourceUrl(value: string | null | undefined): string | null {
  const result = value === null || value === undefined ? "" : value.trim();
  return result ? result : null;
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function titleOf(term: { nameKo: string | null; nameEn: string | null }): string {
  return term.nameKo || term.nameEn || "이름 없는 용어";
}

function validateSlug(slug: string): void {
  if (!slug || slug.length > MAX_SLUG_LENGTH || RESERVED_WIKI_SLUGS.has(slug)) {
    throw new Error("위키 주소를 확인해 주세요.");
  }
}

function validateInput(input: WikiPageInput): void {
  if (!input.title.trim() || input.title.length > MAX_TITLE_LENGTH) throw new Error("위키 제목을 확인해 주세요.");
  if (input.summary && input.summary.length > MAX_SUMMARY_LENGTH) throw new Error("위키 요약은 600자 이하여야 합니다.");
  if (input.sourceUrl && (input.sourceUrl.length > MAX_SOURCE_URL_LENGTH || !isHttpUrl(input.sourceUrl))) throw new Error("위키 출처 URL은 http 또는 https 주소여야 합니다.");
  if (!input.content.trim() || input.content.length > MAX_WIKI_CONTENT_LENGTH) throw new Error("위키 본문은 1자 이상 200,000자 이하여야 합니다.");
  if (input.domain.length > 20 || input.domain.some((value) => value.length > MAX_DOMAIN_LENGTH)) throw new Error("위키 도메인을 확인해 주세요.");
  if ((input.tags?.length ?? 0) > MAX_WIKI_TAGS || input.tags?.some((value) => value.length > MAX_WIKI_TAG_LENGTH)) throw new Error("태그는 20개까지, 각 200자까지 입력할 수 있습니다.");
  if (input.termIds.length > MAX_TERM_LINKS) throw new Error("연결할 용어는 20개 이하여야 합니다.");
  if (input.slug !== undefined) validateSlug(input.slug);
}

function normalizeInput(input: WikiPageInput): WikiPageInput {
  return {
    ...input,
    slug: input.slug === undefined ? undefined : slugify(normalized(input.slug)),
    title: normalized(input.title),
    summary: normalizedSummary(input.summary),
    sourceUrl: normalizedSourceUrl(input.sourceUrl),
    content: input.content.replace(/\r\n?/g, "\n").trim(),
    domain: [...new Set(input.domain.map(normalized).filter(Boolean))],
    tags: normalizeTags(input.tags ?? []),
    termIds: [...new Set(input.termIds)].sort(),
  };
}

function normalizePatch(patch: WikiPagePatch): WikiPagePatch {
  return {
    ...patch,
    ...(patch.slug !== undefined ? { slug: slugify(normalized(patch.slug)) } : {}),
    ...(patch.title !== undefined ? { title: normalized(patch.title) } : {}),
    ...(patch.summary !== undefined ? { summary: normalizedSummary(patch.summary) } : {}),
    ...(patch.sourceUrl !== undefined ? { sourceUrl: normalizedSourceUrl(patch.sourceUrl) } : {}),
    ...(patch.content !== undefined ? { content: patch.content.replace(/\r\n?/g, "\n").trim() } : {}),
    ...(patch.domain !== undefined ? { domain: [...new Set(patch.domain.map(normalized).filter(Boolean))] } : {}),
    ...(patch.tags !== undefined ? { tags: normalizeTags(patch.tags) } : {}),
    ...(patch.termIds !== undefined ? { termIds: [...new Set(patch.termIds)].sort() } : {}),
  };
}

type SlugReader = Pick<ReturnType<typeof getDb>, "select">;

async function slugTaken(slug: string, excludePageId?: string, db: SlugReader = getDb()): Promise<boolean> {
  const [term] = await db.select({ id: terms.id }).from(terms).where(eq(terms.slug, slug)).limit(1);
  if (term) return true;
  const conditions = [eq(wikiPages.slug, slug), ...(excludePageId ? [sql`${wikiPages.id} <> ${excludePageId}`] : [])];
  const [page] = await db.select({ id: wikiPages.id }).from(wikiPages).where(and(...conditions)).limit(1);
  return Boolean(page);
}

async function uniqueSlug(title: string): Promise<string> {
  const seed = (slugify(title) || "page").slice(0, MAX_SLUG_LENGTH);
  let candidate = seed;
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    if (!RESERVED_WIKI_SLUGS.has(candidate) && !(await slugTaken(candidate))) return candidate;
    const suffixText = `-${suffix}`;
    candidate = `${seed.slice(0, MAX_SLUG_LENGTH - suffixText.length)}${suffixText}`;
  }
  throw new Error("위키 주소를 만들지 못했습니다.");
}

async function termsForPages(pageIds: string[]): Promise<Map<string, WikiTermLink[]>> {
  const byPage = new Map<string, WikiTermLink[]>(pageIds.map((id) => [id, []]));
  if (pageIds.length === 0) return byPage;
  const rows = await getDb().select({
    pageId: wikiPageTerms.wikiPageId,
    id: terms.id,
    slug: terms.slug,
    nameEn: terms.nameEn,
    nameKo: terms.nameKo,
    domain: terms.domain,
  }).from(wikiPageTerms)
    .innerJoin(terms, eq(terms.id, wikiPageTerms.termId))
    .where(inArray(wikiPageTerms.wikiPageId, pageIds));
  for (const row of rows) byPage.get(row.pageId)!.push({ id: row.id, slug: row.slug, title: titleOf(row), domain: row.domain });
  const collator = new Intl.Collator("ko-KR", { numeric: true });
  for (const links of byPage.values()) links.sort((a, b) => collator.compare(a.title, b.title) || a.slug.localeCompare(b.slug));
  return byPage;
}

async function termsForPage(pageId: string): Promise<WikiTermLink[]> {
  return (await termsForPages([pageId])).get(pageId)!;
}

/** 병합된 용어에 걸린 연결은 대표 용어의 것으로도 본다. 병합된 쪽 화면은 리다이렉트되어, 그대로 두면 그 문서로 가는 길이 사라진다. */
function linkedToTerm(termId: string) {
  return sql`exists (
    select 1 from wiki_page_terms wpt join terms linked on linked.id = wpt.term_id
    where wpt.wiki_page_id = ${wikiPages.id} and (linked.id = ${termId} or linked.replaced_by_id = ${termId})
  )`;
}

// 목록은 본문을 쓰지 않는다. 문서 하나가 20만 자까지라 한 쪽에 수십 MB를 읽을 수 있다.
const { content: _content, ...wikiListColumns } = getTableColumns(wikiPages);
export type WikiPageSummary = Omit<WikiPageWithTerms, "content">;

export async function getWikiPageBySlug(slug: string): Promise<WikiPageWithTerms | null> {
  const [page] = await getDb().select().from(wikiPages).where(eq(wikiPages.slug, slug)).limit(1);
  if (!page) return null;
  return { ...page, terms: await termsForPage(page.id) };
}

export async function getWikiPageById(id: string): Promise<WikiPageWithTerms | null> {
  const [page] = await getDb().select().from(wikiPages).where(eq(wikiPages.id, id)).limit(1);
  if (!page) return null;
  return { ...page, terms: await termsForPage(page.id) };
}

export async function listWikiPages(options: ListWikiPagesOptions): Promise<{ items: WikiPageSummary[]; total: number }> {
  const filters = [
    options.status ? eq(wikiPages.status, options.status) : sql`${wikiPages.status} <> 'archived'`,
    options.domain ? sql`${options.domain} = any(${wikiPages.domain})` : undefined,
    options.termId ? linkedToTerm(options.termId) : undefined,
    options.query ? or(
      ilike(wikiPages.slug, `%${escapeLike(options.query)}%`),
      ilike(wikiPages.title, `%${escapeLike(options.query)}%`),
      ilike(wikiPages.summary, `%${escapeLike(options.query)}%`),
      ilike(wikiPages.content, `%${escapeLike(options.query)}%`),
    ) : undefined,
  ];
  if (options.query) {
    const queryFilter = filters.at(-1);
    filters[filters.length - 1] = or(queryFilter, ilike(sql.raw("array_to_string(\"wiki_pages\".\"tags\", ' ')"), "%" + escapeLike(options.query) + "%"));
  }
  if (options.tag) filters.push(arrayContains(wikiPages.tags, [options.tag]));
  const where = and(...filters);
  const db = getDb();
  const [totalRows, pages] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(wikiPages).where(where),
    db.select(wikiListColumns).from(wikiPages).where(where)
      .orderBy(desc(wikiPages.updatedAt), asc(wikiPages.slug))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize),
  ]);
  const links = await termsForPages(pages.map((page) => page.id));
  const items = pages.map((page) => ({ ...page, terms: links.get(page.id)! }));
  return { items, total: totalRows[0]?.count ?? 0 };
}

export async function countWikiPages(): Promise<number> {
  const [result] = await getDb().select({ count: sql<number>`count(*)::int` }).from(wikiPages);
  return result?.count ?? 0;
}

export async function listWikiTagOptions(): Promise<Array<{ value: string; count: number }>> {
  const db = getDb();
  const value = sql.raw('unnest("wiki_pages"."tags")').mapWith(String).as("value");
  const tags = db.select({ value }).from(wikiPages).where(ne(wikiPages.status, "archived")).as("wiki_page_tag_values");
  const count = sql.raw("count(*)::int").mapWith(Number).as("count");
  return db.select({ value: tags.value, count })
    .from(tags)
    .groupBy(tags.value)
    .orderBy(desc(sql.raw("count(*)")), asc(tags.value))
    .limit(200);
}

export async function listWikiPagesForTerm(termId: string, limit = 8): Promise<WikiPageSummary[]> {
  const pages = await getDb().select(wikiListColumns).from(wikiPages)
    .where(and(linkedToTerm(termId), sql`${wikiPages.status} <> 'archived'`))
    .orderBy(desc(wikiPages.updatedAt), asc(wikiPages.slug))
    .limit(Math.max(1, Math.min(20, limit)));
  const links = await termsForPages(pages.map((page) => page.id));
  return pages.map((page) => ({ ...page, terms: links.get(page.id)! }));
}

export type WikiSlugConflict = { slugConflict: true };
export type WikiRevisionConflict = { conflict: true; currentRevision: number | null };
export type WikiPublishForbidden = { publishForbidden: true };
export interface WikiUpdateGuard {
  canPublish: boolean;
  /** 편집을 시작한 리비전. 넘기면 그 뒤에 저장된 다른 사람의 수정을 덮지 않는다. */
  expectedRevision?: number;
}

export async function createWikiPage(input: WikiPageInput, authorId: string | null, authorKeyId: string | null = null): Promise<WikiPageWithTerms | WikiSlugConflict> {
  const normalizedInput = normalizeInput(input);
  const slug = normalizedInput.slug || await uniqueSlug(normalizedInput.title);
  const prepared = { ...normalizedInput, slug };
  validateInput(prepared);
  if (await slugTaken(slug)) return { slugConflict: true };
  // 사전 검사와 insert 사이에 같은 주소가 먼저 들어오면 unique 인덱스가 23505를 던진다.
  // 잡지 않으면 withApiErrors가 500으로 바꿔 클라이언트가 재시도 가능한 충돌인지 알 수 없다.
  const page = await getDb().transaction(async (tx) => {
    const [created] = await tx.insert(wikiPages).values({
      slug,
      title: prepared.title,
      summary: prepared.summary,
      sourceUrl: prepared.sourceUrl,
      content: prepared.content,
      contentHash: wikiContentHash(prepared),
      domain: prepared.domain,
      tags: prepared.tags ?? [],
      revision: 1,
      status: prepared.status ?? "draft",
      createdBy: authorId,
      updatedBy: authorId,
      reviewedBy: prepared.status === "published" ? authorId : null,
      reviewedAt: prepared.status === "published" ? new Date() : null,
    }).returning();
    if (!created) throw new Error("위키 문서를 저장하지 못했습니다.");
    if (prepared.termIds.length > 0) {
      await tx.insert(wikiPageTerms).values(prepared.termIds.map((termId) => ({
        wikiPageId: created.id,
        termId,
      })));
    }
    await tx.insert(wikiPageRevisions).values({
      wikiPageId: created.id,
      revisionNumber: 1,
      snapshot: wikiPageSnapshot(created, prepared.termIds),
      message: "created",
      authorId,
      authorKeyId,
    });
    await queueWikiIndex(tx, created.id, created.revision);
    return created;
  }).catch((error: unknown) => {
    if (isUniqueViolation(error, ["wiki_pages_slug_unique"])) return null;
    throw error;
  });
  if (!page) return { slugConflict: true };
  scheduleWikiRagIndexing(2);
  return { ...page, terms: await termsForPage(page.id) };
}

export async function updateWikiPage(id: string, patch: WikiPagePatch, authorId: string | null, authorKeyId: string | null, guard: WikiUpdateGuard): Promise<WikiPageWithTerms | WikiSlugConflict | WikiRevisionConflict | WikiPublishForbidden | null> {
  const normalizedPatch = normalizePatch(patch);
  let result: WikiPage | WikiSlugConflict | WikiRevisionConflict | WikiPublishForbidden | null;
  try {
    result = await getDb().transaction(async (tx) => {
      // 잠금 없이 읽으면 동시 PATCH 둘이 같은 revision+1을 계산해 wiki_page_revisions_unique에서
      // 한쪽이 23505로 500이 된다. 행을 잠가 두 번째 요청이 첫 번째 커밋 뒤의 revision을 보게 한다.
      const [current] = await tx.select().from(wikiPages).where(eq(wikiPages.id, id)).limit(1).for("update");
      if (!current) return null;
      if (guard.expectedRevision !== undefined && guard.expectedRevision !== current.revision) {
        return { conflict: true, currentRevision: current.revision } as const;
      }
      // 라우트의 권한 검사는 잠그기 전에 읽은 status를 본다. 그 사이 관리자가 공개하면 status를
      // 보내지 않은 편집자의 수정이 승인 없이 공개본에 들어가므로 잠근 행으로 다시 확인한다.
      if (!canSaveWikiPage(guard.canPublish, current.status, normalizedPatch.status)) {
        return { publishForbidden: true } as const;
      }
      if (normalizedPatch.slug !== undefined && normalizedPatch.slug !== current.slug && await slugTaken(normalizedPatch.slug, id, tx)) {
        return { slugConflict: true } as const;
      }
      const currentTerms = await tx.select({ termId: wikiPageTerms.termId }).from(wikiPageTerms).where(eq(wikiPageTerms.wikiPageId, id)).orderBy(asc(wikiPageTerms.termId));
      const next: WikiPageInput = {
        slug: normalizedPatch.slug ?? current.slug,
        title: normalizedPatch.title ?? current.title,
        summary: normalizedPatch.summary === undefined ? current.summary : normalizedPatch.summary,
        sourceUrl: normalizedPatch.sourceUrl === undefined ? current.sourceUrl : normalizedPatch.sourceUrl,
        content: normalizedPatch.content ?? current.content,
        domain: normalizedPatch.domain ?? current.domain,
        tags: normalizedPatch.tags ?? current.tags,
        termIds: normalizedPatch.termIds ?? currentTerms.map((row) => row.termId),
        status: normalizedPatch.status ?? current.status,
      };
      validateInput(next);
      // status를 빼면 초안→공개 같은 상태만의 변경이 리비전을 남기지 않아 `status:` 메시지 분기가
      // 죽은 코드가 되고, 누가 언제 공개했는지 이력에서 사라진다.
      const changed = next.slug !== current.slug || next.title !== current.title || next.summary !== current.summary || next.sourceUrl !== current.sourceUrl
        || next.content !== current.content || next.status !== current.status
        || JSON.stringify(next.domain) !== JSON.stringify(current.domain)
        || JSON.stringify(next.tags) !== JSON.stringify(current.tags)
        || JSON.stringify(next.termIds) !== JSON.stringify(currentTerms.map((row) => row.termId));
      // 바뀐 것이 없으면 쓰지 않는다. 쓰면 최근 수정 목록의 순서와 마지막 수정자만 바뀐다.
      if (!changed) return current;
      const revision = current.revision + 1;
      const [updated] = await tx.update(wikiPages).set({
        slug: next.slug,
        title: next.title,
        summary: next.summary,
        sourceUrl: next.sourceUrl,
        content: next.content,
        contentHash: wikiContentHash(next),
        domain: next.domain,
        tags: next.tags ?? [],
        revision,
        status: next.status,
        updatedBy: authorId,
        updatedAt: new Date(),
        reviewedBy: next.status === "published" ? authorId : null,
        reviewedAt: next.status === "published" ? new Date() : null,
      }).where(eq(wikiPages.id, id)).returning();
      if (!updated) return null;
      await tx.delete(wikiPageTerms).where(eq(wikiPageTerms.wikiPageId, id));
      if (next.termIds.length > 0) {
        await tx.insert(wikiPageTerms).values(next.termIds.map((termId) => ({
          wikiPageId: id,
          termId,
        })));
      }
      await tx.insert(wikiPageRevisions).values({
        wikiPageId: id,
        revisionNumber: revision,
        snapshot: wikiPageSnapshot(updated, next.termIds),
        message: next.status !== current.status ? `status:${next.status}` : "updated",
        authorId,
        authorKeyId,
      });
      await queueWikiIndex(tx, updated.id, updated.revision);
      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error, ["wiki_pages_slug_unique"])) return { slugConflict: true };
    // 행 잠금으로 막히지만 잠금 밖의 쓰기 경로(가져오기 등)와 겹치면 여전히 날 수 있다.
    if (isUniqueViolation(error, ["wiki_page_revisions_unique"])) {
      const [row] = await getDb().select({ revision: wikiPages.revision }).from(wikiPages).where(eq(wikiPages.id, id)).limit(1);
      return { conflict: true, currentRevision: row?.revision ?? null };
    }
    throw error;
  }
  if (!result) return null;
  if ("slugConflict" in result || "conflict" in result || "publishForbidden" in result) return result;
  scheduleWikiRagIndexing(2);
  return { ...result, terms: await termsForPage(result.id) };
}

export function toWikiPageWire(page: WikiPageSummary & { content?: string }, includeContent = false) {
  return {
    id: page.id,
    slug: page.slug,
    title: page.title,
    summary: page.summary,
    sourceUrl: page.sourceUrl,
    ...(includeContent ? { content: page.content } : {}),
    domain: page.domain,
    tags: page.tags,
    revision: page.revision,
    status: page.status,
    terms: page.terms,
    createdBy: page.createdBy,
    updatedBy: page.updatedBy,
    createdAt: page.createdAt.toISOString(),
    updatedAt: page.updatedAt.toISOString(),
  };
}
