import { afterAll, beforeAll, expect, test } from "vitest";
import { inArray } from "drizzle-orm";
import { apiKeys, createDb, termComments, termRevisions, terms, users } from "@glossary/db";
import { parseSeason } from "../src/lib/gamification/periods.js";
import { getDailyXp, getGameProfile, getLeaderboard, listXpActivity } from "../src/lib/gamification/xp.js";

// 다른 테스트 파일이 지금 시각으로 남긴 활동과 섞이지 않도록 2001년 시즌에만 기록한다.
const db = createDb(process.env.DATABASE_URL_TEST!);
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const termIds: string[] = [];
let alice = "";
let bob = "";
const keyIds: string[] = [];

async function makeTerm(index: number): Promise<string> {
  const [term] = await db.insert(terms).values({ slug: `xp-test-${suffix}-${index}`, nameEn: `XP Test ${index}` }).returning({ id: terms.id });
  termIds.push(term!.id);
  return term!.id;
}

function revision(termId: string, revisionNumber: number, authorId: string | null, at: string, authorKeyId: string | null = null) {
  return { termId, revisionNumber, snapshot: {}, authorId, authorKeyId, createdAt: new Date(at) };
}

async function makeKey(createdBy: string | null): Promise<string> {
  const [key] = await db.insert(apiKeys).values({ name: "xp-test", prefix: `xp${keyIds.length}${suffix}`, keyHash: "x", createdBy }).returning({ id: apiKeys.id });
  keyIds.push(key!.id);
  return key!.id;
}

beforeAll(async () => {
  const created = await db.insert(users).values([
    { email: `xp-alice-${suffix}@example.com`, name: "XP 앨리스" },
    { email: `xp-bob-${suffix}@example.com`, name: "XP 밥" },
  ]).returning({ id: users.id });
  alice = created[0]!.id;
  bob = created[1]!.id;

  // 앨리스: 3월 5일(서울) 하루에 용어 25개 — 일일 한도 20개까지만 30 XP씩 = 600.
  const aliceTerms: string[] = [];
  for (let index = 0; index < 25; index += 1) aliceTerms.push(await makeTerm(index));
  await db.insert(termRevisions).values(aliceTerms.map((termId, index) =>
    revision(termId, 1, alice, `2001-03-05T09:${String(index).padStart(2, "0")}:00+09:00`)));
  await db.insert(termRevisions).values([
    // 같은 용어를 같은 날 세 번 고쳐도 편집 한 번(10 XP)이다.
    revision(aliceTerms[0]!, 2, alice, "2001-03-05T11:00:00+09:00"),
    revision(aliceTerms[0]!, 3, alice, "2001-03-05T11:05:00+09:00"),
    revision(aliceTerms[0]!, 4, alice, "2001-03-05T11:10:00+09:00"),
    revision(aliceTerms[1]!, 2, alice, "2001-03-06T10:00:00+09:00"),
    // UTC로는 3월 31일이지만 서울로는 4월 1일 00:30이다 — 4월 시즌이어야 한다.
    revision(aliceTerms[2]!, 2, alice, "2001-03-31T15:30:00Z"),
    // 키를 만든 사람이 없는(계정이 지워진) API 키 리비전은 누구의 경험치도 아니다.
    revision(aliceTerms[3]!, 2, null, "2001-03-05T12:00:00+09:00", await makeKey(null)),
  ]);
  await db.insert(termComments).values([
    { termId: aliceTerms[0]!, authorId: alice, body: "의견", createdAt: new Date("2001-03-05T13:00:00+09:00") },
    { termId: aliceTerms[0]!, authorId: alice, body: "", createdAt: new Date("2001-03-05T13:01:00+09:00"), deletedAt: new Date("2001-03-05T13:02:00+09:00") },
  ]);

  // 밥: 3월에 용어 2개 + 밥이 만든 API 키로 등록한 용어 1개 = 90 XP.
  const bobTerms = [await makeTerm(100), await makeTerm(101)];
  await db.insert(termRevisions).values(bobTerms.map((termId, index) => revision(termId, 1, bob, `2001-03-20T10:0${index}:00+09:00`)));
  await db.insert(termRevisions).values(revision(await makeTerm(102), 1, null, "2001-03-21T10:00:00+09:00", await makeKey(bob)));
});

