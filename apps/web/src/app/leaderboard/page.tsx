import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { LevelBadge, LevelProgressBar, ProgressBar, RankMark, TierEmblem, TierLabel, UserAvatar } from "@/components/gamification";
import { HelpTip } from "@/components/help-tip";
import { seoulDay } from "@/lib/activity/visit-throttle";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isSeasonKind, parseSeason, SEASON_KIND_LABELS, SEASON_KINDS, shiftSeason, currentSeason, type Season } from "@/lib/gamification/periods";
import {
  CHALLENGER_SLOTS,
  GRANDMASTER_SLOTS,
  LEVEL_STEP,
  SEASON_MULTIPLIER,
  TIER_LABELS,
  TIERS,
  tierFloor,
  tierStanding,
  XP_RULES,
  type SeasonKind,
  type TierKey,
} from "@/lib/gamification/rules";
import { getLeaderboard, type KindTally, type LeaderboardEntry, type LeaderboardView } from "@/lib/gamification/xp";
import { cx } from "@/lib/ui/format";

export const metadata = { title: "리더보드" };
export const dynamic = "force-dynamic";

const VIEWS: ReadonlyArray<{ key: LeaderboardView; label: string }> = [
  ...SEASON_KINDS.map((kind) => ({ key: kind, label: SEASON_KIND_LABELS[kind] })),
  { key: "all", label: "누적" },
];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function viewOf(value: string | undefined): LeaderboardView {
  return value === "all" || isSeasonKind(value) ? value : "month";
}

