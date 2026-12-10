export interface DailyXp {
  day: string;
  xp: number;
}

export interface CalendarCell {
  day: string;
  xp: number;
  /** 0(없음)~4. 사용자마다 상대 비율로 칠하면 같은 진한 칸이 사람마다 다른 양이 된다 — 고정 구간을 쓴다. */
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

export interface ActivityCalendar {
  weeks: CalendarCell[][];
  months: Array<{ week: number; label: string }>;
}

export const CALENDAR_LEVEL_FLOORS = [1, 30, 90, 200] as const;

function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** 월요일 0 … 일요일 6. */
function weekdayOf(day: string): number {
  return (new Date(`${day}T00:00:00.000Z`).getUTCDay() + 6) % 7;
}

function levelOf(xp: number): CalendarCell["level"] {
  let level = 0;
  for (const floor of CALENDAR_LEVEL_FLOORS) if (xp >= floor) level += 1;
  return level as CalendarCell["level"];
}

/** 월요일에 시작하는 주 단위 격자. 마지막 열이 오늘이 속한 주다. */
export function buildActivityCalendar(daily: readonly DailyXp[], today: string, weeks = 53): ActivityCalendar {
  const xpByDay = new Map(daily.map((point) => [point.day, point.xp]));
  const start = addDays(today, -weekdayOf(today) - (weeks - 1) * 7);
  const grid: CalendarCell[][] = [];
  const months: ActivityCalendar["months"] = [];
  let lastMonth = "";
  for (let week = 0; week < weeks; week += 1) {
    const cells: CalendarCell[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const day = addDays(start, week * 7 + weekday);
      const xp = xpByDay.get(day) ?? 0;
      cells.push({ day, xp, level: levelOf(xp), future: day > today });
    }
    // 주의 첫날 기준으로 달이 바뀌는 열에 월 이름을 단다.
    const month = cells[0]!.day.slice(0, 7);
    if (month !== lastMonth) {
      months.push({ week, label: `${Number(month.slice(5, 7))}월` });
      lastMonth = month;
    }
    grid.push(cells);
  }
  // 첫 열은 대개 달 중간이라 이름이 바로 다음 달 이름과 겹친다. 다음 이름과 2열 이상 떨어질 때만 남긴다.
  if (months.length > 1 && months[1]!.week - months[0]!.week < 3) months.shift();
  return { weeks: grid, months };
}

export interface Streaks {
  activeDays: number;
  longest: number;
  /** 오늘 아직 활동이 없으면 어제까지 이어진 연속 일수를 센다 — 아침에 0으로 보이면 김이 샌다. */
  current: number;
}

export function activityStreaks(daily: readonly DailyXp[], today: string): Streaks {
  const active = new Set(daily.filter((point) => point.xp > 0).map((point) => point.day));
  let longest = 0;
  for (const day of active) {
    if (active.has(addDays(day, -1))) continue;
    let length = 1;
    while (active.has(addDays(day, length))) length += 1;
    longest = Math.max(longest, length);
  }
  let cursor = active.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (active.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  return { activeDays: active.size, longest, current };
}

export function calendarStart(today: string, weeks = 53): string {
  return addDays(today, -weekdayOf(today) - (weeks - 1) * 7);
}
