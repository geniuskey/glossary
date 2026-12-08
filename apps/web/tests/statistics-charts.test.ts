import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CumulativeChart, DailyGrowthChart, countTicks, cumulativeTicks } from "../src/components/statistics-charts.js";

test("SVG title은 hydration 시 합쳐질 여러 텍스트 노드를 만들지 않는다", () => {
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

  expect(html).toContain("<title>2026-08-02 신규 용어 2개</title>");
  expect(html).toContain("<title>2026-08-02 신규 사용자 1명</title>");
  expect(html).not.toMatch(/<title>[^<]*<!-- -->/);
});

test("사용자 값이 없는 공개 집계는 신규 사용자 막대와 범례를 그리지 않는다", () => {
  const html = renderToStaticMarkup(DailyGrowthChart({
    data: [{ date: "2026-08-02", termsCreated: 2, revisions: 3, cumulativeTerms: 10 }],
  }));

  expect(html).toContain("<title>2026-08-02 신규 용어 2개</title>");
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
