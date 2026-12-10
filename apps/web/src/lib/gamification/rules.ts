// 경험치·레벨·티어 규칙. SQL(xp.ts)과 화면(규칙 안내 표)이 모두 이 파일을 읽는다 —
// 규칙을 두 곳에 따로 적으면 "안내에는 30 XP인데 실제로는 20 XP"처럼 조용히 갈린다.

export const XP_KINDS = [
  "term_create",
  "term_edit",
  "wiki_create",
  "wiki_edit",
  "comment",
  "relation_propose",
  "relation_review",
  "candidate_review",
  "duplicate_review",
] as const;

export type XpKind = (typeof XP_KINDS)[number];

export interface XpRule {
  kind: XpKind;
  label: string;
  xp: number;
  /** 사용자·서울 기준 날짜·종류마다 경험치를 주는 최대 건수. 넘은 활동은 기록에는 남고 0 XP다. */
  dailyCap: number;
  note: string;
}

// 일일 한도가 없으면 일괄 등록이 순위를 통째로 정한다. 운영 DB에서 한 계정이 하루에
// 용어 437개(시드·가져오기)를 만든 날이 있었고, 한도 없이 세면 그 하루가 다른 사용자의
// 1년치보다 컸다. 가져오기·시드도 일반 등록과 같은 "created" 리비전을 남겨 리비전만으로는
// 구분할 수 없으므로, 종류별 일일 한도로 막는다.
export const XP_RULES: readonly XpRule[] = [
  { kind: "term_create", label: "용어 등록", xp: 30, dailyCap: 20, note: "새 용어의 첫 리비전" },
  { kind: "term_edit", label: "용어 편집", xp: 10, dailyCap: 30, note: "같은 용어는 하루 한 번만 셉니다" },
  { kind: "wiki_create", label: "위키 작성", xp: 30, dailyCap: 10, note: "새 위키 문서의 첫 리비전" },
  { kind: "wiki_edit", label: "위키 편집", xp: 10, dailyCap: 20, note: "같은 문서는 하루 한 번만 셉니다" },
  { kind: "comment", label: "댓글", xp: 5, dailyCap: 10, note: "삭제한 댓글은 빠집니다" },
  { kind: "relation_propose", label: "관계 제안", xp: 3, dailyCap: 20, note: "용어 사이의 의미 관계 제안" },
  { kind: "relation_review", label: "관계 검토", xp: 3, dailyCap: 30, note: "관계 승인·거절·수정" },
  { kind: "candidate_review", label: "후보 검토", xp: 2, dailyCap: 30, note: "문서 점검의 미등록 후보 처리" },
  { kind: "duplicate_review", label: "중복 검토", xp: 5, dailyCap: 20, note: "중복 후보 쌍 판정" },
];

const RULES_BY_KIND = new Map(XP_RULES.map((rule) => [rule.kind, rule]));

export function xpRule(kind: XpKind): XpRule {
  return RULES_BY_KIND.get(kind)!;
}

export function isXpKind(value: string): value is XpKind {
  return RULES_BY_KIND.has(value as XpKind);
}

/* ------------------------------------------------------------------ 레벨 */

/** 레벨 L에서 L+1로 가는 데 필요한 XP는 100·L. 누적으로는 50·L·(L−1)이다. */
export const LEVEL_STEP = 100;

export function xpForLevel(level: number): number {
  return (LEVEL_STEP / 2) * level * (level - 1);
}

export interface LevelProgress {
  level: number;
  totalXp: number;
  /** 현재 레벨에 들어선 뒤 쌓은 XP. */
  intoLevel: number;
  /** 다음 레벨까지 필요한 구간 크기. */
  levelSpan: number;
  toNext: number;
  ratio: number;
}

export function levelProgress(totalXp: number): LevelProgress {
  const xp = Math.max(0, Math.floor(totalXp));
  // 근의 공식으로 어림한 뒤 경계에서 한 칸씩 맞춘다. 부동소수점 오차로 경계값(예: 정확히
  // 4500 XP)이 아래 레벨로 떨어지는 일을 막는다.
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * xp) / LEVEL_STEP)) / 2));
  while (xpForLevel(level + 1) <= xp) level += 1;
  while (level > 1 && xpForLevel(level) > xp) level -= 1;
  const floor = xpForLevel(level);
  const span = xpForLevel(level + 1) - floor;
  const intoLevel = xp - floor;
  return { level, totalXp: xp, intoLevel, levelSpan: span, toNext: span - intoLevel, ratio: intoLevel / span };
}

/* ------------------------------------------------------------------ 티어 */

export type SeasonKind = "month" | "quarter" | "year";

/** 기준값은 한 달 치다. 분기·연도는 개월 수만큼 곱한다 — 같은 페이스면 같은 티어가 나온다. */
export const SEASON_MULTIPLIER: Record<SeasonKind, number> = { month: 1, quarter: 3, year: 12 };

export type TierKey =
  | "unranked"
  | "iron"
  | "bronze"
  | "silver"
  | "gold"
  | "platinum"
  | "emerald"
  | "diamond"
  | "master"
  | "grandmaster"
  | "challenger";

export interface TierDefinition {
  key: Exclude<TierKey, "unranked">;
  label: string;
  /** 월 기준 진입 XP. 그랜드마스터·챌린저는 마스터 기준을 넘긴 사람 중 순위로 정한다. */
  monthlyFloor: number;
  divisions: boolean;
}

