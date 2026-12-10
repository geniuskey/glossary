import type { SeasonKind } from "./rules";

// 시즌 경계는 서울 기준 날짜(YYYY-MM-DD)로만 다룬다. Date 객체로 월 경계를 계산하면
// 서버 타임존(UTC)에 따라 12월 1일 00:30 KST 활동이 11월 시즌으로 들어간다.

export interface Season {
  kind: SeasonKind;
  /** URL 키: 2026-12 / 2026-Q4 / 2026 */
  key: string;
  label: string;
  /** 포함 시작일(서울 날짜). */
  start: string;
  /** 제외 종료일(서울 날짜). */
  end: string;
}

export const SEASON_KINDS: readonly SeasonKind[] = ["month", "quarter", "year"];

export const SEASON_KIND_LABELS: Record<SeasonKind, string> = { month: "월간", quarter: "분기", year: "연간" };

/** 프로필 시즌 카드에 쓰는 "이번 …" 이름. */
export const CURRENT_SEASON_LABELS: Record<SeasonKind, string> = { month: "이번 달", quarter: "이번 분기", year: "올해" };

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dayOf(year: number, month: number): string {
  // month는 1부터. 13월은 다음 해 1월로 넘긴다.
  const y = year + Math.floor((month - 1) / 12);
  const m = ((month - 1) % 12 + 12) % 12 + 1;
  return `${y}-${pad(m)}-01`;
}

/** kind와 시즌 시작 연·월(1~12)로 시즌을 만든다. 분기는 시작 월이 1·4·7·10이어야 한다. */
function seasonAt(kind: SeasonKind, year: number, month: number): Season {
  if (kind === "year") {
    return { kind, key: String(year), label: `${year}년`, start: dayOf(year, 1), end: dayOf(year + 1, 1) };
  }
  if (kind === "quarter") {
    const quarter = Math.floor((month - 1) / 3) + 1;
    const first = (quarter - 1) * 3 + 1;
    return { kind, key: `${year}-Q${quarter}`, label: `${year}년 ${quarter}분기`, start: dayOf(year, first), end: dayOf(year, first + 3) };
  }
  return { kind, key: `${year}-${pad(month)}`, label: `${year}년 ${month}월`, start: dayOf(year, month), end: dayOf(year, month + 1) };
}

function yearMonth(day: string): [number, number] {
  return [Number(day.slice(0, 4)), Number(day.slice(5, 7))];
}

export function currentSeason(kind: SeasonKind, today: string): Season {
  const [year, month] = yearMonth(today);
  return seasonAt(kind, year, month);
}

const KEY_PATTERNS: Record<SeasonKind, RegExp> = {
  month: /^(\d{4})-(0[1-9]|1[0-2])$/,
  quarter: /^(\d{4})-Q([1-4])$/,
  year: /^(\d{4})$/,
};

/** 잘못된 키나 아직 오지 않은 시즌은 현재 시즌으로 되돌린다. */
export function parseSeason(kind: SeasonKind, key: string | undefined, today: string): Season {
  const current = currentSeason(kind, today);
  const match = key ? KEY_PATTERNS[kind].exec(key) : null;
  if (!match) return current;
  const year = Number(match[1]);
  if (year < 2000) return current;
  const month = kind === "year" ? 1 : kind === "quarter" ? (Number(match[2]) - 1) * 3 + 1 : Number(match[2]);
  const season = seasonAt(kind, year, month);
  return season.start > current.start ? current : season;
}

export function shiftSeason(season: Season, delta: number): Season {
  const [year, month] = yearMonth(season.start);
  if (season.kind === "year") return seasonAt("year", year + delta, 1);
  const months = season.kind === "quarter" ? 3 * delta : delta;
  const index = year * 12 + (month - 1) + months;
  return seasonAt(season.kind, Math.floor(index / 12), (index % 12) + 1);
}

export function isSeasonKind(value: unknown): value is SeasonKind {
  return value === "month" || value === "quarter" || value === "year";
}
