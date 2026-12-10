import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { aiConfig, createDb, unregisteredCandidates, users } from "@glossary/db";
import { normalizeSurface, validateDocument } from "@glossary/engine";
import { hashPassword } from "../src/lib/auth/password.js";
import { createSession, SESSION_COOKIE } from "../src/lib/auth/session.js";
import { buildRefineMessages, groupCandidates, parseRefineVerdicts } from "../src/lib/validation/refine-values.js";
import { clearRefinementCache } from "../src/lib/validation/refine.js";
import { ruleRejection } from "../src/lib/validation/candidate-review.js";

let currentCookieValue: string | undefined;

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => name === SESSION_COOKIE && currentCookieValue
      ? { name, value: currentCookieValue }
      : undefined,
  }),
}));

const refineRoute = await import("../src/app/api/v1/validate/refine/route.js");
const validateRoute = await import("../src/app/api/v1/validate/route.js");
const reviewRoute = await import("../src/app/api/v1/candidates/review/route.js");
const db = createDb(process.env.DATABASE_URL_TEST!);
const suffix = Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6).toUpperCase().padEnd(6, "Q");
// 다른 테스트·기존 행과 겹치지 않는 표기. 대문자 약어와 한국어 문장 속 일반 영단어 하나씩.
const technical = `QZ${suffix}`;
const general = `Zorblat${suffix.toLowerCase()}`;
let originalConfig: typeof aiConfig.$inferSelect | undefined;
let userId = "";
const insertedNorms: string[] = [];

beforeAll(async () => {
  [originalConfig] = await db.select().from(aiConfig).where(eq(aiConfig.id, "default")).limit(1);
  const [user] = await db.insert(users).values({
    email: `candidate-refine-${Date.now()}@example.com`,
    name: "후보 정제 사용자",
    passwordHash: await hashPassword("irrelevant-password"),
    role: "editor",
  }).returning();
  userId = user!.id;
  currentCookieValue = (await createSession(userId)).token;
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearRefinementCache();
});

afterAll(async () => {
  const norms = [technical, general, ...insertedNorms].map((text) => normalizeSurface(text).loose);
  await db.delete(unregisteredCandidates).where(inArray(unregisteredCandidates.normLoose, norms));
  if (userId) await db.delete(users).where(eq(users.id, userId));
  await db.delete(aiConfig).where(eq(aiConfig.id, "default"));
  if (originalConfig) await db.insert(aiConfig).values(originalConfig);
});

async function setAi(enabled: boolean) {
  const values = { enabled, autoReviewEnabled: false, provider: "openai_compatible" as const, baseUrl: "http://127.0.0.1:9999/v1", model: "refine-model", apiKeyEncrypted: "", customHeadersEncrypted: "" };
  await db.insert(aiConfig).values({ id: "default", ...values }).onConflictDoUpdate({ target: aiConfig.id, set: values });
}

/** 요청에 실린 후보 중 `general` 표기만 일반어로 판정하는 가짜 모델. */
function stubModel() {
  const calls: string[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
    const user = body.messages.find((message) => message.role === "user")!.content;
    const items = JSON.parse(user.slice(user.indexOf("CANDIDATES=") + "CANDIDATES=".length)) as Array<{ id: string; text: string }>;
    calls.push(items.map((item) => item.text));
    const verdicts = items.map((item) => ({ id: item.id, keep: item.text !== general, reason: item.text === general ? "일반 IT 제품명" : "공정 약어" }));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ items: verdicts }) } }] });
  }));
  return calls;
}

