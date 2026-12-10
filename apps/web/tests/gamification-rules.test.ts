import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { activityStreaks, buildActivityCalendar, calendarStart } from "../src/lib/gamification/activity-calendar.js";
import { currentSeason, parseSeason, shiftSeason } from "../src/lib/gamification/periods.js";
import {
  levelProgress,
  rankByXp,
  TIER_LABELS,
  tierStanding,
  xpForLevel,
  XP_KINDS,
  XP_RULES,
  type SeasonKind,
  type TierKey,
} from "../src/lib/gamification/rules.js";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("레벨은 누적 50·L·(L−1) XP에서 오르고 경계값에서 정확히 올라간다", () => {
  expect([1, 2, 3, 5, 10].map(xpForLevel)).toEqual([0, 100, 300, 1000, 4500]);
  expect(levelProgress(0)).toMatchObject({ level: 1, intoLevel: 0, levelSpan: 100, toNext: 100, ratio: 0 });
  expect(levelProgress(99).level).toBe(1);
  expect(levelProgress(100)).toMatchObject({ level: 2, intoLevel: 0, toNext: 200 });
  expect(levelProgress(4499).level).toBe(9);
  expect(levelProgress(4500)).toMatchObject({ level: 10, intoLevel: 0 });
  for (let level = 1; level <= 200; level += 1) {
    expect(levelProgress(xpForLevel(level)).level, `Lv.${level} 경계`).toBe(level);
    expect(levelProgress(xpForLevel(level + 1) - 1).level, `Lv.${level} 끝`).toBe(level);
  }
});

test("월간 티어는 아이언 4부터 다이아몬드 1까지 4단계씩 오른다", () => {
  expect(tierStanding(0, "month", null)).toMatchObject({ tier: "unranked", division: null, next: { label: "아이언 4", xpNeeded: 1 } });
  expect(tierStanding(1, "month", 7).label).toBe("아이언 4");
  expect(tierStanding(99, "month", 7).label).toBe("아이언 1");
  expect(tierStanding(100, "month", 7).label).toBe("브론즈 4");
  expect(tierStanding(499, "month", 7).label).toBe("실버 1");
  expect(tierStanding(625, "month", 7).label).toBe("골드 3");
  expect(tierStanding(2999, "month", 7)).toMatchObject({ label: "다이아몬드 1", next: { label: "마스터", xpNeeded: 1 } });
});

test("마스터 기준을 넘긴 사람 중 1위는 챌린저, 2~3위는 그랜드마스터다", () => {
  expect(tierStanding(3000, "month", 1).tier).toBe("challenger");
  expect(tierStanding(3000, "month", 2).tier).toBe("grandmaster");
  expect(tierStanding(3000, "month", 3).tier).toBe("grandmaster");
  expect(tierStanding(3000, "month", 4).tier).toBe("master");
  expect(tierStanding(3000, "month", null).tier).toBe("master");
  // 기준 미달이면 1위여도 챌린저가 아니다 — 조용한 달에 댓글 하나로 챌린저가 되지 않게.
  expect(tierStanding(5, "month", 1).tier).toBe("iron");
  expect(tierStanding(3000, "month", 1).next).toBeNull();
});

test("분기·연간 기준은 월간 기준에 개월 수를 곱한다", () => {
  expect(tierStanding(299, "quarter", 9).label).toBe("아이언 1");
  expect(tierStanding(300, "quarter", 9).label).toBe("브론즈 4");
  expect(tierStanding(6000, "year", 9).label).toBe("골드 4");
  expect(tierStanding(35999, "year", 1).tier).toBe("diamond");
  expect(tierStanding(36000, "year", 1).tier).toBe("challenger");
});

test("다음 단계까지 남은 XP는 정확히 그만큼 쌓았을 때 다음 단계가 되는 최솟값이다", () => {
  for (const season of ["month", "quarter", "year"] as SeasonKind[]) {
    for (let xp = 0; xp < 3000 * (season === "month" ? 1 : season === "quarter" ? 3 : 12); xp += season === "year" ? 7 : 1) {
      const standing = tierStanding(xp, season, null);
      if (!standing.next) continue;
      expect(tierStanding(xp + standing.next.xpNeeded, season, null).label, `${season} ${xp}`).toBe(standing.next.label);
      expect(tierStanding(xp + standing.next.xpNeeded - 1, season, null).label, `${season} ${xp} 최솟값`).toBe(standing.label);
    }
  }
});

test("순위는 동점을 같은 순위로 두고 다음 순위를 건너뛰며 0 XP는 뺀다", () => {
  const rows = [{ name: "가", xp: 50 }, { name: "나", xp: 30 }, { name: "다", xp: 50 }, { name: "라", xp: 0 }, { name: "마", xp: 10 }];
  expect(rankByXp(rows, (row) => row.xp, (row) => row.name).map(({ row, rank }) => `${row.name}${rank}`)).toEqual(["가1", "다1", "나3", "마4"]);
});