afterAll(async () => {
  if (termIds.length) await db.delete(terms).where(inArray(terms.id, termIds));
  if (keyIds.length) await db.delete(apiKeys).where(inArray(apiKeys.id, keyIds));
  await db.delete(users).where(inArray(users.id, [alice, bob].filter(Boolean)));
});

test("월간 순위는 일일 한도·같은 날 편집 합치기·삭제 댓글·API 키 변경을 반영해 매긴다", async () => {
  const march = parseSeason("month", "2001-03", "2026-12-10");
  const board = await getLeaderboard("month", march, alice);
  expect(board.entries.map((entry) => [entry.user.name, entry.rank, entry.xp])).toEqual([["XP 앨리스", 1, 625], ["XP 밥", 2, 90]]);

  const [first, second] = board.entries;
  expect(first!.standing).toMatchObject({ tier: "gold", division: 3, label: "골드 3" });
  expect(second!.standing).toMatchObject({ tier: "iron", label: "아이언 1" });
  expect(first!.previousRank).toBeNull();
  expect(first!.kinds.term_create).toEqual({ count: 25, xp: 600 });
  expect(first!.kinds.term_edit).toEqual({ count: 2, xp: 20 });
  expect(first!.kinds.comment).toEqual({ count: 1, xp: 5 });
  expect(second!.kinds.term_create).toEqual({ count: 3, xp: 90 });
  // 레벨은 시즌이 아니라 누적(4월 편집 포함 635 XP)으로 정한다.
  expect(first!.level).toMatchObject({ level: 4, totalXp: 635 });
  expect(board.viewerLevel.totalXp).toBe(635);
});

test("서울 자정을 넘긴 활동은 다음 달 시즌에 들어가고 직전 시즌 순위와 비교한다", async () => {
  const april = await getLeaderboard("month", parseSeason("month", "2001-04", "2026-12-10"));
  expect(april.entries.map((entry) => [entry.user.name, entry.xp, entry.previousRank])).toEqual([["XP 앨리스", 10, 1]]);

  const quarter = await getLeaderboard("quarter", parseSeason("quarter", "2001-Q1", "2026-12-10"));
  expect(quarter.entries.find((entry) => entry.user.id === alice)?.standing?.label).toBe("브론즈 2");
});

test("활동 내역은 최신순이고 한도를 넘긴 활동도 0 XP로 남긴다", async () => {
  const { items, hasMore } = await listXpActivity(alice, 100);
  expect(hasMore).toBe(false);
  expect(items).toHaveLength(29);
  expect(items[0]).toMatchObject({ kind: "term_edit", xp: 10, capped: false, term: { name: "XP Test 2" } });
  expect(items.filter((item) => item.capped)).toHaveLength(5);
  const comment = items.find((item) => item.kind === "comment");
  expect(comment?.commentId).toMatch(/^[0-9a-f-]{36}$/);
  expect(comment?.term?.slug).toBe(`xp-test-${suffix}-0`);

  const page = await listXpActivity(alice, 10);
  expect(page.items).toHaveLength(10);
  expect(page.hasMore).toBe(true);
});

test("프로필은 레벨·활동별 누적·일별 경험치를 돌려준다", async () => {
  const profile = await getGameProfile(alice, "2026-12-10");
  expect(profile).not.toBeNull();
  expect(profile!.level).toMatchObject({ level: 4, intoLevel: 35 });
  expect(profile!.kinds.term_edit).toEqual({ count: 3, xp: 30 });
  expect(profile!.overallRank).not.toBeNull();
  // 지금 시즌에는 활동이 없다.
  expect(profile!.seasons.map((season) => season.standing.tier)).toEqual(["unranked", "unranked", "unranked"]);

  expect(await getDailyXp(alice, "2001-03-10")).toEqual([{ day: "2001-03-05", xp: 615 }, { day: "2001-03-06", xp: 10 }]);
  expect(await getGameProfile("00000000-0000-4000-8000-000000000000", "2026-12-10")).toBeNull();
});
