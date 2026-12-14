import "server-only";

import { eq, inArray, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  apiKeys,
  duplicateReviewDecisions,
  termComments,
  termRelations,
  termRevisions,
  unregisteredCandidates,
  users,
  wikiPageRevisions,
} from "@glossary/db";
import { getDb } from "@/lib/db";
import { calendarStart, type DailyXp } from "./activity-calendar";
import { currentSeason, shiftSeason, SEASON_KINDS, type Season } from "./periods";
import {
  isXpKind,
  levelProgress,
  rankByXp,
  tierStanding,
  XP_KINDS,
  XP_RULES,
  type LevelProgress,
  type SeasonKind,
  type TierStanding,
  type XpKind,
} from "./rules";

/*
 * 경험치는 따로 쌓아 두지 않고 활동 원천(리비전·댓글·관계·검토)에서 그때그때 계산한다.
 * 적립 테이블을 두면 모든 쓰기 경로(시트, 폼, API, 병합, 되돌리기, 가져오기 …)가 빠짐없이
 * 적립을 같이 해야 하고, 하나라도 빠지면 경험치가 에러 없이 조용히 덜 쌓인다. 원천에서 세면
 * 과거 활동도 그대로 반영되고 규칙을 고치면 전원에게 소급된다.
 *
 * API 키로 만든 변경(author_id가 null, author_key_id/created_by_key_id만 있음)은 키를 만든
 * 사람의 몫으로 센다. author_id만 보면 에이전트로 등록한 용어·위키 수백 건이 에러 없이
 * 0 XP로 빠진다(실측: hermes 키 용어 757건·위키 460건이 순위에 없었다). 키 하나로 순위를
 * 독차지하는 일은 종류별 일일 한도가 막는다. 키를 만든 사람이 없으면(삭제된 계정) 세지 않는다.
 */

const TERM_SUBJECT_KINDS: readonly XpKind[] = ["term_create", "term_edit", "comment", "relation_propose", "relation_review", "duplicate_review"];
const SECOND_TERM_KINDS: readonly XpKind[] = ["relation_propose", "relation_review", "duplicate_review", "candidate_review"];
const WIKI_KINDS: readonly XpKind[] = ["wiki_create", "wiki_edit"];

function kindList(kinds: readonly XpKind[]): SQL {
  return sql.join(kinds.map((kind) => sql`${kind}::text`), sql`, `);
}

function seoulDate(column: AnyPgColumn | SQL): SQL {
  return sql`(${column} at time zone 'Asia/Seoul')::date`;
}

/**
 * xp_events(user_id, kind, at, day, subject_id, subject2_id, xp) CTE. day는 서울 기준 날짜다.
 * userId를 주면 원천마다 먼저 거른다 — 일일 한도는 사용자별로 매기므로 미리 걸러도 결과가 같다.
 */