function post(route: { POST: (request: Request) => Promise<Response> }, url: string, body: unknown) {
  return route.POST(new Request(`https://glossary.example.com${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

const content = () => `이번 분기 ${general} 전환과 ${technical} 조건 변경을 검토했다. ${technical} 재현 결과도 첨부한다.`;

test("후보를 표기 변형과 출현 횟수로 묶는다", () => {
  const text = "AWB 값과 awb 설정, 그리고 AWB 로그";
  const result = validateDocument(text, [], { format: "plain", includeHighlights: true });
  const groups = groupCandidates(text, result.findings, result.highlights);
  expect(groups).toEqual([expect.objectContaining({ text: "AWB", surfaces: ["AWB", "awb"], count: 3 })]);
  expect(groups[0]!.context).toContain("AWB 값과");
});

test("모델 응답에서 배치의 id만 받고 형식이 틀린 판정은 버린다", () => {
  const batch = groupCandidates("CMP와 slurry, DOC", validateDocument("CMP와 slurry, DOC", [], { format: "plain" }).findings);
  const verdicts = parseRefineVerdicts({ items: [
    { id: "C1", keep: true, reason: "공정" },
    { id: "C2", keep: "false", reason: "  일반  재료  " },
    { id: "C9", keep: false },
    { id: "C1", keep: false },
    { id: "C3", keep: "maybe" },
  ] }, batch);
  expect(verdicts).toEqual([
    { key: batch[0]!.key, keep: true, reason: "공정" },
    { key: batch[1]!.key, keep: false, reason: "일반 재료" },
  ]);
});

test("프롬프트는 반도체 전문 용어 기준과 용어집 도메인을 담는다", () => {
  const messages = buildRefineMessages([{ key: "cmp", text: "CMP", surfaces: ["CMP"], count: 1, context: "CMP 공정" }], ["공정", "소자"]);
  expect(messages[0]!.content).toContain("반도체");
  expect(messages[0]!.content).toContain("glossary");
  expect(messages[1]!.content).toContain("용어집 도메인: 공정, 소자");
  expect(messages[1]!.content).toContain('"id":"C1"');
});

test("AI가 꺼져 있으면 규칙 결과를 그대로 돌려준다", async () => {
  await setAi(false);
  const fetchSpy = stubModel();
  const response = await post(refineRoute, "/api/v1/validate/refine", { content: content() });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.mode).toBe("rules");
  expect(body.notice).toContain("AI 연결이 꺼져");
  expect(body.items.map((item: { text: string; keep: boolean }) => [item.text, item.keep])).toEqual([[general, true], [technical, true]]);
  expect(fetchSpy).toHaveLength(0);
});

test("AI가 일반어로 본 후보는 빼고 누적하며, 같은 표기는 다시 묻지 않는다", async () => {
  await setAi(true);
  const calls = stubModel();
  const response = await post(refineRoute, "/api/v1/validate/refine", { content: content(), options: { collectCandidates: true } });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.mode).toBe("ai");
  expect(body.stats).toEqual({ candidates: 2, kept: 1, dropped: 1 });
  expect(body.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ text: general, keep: false, reason: "일반 IT 제품명" }),
    expect.objectContaining({ text: technical, keep: true, count: 2 }),
  ]));
  const stored = await db.select({ text: unregisteredCandidates.text, count: unregisteredCandidates.occurrenceCount }).from(unregisteredCandidates)
    .where(inArray(unregisteredCandidates.normLoose, [technical, general].map((text) => normalizeSurface(text).loose)));
  expect(stored).toEqual([{ text: technical, count: 2 }]);

  const again = await (await post(refineRoute, "/api/v1/validate/refine", { content: content() })).json();
  expect(again.stats.dropped).toBe(1);
  expect(calls).toHaveLength(1);
});

test("AI 응답이 실패해도 점검은 실패하지 않고 규칙 결과로 돌아간다", async () => {
  await setAi(true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("bad gateway", { status: 502 })));
  const response = await post(refineRoute, "/api/v1/validate/refine", { content: content() });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.mode).toBe("rules");
  expect(body.notice).toContain("AI 응답을 받지 못한 후보 2개");
  expect(body.items.every((item: { keep: boolean }) => item.keep)).toBe(true);
});

test("후보 관리에서 무시한 표기는 점검 후보로 다시 나오지 않는다", async () => {
  await setAi(false);
  const dismissed = `QD${suffix}`;
  insertedNorms.push(dismissed);
  await db.insert(unregisteredCandidates).values({ normLoose: normalizeSurface(dismissed).loose, text: dismissed, status: "dismissed" });
  const response = await post(validateRoute, "/api/v1/validate", { content: `${dismissed}와 ${technical}를 확인한다.` });
  const body = await response.json();
  const found = body.findings.filter((finding: { rule: string }) => finding.rule === "unregistered").map((finding: { matchedText: string }) => finding.matchedText);
  expect(found).toContain(technical);
  expect(found).not.toContain(dismissed);
});

test("일반어 정리는 규칙과 AI가 고른 열린 후보를 제안만 하고 상태를 바꾸지 않는다", async () => {
  await setAi(true);
  stubModel();
  const ruleGeneral = "glossary";
  const rows = [
    { text: ruleGeneral, context: `이 ${ruleGeneral} 페이지` },
    { text: general, context: `이번 분기 ${general} 전환` },
    { text: `QK${suffix}`, context: `QK${suffix} 조건 변경` },
  ];
  // 다른 테스트가 같은 일반어를 열린 후보로 남겼을 수 있어 정규화 키로 덮어쓴다.
  for (const row of rows) {
    insertedNorms.push(row.text);
    await db.insert(unregisteredCandidates).values({ normLoose: normalizeSurface(row.text).loose, text: row.text, sampleContext: row.context, occurrenceCount: 50 })
      .onConflictDoUpdate({ target: unregisteredCandidates.normLoose, set: { status: "open", sampleContext: row.context, occurrenceCount: 50 } });
  }
  const response = await post(reviewRoute, "/api/v1/candidates/review", {});
  expect(response.status).toBe(200);
  const body = await response.json();
  const proposed = new Map(body.proposals.map((proposal: { text: string; by: string }) => [proposal.text, proposal.by]));
  expect(proposed.get(ruleGeneral)).toBe("rules");
  expect(proposed.get(general)).toBe("ai");
  expect(proposed.has(`QK${suffix}`)).toBe(false);
  const statuses = await db.select({ status: unregisteredCandidates.status }).from(unregisteredCandidates)
    .where(inArray(unregisteredCandidates.normLoose, rows.map((row) => normalizeSurface(row.text).loose)));
  expect(statuses.every((row) => row.status === "open")).toBe(true);
});

test("규칙 재검사는 영어 기사 제목·사람 이름을 일반 구절로 본다", () => {
  expect(ruleRejection("Jeffrey Mathews", "Polaris Sensor announced that Jeffrey Mathews will lead sales.")).toBe("영문 문장 속 제목·이름");
  expect(ruleRejection("문서", null)).toBe("일반 한국어 낱말");
  expect(ruleRejection("CEO", "회사 CEO 발표")).toBe("일반 영문 낱말·약어");
  expect(ruleRejection("CMP", "CMP 공정 조건")).toBeNull();
});

// 점검 화면은 1차(규칙) 결과를 먼저 그리고 2차(AI)를 덧씌운다. 1차에서 후보를 누적하면
// AI가 거를 일반어까지 후보 관리에 쌓이므로, 누적은 2차 요청만 해야 한다.
test("점검 화면은 붙여넣기에 바로 점검하고 후보 누적은 AI 정제 요청에만 맡긴다", () => {
  const source = readFileSync(path.join(import.meta.dirname, "..", "src", "components", "candidate-check-panel.tsx"), "utf8");
  expect(source).toContain('inputType === "insertFromPaste"');
  const validateCall = /fetch\("\/api\/v1\/validate", \{[\s\S]*?\}\);/.exec(source)?.[0] ?? "";
  const refineCall = /fetch\("\/api\/v1\/validate\/refine", \{[\s\S]*?\}\);/.exec(source)?.[0] ?? "";
  expect(validateCall).toContain("collectCandidates: false");
  expect(refineCall).toContain("collectCandidates: true");
});
