import { expect, test } from "vitest";
import { buildDailyStatistics, userActivityScore } from "../src/lib/admin/statistics-series.js";
import { seoulDay, shouldRecordVisit, VISIT_REFRESH_MS, type VisitMark } from "../src/lib/activity/visit-throttle.js";

test("같은 날 간격 안의 접속은 다시 기록하지 않고, 간격이 지나거나 날짜가 바뀌면 기록한다", () => {
  const marks = new Map<string, VisitMark>();
  const t0 = Date.UTC(2026, 11, 8, 3);
  expect(shouldRecordVisit(marks, "u1", "2026-12-08", t0)).toBe(true);
  expect(shouldRecordVisit(marks, "u1", "2026-12-08", t0 + 1_000)).toBe(false);
  expect(shouldRecordVisit(marks, "u2", "2026-12-08", t0 + 1_000)).toBe(true);
  expect(shouldRecordVisit(marks, "u1", "2026-12-08", t0 + VISIT_REFRESH_MS)).toBe(true);
  expect(shouldRecordVisit(marks, "u1", "2026-12-09", t0 + VISIT_REFRESH_MS + 1)).toBe(true);
});

test("접속일은 서울 기준 날짜로 자른다", () => {
  // UTC 15:30은 서울 다음 날 00:30이다. UTC 날짜를 쓰면 자정 직후 접속이 전날로 묶인다.
  expect(seoulDay(new Date("2026-12-07T15:30:00Z"))).toBe("2026-12-08");
});

test("접속자 집계를 넘기면 빈 날짜를 0으로 채우고, 넘기지 않으면 키 자체가 없다", () => {
  const base = { today: "2026-12-08", days: 2, totalTerms: 0, terms: [], revisions: [] };
  expect(buildDailyStatistics({ ...base, visitors: [{ day: "2026-12-08", count: 3 }] }).map((point) => point.visitors))
    .toEqual([0, 3]);
  expect(buildDailyStatistics(base).every((point) => !("visitors" in point))).toBe(true);
});

test("기여 합계는 접속일을 빼고 등록·편집·댓글·위키 편집만 더한다", () => {
  expect(userActivityScore({ termsCreated: 1, termEdits: 2, comments: 3, wikiEdits: 4 })).toBe(10);
});

test("접속 기록이 일별 접속자와 관리자용 사용자별 활동에 집계되고, 공개·일반 집계에는 실리지 않는다", async () => {
  const { eq } = await import("drizzle-orm");
  const { createDb, users } = await import("@glossary/db");
  const { recordVisit } = await import("../src/lib/activity/record-visit.js");
  const { getPlatformStatistics } = await import("../src/lib/admin/statistics.js");
  const db = createDb(process.env.DATABASE_URL!);
  const [user] = await db.insert(users).values({
    email: `activity-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    name: "활동 테스트",
  }).returning({ id: users.id });
  try {
    await recordVisit(user!.id);
    await recordVisit(user!.id);

    const admin = await getPlatformStatistics({ days: 30, audience: "member", includeUserActivity: true });
    expect(admin.daily.at(-1)!.visitors).toBeGreaterThanOrEqual(1);
    expect(admin.totals.visitorsToday).toBeGreaterThanOrEqual(1);
    const row = admin.userActivity!.find((item) => item.userId === user!.id);
    expect(row).toMatchObject({ visitDays: 1, termsCreated: 0, termEdits: 0, comments: 0, wikiEdits: 0 });
    expect(row!.lastSeenAt).not.toBeNull();

    const member = await getPlatformStatistics({ days: 30, audience: "member" });
    expect(member.userActivity).toBeUndefined();

    const anonymous = await getPlatformStatistics({ days: 30, audience: "public", includeUserActivity: true });
    expect(anonymous.userActivity).toBeUndefined();
    expect(anonymous.totals.visitorsToday).toBeUndefined();
    expect(anonymous.daily.every((point) => !("visitors" in point))).toBe(true);
  } finally {
    await db.delete(users).where(eq(users.id, user!.id));
  }
});
