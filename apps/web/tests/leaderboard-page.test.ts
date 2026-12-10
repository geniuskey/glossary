import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDb, termRevisions, terms, users } from "@glossary/db";
import { createSession, SESSION_COOKIE } from "../src/lib/auth/session.js";

let currentCookieValue: string | undefined;

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => name === SESSION_COOKIE && currentCookieValue ? { name, value: currentCookieValue } : undefined,
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("not-found"); },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/leaderboard",
  useSearchParams: () => new URLSearchParams(),
}));

const { default: LeaderboardPage } = await import("../src/app/leaderboard/page.js");
const { default: UserProfilePage } = await import("../src/app/u/[id]/page.js");

const db = createDb(process.env.DATABASE_URL_TEST!);
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const userIds: string[] = [];
const termIds: string[] = [];
let viewer = { id: "", email: "" };
let player = { id: "", email: "" };

// 페이지는 비동기 AppShell 엘리먼트를 돌려준다. renderToStaticMarkup은 비동기 컴포넌트를
// 그리지 못하므로 셸만 직접 불러 펼친 뒤 그린다(안쪽은 동기·클라이언트 컴포넌트뿐이다).
async function render(page: Promise<ReactElement>): Promise<string> {
  const element = await page as ReactElement<Record<string, unknown>>;
  const shell = element.type as (props: Record<string, unknown>) => Promise<ReactElement>;
  return renderToStaticMarkup(await shell(element.props));
}

async function loginAs(userId: string) {
  currentCookieValue = (await createSession(userId)).token;
}

beforeAll(async () => {
  const created = await db.insert(users).values([
    { email: `lb-viewer-${suffix}@example.com`, name: "리더보드 관람자", role: "viewer" },
    { email: `lb-player-${suffix}@example.com`, name: "리더보드 선수", role: "editor" },
  ]).returning({ id: users.id, email: users.email });
  viewer = created[0]!;
  player = created[1]!;
  userIds.push(viewer.id, player.id);
  const [term] = await db.insert(terms).values({ slug: `lb-term-${suffix}`, nameEn: `Leaderboard Term ${suffix}` }).returning({ id: terms.id });
  termIds.push(term!.id);
  await db.insert(termRevisions).values({ termId: term!.id, revisionNumber: 1, snapshot: {}, authorId: player.id });
});

afterAll(async () => {
  currentCookieValue = undefined;
  if (termIds.length) await db.delete(terms).where(inArray(terms.id, termIds));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

test("리더보드는 로그인한 사람에게만 열린다", async () => {
  currentCookieValue = undefined;
  await expect(LeaderboardPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login");
  await expect(UserProfilePage({ params: Promise.resolve({ id: player.id }), searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login");
});

test("뷰어도 순위를 보고, 이름은 프로필로 이어지며 이메일은 드러나지 않는다", async () => {
  await loginAs(viewer.id);
  const html = await render(LeaderboardPage({ searchParams: Promise.resolve({ view: "month" }) }));
  expect(html).toContain('aria-label="순위 기간"');
  expect(html).toContain(`href="/u/${player.id}"`);
  expect(html).toContain("리더보드 선수");
  expect(html).toContain("아이언 3"); // 이번 달 30 XP
  expect(html).toContain("경험치·레벨·티어 규칙");
  expect(html).toContain("내 기록");
  expect(html).not.toContain(player.email);

  const all = await render(LeaderboardPage({ searchParams: Promise.resolve({ view: "all" }) }));
  expect(all).toContain("누적 순위");
  expect(all).not.toContain('aria-label="시즌 이동"');
});

test("프로필은 레벨·시즌 티어·달력·활동 내역을 보여 주고 이메일은 본인에게만 보인다", async () => {
  await loginAs(viewer.id);
  const html = await render(UserProfilePage({ params: Promise.resolve({ id: player.id }), searchParams: Promise.resolve({}) }));
  expect(html).toContain("리더보드 선수");
  expect(html).toContain("Lv.");
  expect(html).toContain('aria-label="최근 1년 일별 경험치"');
  expect(html).toContain(`href="/g/lb-term-${suffix}"`);
  expect(html).toContain("이번 달");
  expect(html).not.toContain(player.email);

  await loginAs(player.id);
  const own = await render(UserProfilePage({ params: Promise.resolve({ id: player.id }), searchParams: Promise.resolve({}) }));
  expect(own).toContain(player.email);
  expect(own).toContain(`href="/u/${player.id}"`); // 계정 메뉴의 "내 레벨"

  await expect(UserProfilePage({ params: Promise.resolve({ id: "not-a-uuid" }), searchParams: Promise.resolve({}) })).rejects.toThrow("not-found");
});
