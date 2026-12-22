import { afterAll, expect, test, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, domains, meetingDocuments, terms, users, wikiPageRevisions, wikiPages } from "@glossary/db";
import { hashPassword } from "../src/lib/auth/password.js";
import { createSession, SESSION_COOKIE } from "../src/lib/auth/session.js";
import { DOMAIN_COLOR_PALETTE } from "../src/lib/terms/domain-colors.js";

let currentCookieValue: string | undefined;

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => name === SESSION_COOKIE && currentCookieValue
      ? { name, value: currentCookieValue }
      : undefined,
  }),
}));

const { POST } = await import("../src/app/api/v1/admin/domains/route.js");
const { PATCH, DELETE } = await import("../src/app/api/v1/admin/domains/[key]/route.js");
const db = createDb(process.env.DATABASE_URL_TEST!);
const userIds: string[] = [];
let domainKey = "";
let domainLabel = "";
let termId = "";
const extraDomainKeys: string[] = [];

afterAll(async () => {
  if (termId) await db.delete(terms).where(eq(terms.id, termId));
  if (domainKey) await db.delete(domains).where(eq(domains.key, domainKey));
  for (const key of extraDomainKeys) await db.delete(domains).where(eq(domains.key, key));
  for (const id of userIds) await db.delete(users).where(eq(users.id, id));
});

async function loginAs(role: "admin" | "editor") {
  const [user] = await db.insert(users).values({
    email: `domain-route-${role}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    name: `${role} domain tester`,
    passwordHash: await hashPassword("irrelevant-password"),
    role,
  }).returning();
  userIds.push(user!.id);
  currentCookieValue = (await createSession(user!.id)).token;
}

function jsonRequest(method: "POST" | "PATCH" | "DELETE", body?: unknown) {
  return new Request("https://glossary.example.com/api/v1/admin/domains", {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("일반 사용자는 분류 체계에 도메인을 추가하고 미사용 도메인을 삭제한다", async () => {
  await loginAs("editor");
  expect((await POST(jsonRequest("POST", {}))).status).toBe(400);
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  domainLabel = `Domain ${suffix}`;
  const created = await POST(jsonRequest("POST", { label: domainLabel }));
  expect(created.status).toBe(201);
  const createdBody = await created.json();
  domainKey = createdBody.domain.key;
  expect(createdBody.domain.color).toMatch(/^p\d{2}$/);
  expect(createdBody.domain.labelEn).toBeNull();

  const unused = await POST(jsonRequest("POST", { label: `Unused ${suffix}`, labelEn: `Optional English ${suffix}` }));
  const unusedBody = await unused.json();
  expect(unusedBody.domain.labelEn).toBe(`Optional English ${suffix}`);
  const unusedKey = unusedBody.domain.key as string;
  expect((await DELETE(jsonRequest("DELETE"), { params: Promise.resolve({ key: unusedKey }) })).status).toBe(204);
});

test("사용 중 도메인은 일반 사용자가 삭제할 수 없고 관리자 변경은 연결된 용어에 반영된다", async () => {
  const [term] = await db.insert(terms).values({
    slug: `domain-route-term-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    nameEn: "Domain route fixture",
    domain: [domainLabel, "Other"],
  }).returning({ id: terms.id });
  termId = term!.id;

  const denied = await DELETE(jsonRequest("DELETE"), { params: Promise.resolve({ key: domainKey }) });
  expect(denied.status).toBe(403);

  await loginAs("admin");
  const renamedLabel = `${domainLabel} renamed`;
  const englishLabel = `Domain alias ${domainKey}`;
  expect((await PATCH(jsonRequest("PATCH", { label: renamedLabel, labelEn: englishLabel }), { params: Promise.resolve({ key: domainKey }) })).status).toBe(200);
  let [updated] = await db.select({ domain: terms.domain }).from(terms).where(eq(terms.id, termId));
  expect(updated?.domain).toEqual([renamedLabel, "Other"]);
  const [renamedDomain] = await db.select({ labelEn: domains.labelEn }).from(domains).where(eq(domains.key, domainKey));
  expect(renamedDomain?.labelEn).toBe(englishLabel);

  const allColors = await db.select({ color: domains.color }).from(domains);
  const changedColor = DOMAIN_COLOR_PALETTE.find((color) => !allColors.some((row) => row.color === color.key))!.key;
  expect((await PATCH(jsonRequest("PATCH", { color: changedColor }), { params: Promise.resolve({ key: domainKey }) })).status).toBe(200);
  const [recolored] = await db.select({ color: domains.color }).from(domains).where(eq(domains.key, domainKey));
  expect(recolored?.color).toBe(changedColor);

  const extra = await POST(jsonRequest("POST", { label: `${domainLabel} color peer` }));
  expect(extra.status).toBe(201);
  const extraBody = await extra.json();
  extraDomainKeys.push(extraBody.domain.key);
  expect(extraBody.domain.color).not.toBe(changedColor);
  expect((await PATCH(jsonRequest("PATCH", { color: changedColor }), { params: Promise.resolve({ key: extraBody.domain.key }) })).status).toBe(409);
  expect((await PATCH(jsonRequest("PATCH", { color: "not-a-palette-color" }), { params: Promise.resolve({ key: extraBody.domain.key }) })).status).toBe(400);

  expect((await DELETE(jsonRequest("DELETE"), { params: Promise.resolve({ key: domainKey }) })).status).toBe(204);
  domainKey = "";
  [updated] = await db.select({ domain: terms.domain }).from(terms).where(eq(terms.id, termId));
  expect(updated?.domain).toEqual(["Other"]);
});