function xpEventsCte(userId?: string): SQL {
  const only = (column: AnyPgColumn | SQL) => (userId ? sql` and ${column} = ${userId}::uuid` : sql``);
  const rules = sql.join(XP_RULES.map((rule) => sql`(${rule.kind}::text, ${rule.xp}::int, ${rule.dailyCap}::int)`), sql`, `);
  return sql`
    xp_rules(kind, xp, daily_cap) as (values ${rules}),
    xp_term_revisions as (
      select coalesce(${termRevisions.authorId}, ${apiKeys.createdBy}) as user_id, ${termRevisions.termId} as term_id,
        ${termRevisions.revisionNumber} as revision_number, ${termRevisions.createdAt} as created_at
      from ${termRevisions}
      left join ${apiKeys} on ${termRevisions.authorId} is null and ${apiKeys.id} = ${termRevisions.authorKeyId}
    ),
    xp_wiki_revisions as (
      select coalesce(${wikiPageRevisions.authorId}, ${apiKeys.createdBy}) as user_id, ${wikiPageRevisions.wikiPageId} as page_id,
        ${wikiPageRevisions.revisionNumber} as revision_number, ${wikiPageRevisions.createdAt} as created_at
      from ${wikiPageRevisions}
      left join ${apiKeys} on ${wikiPageRevisions.authorId} is null and ${apiKeys.id} = ${wikiPageRevisions.authorKeyId}
    ),
    xp_relations as (
      select coalesce(${termRelations.createdBy}, ${apiKeys.createdBy}) as user_id, ${termRelations.sourceTermId} as source_term_id,
        ${termRelations.targetTermId} as target_term_id, ${termRelations.createdAt} as created_at
      from ${termRelations}
      left join ${apiKeys} on ${termRelations.createdBy} is null and ${apiKeys.id} = ${termRelations.createdByKeyId}
    ),
    xp_raw as (
      select r.user_id, 'term_create'::text as kind, r.created_at as at, r.term_id as subject_id, null::uuid as subject2_id
      from xp_term_revisions r
      where r.user_id is not null and r.revision_number = 1${only(sql`r.user_id`)}
      union all
      -- 저장 버튼을 누를 때마다 리비전이 생긴다. 같은 용어를 하루에 열 번 고쳐도 한 번으로 센다.
      select r.user_id, 'term_edit', min(r.created_at), r.term_id, null::uuid
      from xp_term_revisions r
      where r.user_id is not null and r.revision_number > 1${only(sql`r.user_id`)}
      group by r.user_id, r.term_id, ${seoulDate(sql`r.created_at`)}
      union all
      select ${termComments.authorId}, 'comment', ${termComments.createdAt}, ${termComments.termId}, ${termComments.id}
      from ${termComments}
      where ${termComments.authorId} is not null and ${termComments.deletedAt} is null${only(termComments.authorId)}
      union all
      select w.user_id, 'wiki_create', w.created_at, w.page_id, null::uuid
      from xp_wiki_revisions w
      where w.user_id is not null and w.revision_number = 1${only(sql`w.user_id`)}
      union all
      select w.user_id, 'wiki_edit', min(w.created_at), w.page_id, null::uuid
      from xp_wiki_revisions w
      where w.user_id is not null and w.revision_number > 1${only(sql`w.user_id`)}
      group by w.user_id, w.page_id, ${seoulDate(sql`w.created_at`)}
      union all
      select rel.user_id, 'relation_propose', rel.created_at, rel.source_term_id, rel.target_term_id
      from xp_relations rel
      where rel.user_id is not null${only(sql`rel.user_id`)}
      union all
      -- 관계 행에는 마지막 검토자만 남는다. 나중에 다른 사람이 다시 검토하면 앞사람 몫은 넘어간다.
      select ${termRelations.reviewedBy}, 'relation_review', ${termRelations.reviewedAt}, ${termRelations.sourceTermId}, ${termRelations.targetTermId}
      from ${termRelations}
      where ${termRelations.reviewedBy} is not null and ${termRelations.reviewedAt} is not null${only(termRelations.reviewedBy)}
      union all
      select ${unregisteredCandidates.reviewedBy}, 'candidate_review', ${unregisteredCandidates.reviewedAt}, ${unregisteredCandidates.id}, ${unregisteredCandidates.promotedTermId}
      from ${unregisteredCandidates}
      where ${unregisteredCandidates.reviewedBy} is not null and ${unregisteredCandidates.reviewedAt} is not null
        and ${unregisteredCandidates.status} <> 'open'${only(unregisteredCandidates.reviewedBy)}
      union all
      select ${duplicateReviewDecisions.reviewedBy}, 'duplicate_review', ${duplicateReviewDecisions.reviewedAt}, ${duplicateReviewDecisions.leftTermId}, ${duplicateReviewDecisions.rightTermId}
      from ${duplicateReviewDecisions}
      where ${duplicateReviewDecisions.reviewedBy} is not null${only(duplicateReviewDecisions.reviewedBy)}
    ),
    xp_ranked as (
      select xp_raw.*, (xp_raw.at at time zone 'Asia/Seoul')::date as day,
        row_number() over (
          partition by xp_raw.user_id, xp_raw.kind, (xp_raw.at at time zone 'Asia/Seoul')::date
          order by xp_raw.at, xp_raw.subject_id
        ) as nth
      from xp_raw
    ),
    xp_events as (
      select r.user_id, r.kind, r.at, r.day, r.subject_id, r.subject2_id,
        case when r.nth <= xp_rules.daily_cap then xp_rules.xp else 0 end as xp
      from xp_ranked r
      join xp_rules on xp_rules.kind = r.kind
    )
  `;
}

