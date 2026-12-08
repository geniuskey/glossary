import "server-only";

import { and, sql, type SQL } from "drizzle-orm";
import { termComments, termRevisions, terms, userDailyActivity, users, wikiPageRevisions } from "@glossary/db";
import { getDb } from "@/lib/db";
import {
  buildDailyStatistics,
  normalizeGroups,
  type DailyCount,
  type DailyStatisticsPoint,
  type GroupStatistics,
  type StatisticsAudience,
  type UserActivityRow,
} from "./statistics-series";

const REPORT_TIME_ZONE = "Asia/Seoul";

export type { GroupStatistics, StatisticsAudience, UserActivityRow };

export interface PlatformStatistics {
  audience: StatisticsAudience;
  generatedAt: string;
  timeZone: string;
  days: number;
  totals: {
    terms: number;
    activeTerms: number;
    revisions30d: number;
    terms30d: number;
    users?: number;
    users30d?: number;
    visitorsToday?: number;
    visitors30d?: number;
  };
  daily: DailyStatisticsPoint[];
  categories: GroupStatistics[];
  domains: GroupStatistics[];
  /** 관리자 요청에만 채운다. 이름·이메일·접속일이 담겨 일반 멤버에게는 내려가지 않는다. */
  userActivity?: UserActivityRow[];
}

const USER_ACTIVITY_LIMIT = 100;