// 편집 폼은 도메인 목록을 쉼표로 이어 들고 있다가 저장할 때 다시 쪼갠다.
// 쉼표 든 이름을 받으면 그 도메인을 고른 용어는 저장 요청에서 두 조각이 된다.
test("도메인 이름에 쉼표를 넣으면 추가도 이름 변경도 400이다", async () => {
  await loginAs("admin");
  const created = await POST(jsonRequest("POST", { label: "메모리, 파운드리" }));
  expect(created.status).toBe(400);
  expect((await created.json()).error.message).toContain("쉼표");
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const ok = await POST(jsonRequest("POST", { label: `Comma ${suffix}` }));
  const key = (await ok.json()).domain.key as string;
  extraDomainKeys.push(key);
  const renamed = await PATCH(jsonRequest("PATCH", { label: "A, B" }), { params: Promise.resolve({ key }) });
  expect(renamed.status).toBe(400);
});

test("NFD나 끝 공백이 섞인 이름은 NFC로 정리해 저장하고, 모양만 다른 중복은 거절한다", async () => {
  await loginAs("editor");
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const label = `일반 ${suffix}`;
  const created = await POST(jsonRequest("POST", { label: `${label.normalize("NFD")}\u00a0` }));
  expect(created.status).toBe(201);
  const body = await created.json();
  extraDomainKeys.push(body.domain.key);
  expect(body.domain.label).toBe(label);
  expect((await POST(jsonRequest("POST", { label: label.normalize("NFD") }))).status).toBe(409);
});

test("도메인 이름을 바꾸거나 지우면 위키와 회의록도 함께 옮긴다", async () => {
  await loginAs("admin");
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const from = `이동 전 ${suffix}`, to = `이동 후 ${suffix}`;
  const key = (await (await POST(jsonRequest("POST", { label: from }))).json()).domain.key as string;
  extraDomainKeys.push(key);
  const content = { title: from, content: from, contentHash: suffix, domain: [from, "QA"] };
  const [page] = await db.insert(wikiPages).values({ ...content, slug: `domain-move-${suffix}` }).returning();
  const [meeting] = await db.insert(meetingDocuments).values(content).returning();
  const params = { params: Promise.resolve({ key }) };
  try {
    expect((await PATCH(jsonRequest("PATCH", { label: to }), params)).status).toBe(200);
    const [renamed] = await db.select().from(wikiPages).where(eq(wikiPages.id, page!.id));
    expect(renamed).toMatchObject({ domain: [to, "QA"], revision: 2 });
    expect(await db.select().from(wikiPageRevisions).where(eq(wikiPageRevisions.wikiPageId, page!.id))).toHaveLength(1);
    expect((await db.select().from(meetingDocuments).where(eq(meetingDocuments.id, meeting!.id)))[0]).toMatchObject({ domain: [to, "QA"], revision: 2 });

    // 용어가 하나도 쓰지 않아도 문서가 쓰면 사용 중이다.
    await loginAs("editor");
    expect((await DELETE(jsonRequest("DELETE"), params)).ok).toBe(false);
    await loginAs("admin");
    expect((await DELETE(jsonRequest("DELETE"), params)).ok).toBe(true);
    expect((await db.select().from(wikiPages).where(eq(wikiPages.id, page!.id)))[0]!.domain).toEqual(["QA"]);
  } finally {
    await db.delete(wikiPages).where(eq(wikiPages.id, page!.id));
    await db.delete(meetingDocuments).where(eq(meetingDocuments.id, meeting!.id));
  }
});
