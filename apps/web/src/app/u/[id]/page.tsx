import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { LevelBadge, LevelProgressBar, ProgressBar, TierEmblem, UserAvatar } from "@/components/gamification";
import { HelpTip } from "@/components/help-tip";
import { seoulDay } from "@/lib/activity/visit-throttle";
import { isUuid } from "@/lib/api-error";
import { getCurrentUser } from "@/lib/auth/current-user";
import { activityStreaks, buildActivityCalendar } from "@/lib/gamification/activity-calendar";
import { CURRENT_SEASON_LABELS } from "@/lib/gamification/periods";
import { CHALLENGER_SLOTS, GRANDMASTER_SLOTS, XP_RULES, xpRule } from "@/lib/gamification/rules";
import {
  ACTIVITY_MAX,
  ACTIVITY_PAGE_SIZE,
  getDailyXp,
  getGameProfile,
  listXpActivity,
  type GameProfile,
  type SeasonStanding,
  type TermRef,
  type XpActivity,
} from "@/lib/gamification/xp";
import { ActivityCalendarChart } from "./activity-calendar-chart";

export const metadata = { title: "활동 프로필" };
export const dynamic = "force-dynamic";

const ROLE_LABELS: Record<GameProfile["user"]["role"], string> = { admin: "관리자", editor: "편집자", viewer: "뷰어" };

const TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });
const DAY_HEADING_FORMAT = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "short" });

function limitOf(value: string | string[] | undefined): number {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  if (!Number.isFinite(parsed) || parsed < ACTIVITY_PAGE_SIZE) return ACTIVITY_PAGE_SIZE;
  return Math.min(ACTIVITY_MAX, Math.floor(parsed / ACTIVITY_PAGE_SIZE) * ACTIVITY_PAGE_SIZE);
}