export const TIERS: readonly TierDefinition[] = [
  { key: "iron", label: "아이언", monthlyFloor: 1, divisions: true },
  { key: "bronze", label: "브론즈", monthlyFloor: 100, divisions: true },
  { key: "silver", label: "실버", monthlyFloor: 250, divisions: true },
  { key: "gold", label: "골드", monthlyFloor: 500, divisions: true },
  { key: "platinum", label: "플래티넘", monthlyFloor: 900, divisions: true },
  { key: "emerald", label: "에메랄드", monthlyFloor: 1400, divisions: true },
  { key: "diamond", label: "다이아몬드", monthlyFloor: 2000, divisions: true },
  { key: "master", label: "마스터", monthlyFloor: 3000, divisions: false },
  { key: "grandmaster", label: "그랜드마스터", monthlyFloor: 3000, divisions: false },
  { key: "challenger", label: "챌린저", monthlyFloor: 3000, divisions: false },
];

/**
 * 마스터 기준을 넘긴 사람 가운데 1위가 챌린저, 그다음 2명이 그랜드마스터다. 비율(상위 n%)로
 * 정하면 사용자가 수십 명인 설치에서는 0.3명 같은 값이 나와 아무도 오르지 못하거나 전원이
 * 오른다. 시상대(1~3위)와 같은 칸 수로 고정한다.
 */
export const CHALLENGER_SLOTS = 1;
export const GRANDMASTER_SLOTS = 2;

export const TIER_LABELS: Record<TierKey, string> = {
  unranked: "배치 전",
  ...Object.fromEntries(TIERS.map((tier) => [tier.key, tier.label])),
} as Record<TierKey, string>;

const DIVISIONS = 4;

export interface TierStanding {
  tier: TierKey;
  /** 4(가장 낮음)~1. 마스터 이상과 배치 전은 null. */
  division: number | null;
  label: string;
  /** 다음 단계(디비전 또는 티어)까지. 마스터 이상은 순위로 정해져 XP 목표가 없다. */
  next: { label: string; xpNeeded: number } | null;
  /** 현재 단계 안에서의 진행률 0~1. */
  progress: number;
}

export function tierFloor(tier: TierDefinition, season: SeasonKind): number {
  // 아이언은 "활동이 하나라도 있다"는 뜻이라 시즌 길이와 무관하게 1 XP다. 같이 곱하면 분기에
  // 댓글 하나(5 XP)는 아이언인데 2 XP 후보 검토 하나는 배치 전이 되는 식으로 기준이 흔들린다.
  return tier.key === "iron" ? tier.monthlyFloor : tier.monthlyFloor * SEASON_MULTIPLIER[season];
}

function standingLabel(tier: TierDefinition, division: number | null): string {
  return division === null ? tier.label : `${tier.label} ${division}`;
}

/**
 * 시즌 XP와 시즌 순위(동점은 같은 순위)로 티어를 정한다. 순위는 마스터 이상을 가를 때만 쓴다.
 */
export function tierStanding(xp: number, season: SeasonKind, rank: number | null): TierStanding {
  const ladder = TIERS.filter((tier) => tier.divisions);
  const master = TIERS.find((tier) => tier.key === "master")!;
  const masterFloor = tierFloor(master, season);

  if (xp >= masterFloor) {
    const key: TierKey = rank !== null && rank <= CHALLENGER_SLOTS
      ? "challenger"
      : rank !== null && rank <= CHALLENGER_SLOTS + GRANDMASTER_SLOTS ? "grandmaster" : "master";
    return { tier: key, division: null, label: TIER_LABELS[key], next: null, progress: 1 };
  }

  if (xp < tierFloor(ladder[0]!, season)) {
    const first = ladder[0]!;
    return {
      tier: "unranked",
      division: null,
      label: TIER_LABELS.unranked,
      next: { label: standingLabel(first, DIVISIONS), xpNeeded: tierFloor(first, season) - xp },
      progress: 0,
    };
  }

  let index = 0;
  while (index + 1 < ladder.length && xp >= tierFloor(ladder[index + 1]!, season)) index += 1;
  const tier = ladder[index]!;
  const floor = tierFloor(tier, season);
  const ceiling = index + 1 < ladder.length ? tierFloor(ladder[index + 1]!, season) : masterFloor;
  const band = (ceiling - floor) / DIVISIONS;
  const step = Math.min(DIVISIONS - 1, Math.floor((xp - floor) / band));
  const division = DIVISIONS - step;
  const stepFloor = floor + band * step;
  const stepCeiling = Math.ceil(floor + band * (step + 1));
  const nextLabel = division > 1
    ? standingLabel(tier, division - 1)
    : index + 1 < ladder.length ? standingLabel(ladder[index + 1]!, DIVISIONS) : master.label;
  return {
    tier: tier.key,
    division,
    label: standingLabel(tier, division),
    next: { label: nextLabel, xpNeeded: Math.max(1, stepCeiling - xp) },
    progress: Math.min(1, Math.max(0, (xp - stepFloor) / band)),
  };
}

/* ------------------------------------------------------------------ 순위 */

/** 동점은 같은 순위, 다음 순위는 건너뛴다(1, 2, 2, 4). 0 XP는 순위에 넣지 않는다. */
export function rankByXp<T>(rows: readonly T[], xpOf: (row: T) => number, nameOf: (row: T) => string): Array<{ row: T; rank: number }> {
  const sorted = rows
    .filter((row) => xpOf(row) > 0)
    .sort((left, right) => xpOf(right) - xpOf(left) || nameOf(left).localeCompare(nameOf(right), "ko"));
  let previousXp = Number.NaN;
  let previousRank = 0;
  return sorted.map((row, index) => {
    const xp = xpOf(row);
    const rank = xp === previousXp ? previousRank : index + 1;
    previousXp = xp;
    previousRank = rank;
    return { row, rank };
  });
}
