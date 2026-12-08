import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { HelpTip } from "@/components/help-tip";
import { CumulativeChart, DailyGrowthChart, DailyVisitorsChart, RevisionActivityChart } from "@/components/statistics-charts";
import { getPlatformStatistics } from "@/lib/admin/statistics";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listBusinessCategories } from "@/lib/terms/categories";
import { GroupStatisticsTable } from "./group-statistics-table";
import { UserActivityTable } from "./user-activity-table";

export const metadata = { title: "플랫폼 통계" };
export const dynamic = "force-dynamic";

const PERIODS = [30, 90, 180] as const;

function periodOf(value: string | string[] | undefined): 30 | 90 | 180 {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return PERIODS.includes(parsed as 30 | 90 | 180) ? parsed as 30 | 90 | 180 : 30;
}

export default async function StatisticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();

  const period = periodOf((await searchParams).days);
  const [statistics, categories] = await Promise.all([getPlatformStatistics({
    days: period,
    audience: user ? "member" : "public",
    includeUserActivity: user?.role === "admin",
  }), listBusinessCategories()]);
  const categoryLabels = Object.fromEntries(categories.map((category) => [category.key, category.label]));
  const activeRate = statistics.totals.terms > 0
    ? Math.round((statistics.totals.activeTerms / statistics.totals.terms) * 100)
    : 0;

  return (
    <AppShell user={user} title="플랫폼 통계" current="statistics" wide>
      <div className="min-h-0 flex-1 overflow-auto p-4 lg:p-6">
        {/* 기간 탭만 담은 띠가 한 줄을 통째로 차지했다. 요약 카드 바로 위, 같은 여백
            안에 둔다. 제목(h1)은 상단 바가 이미 가지고 있어, 좁은 화면에서 보이는 제목은 장식으로만 둔다. */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p aria-hidden className="text-xl font-semibold tracking-tight text-ink lg:hidden">플랫폼 통계</p>
          <nav aria-label="통계 기간" className="ml-auto flex rounded-lg border border-line bg-panel p-1">
            {PERIODS.map((days) => (
              <Link
                key={days}
                href={{ pathname: "/statistics", query: { days } }}
                aria-current={days === period ? "page" : undefined}
                className={days === period ? "rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-on" : "rounded-md px-3 py-1.5 text-xs text-ink-2 hover:bg-panel-2"}
              >
                {days}일
              </Link>
            ))}
          </nav>
        </div>
        <section className={statistics.totals.users !== undefined ? "grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-7" : "grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5"} aria-label="플랫폼 요약">
          <StatCard
            label={statistics.audience === "member" ? "전체 용어" : "공개 용어"}
            value={statistics.totals.terms}
            sub={statistics.audience === "member" ? `공개 ${activeRate}%` : undefined}
            help={statistics.audience === "member" ? "초안을 포함한 전체 용어 수입니다." : "공개된 용어만 셉니다. 초안은 포함하지 않습니다."}
          />
          {statistics.totals.users !== undefined && (
            <StatCard label="전체 사용자" value={statistics.totals.users} sub={`최근 30일 +${statistics.totals.users30d ?? 0}`} />
          )}
          {statistics.totals.visitorsToday !== undefined && (
            <StatCard
              label="오늘 접속자"
              value={statistics.totals.visitorsToday}
              sub={`최근 30일 ${(statistics.totals.visitors30d ?? 0).toLocaleString("ko-KR")}명`}
              help="로그인한 상태로 접속한 사용자를 하루 한 번씩 셉니다."
            />
          )}
          <StatCard label="최근 30일 신규 용어" value={statistics.totals.terms30d} help="용어의 생성일을 기준으로 집계합니다." />
          <StatCard label="최근 30일 편집" value={statistics.totals.revisions30d} help="새로 생성된 리비전 수를 기준으로 집계합니다." />
          <StatCard label="카테고리" value={statistics.categories.length} help="미분류 항목을 포함합니다." />
          <StatCard label="도메인" value={statistics.domains.length} help="하나의 용어가 여러 도메인에 포함될 수 있습니다." />
        </section>

        <div className="mt-6 grid min-w-0 gap-4 xl:grid-cols-2">
          {statistics.audience === "member" && <div className="min-w-0 xl:col-span-2"><DailyVisitorsChart data={statistics.daily} /></div>}
          <DailyGrowthChart data={statistics.daily} />
          <RevisionActivityChart data={statistics.daily} />
          <CumulativeChart data={statistics.daily} value="cumulativeTerms" title={`누적 용어 · ${period}일`} unit="개" />
          {statistics.audience === "member" && (
            <CumulativeChart data={statistics.daily} value="cumulativeUsers" title={`누적 사용자 · ${period}일`} unit="명" />
          )}
        </div>

        {statistics.userActivity && <UserActivityTable rows={statistics.userActivity} days={period} />}

        <GroupStatisticsTable kind="category" rows={statistics.categories} categoryLabels={categoryLabels} showDraft={statistics.audience === "member"} />
        <GroupStatisticsTable kind="domain" rows={statistics.domains} showDraft={statistics.audience === "member"} />

        <footer className="mt-6 flex items-center gap-1.5 border-t border-line pt-4 text-xs text-ink-3">
          <span>마지막 집계 {new Date(statistics.generatedAt).toLocaleString("ko-KR", { timeZone: statistics.timeZone })}</span>
          <HelpTip text={statistics.audience === "member"
            ? `날짜는 ${statistics.timeZone} 기준입니다. 성장 추이는 현재 남아 있는 용어·사용자의 생성일, 편집 활동은 리비전 생성 건수를 기준으로 집계합니다.`
            : `날짜는 ${statistics.timeZone} 기준입니다. 로그인하지 않으면 공개된 용어만 집계하며 사용자 통계는 표시하지 않습니다.`} />
        </footer>
      </div>
    </AppShell>
  );
}

function StatCard({ label, value, sub, help }: { label: string; value: number; sub?: string; help?: string }) {
  return (
    <div className="card px-4 py-4">
      <p className="flex items-center gap-1.5 text-xs font-medium text-ink-3">{label}{help && <HelpTip text={help} />}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-ink">{value.toLocaleString("ko-KR")}</p>
      {sub && <p className="mt-1 text-[11px] text-ink-3">{sub}</p>}
    </div>
  );
}
