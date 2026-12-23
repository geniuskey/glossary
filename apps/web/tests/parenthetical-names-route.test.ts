import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { terms, users } from "@glossary/db";
import { getDb } from "../src/lib/db";
import { createTerm } from "../src/lib/terms/create";
import { listParentheticalCandidates } from "../src/lib/terms/parenthetical-review";
import { getTermByIdOrSlug } from "../src/lib/terms/query";
import type { SurfaceInput } from "../src/lib/terms/schema";
import { currentRevisionNumber, updateTerm } from "../src/lib/terms/update";

const mocks = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/lib/auth/require", () => ({ requireAuth: mocks.auth, isResponse: (value: unknown) => value instanceof Response }));
import { DELETE, PATCH } from "../src/app/api/v1/contributions/parenthetical-names/route";

const ids: string[] = [];
let userId: string;
// 약어 규칙은 대문자만 받는다. 다른 테스트의 표기와 겹치지 않게 숫자를 글자로 바꾼다.
const suffix = Date.now().toString().slice(-6).replace(/\d/g, (digit) => String.fromCharCode(65 + Number(digit)));

beforeAll(async () => {
  const [user] = await getDb().insert(users).values({ email: `parenthetical-${suffix}@example.com`, name: "괄호 정리 테스트" }).returning();
  userId = user!.id;
});
beforeEach(() => { mocks.auth.mockReset().mockResolvedValue({ kind: "user", user: { id: userId, role: "editor" } }); });
afterAll(async () => {
  if (ids.length) await getDb().delete(terms).where(inArray(terms.id, ids));
  await getDb().delete(users).where(eq(users.id, userId));
});

async function seed(nameKo: string, surfaces: SurfaceInput[] = [], nameEn?: string) {
  const { term } = await createTerm({ nameKo, nameEn, domain: [], category: [], surfaces, qualityProfile: "auto" }, userId);
  ids.push(term.id);
  return term;
}
async function find(id: string) {
  return (await listParentheticalCandidates(100_000)).items.find((item) => item.id === id);
}
const request = (method: string, body: unknown) => new Request("http://localhost/api/v1/contributions/parenthetical-names", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("이름을 정리하고 괄호 안을 약어로 옮기며 기존 별칭은 지킨다", async () => {
  const term = await seed(`${suffix}가개구수(${suffix})`, [
    { text: `가구경${suffix}`, kind: "alias", lang: "ko" },
    { text: `${suffix}가개구수`, kind: "alias", lang: "ko" },
  ]);
  expect(await find(term.id)).toMatchObject({ ready: true, revision: 1, conflicts: [] });

  const response = await PATCH(request("PATCH", { items: [{ termId: term.id, expectedRevision: 1, aliases: [{ text: suffix, kind: "abbreviation" }] }] }));
  expect(await response.json()).toEqual({ results: [{ termId: term.id, ok: true, revision: 2 }] });

  const saved = await getTermByIdOrSlug(term.id);
  expect(saved?.nameKo).toBe(`${suffix}가개구수`);
  // 새 대표명과 같아진 별칭은 남기지 않는다.
  expect(saved?.surfaces.map((row) => `${row.kind}:${row.text}`).sort()).toEqual([
    `abbreviation:${suffix}`, `alias:가구경${suffix}`, `canonical:${suffix}가개구수`,
  ]);
  expect(await find(term.id)).toBeUndefined();
});

test("한 용어가 충돌해도 나머지는 저장하고 항목별로 알린다", async () => {
  const stale = await seed(`나충돌${suffix}(설명)`);
  const fresh = await seed(`나정상${suffix}(설명)`);
  await updateTerm(stale.id, { definitionMd: "다른 사람이 먼저 고친 정의" }, userId, 1);
  const response = await PATCH(request("PATCH", { items: [stale, fresh].map((term) => ({ termId: term.id, expectedRevision: 1, aliases: [] })) }));
  expect(response.status).toBe(200);
  const { results } = await response.json();
  expect(results[0]).toMatchObject({ termId: stale.id, ok: false, error: { code: "revision_conflict" } });
  expect(results[1]).toMatchObject({ termId: fresh.id, ok: true });
  expect((await getTermByIdOrSlug(stale.id))?.nameKo).toBe(`나충돌${suffix}(설명)`);
  // 별칭을 고르지 않으면 괄호 안 설명은 표기로 남기지 않는다.
  expect((await getTermByIdOrSlug(fresh.id))?.surfaces.map((row) => row.text)).toEqual([`나정상${suffix}`]);
});

test("새 이름이 다른 용어와 겹치면 미리 선택하지 않고 상대를 알려 준다", async () => {
  const other = await seed(`${suffix}다적외선`);
  const term = await seed(`${suffix}다적외선(NIR)`, [], "NIR");
  expect(await find(term.id)).toMatchObject({ ready: false, conflicts: [{ text: `${suffix}다적외선`, slug: other.slug }] });
});

test("괄호 유지는 리비전을 만들지 않고, 이름이 바뀔 때까지 유지된다", async () => {
  const term = await seed(`라회사${suffix}(일본)`);
  expect((await DELETE(request("DELETE", { termId: term.id, expectedRevision: 9 }))).status).toBe(409);
  expect((await DELETE(request("DELETE", { termId: term.id, expectedRevision: 1 }))).status).toBe(204);
  expect(await currentRevisionNumber(term.id)).toBe(1);
  expect(await find(term.id)).toBeUndefined();
  await updateTerm(term.id, { definitionMd: "이름과 무관한 수정" }, userId, 1);
  expect(await find(term.id)).toBeUndefined();
  await updateTerm(term.id, { nameKo: `라회사${suffix}(한국)` }, userId, 2);
  expect(await find(term.id)).toBeDefined();
});

test("같은 용어를 두 번 보내거나 표준 표기로 추가하려 하면 거절한다", async () => {
  const item = { termId: crypto.randomUUID(), expectedRevision: 1, aliases: [] };
  expect((await PATCH(request("PATCH", { items: [item, item] }))).status).toBe(400);
  expect((await PATCH(request("PATCH", { items: [{ ...item, aliases: [{ text: "NA", kind: "canonical" }] }] }))).status).toBe(400);
});