function hrefFor(view: LeaderboardView, season?: Season) {
  return { pathname: "/leaderboard", query: season ? { view, season: season.key } : { view } };
}

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const view = viewOf(first(params.view));
  const today = seoulDay();
  const season = view === "all" ? null : parseSeason(view, first(params.season), today);
  const board = await getLeaderboard(view, season, user.id);
  const me = board.entries.find((entry) => entry.user.id === user.id) ?? null;
  const isCurrent = season ? season.key === currentSeason(season.kind, today).key : true;
  const podium = board.entries.filter((entry) => entry.rank <= 3).slice(0, 3);

  return (
    <AppShell user={user} title="리더보드" current="leaderboard" roomy>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <p aria-hidden className="text-xl font-semibold tracking-tight text-ink lg:hidden">리더보드</p>
        <nav aria-label="순위 기간" className="flex rounded-lg border border-line bg-panel p-1">
          {VIEWS.map((item) => (
            <Link
              key={item.key}
              href={hrefFor(item.key)}
              aria-current={item.key === view ? "page" : undefined}
              className={item.key === view ? "rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-on" : "rounded-md px-3 py-1.5 text-xs text-ink-2 hover:bg-panel-2"}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {season && (
          <div className="ml-auto flex items-center gap-1" aria-label="시즌 이동">
            <Link href={hrefFor(season.kind, shiftSeason(season, -1))} className="btn-quiet btn-sm" aria-label="이전 시즌">‹</Link>
            <span className="min-w-[7.5rem] text-center text-sm font-semibold tabular-nums text-ink">{season.label}</span>
            {isCurrent
              ? <span className="btn-quiet btn-sm pointer-events-none opacity-40" aria-hidden>›</span>
              : <Link href={hrefFor(season.kind, shiftSeason(season, 1))} className="btn-quiet btn-sm" aria-label="다음 시즌">›</Link>}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <MyCard
          name={user.name || user.email}
          userId={user.id}
          entry={me}
          viewerLevel={board.viewerLevel}
          season={season}
          isCurrent={isCurrent}
          canEdit={user.role !== "viewer"}
        />
        <Podium entries={podium} season={season} />
      </div>

      <section className="mt-6" aria-labelledby="ranking-heading">
        <div className="mb-3 flex items-center gap-1.5">
          <h2 id="ranking-heading" className="text-base font-semibold text-ink">
            {season ? `${season.label} 순위` : "누적 순위"}
          </h2>
          <HelpTip text={season
            ? "시즌 안에 얻은 경험치로 순위와 티어를 매깁니다. 변동은 직전 시즌 순위와 비교한 값입니다."
            : "가입 후 지금까지 쌓은 경험치로 순위를 매깁니다. 레벨도 누적 경험치로 정해집니다."} />
          <span className="ml-auto text-xs text-ink-3">{board.entries.length.toLocaleString("ko-KR")}명 참여</span>
        </div>
        <RankingTable entries={board.entries} season={season} viewerId={user.id} />
      </section>

      {season && board.entries.length > 0 && <TierDistribution entries={board.entries} />}

      <Rules kind={season?.kind ?? "month"} />
    </AppShell>
  );
}

function MyCard({
  name,
  userId,
  entry,
  viewerLevel,
  season,
  isCurrent,
  canEdit,
}: {
  name: string;
  userId: string;
  entry: LeaderboardEntry | null;
  viewerLevel: LeaderboardEntry["level"];
  season: Season | null;
  isCurrent: boolean;
  canEdit: boolean;
}) {
  const standing = season ? entry?.standing ?? tierStanding(0, season.kind, null) : null;
  return (
    <section className="card flex flex-col gap-4 p-5" aria-labelledby="my-standing-heading">
      <div className="flex items-center gap-3">
        <UserAvatar name={name} />
        <div className="min-w-0 flex-1">
          <h2 id="my-standing-heading" className="text-xs font-medium text-ink-3">내 기록</h2>
          <Link href={`/u/${userId}`} className="link truncate text-sm font-semibold">{name}</Link>
        </div>
        <LevelBadge level={viewerLevel.level} />
      </div>
      <div>
        <div className="mb-1 flex items-baseline justify-between text-[11px] text-ink-3">
          <span>누적 {viewerLevel.totalXp.toLocaleString("ko-KR")} XP</span>
          <span>Lv.{viewerLevel.level + 1}까지 {viewerLevel.toNext.toLocaleString("ko-KR")} XP</span>
        </div>
        <LevelProgressBar level={viewerLevel} />
      </div>

      {standing && season ? (
        <div className="rounded-lg border border-line bg-panel-2/60 p-3">
          <div className="flex items-center gap-3">
            <TierEmblem tier={standing.tier} size={44} />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-ink">{standing.label}</p>
              <p className="text-xs text-ink-2">
                {(entry?.xp ?? 0).toLocaleString("ko-KR")} XP
                {entry ? ` · ${entry.rank}위` : " · 순위 없음"}
              </p>
            </div>
          </div>
          {standing.next ? (
            <div className="mt-3">
              <ProgressBar ratio={standing.progress} tier={standing.tier} label={`${standing.next.label}까지 진행률`} />
              <p className="mt-1 text-[11px] text-ink-3">{standing.next.label}까지 {standing.next.xpNeeded.toLocaleString("ko-KR")} XP</p>
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-ink-3">
              마스터 이상은 순위로 정해집니다 · 1위 챌린저, {CHALLENGER_SLOTS + 1}~{CHALLENGER_SLOTS + GRANDMASTER_SLOTS}위 그랜드마스터
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-ink-3">{entry ? `누적 ${entry.rank}위` : "아직 경험치가 없습니다."}</p>
      )}

      {!entry && isCurrent && canEdit && (
        <p className="text-xs text-ink-2">
          <Link href="/contribute" className="link">함께 정리</Link>에서 빈 항목을 채우거나 <Link href="/new" className="link">용어를 등록</Link>하면 바로 순위에 오릅니다.
        </p>
      )}
    </section>
  );
}

// 1위를 가운데, 2위를 왼쪽, 3위를 오른쪽에 둔다. order로 바꾸면 한두 명뿐일 때 1위가 왼쪽 칸에 붙는다.
const PODIUM_PLACE = ["col-start-2 row-start-1", "col-start-1 row-start-1", "col-start-3 row-start-1"];

function Podium({ entries, season }: { entries: LeaderboardEntry[]; season: Season | null }) {
  if (entries.length === 0) {
    return (
      <section className="card grid min-h-40 place-items-center p-6 text-center" aria-label="상위 3명">
        <p className="text-sm text-ink-3">{season ? `${season.label}에는 아직 기록된 활동이 없습니다.` : "아직 기록된 활동이 없습니다."}</p>
      </section>
    );
  }
  return (
    <section className="grid grid-cols-3 items-end gap-2 sm:gap-3" aria-label="상위 3명">
      {entries.map((entry, index) => {
        const tier: TierKey = entry.standing?.tier ?? "unranked";
        const top = index === 0;
        return (
          <Link
            key={entry.user.id}
            href={`/u/${entry.user.id}`}
            className={cx(
              "card group flex min-w-0 flex-col items-center gap-1.5 px-2 text-center transition-colors hover:border-line-strong sm:px-4",
              top ? "py-6" : "py-4",
              PODIUM_PLACE[index],
            )}
          >
            <RankMark rank={entry.rank} />
            {entry.standing ? <TierEmblem tier={tier} size={top ? 64 : 48} /> : <UserAvatar name={entry.user.name} size="lg" />}
            <span className="w-full truncate text-sm font-semibold text-ink group-hover:underline">{entry.user.name}</span>
            <span className="flex flex-wrap items-center justify-center gap-1 text-[11px] text-ink-3">
              <LevelBadge level={entry.level.level} />
              {entry.standing && <span className="whitespace-nowrap">{entry.standing.label}</span>}
            </span>
            <span className="text-base font-semibold tabular-nums text-ink">{entry.xp.toLocaleString("ko-KR")} <span className="text-[11px] font-normal text-ink-3">XP</span></span>
          </Link>
        );
      })}
      {/* 참여자가 한두 명이면 1위 카드만 가운데 떠 있고 양옆이 비어 화면이 기운 것처럼
          보였다. 빈 자리도 시상대 모양을 지키고, 다음 순위가 열려 있다는 것을 알린다. */}
      {[1, 2].filter((index) => index >= entries.length).map((index) => (
        <div
          key={`empty-${index}`}
          className={cx("flex min-h-40 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line px-2 py-4 text-center", PODIUM_PLACE[index])}
        >
          <RankMark rank={index + 1} className="opacity-50" />
          <span className="text-xs text-ink-3">아직 비어 있습니다</span>
        </div>
      ))}
    </section>
  );
}

function RankChange({ entry }: { entry: LeaderboardEntry }) {
  if (entry.previousRank === null) return <span className="rounded bg-info-soft px-1.5 py-0.5 text-[10px] font-semibold text-info">NEW</span>;
  const delta = entry.previousRank - entry.rank;
  if (delta === 0) return <span className="text-xs text-ink-3" aria-label="변동 없음">–</span>;
  return delta > 0
    ? <span className="text-xs font-medium tabular-nums text-ok" aria-label={`${delta}계단 상승`}>▲{delta}</span>
    : <span className="text-xs font-medium tabular-nums text-danger" aria-label={`${-delta}계단 하락`}>▼{-delta}</span>;
}

const ACTIVITY_GROUPS: ReadonlyArray<{ label: string; kinds: ReadonlyArray<keyof KindTally> }> = [
  { label: "등록", kinds: ["term_create"] },
  { label: "편집", kinds: ["term_edit"] },
  { label: "위키", kinds: ["wiki_create", "wiki_edit"] },
  { label: "댓글", kinds: ["comment"] },
  { label: "관계", kinds: ["relation_propose"] },
  { label: "검토", kinds: ["relation_review", "candidate_review", "duplicate_review"] },
];

function ActivitySummary({ kinds }: { kinds: KindTally }) {
  const parts = ACTIVITY_GROUPS
    .map((group) => ({ label: group.label, count: group.kinds.reduce((sum, kind) => sum + kinds[kind].count, 0) }))
    .filter((part) => part.count > 0);
  if (parts.length === 0) return <span className="text-xs text-ink-3">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {parts.map((part) => (
        <span key={part.label} className="rounded-md bg-panel-2 px-1.5 py-0.5 text-[11px] text-ink-2">
          {part.label} <span className="font-medium tabular-nums text-ink">{part.count.toLocaleString("ko-KR")}</span>
        </span>
      ))}
    </span>
  );
}

function RankingTable({ entries, season, viewerId }: { entries: LeaderboardEntry[]; season: Season | null; viewerId: string }) {
  const columns = season ? 6 : 5;
  return (
    <div className="card overflow-x-auto">
      {/* 좁은 화면에서는 변동·활동 열을 접는다. 최소 폭으로 가로 스크롤을 만들면 390px 화면에서
          경험치 열이 화면 밖으로 밀려 순위표의 핵심 숫자가 안 보였다. */}
      <table className="w-full border-collapse text-left text-sm md:min-w-[760px]">
        <thead>
          <tr className="border-b border-line bg-panel-2 text-xs text-ink-3">
            <th scope="col" className="w-12 px-2 py-3 text-center font-medium sm:w-16 sm:px-4">순위</th>
            {season && <th scope="col" className="hidden w-14 px-2 py-3 text-center font-medium sm:table-cell">변동</th>}
            <th scope="col" className="px-3 py-3 font-medium">사용자</th>
            <th scope="col" className="px-3 py-3 font-medium">{season ? "티어" : "레벨"}</th>
            <th scope="col" className="px-3 py-3 text-right font-medium">경험치</th>
            <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">활동</th>
          </tr>
        </thead>
        <tbody>
          {entries.length === 0 && (
            <tr><td colSpan={columns} className="px-4 py-10 text-center text-xs text-ink-3">이 기간에 기록된 활동이 없습니다.</td></tr>
          )}
          {entries.map((entry) => {
            const mine = entry.user.id === viewerId;
            return (
              <tr key={entry.user.id} className={cx("border-b border-line last:border-0", mine && "bg-brand-soft/40")} aria-current={mine ? "true" : undefined}>
                <td className="px-2 py-2.5 text-center sm:px-4"><RankMark rank={entry.rank} /></td>
                {season && <td className="hidden px-2 py-2.5 text-center sm:table-cell"><RankChange entry={entry} /></td>}
                <td className="px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="hidden sm:inline"><UserAvatar name={entry.user.name} size="sm" /></span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5">
                        <Link href={`/u/${entry.user.id}`} className="link truncate font-medium">{entry.user.name}</Link>
                        {mine && <span className="text-[10px] font-medium text-brand">나</span>}
                      </p>
                      {entry.user.groups.length > 0 && <p className="truncate text-[11px] text-ink-3">{entry.user.groups.join(", ")}</p>}
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  {entry.standing
                    ? <span className="flex items-center gap-2"><TierLabel standing={entry.standing} size={22} /><LevelBadge level={entry.level.level} className="hidden sm:inline-flex" /></span>
                    : (
                      <span className="flex items-center gap-2">
                        <LevelBadge level={entry.level.level} />
                        <LevelProgressBar level={entry.level} className="hidden w-20 sm:block" />
                      </span>
                    )}
                </td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-ink">{entry.xp.toLocaleString("ko-KR")}</td>
                <td className="hidden px-4 py-2.5 md:table-cell"><ActivitySummary kinds={entry.kinds} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const DISTRIBUTION_ORDER: TierKey[] = ["challenger", "grandmaster", "master", ...TIERS.filter((tier) => tier.divisions).map((tier) => tier.key).reverse()];

function TierDistribution({ entries }: { entries: LeaderboardEntry[] }) {
  const counts = new Map<TierKey, number>();
  for (const entry of entries) if (entry.standing) counts.set(entry.standing.tier, (counts.get(entry.standing.tier) ?? 0) + 1);
  return (
    <section className="mt-6" aria-labelledby="tier-distribution-heading">
      <h2 id="tier-distribution-heading" className="mb-3 text-base font-semibold text-ink">티어 분포</h2>
      <ul className="flex flex-wrap gap-2">
        {DISTRIBUTION_ORDER.map((tier) => {
          const count = counts.get(tier) ?? 0;
          return (
            <li key={tier} className={cx("card flex items-center gap-2 px-3 py-2", count === 0 && "opacity-50")}>
              <TierEmblem tier={tier} size={22} />
              <span className="text-xs text-ink-2">{TIER_LABELS[tier]}</span>
              <span className="text-sm font-semibold tabular-nums text-ink">{count}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Rules({ kind }: { kind: SeasonKind }) {
  const ladder = TIERS.filter((tier) => tier.divisions);
  const master = TIERS.find((tier) => tier.key === "master")!;
  return (
    <details className="card mt-6 p-5 [&_summary::-webkit-details-marker]:hidden" id="rules">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-ink">
        경험치·레벨·티어 규칙
        <span className="text-xs font-normal text-ink-3">펼치기</span>
      </summary>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-medium text-ink-3">경험치</h3>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-3">
                <th scope="col" className="py-2 font-medium">활동</th>
                <th scope="col" className="py-2 text-right font-medium">XP</th>
                <th scope="col" className="py-2 text-right font-medium">하루 한도</th>
              </tr>
            </thead>
            <tbody>
              {XP_RULES.map((rule) => (
                <tr key={rule.kind} className="border-b border-line last:border-0">
                  <td className="py-2">
                    <p className="text-ink">{rule.label}</p>
                    <p className="text-[11px] text-ink-3">{rule.note}</p>
                  </td>
                  <td className="py-2 text-right font-semibold tabular-nums text-ink">+{rule.xp}</td>
                  <td className="py-2 text-right tabular-nums text-ink-2">{rule.dailyCap}건</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
            날짜는 서울 기준입니다. 한도를 넘긴 활동도 활동 내역에는 남지만 경험치는 0입니다. API 키로 만든 변경은 그 키를 만든 사람의 경험치로 셉니다.
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-medium text-ink-3">{SEASON_KIND_LABELS[kind]} 티어 기준</h3>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
            {ladder.map((tier) => (
              <li key={tier.key} className="flex items-center gap-2">
                <TierEmblem tier={tier.key} size={20} />
                <span className="text-ink">{tier.label}</span>
                <span className="ml-auto tabular-nums text-ink-2">{tierFloor(tier, kind).toLocaleString("ko-KR")}+</span>
              </li>
            ))}
            <li className="flex items-center gap-2">
              <TierEmblem tier="master" size={20} />
              <span className="text-ink">{master.label}</span>
              <span className="ml-auto tabular-nums text-ink-2">{tierFloor(master, kind).toLocaleString("ko-KR")}+</span>
            </li>
          </ul>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
            아이언~다이아몬드는 구간을 4단계(4 → 1)로 나눕니다. 마스터 기준을 넘긴 사람 중 1위는 챌린저,
            {` ${CHALLENGER_SLOTS + 1}~${CHALLENGER_SLOTS + GRANDMASTER_SLOTS}`}위는 그랜드마스터입니다.
            기준은 월간 값에 개월 수(분기 ×{SEASON_MULTIPLIER.quarter}, 연간 ×{SEASON_MULTIPLIER.year})를 곱합니다.
          </p>
          <h3 className="mb-1 mt-4 text-xs font-medium text-ink-3">레벨</h3>
          <p className="text-[11px] leading-relaxed text-ink-3">
            누적 경험치로 정해지고 시즌이 바뀌어도 줄지 않습니다. 레벨 L에서 다음 레벨까지 {LEVEL_STEP}×L XP가 필요합니다
            (Lv.2 {LEVEL_STEP}, Lv.5 {(LEVEL_STEP / 2) * 5 * 4}, Lv.10 {((LEVEL_STEP / 2) * 10 * 9).toLocaleString("ko-KR")} XP).
          </p>
        </div>
      </div>
    </details>
  );
}