export default async function UserProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  if (!isUuid(id)) notFound();
  const limit = limitOf((await searchParams).limit);
  const today = seoulDay();
  const [profile, daily, activity] = await Promise.all([
    getGameProfile(id, today),
    getDailyXp(id, today),
    listXpActivity(id, limit),
  ]);
  if (!profile) notFound();

  const isSelf = user.id === profile.user.id;
  // 이메일은 본인과 관리자에게만 보인다. 리더보드는 모든 멤버에게 열려 있어, 여기서 이메일을
  // 그리면 활동한 사람 전원의 주소 목록이 된다.
  const subtitle = profile.user.groups.length > 0
    ? profile.user.groups.join(", ")
    : isSelf || user.role === "admin" ? profile.user.email : null;
  const calendar = buildActivityCalendar(daily, today);
  const streaks = activityStreaks(daily, today);

  return (
    <AppShell user={user} title={isSelf ? "내 활동" : `${profile.user.name} · 활동`} current="leaderboard" roomy>
      <nav className="mb-5 text-xs text-ink-3" aria-label="위치">
        <Link href="/leaderboard" className="link">리더보드</Link>
        <span className="mx-1.5">/</span>
        <span>{profile.user.name}</span>
      </nav>

      <section className="card flex flex-col gap-5 p-5 sm:flex-row sm:items-center" aria-label="프로필">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <UserAvatar name={profile.user.name} size="lg" />
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight text-ink">
              {profile.user.name}
              {isSelf && <span className="chip chip-on">나</span>}
            </h2>
            {subtitle && <p className="truncate text-xs text-ink-3">{subtitle}</p>}
            <p className="mt-1 text-[11px] text-ink-3">
              {ROLE_LABELS[profile.user.role]} · {profile.user.joinedAt.slice(0, 10)} 가입
              {profile.overallRank !== null && <> · 누적 {profile.overallRank}위</>}
            </p>
          </div>
        </div>
        <div className="w-full sm:w-72">
          <div className="flex items-end justify-between gap-2">
            <p className="text-3xl font-bold tabular-nums tracking-tight text-ink">
              <span className="mr-1 text-sm font-semibold text-ink-3">Lv.</span>{profile.level.level}
            </p>
            <p className="text-right text-xs text-ink-2">
              누적 <span className="font-semibold tabular-nums text-ink">{profile.level.totalXp.toLocaleString("ko-KR")}</span> XP
            </p>
          </div>
          <LevelProgressBar level={profile.level} className="mt-2 h-2" />
          <p className="mt-1 text-[11px] text-ink-3">
            Lv.{profile.level.level + 1}까지 {profile.level.toNext.toLocaleString("ko-KR")} XP
            ({profile.level.intoLevel.toLocaleString("ko-KR")} / {profile.level.levelSpan.toLocaleString("ko-KR")})
          </p>
        </div>
      </section>

      <section className="mt-4 grid gap-3 md:grid-cols-3" aria-label="시즌 티어">
        {profile.seasons.map((season) => <SeasonCard key={season.season.kind} season={season} />)}
      </section>

      <section className="card mt-4 p-5" aria-labelledby="calendar-heading">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 id="calendar-heading" className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            최근 1년 활동
            <HelpTip text="하루에 얻은 경험치로 칸을 칠합니다. 날짜는 서울 기준입니다." />
          </h2>
          <dl className="ml-auto flex gap-4 text-xs text-ink-3">
            <Stat label="활동한 날" value={`${streaks.activeDays}일`} />
            <Stat label="연속 기여" value={`${streaks.current}일`} />
            <Stat label="최장 연속" value={`${streaks.longest}일`} />
          </dl>
        </div>
        <ActivityCalendarChart calendar={calendar} />
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="card p-5" aria-labelledby="activity-heading" id="activity">
          <h2 id="activity-heading" className="mb-4 text-sm font-semibold text-ink">활동 내역</h2>
          <ActivityFeed items={activity.items} />
          {activity.hasMore && limit < ACTIVITY_MAX && (
            <div className="mt-4 text-center">
              <Link href={{ pathname: `/u/${profile.user.id}`, query: { limit: limit + ACTIVITY_PAGE_SIZE }, hash: "activity" }} scroll={false} className="btn-ghost btn-sm">
                이전 활동 더 보기
              </Link>
            </div>
          )}
        </section>

        <section className="card h-fit p-5" aria-labelledby="breakdown-heading">
          <h2 id="breakdown-heading" className="mb-3 text-sm font-semibold text-ink">활동별 경험치 · 누적</h2>
          <Breakdown profile={profile} />
        </section>
      </div>
    </AppShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-1">
      <dt>{label}</dt>
      <dd className="font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function SeasonCard({ season }: { season: SeasonStanding }) {
  const { standing } = season;
  return (
    <Link
      href={{ pathname: "/leaderboard", query: { view: season.season.kind } }}
      className="card group flex flex-col gap-3 p-4 transition-colors hover:border-line-strong"
    >
      <p className="text-xs text-ink-3">{CURRENT_SEASON_LABELS[season.season.kind]} · {season.season.label}</p>
      <div className="flex items-center gap-3">
        <TierEmblem tier={standing.tier} size={48} />
        <div className="min-w-0">
          <p className="text-lg font-semibold text-ink group-hover:underline">{standing.label}</p>
          <p className="text-xs text-ink-2">
            {season.xp.toLocaleString("ko-KR")} XP
            {season.rank !== null ? ` · ${season.rank}위 / ${season.participants}명` : ""}
          </p>
        </div>
      </div>
      {standing.next ? (
        <div>
          <ProgressBar ratio={standing.progress} tier={standing.tier} label={`${standing.next.label}까지 진행률`} />
          <p className="mt-1 text-[11px] text-ink-3">{standing.next.label}까지 {standing.next.xpNeeded.toLocaleString("ko-KR")} XP</p>
        </div>
      ) : (
        <p className="text-[11px] text-ink-3">1위 챌린저 · {CHALLENGER_SLOTS + 1}~{CHALLENGER_SLOTS + GRANDMASTER_SLOTS}위 그랜드마스터</p>
      )}
    </Link>
  );
}