/* ------------------------------------------------------------ 사용자별 합계 */

export type KindTally = Record<XpKind, { count: number; xp: number }>;

function emptyTally(): KindTally {
  return Object.fromEntries(XP_KINDS.map((kind) => [kind, { count: 0, xp: 0 }])) as KindTally;
}

interface DayWindow {
  start: string;
  end: string;
}

interface XpSummary {
  userId: string;
  totalXp: number;
  total: KindTally;
  windows: Array<{ xp: number; kinds: KindTally }>;
}

function numberOf(value: unknown): number {
  return Number(value ?? 0);
}

async function loadXpSummaries(windows: readonly DayWindow[]): Promise<XpSummary[]> {
  const windowColumns = windows.map((window, index) => {
    const inWindow = sql`e.day >= ${window.start}::date and e.day < ${window.end}::date`;
    return sql`,
      coalesce(sum(e.xp) filter (where ${inWindow}), 0)::int as ${sql.raw(`w${index}_xp`)},
      (count(*) filter (where ${inWindow}))::int as ${sql.raw(`w${index}_count`)}`;
  });
  const rows = await getDb().execute<Record<string, unknown>>(sql`
    with ${xpEventsCte()}
    select e.user_id, e.kind, coalesce(sum(e.xp), 0)::int as total_xp, count(*)::int as total_count${sql.join(windowColumns, sql``)}
    from xp_events e
    group by e.user_id, e.kind
  `);

  const byUser = new Map<string, XpSummary>();
  for (const row of rows) {
    const kind = String(row.kind);
    if (!isXpKind(kind)) continue;
    const userId = String(row.user_id);
    let summary = byUser.get(userId);
    if (!summary) {
      summary = { userId, totalXp: 0, total: emptyTally(), windows: windows.map(() => ({ xp: 0, kinds: emptyTally() })) };
      byUser.set(userId, summary);
    }
    const totalXp = numberOf(row.total_xp);
    summary.totalXp += totalXp;
    summary.total[kind] = { count: numberOf(row.total_count), xp: totalXp };
    windows.forEach((_, index) => {
      const xp = numberOf(row[`w${index}_xp`]);
      summary.windows[index]!.xp += xp;
      summary.windows[index]!.kinds[kind] = { count: numberOf(row[`w${index}_count`]), xp };
    });
  }
  return [...byUser.values()];
}

export interface GameUser {
  id: string;
  name: string;
  /** SSO가 확인한 그룹/조직. 로컬 계정은 빈 배열이다. */
  groups: string[];
}

async function loadUsers(ids: readonly string[]): Promise<Map<string, GameUser>> {
  if (ids.length === 0) return new Map();
  const rows = await getDb()
    .select({ id: users.id, name: users.name, ssoGroups: users.ssoGroups })
    .from(users)
    .where(inArray(users.id, [...ids]));
  return new Map(rows.map((row) => [row.id, {
    id: row.id,
    name: row.name,
    groups: row.ssoGroups?.map((group) => group.trim()).filter(Boolean) ?? [],
  }]));
}

/* ------------------------------------------------------------ 리더보드 */

export type LeaderboardView = SeasonKind | "all";