test("시즌은 서울 날짜 기준 월·분기·연 경계를 갖고, 잘못되거나 미래인 키는 현재 시즌이 된다", () => {
  const today = "2026-12-10";
  expect(currentSeason("month", today)).toEqual({ kind: "month", key: "2026-12", label: "2026년 12월", start: "2026-12-01", end: "2027-01-01" });
  expect(currentSeason("quarter", today)).toEqual({ kind: "quarter", key: "2026-Q4", label: "2026년 4분기", start: "2026-10-01", end: "2027-01-01" });
  expect(currentSeason("year", today)).toEqual({ kind: "year", key: "2026", label: "2026년", start: "2026-01-01", end: "2027-01-01" });
  expect(parseSeason("month", "2026-11", today).key).toBe("2026-11");
  expect(parseSeason("month", "2027-01", today).key).toBe("2026-12");
  expect(parseSeason("month", "2026-13", today).key).toBe("2026-12");
  expect(parseSeason("quarter", "2026-Q2", today)).toMatchObject({ start: "2026-04-01", end: "2026-07-01" });
  expect(parseSeason("year", "../etc", today).key).toBe("2026");
  expect(shiftSeason(currentSeason("month", "2026-01-15"), -1).key).toBe("2025-12");
  expect(shiftSeason(currentSeason("quarter", "2026-02-01"), -1).key).toBe("2025-Q4");
  expect(shiftSeason(currentSeason("quarter", "2025-11-01"), 1).key).toBe("2026-Q1");
  expect(shiftSeason(currentSeason("year", today), -2).key).toBe("2024");
});

test("활동 달력은 월요일에 시작하는 53주이고 마지막 열이 오늘이 속한 주다", () => {
  // 2026-12-10은 목요일이다.
  const calendar = buildActivityCalendar([
    { day: "2026-12-09", xp: 30 },
    { day: "2026-12-10", xp: 250 },
    { day: "2026-12-08", xp: 5 },
  ], "2026-12-10");
  expect(calendar.weeks).toHaveLength(53);
  expect(calendar.weeks[0]![0]!.day).toBe(calendarStart("2026-12-10"));
  const last = calendar.weeks.at(-1)!;
  expect(last.map((cell) => cell.day)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
  expect(last.map((cell) => cell.level)).toEqual([0, 1, 2, 4, 0, 0, 0]);
  expect(last.map((cell) => cell.future)).toEqual([false, false, false, false, true, true, true]);
  expect(calendar.months.at(-1)).toEqual({ week: expect.any(Number), label: "12월" });
});

test("연속 기여는 오늘 활동이 아직 없으면 어제까지 이어진 날을 센다", () => {
  const daily = [
    { day: "2026-11-01", xp: 10 }, { day: "2026-11-02", xp: 10 }, { day: "2026-11-03", xp: 10 }, { day: "2026-11-04", xp: 10 },
    { day: "2026-12-08", xp: 10 }, { day: "2026-12-09", xp: 10 }, { day: "2026-12-05", xp: 0 },
  ];
  expect(activityStreaks(daily, "2026-12-10")).toEqual({ activeDays: 6, longest: 4, current: 2 });
  expect(activityStreaks([...daily, { day: "2026-12-10", xp: 5 }], "2026-12-10").current).toBe(3);
  expect(activityStreaks(daily, "2026-12-12").current).toBe(0);
});

test("모든 경험치 종류에 규칙과 SQL 원천이 있다 — 원천이 빠지면 그 활동은 조용히 0 XP가 된다", () => {
  const xpSource = read("lib/gamification/xp.ts");
  expect(XP_RULES.map((rule) => rule.kind)).toEqual([...XP_KINDS]);
  for (const kind of XP_KINDS) expect(xpSource, kind).toContain(`'${kind}'`);
  // 경험치 값은 SQL에 숫자로 박지 않고 규칙 표에서 만든다. 안내 표와 실제 계산이 갈리지 않게.
  expect(xpSource).toContain("XP_RULES.map((rule) => sql`(${rule.kind}::text, ${rule.xp}::int, ${rule.dailyCap}::int)`)");
  expect(read("app/leaderboard/page.tsx")).toContain("XP_RULES.map((rule) =>");
});

test("티어 색 클래스는 CSS에 정의되고 컴포넌트에 글자 그대로 적혀 있다 — 조립하면 빌드에서 빠진다", () => {
  const css = read("app/globals.css");
  const component = read("components/gamification.tsx");
  for (const tier of Object.keys(TIER_LABELS) as TierKey[]) {
    expect(css, tier).toMatch(new RegExp(`\\.tier-${tier} \\{ --tier-light: \\d+ \\d+ \\d+; --tier-deep: \\d+ \\d+ \\d+; \\}`));
    expect(component, tier).toContain(`"tier-${tier}"`);
  }
  expect(component).not.toMatch(/`tier-\$\{/);
});