function Breakdown({ profile }: { profile: GameProfile }) {
  const max = Math.max(1, ...XP_RULES.map((rule) => profile.kinds[rule.kind].xp));
  return (
    <ul className="space-y-3">
      {XP_RULES.map((rule) => {
        const tally = profile.kinds[rule.kind];
        return (
          <li key={rule.kind}>
            <div className="mb-1 flex items-baseline gap-2 text-xs">
              <span className={tally.count > 0 ? "text-ink" : "text-ink-3"}>{rule.label}</span>
              <span className="text-ink-3">{tally.count.toLocaleString("ko-KR")}건</span>
              <span className="ml-auto font-semibold tabular-nums text-ink">{tally.xp.toLocaleString("ko-KR")} XP</span>
            </div>
            <ProgressBar ratio={tally.xp / max} label={`${rule.label} 경험치 비중`} />
          </li>
        );
      })}
    </ul>
  );
}

function TermLink({ term, hash }: { term: TermRef | null; hash?: string }) {
  if (!term) return <span className="text-ink-3">삭제된 용어</span>;
  return <Link href={`/g/${term.slug}${hash ? `#${hash}` : ""}`} className="link">{term.name}</Link>;
}

function subjectOf(item: XpActivity): ReactNode {
  switch (item.kind) {
    case "term_create":
    case "term_edit":
      return <TermLink term={item.term} />;
    case "comment":
      return <TermLink term={item.term} hash={item.commentId ? `comment-${item.commentId}` : undefined} />;
    case "wiki_create":
    case "wiki_edit":
      return item.wiki ? <Link href={`/w/${item.wiki.slug}`} className="link">{item.wiki.title}</Link> : <span className="text-ink-3">삭제된 문서</span>;
    case "relation_propose":
    case "relation_review":
      return <><TermLink term={item.term} /> <span className="text-ink-3">→</span> <TermLink term={item.otherTerm} /></>;
    case "duplicate_review":
      return <><TermLink term={item.term} /> <span className="text-ink-3">↔</span> <TermLink term={item.otherTerm} /></>;
    case "candidate_review":
      return (
        <>
          <span className="text-ink">“{item.candidate ?? "삭제된 후보"}”</span>
          {item.otherTerm && <> <span className="text-ink-3">→</span> <TermLink term={item.otherTerm} /></>}
        </>
      );
  }
}

function ActivityFeed({ items }: { items: XpActivity[] }) {
  if (items.length === 0) return <p className="py-6 text-center text-xs text-ink-3">아직 기록된 활동이 없습니다.</p>;
  const days: Array<{ day: string; items: XpActivity[] }> = [];
  for (const item of items) {
    const day = seoulDay(new Date(item.at));
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1)!.items.push(item);
  }
  return (
    <div className="space-y-5">
      {days.map((group) => (
        <div key={group.day}>
          <h3 className="mb-2 flex items-baseline gap-2 text-xs font-medium text-ink-2">
            {DAY_HEADING_FORMAT.format(new Date(`${group.day}T12:00:00+09:00`))}
            <span className="font-normal text-ink-3">+{group.items.reduce((sum, item) => sum + item.xp, 0).toLocaleString("ko-KR")} XP</span>
          </h3>
          <ol className="relative ml-1.5 border-l border-line pl-4">
            {group.items.map((item, index) => (
              <li key={`${item.at}-${item.kind}-${index}`} className="relative flex items-baseline gap-2 pb-2.5 text-sm last:pb-0">
                <span aria-hidden className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full border-2 border-panel bg-line-strong" />
                <span className="w-11 shrink-0 font-mono text-[11px] text-ink-3">{TIME_FORMAT.format(new Date(item.at))}</span>
                <span className="min-w-0 flex-1 break-words">
                  <span className="mr-1.5 text-xs font-medium text-ink-2">{xpRule(item.kind).label}</span>
                  {subjectOf(item)}
                </span>
                {item.capped
                  ? <span className="shrink-0 text-[11px] text-ink-3" title="하루 한도를 넘긴 활동은 경험치가 없습니다.">한도 초과</span>
                  : <span className="shrink-0 text-xs font-semibold tabular-nums text-ok">+{item.xp}</span>}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}