export interface LeaderboardEntry {
  user: GameUser;
  rank: number;
  /** 시즌 XP. 누적 보기에서는 누적 XP와 같다. */
  xp: number;
  level: LevelProgress;
  /** 누적 보기에는 티어가 없다(레벨로 비교한다). */
  standing: TierStanding | null;
  /** 직전 시즌 순위. 직전 시즌에 활동이 없었으면 null(신규 진입). */
  previousRank: number | null;
  kinds: KindTally;
}

export interface Leaderboard {
  view: LeaderboardView;
  season: Season | null;
  entries: LeaderboardEntry[];
  /** 보는 사람의 레벨. 이 시즌에 순위가 없어도 "내 기록" 카드에 레벨을 보여 준다. */
  viewerLevel: LevelProgress;
}

export async function getLeaderboard(view: LeaderboardView, season: Season | null, viewerId?: string): Promise<Leaderboard> {
  const windows = view === "all" || !season ? [] : [season, shiftSeason(season, -1)];
  const summaries = await loadXpSummaries(windows);
  const xpOf = (summary: XpSummary) => (windows.length ? summary.windows[0]!.xp : summary.totalXp);
  const people = await loadUsers(summaries.filter((summary) => xpOf(summary) > 0).map((summary) => summary.userId));
  const nameOf = (summary: XpSummary) => people.get(summary.userId)?.name ?? "";

  const previousRanks = windows.length
    ? new Map(rankByXp(summaries, (summary) => summary.windows[1]!.xp, (summary) => summary.userId).map(({ row, rank }) => [row.userId, rank]))
    : new Map<string, number>();

  const entries = rankByXp(summaries.filter((summary) => people.has(summary.userId)), xpOf, nameOf).map(({ row, rank }) => ({
    user: people.get(row.userId)!,
    rank,
    xp: xpOf(row),
    level: levelProgress(row.totalXp),
    standing: windows.length && season ? tierStanding(xpOf(row), season.kind, rank) : null,
    previousRank: previousRanks.get(row.userId) ?? null,
    kinds: windows.length ? row.windows[0]!.kinds : row.total,
  }));
  const viewer = summaries.find((summary) => summary.userId === viewerId);
  return { view, season: windows.length ? season : null, entries, viewerLevel: levelProgress(viewer?.totalXp ?? 0) };
}

/* ------------------------------------------------------------ 개인 프로필 */

export interface SeasonStanding {
  season: Season;
  xp: number;
  rank: number | null;
  participants: number;
  standing: TierStanding;
}

export interface GameProfile {
  user: GameUser & { email: string; role: "admin" | "editor" | "viewer"; joinedAt: string };
  level: LevelProgress;
  /** 누적 순위(누적 XP 기준). 활동이 없으면 null. */
  overallRank: number | null;
  seasons: SeasonStanding[];
  kinds: KindTally;
}

export async function getGameProfile(userId: string, today: string): Promise<GameProfile | null> {
  const [person] = await getDb()
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, ssoGroups: users.ssoGroups, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!person) return null;

  const seasons = SEASON_KINDS.map((kind) => currentSeason(kind, today));
  // 순위를 매기려면 다른 사람들의 시즌 XP도 필요하다. 한 번의 집계로 세 시즌을 같이 구한다.
  const summaries = await loadXpSummaries(seasons);
  const mine = summaries.find((summary) => summary.userId === userId);
  const rankOf = (xpOf: (summary: XpSummary) => number) => {
    const ranked = rankByXp(summaries, xpOf, (summary) => summary.userId);
    return { rank: ranked.find(({ row }) => row.userId === userId)?.rank ?? null, participants: ranked.length };
  };

  return {
    user: {
      id: person.id,
      name: person.name,
      email: person.email,
      role: person.role,
      groups: person.ssoGroups?.map((group) => group.trim()).filter(Boolean) ?? [],
      joinedAt: person.createdAt.toISOString(),
    },
    level: levelProgress(mine?.totalXp ?? 0),
    overallRank: rankOf((summary) => summary.totalXp).rank,
    seasons: seasons.map((season, index) => {
      const xp = mine?.windows[index]?.xp ?? 0;
      const { rank, participants } = rankOf((summary) => summary.windows[index]!.xp);
      return { season, xp, rank, participants, standing: tierStanding(xp, season.kind, rank) };
    }),
    kinds: mine?.total ?? emptyTally(),
  };
}

