import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { aliasSuggestions, terms, users } from "@glossary/db";
import { getDb } from "../src/lib/db";
import { createTerm } from "../src/lib/terms/create";
import { getTermByIdOrSlug } from "../src/lib/terms/query";
import type { SurfaceInput } from "../src/lib/terms/schema";
import { currentRevisionNumber, updateTerm } from "../src/lib/terms/update";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), complete: vi.fn(), enabled: true }));
vi.mock("@/lib/auth/require", () => ({ requireAuth: mocks.auth, isResponse: (value: unknown) => value instanceof Response }));
vi.mock("@/lib/ai/config", async (original) => ({
  ...await original<typeof import("../src/lib/ai/config")>(),
  loadAiConfig: async () => ({ enabled: mocks.enabled }),
  runtimeAiConfig: () => ({}),
}));
vi.mock("@/lib/ai/provider", async (original) => ({ ...await original<typeof import("../src/lib/ai/provider")>(), completeAi: mocks.complete }));
import { AiProviderError } from "../src/lib/ai/provider";
import { getAliasOverview } from "../src/lib/ai/alias-suggestions";
import { DELETE, PATCH, POST } from "../src/app/api/v1/contributions/alias-suggestions/route";

type PromptTerm = { id: number; nameKo: string | null };
const ids: string[] = [];
const suffix = Date.now().toString().slice(-7);
let userId: string;
/** 이름 → 모델이 돌려줄 별칭. 테스트 DB의 다른 용어는 빈 제안을 받는다. */
const replies = new Map<string, Array<{ text: string; kind: string; confidence: number }>>();
const asked: string[] = [];

beforeAll(async () => {
  const [user] = await getDb().insert(users).values({ email: `alias-${suffix}@example.com`, name: "별칭 제안 테스트" }).returning();
  userId = user!.id;
});
beforeEach(() => {
  mocks.enabled = true;
  asked.length = 0;
  mocks.auth.mockReset().mockResolvedValue({ kind: "user", user: { id: userId, role: "editor" } });
  mocks.complete.mockReset().mockImplementation(async (_config: unknown, messages: Array<{ content: string }>) => {
    const batch = JSON.parse(messages[1]!.content.replace("TERMS=", "")) as PromptTerm[];
    asked.push(...batch.map((term) => term.nameKo ?? ""));
    return JSON.stringify({ results: batch.map((term) => ({ id: term.id, aliases: replies.get(term.nameKo ?? "") ?? [] })) });
  });
});
afterAll(async () => {
  if (ids.length) await getDb().delete(terms).where(inArray(terms.id, ids));
  await getDb().delete(users).where(eq(users.id, userId));
});