function reportDay(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function numberOf(value: unknown): number {
  return Number(value ?? 0);
}

export async function getPlatformStatistics({
  days = 30,
  audience,
  includeUserActivity = false,
}: {
  days?: 30 | 90 | 180;
  audience: StatisticsAudience;
  includeUserActivity?: boolean;
}): Promise<PlatformStatistics> {
  const db = getDb();
  const isPublic = audience === "public";
  // 공개 집계는 용어 쪽 전부를 공개(active) 용어로만 센다. 그룹 표만 거르면 전체 용어 수와
  // 공개 수의 차이, 일별 신규 막대로 초안 규모가 그대로 역산된다.
  const visibleTerms = isPublic ? sql`${terms.status} <> 'draft'` : sql`true`;
  const dayOf = (column: unknown) => sql<string>`to_char(${column} at time zone 'Asia/Seoul', 'YYYY-MM-DD')`;
  // 양쪽을 서울 기준 date로 만든 뒤 비교한다. `date - integer at time zone ...`처럼
  // 해석될 여지를 남기면 Postgres가 timezone(unknown, integer)를 찾다가 실패한다.
  const inWindow = (column: unknown) => sql`(${column} at time zone 'Asia/Seoul')::date >= ((current_timestamp at time zone 'Asia/Seoul')::date - ${days - 1}::int)`;
  const termDay = dayOf(terms.createdAt);
  const userDay = dayOf(users.createdAt);
  const revisionDay = dayOf(termRevisions.createdAt);
  // day는 이미 서울 기준 date 컬럼이라 at time zone을 다시 씌우지 않는다.
  const windowStart = sql`((current_timestamp at time zone 'Asia/Seoul')::date - ${days - 1}::int)`;
  const visitorDay = sql<string>`to_char(${userDailyActivity.day}, 'YYYY-MM-DD')`;
  const withUserActivity = !isPublic && includeUserActivity;

  const domainTerms = db
    .select({
      name: sql<string>`unnest(${terms.domain})`.as("name"),
      status: terms.status,
      ownerId: terms.ownerId,
      createdAt: terms.createdAt,
      updatedAt: terms.updatedAt,
    })
    .from(terms)
    .where(visibleTerms)
    .as("domain_terms");

  const categoryTerms = db
    .select({
      name: sql<string>`unnest(case when cardinality(${terms.category}) = 0 then array['미분류']::text[] else ${terms.category} end)`.as("name"),
      status: terms.status,
      ownerId: terms.ownerId,
      createdAt: terms.createdAt,
      updatedAt: terms.updatedAt,
    })
    .from(terms)
    .where(visibleTerms)
    .as("category_terms");

  const groupFields = (source: typeof terms | typeof domainTerms | typeof categoryTerms) => ({
    total: sql<number>`count(*)::int`,
    active: sql<number>`count(*) filter (where ${source.status} = 'active')::int`,
    draft: sql<number>`count(*) filter (where ${source.status} = 'draft')::int`,
    withOwner: sql<number>`count(*) filter (where ${source.ownerId} is not null)::int`,
    updated30d: sql<number>`count(*) filter (where ${source.updatedAt} >= current_timestamp - interval '30 days')::int`,
    stale90d: sql<number>`count(*) filter (where ${source.updatedAt} < current_timestamp - interval '90 days')::int`,
    lastUpdatedAt: sql<Date | null>`max(${source.updatedAt})`,
  });

  const [
    [termTotals],
    [userTotals],
    [revisionTotals],
    termDays,
    userDays,
    revisionDays,
    categoryRows,
    domainRows,
    visitorDays,
    [visitorTotals],
    userActivityRows,
  ] = await Promise.all([
    db.select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${terms.status} = 'active')::int`,
      recent: sql<number>`count(*) filter (where ${terms.createdAt} >= current_timestamp - interval '30 days')::int`,
    }).from(terms).where(visibleTerms),
    isPublic
      ? Promise.resolve([undefined])
      : db.select({
        total: sql<number>`count(*)::int`,
        recent: sql<number>`count(*) filter (where ${users.createdAt} >= current_timestamp - interval '30 days')::int`,
      }).from(users),
    db.select({ recent: sql<number>`count(*)::int` })
      .from(termRevisions)
      .where(sql`${termRevisions.createdAt} >= current_timestamp - interval '30 days'`),
    db.select({ day: termDay, count: sql<number>`count(*)::int` })
      .from(terms).where(and(inWindow(terms.createdAt), visibleTerms)).groupBy(termDay).orderBy(termDay),
    isPublic
      ? Promise.resolve(null)
      : db.select({ day: userDay, count: sql<number>`count(*)::int` })
        .from(users).where(inWindow(users.createdAt)).groupBy(userDay).orderBy(userDay),
    db.select({ day: revisionDay, count: sql<number>`count(*)::int` })
      .from(termRevisions).where(inWindow(termRevisions.createdAt)).groupBy(revisionDay).orderBy(revisionDay),
    db.select({ name: categoryTerms.name, ...groupFields(categoryTerms) })
      .from(categoryTerms).groupBy(categoryTerms.name).orderBy(sql`count(*) desc`, categoryTerms.name),
    db.select({ name: domainTerms.name, ...groupFields(domainTerms) })
      .from(domainTerms).groupBy(domainTerms.name).orderBy(sql`count(*) desc`, domainTerms.name),
    isPublic
      ? Promise.resolve(null)
      : db.select({ day: visitorDay, count: sql<number>`count(*)::int` })
        .from(userDailyActivity).where(sql`${userDailyActivity.day} >= ${windowStart}`)
        .groupBy(userDailyActivity.day).orderBy(userDailyActivity.day),
    isPublic
      ? Promise.resolve([undefined])
      : db.select({
        today: sql<number>`count(distinct ${userDailyActivity.userId}) filter (where ${userDailyActivity.day} = (current_timestamp at time zone 'Asia/Seoul')::date)::int`,
        recent: sql<number>`count(distinct ${userDailyActivity.userId})::int`,
      }).from(userDailyActivity)
        .where(sql`${userDailyActivity.day} >= ((current_timestamp at time zone 'Asia/Seoul')::date - 29)`),
    withUserActivity ? loadUserActivity(windowStart, inWindow) : Promise.resolve(null),
  ]);

  const totalTerms = numberOf(termTotals?.total);
  const daily = buildDailyStatistics({
    today: reportDay(),
    days,
    totalTerms,
    terms: termDays as DailyCount[],
    revisions: revisionDays as DailyCount[],
    ...(userTotals && userDays ? { totalUsers: numberOf(userTotals.total), users: userDays as DailyCount[] } : {}),
    ...(visitorDays ? { visitors: visitorDays as DailyCount[] } : {}),
  });

  return {
    audience,
    generatedAt: new Date().toISOString(),
    timeZone: REPORT_TIME_ZONE,
    days,
    totals: {
      terms: totalTerms,
      activeTerms: numberOf(termTotals?.active),
      revisions30d: numberOf(revisionTotals?.recent),
      terms30d: numberOf(termTotals?.recent),
      ...(userTotals ? { users: numberOf(userTotals.total), users30d: numberOf(userTotals.recent) } : {}),
      ...(visitorTotals ? { visitorsToday: numberOf(visitorTotals.today), visitors30d: numberOf(visitorTotals.recent) } : {}),
    },
    daily,
    categories: normalizeGroups(categoryRows, audience),
    domains: normalizeGroups(domainRows, audience),
    ...(userActivityRows ? { userActivity: userActivityRows } : {}),
  };
}

async function loadUserActivity(windowStart: SQL, inWindow: (column: unknown) => SQL): Promise<UserActivityRow[]> {
  // 활동 원천마다 먼저 사용자별로 접은 뒤 붙인다. 원천 테이블을 그대로 users에 조인하면
  // 리비전 수 × 댓글 수만큼 행이 불어나 count가 서로 곱해진다.
  const rows = await getDb().execute<{
    user_id: string; name: string; email: string; role: UserActivityRow["role"];
    visit_days: number; last_seen_at: Date | string | null;
    terms_created: number; term_edits: number; comments: number; wiki_edits: number;
  }>(sql`
    with visits as (
      select ${userDailyActivity.userId} as user_id, count(*)::int as visit_days, max(${userDailyActivity.lastSeenAt}) as last_seen_at
      from ${userDailyActivity} where ${userDailyActivity.day} >= ${windowStart} group by 1
    ), revisions as (
      select ${termRevisions.authorId} as user_id,
        count(*) filter (where ${termRevisions.revisionNumber} = 1)::int as terms_created,
        count(*) filter (where ${termRevisions.revisionNumber} > 1)::int as term_edits
      from ${termRevisions} where ${termRevisions.authorId} is not null and ${inWindow(termRevisions.createdAt)} group by 1
    ), comments as (
      select ${termComments.authorId} as user_id, count(*)::int as comments
      from ${termComments} where ${termComments.authorId} is not null and ${termComments.deletedAt} is null and ${inWindow(termComments.createdAt)} group by 1
    ), wiki as (
      select ${wikiPageRevisions.authorId} as user_id, count(*)::int as wiki_edits
      from ${wikiPageRevisions} where ${wikiPageRevisions.authorId} is not null and ${inWindow(wikiPageRevisions.createdAt)} group by 1
    )
    select ${users.id} as user_id, ${users.name} as name, ${users.email} as email, ${users.role} as role,
      coalesce(v.visit_days, 0) as visit_days, v.last_seen_at,
      coalesce(r.terms_created, 0) as terms_created, coalesce(r.term_edits, 0) as term_edits,
      coalesce(c.comments, 0) as comments, coalesce(w.wiki_edits, 0) as wiki_edits
    from ${users}
    left join visits v on v.user_id = ${users.id}
    left join revisions r on r.user_id = ${users.id}
    left join comments c on c.user_id = ${users.id}
    left join wiki w on w.user_id = ${users.id}
    where v.user_id is not null or r.user_id is not null or c.user_id is not null or w.user_id is not null
    order by coalesce(r.terms_created, 0) + coalesce(r.term_edits, 0) + coalesce(c.comments, 0) + coalesce(w.wiki_edits, 0) desc,
      coalesce(v.visit_days, 0) desc, v.last_seen_at desc nulls last, ${users.name}
    limit ${USER_ACTIVITY_LIMIT}
  `);
  return [...rows].map((row) => ({
    userId: row.user_id,
    name: row.name,
    email: row.email,
    role: row.role,
    visitDays: numberOf(row.visit_days),
    lastSeenAt: row.last_seen_at == null ? null : new Date(row.last_seen_at).toISOString(),
    termsCreated: numberOf(row.terms_created),
    termEdits: numberOf(row.term_edits),
    comments: numberOf(row.comments),
    wikiEdits: numberOf(row.wiki_edits),
  }));
}