export async function getDailyXp(userId: string, today: string): Promise<DailyXp[]> {
  const rows = await getDb().execute<{ day: string; xp: number }>(sql`
    with ${xpEventsCte(userId)}
    select to_char(e.day, 'YYYY-MM-DD') as day, coalesce(sum(e.xp), 0)::int as xp
    from xp_events e
    where e.day >= ${calendarStart(today)}::date and e.day <= ${today}::date
    group by e.day
    order by e.day
  `);
  return [...rows].map((row) => ({ day: row.day, xp: numberOf(row.xp) }));
}

/* ------------------------------------------------------------ 활동 내역 */

export interface TermRef {
  slug: string;
  name: string;
}

export interface XpActivity {
  kind: XpKind;
  at: string;
  xp: number;
  /** 일일 한도를 넘겨 0 XP로 기록된 활동. */
  capped: boolean;
  term: TermRef | null;
  /** 관계·중복 검토의 상대 용어, 후보 검토로 등록된 용어. */
  otherTerm: TermRef | null;
  wiki: { slug: string; title: string } | null;
  candidate: string | null;
  commentId: string | null;
}

export const ACTIVITY_PAGE_SIZE = 50;
export const ACTIVITY_MAX = 500;

function termRef(slug: unknown, nameEn: unknown, nameKo: unknown): TermRef | null {
  if (typeof slug !== "string") return null;
  return { slug, name: (typeof nameEn === "string" && nameEn) || (typeof nameKo === "string" && nameKo) || slug };
}

export async function listXpActivity(userId: string, limit: number): Promise<{ items: XpActivity[]; hasMore: boolean }> {
  const size = Math.min(ACTIVITY_MAX, Math.max(1, Math.floor(limit)));
  const rows = await getDb().execute<Record<string, unknown>>(sql`
    with ${xpEventsCte(userId)}
    select e.kind, e.at, e.xp, e.subject2_id,
      t1.slug as term_slug, t1.name_en as term_name_en, t1.name_ko as term_name_ko,
      t2.slug as other_slug, t2.name_en as other_name_en, t2.name_ko as other_name_ko,
      w.slug as wiki_slug, w.title as wiki_title,
      c.text as candidate_text
    from xp_events e
    left join terms t1 on e.kind in (${kindList(TERM_SUBJECT_KINDS)}) and t1.id = e.subject_id
    left join terms t2 on e.kind in (${kindList(SECOND_TERM_KINDS)}) and t2.id = e.subject2_id
    left join wiki_pages w on e.kind in (${kindList(WIKI_KINDS)}) and w.id = e.subject_id
    left join unregistered_candidates c on e.kind = 'candidate_review' and c.id = e.subject_id
    order by e.at desc, e.kind, e.subject_id
    limit ${size + 1}
  `);
  const items = [...rows].slice(0, size).flatMap((row): XpActivity[] => {
    const kind = String(row.kind);
    if (!isXpKind(kind)) return [];
    const xp = numberOf(row.xp);
    return [{
      kind,
      at: new Date(row.at as string | Date).toISOString(),
      xp,
      capped: xp === 0,
      term: termRef(row.term_slug, row.term_name_en, row.term_name_ko),
      otherTerm: termRef(row.other_slug, row.other_name_en, row.other_name_ko),
      wiki: typeof row.wiki_slug === "string" ? { slug: row.wiki_slug, title: String(row.wiki_title ?? row.wiki_slug) } : null,
      candidate: typeof row.candidate_text === "string" ? row.candidate_text : null,
      commentId: kind === "comment" && row.subject2_id ? String(row.subject2_id) : null,
    }];
  });
  return { items, hasMore: rows.length > size };
}