async function seed(nameKo: string, aliases: string[] = [], options: { definitionMd?: string; surfaces?: SurfaceInput[]; nameEn?: string } = {}) {
  replies.set(nameKo, aliases.map((text) => ({ text, kind: "alias", confidence: 0.9 })));
  const { term } = await createTerm({ nameKo, nameEn: options.nameEn, definitionMd: options.definitionMd ?? "시험용 정의", domain: [], category: [], surfaces: options.surfaces ?? [], qualityProfile: "auto" }, userId);
  ids.push(term.id);
  return term;
}
const request = (method: string, body?: unknown) => new Request("http://localhost/api/v1/contributions/alias-suggestions", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
async function askAll() {
  for (let round = 0; round < 500; round += 1) {
    const response = await POST(request("POST"));
    expect(response.status).toBe(200);
    if ((await response.json()).asked === 0) return;
  }
  throw new Error("모든 용어를 물어보지 못했습니다.");
}
async function pending(termId: string) {
  return (await getAliasOverview(100_000)).items.filter((item) => item.termId === termId);
}

test("별칭이 없고 근거가 있는 용어만 한 번씩 묻고, 제안은 용어에 바로 반영하지 않는다", async () => {
  const target = await seed(`가잡음${suffix}`, [`가노이즈${suffix}`]);
  const empty = await seed(`가진공${suffix}`);
  await seed(`가근거없음${suffix}`, ["x"], { definitionMd: "" });
  await seed(`가별칭있음${suffix}`, ["x"], { surfaces: [{ text: `가기존${suffix}`, kind: "alias", lang: "ko" }] });
  await seed(`소니 IMX${suffix} 이미지 센서`, ["x"], { nameEn: `IMX${suffix}` });
  await askAll();
  expect(asked.filter((name) => name.includes(suffix)).sort()).toEqual([empty.nameKo, target.nameKo].sort());
  expect(await pending(target.id)).toMatchObject([{ text: `가노이즈${suffix}`, revision: 1, conflicts: [], confident: true }]);
  expect(await currentRevisionNumber(target.id)).toBe(1);

  asked.length = 0;
  await askAll();
  expect(asked.filter((name) => name.includes(suffix))).toEqual([]);
});

test("고친 표기로 저장하고, 같은 용어의 남은 제안은 새 리비전으로 이어서 승인할 수 있다", async () => {
  const term = await seed(`나식각${suffix}`, [`나에칭${suffix}`, `나에치${suffix}`]);
  await askAll();
  const response = await PATCH(request("PATCH", { items: [{ termId: term.id, expectedRevision: 1, aliases: [{ proposal: `나에칭${suffix}`, text: `나에칭 공정${suffix}`, kind: "alias" }] }] }));
  expect(await response.json()).toEqual({ results: [{ termId: term.id, ok: true, revision: 2 }] });
  expect((await getTermByIdOrSlug(term.id))?.surfaces.map((row) => `${row.kind}:${row.text}`)).toContain(`alias:나에칭 공정${suffix}`);
  expect(await pending(term.id)).toMatchObject([{ text: `나에치${suffix}`, revision: 2 }]);
});

test("충돌한 용어의 제안은 남기고 나머지는 저장한다", async () => {
  const stale = await seed(`다충돌${suffix}`, [`다충돌별칭${suffix}`]);
  const fresh = await seed(`다정상${suffix}`, [`다정상별칭${suffix}`]);
  await askAll();
  await updateTerm(stale.id, { definitionMd: "먼저 고친 정의" }, userId, 1);
  const response = await PATCH(request("PATCH", { items: [[stale, "다충돌별칭"], [fresh, "다정상별칭"]].map(([term, text]) => ({
    termId: (term as { id: string }).id, expectedRevision: 1, aliases: [{ proposal: `${text}${suffix}`, text: `${text}${suffix}`, kind: "alias" }],
  })) }));
  const { results } = await response.json();
  expect(results).toMatchObject([{ ok: false, error: { code: "revision_conflict" } }, { ok: true, revision: 2 }]);
  expect(await pending(stale.id)).toHaveLength(1);
  expect(await pending(fresh.id)).toHaveLength(0);
});

test("다른 용어에 있는 표기는 상대를 알리고 확신이 높은 묶음에서 뺀다", async () => {
  const other = await seed(`라어닐링${suffix}`);
  const term = await seed(`라열처리${suffix}`, [`라어닐링${suffix}`]);
  await askAll();
  expect(await pending(term.id)).toMatchObject([{ conflicts: [other.slug], confident: false }]);
});

test("제외는 리비전을 만들지 않고, 이름이 바뀌어 다시 물어도 되살아나지 않는다", async () => {
  const term = await seed(`마소자${suffix}`, [`마소성${suffix}`]);
  await askAll();
  expect((await DELETE(request("DELETE", { items: [{ termId: term.id, texts: [`마소성${suffix}`] }] }))).status).toBe(204);
  expect(await currentRevisionNumber(term.id)).toBe(1);
  expect(await pending(term.id)).toHaveLength(0);

  const renamed = `마새소자${suffix}`;
  replies.set(renamed, [`마소성${suffix}`, `마디바이스${suffix}`].map((text) => ({ text, kind: "alias", confidence: 0.9 })));
  await updateTerm(term.id, { nameKo: renamed }, userId, 1);
  await askAll();
  expect(asked).toContain(renamed);
  expect((await pending(term.id)).map((item) => item.text)).toEqual([`마디바이스${suffix}`]);
});

test("답을 기다리는 사이 용어가 지워져도 나머지 제안은 저장한다", async () => {
  const gone = await seed(`바삭제${suffix}`, ["x"]);
  const kept = await seed(`바유지${suffix}`, [`바유지별칭${suffix}`]);
  const reply = mocks.complete.getMockImplementation()!;
  mocks.complete.mockImplementation(async (...args: unknown[]) => {
    await getDb().delete(terms).where(eq(terms.id, gone.id));
    return reply(...args);
  });
  await askAll();
  expect(await pending(kept.id)).toHaveLength(1);
});

test("AI 오류는 알려 주고 용어를 물어본 것으로 남기지 않는다", async () => {
  const term = await seed(`사오류${suffix}`, ["x"]);
  mocks.enabled = false;
  expect((await POST(request("POST"))).status).toBe(503);
  mocks.enabled = true;
  mocks.complete.mockRejectedValueOnce(new AiProviderError("연결 실패"));
  expect((await POST(request("POST"))).status).toBe(502);
  mocks.complete.mockResolvedValueOnce("JSON이 아닌 답");
  expect((await POST(request("POST"))).status).toBe(502);
  expect(await getDb().select().from(aliasSuggestions).where(eq(aliasSuggestions.termId, term.id))).toEqual([]);
});

test("동시에 누른 요청은 AI를 한 번만 부른다", async () => {
  await seed(`아동시${suffix}`);
  const [first, second] = await Promise.all([POST(request("POST")), POST(request("POST"))]);
  expect(await first.json()).toEqual(await second.json());
  expect(mocks.complete).toHaveBeenCalledTimes(1);
});

test("같은 용어를 두 항목으로 나누거나 다른 종류로 저장하려 하면 거절한다", async () => {
  const item = { termId: crypto.randomUUID(), expectedRevision: 1, aliases: [{ proposal: "가", text: "가", kind: "alias" }] };
  expect((await PATCH(request("PATCH", { items: [item, item] }))).status).toBe(400);
  expect((await PATCH(request("PATCH", { items: [{ ...item, aliases: [{ proposal: "가", text: "가", kind: "forbidden" }] }] }))).status).toBe(400);
  expect((await DELETE(request("DELETE", { items: [] }))).status).toBe(400);
});
