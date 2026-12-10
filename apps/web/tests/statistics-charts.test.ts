import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CumulativeChart, DailyGrowthChart, DailyVisitorsChart, RevisionActivityChart, countTicks, cumulativeTicks } from "../src/components/statistics-charts.js";

test("막대 툴팁은 날짜 칸 하나에 한 문자열로 붙는다 — 두 계열 값도 함께 읽힌다", () => {
  const html = renderToStaticMarkup(DailyGrowthChart({
    data: [{
      date: "2026-08-02",
      termsCreated: 2,
      usersCreated: 1,
      revisions: 3,
      cumulativeTerms: 10,
      cumulativeUsers: 4,
    }],
  }));

  expect(html).toContain('title="2026-08-02 신규 용어 2개 · 신규 사용자 1명"');
  expect(html).not.toMatch(/title="[^"]*<!-- -->/);
});

test("사용자 값이 없는 공개 집계는 신규 사용자 막대와 범례를 그리지 않는다", () => {
  const html = renderToStaticMarkup(DailyGrowthChart({
    data: [{ date: "2026-08-02", termsCreated: 2, revisions: 3, cumulativeTerms: 10 }],
  }));

  expect(html).toContain('title="2026-08-02 신규 용어 2개"');
  expect(html).not.toContain("신규 사용자");
});

test("건수 축 눈금은 겹치지 않고 등간격이다 — 중간 눈금 글자가 실제 높이와 맞는다", () => {
  expect(countTicks(1)).toEqual([0, 1, 2]);
  expect(countTicks(3)).toEqual([0, 2, 4]);
  expect(countTicks(4)).toEqual([0, 2, 4]);
  expect(countTicks(9)).toEqual([0, 5, 10]);
});

test("누적 축은 최솟값 근처에서 시작하되 같은 숫자를 두 번 그리지 않는다", () => {
  expect(cumulativeTicks(1417, 1418)).toEqual([1416, 1417, 1418]);
  expect(cumulativeTicks(100, 140)).toEqual([100, 120, 140]);
  expect(cumulativeTicks(0, 3)).toEqual([0, 2, 4]);
  for (const [min, max] of [[1417, 1418], [5, 6], [0, 1]] as const) {
    const ticks = cumulativeTicks(min, max);
    expect(new Set(ticks).size).toBe(3);
    expect(ticks[0]).toBeLessThanOrEqual(min);
    expect(ticks[2]).toBeGreaterThanOrEqual(max);
  }
});

test("기간 내내 값이 같은 누적 차트는 평평한 선 대신 값과 변동 없음을 보여준다", () => {
  const point = (date: string) => ({ date, termsCreated: 0, revisions: 0, cumulativeTerms: 1418 });
  const html = renderToStaticMarkup(CumulativeChart({ data: [point("2026-11-09"), point("2026-12-08")], value: "cumulativeTerms", title: "누적 용어", unit: "개" }));
  expect(html).not.toContain("<svg");
  expect(html).toContain("이 기간에는 변동이 없었습니다.");
});

test("차트 글자는 SVG text로 그리지 않는다 — viewBox와 함께 늘고 줄면 카드 폭마다 크기가 달라진다", () => {
  const point = (date: string, n: number) => ({ date, termsCreated: n, usersCreated: n, revisions: n, visitors: n, cumulativeTerms: 100 + n, cumulativeUsers: 4 + n });
  const data = [point("2026-12-08", 1), point("2026-12-09", 3), point("2026-12-10", 2)];
  const charts = [
    DailyGrowthChart({ data }),
    RevisionActivityChart({ data }),
    DailyVisitorsChart({ data }),
    CumulativeChart({ data, value: "cumulativeTerms", title: "누적 용어", unit: "개" }),
  ];
  for (const chart of charts) {
    const html = renderToStaticMarkup(chart);
    expect(html).not.toContain("<text");
    expect(html).toContain("12.10");
  }
  // 늘려 그리는 SVG는 누적 선 하나뿐이고, 선 두께는 늘어나지 않는다.
  const line = renderToStaticMarkup(charts[3]!);
  expect(line).toContain('preserveAspectRatio="none"');
  expect(line).toContain('vector-effect="non-scaling-stroke"');
});
