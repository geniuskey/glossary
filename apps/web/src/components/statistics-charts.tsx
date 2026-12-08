import type { DailyStatisticsPoint } from "@/lib/admin/statistics-series";
import { HelpTip } from "@/components/help-tip";

const WIDTH = 720;
const HEIGHT = 230;
const LEFT = 44;
const RIGHT = 14;
const TOP = 18;
const BOTTOM = 34;
const PLOT_WIDTH = WIDTH - LEFT - RIGHT;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;

function shortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}.${Number(day)}`;
}

function tickIndexes(length: number): number[] {
  if (length <= 1) return [0];
  return [...new Set([0, Math.round((length - 1) / 3), Math.round(((length - 1) * 2) / 3), length - 1])];
}

/**
 * 건수 축의 눈금 [0, step, 2·step]. 축 꼭대기를 데이터 최댓값이 아니라 마지막 눈금에
 * 맞춘다 — 예전처럼 `Math.round(max * 0.5)`를 중간 눈금으로 쓰면 max=1에서
 * `0, 1, 1`이 겹치고, max=3에서는 "2"라는 글자가 1.5 높이에 그려져 막대를 잘못 읽게 했다.
 */
export function countTicks(max: number): [number, number, number] {
  const step = Math.max(1, Math.ceil(max / 2));
  return [0, step, step * 2];
}

/**
 * 누적 축의 눈금. 바닥을 0에 두면 1,418 → 1,420 같은 변화가 평평한 선이 되므로
 * 최솟값 근처에서 시작하되, 정수 간격을 지켜 눈금 글자가 겹치지 않게 한다
 * (예전 축은 `1,417 / 1,418 / 1,418`처럼 같은 숫자를 두 번 그렸다).
 */
export function cumulativeTicks(min: number, max: number): [number, number, number] {
  const step = Math.max(1, Math.ceil((max - min) / 2));
  const low = Math.max(0, max - step * 2);
  return [low, low + step, low + step * 2];
}

export function DailyGrowthChart({ data }: { data: readonly DailyStatisticsPoint[] }) {
  const showUsers = data.some((point) => point.usersCreated !== undefined);
  const max = Math.max(1, ...data.flatMap((point) => [point.termsCreated, point.usersCreated ?? 0]));
  const top = countTicks(max)[2];
  const groupWidth = PLOT_WIDTH / Math.max(1, data.length);
  const barWidth = Math.max(1, Math.min(7, groupWidth * 0.34));

  return (
    <ChartFrame
      title="일별 신규 등록"
      description={showUsers ? "날짜별 신규 용어와 신규 사용자를 비교합니다." : "날짜별 신규 공개 용어 수입니다."}
      legend={showUsers
        ? [{ label: "신규 용어", className: "bg-brand" }, { label: "신규 사용자", className: "bg-accent" }]
        : [{ label: "신규 용어", className: "bg-brand" }]}
    >
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby="daily-growth-title daily-growth-desc" className="h-auto w-full min-w-[560px]">
        <title id="daily-growth-title">{showUsers ? "일별 신규 용어 및 사용자" : "일별 신규 용어"}</title>
        <desc id="daily-growth-desc">{showUsers ? "선택 기간 동안 날짜별로 등록된 용어와 사용자의 수를 막대로 표시합니다." : "선택 기간 동안 날짜별로 등록된 공개 용어의 수를 막대로 표시합니다."}</desc>
        <Grid max={max} />
        {data.map((point, index) => {
          const center = LEFT + groupWidth * (index + 0.5);
          const termHeight = (point.termsCreated / top) * PLOT_HEIGHT;
          const userHeight = ((point.usersCreated ?? 0) / top) * PLOT_HEIGHT;
          return (
            <g key={point.date}>
              <rect x={center - barWidth - 1} y={TOP + PLOT_HEIGHT - termHeight} width={barWidth} height={termHeight} rx="1.5" className="fill-brand">
                <title>{`${point.date} 신규 용어 ${point.termsCreated}개`}</title>
              </rect>
              {showUsers && (
                <rect x={center + 1} y={TOP + PLOT_HEIGHT - userHeight} width={barWidth} height={userHeight} rx="1.5" className="fill-accent">
                  <title>{`${point.date} 신규 사용자 ${point.usersCreated ?? 0}명`}</title>
                </rect>
              )}
            </g>
          );
        })}
        <DateTicks data={data} />
      </svg>
    </ChartFrame>
  );
}

export function RevisionActivityChart({ data }: { data: readonly DailyStatisticsPoint[] }) {
  const max = Math.max(1, ...data.map((point) => point.revisions));
  const top = countTicks(max)[2];
  const barSpace = PLOT_WIDTH / Math.max(1, data.length);
  const barWidth = Math.max(1, Math.min(12, barSpace * 0.68));

  return (
    <ChartFrame title="일별 편집 활동" description="리비전 생성 건수로 실제 용어 관리 활동을 확인합니다." legend={[
      { label: "편집 리비전", className: "bg-ok" },
    ]}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby="revision-title revision-desc" className="h-auto w-full min-w-[560px]">
        <title id="revision-title">일별 용어 편집 활동</title>
        <desc id="revision-desc">선택 기간 동안 날짜별로 생성된 용어 리비전 수를 막대로 표시합니다.</desc>
        <Grid max={max} />
        {data.map((point, index) => {
          const height = (point.revisions / top) * PLOT_HEIGHT;
          const x = LEFT + barSpace * (index + 0.5) - barWidth / 2;
          return (
            <rect key={point.date} x={x} y={TOP + PLOT_HEIGHT - height} width={barWidth} height={height} rx="1.5" className="fill-ok">
              <title>{`${point.date} 편집 ${point.revisions}건`}</title>
            </rect>
          );
        })}
        <DateTicks data={data} />
      </svg>
    </ChartFrame>
  );
}

export function DailyVisitorsChart({ data }: { data: readonly DailyStatisticsPoint[] }) {
  const max = Math.max(1, ...data.map((point) => point.visitors ?? 0));
  const top = countTicks(max)[2];
  const barSpace = PLOT_WIDTH / Math.max(1, data.length);
  const barWidth = Math.max(1, Math.min(12, barSpace * 0.68));

  return (
    <ChartFrame title="일별 접속자" description="그날 로그인한 상태로 한 번 이상 접속한 사용자 수입니다. 같은 사용자는 하루에 한 번만 셉니다. 비로그인 방문은 포함하지 않습니다." legend={[
      { label: "접속 사용자", className: "bg-accent" },
    ]}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby="visitors-title visitors-desc" className="h-auto w-full min-w-[560px]">
        <title id="visitors-title">일별 접속 사용자</title>
        <desc id="visitors-desc">선택 기간 동안 날짜별로 접속한 사용자 수를 막대로 표시합니다.</desc>
        <Grid max={max} />
        {data.map((point, index) => {
          const value = point.visitors ?? 0;
          const height = (value / top) * PLOT_HEIGHT;
          const x = LEFT + barSpace * (index + 0.5) - barWidth / 2;
          return (
            <rect key={point.date} x={x} y={TOP + PLOT_HEIGHT - height} width={barWidth} height={height} rx="1.5" className="fill-accent">
              <title>{`${point.date} 접속 ${value}명`}</title>
            </rect>
          );
        })}
        <DateTicks data={data} />
      </svg>
    </ChartFrame>
  );
}

export function CumulativeChart({
  data,
  value,
  title,
  unit,
}: {
  data: readonly DailyStatisticsPoint[];
  value: "cumulativeTerms" | "cumulativeUsers";
  title: string;
  unit: string;
}) {
  const values = data.map((point) => point[value] ?? 0);
  const first = values[0] ?? 0;
  const last = values.at(-1) ?? 0;
  const rawMin = values.length > 0 ? Math.min(...values) : 0;
  const rawMax = values.length > 0 ? Math.max(...values) : 0;
  const ticks = cumulativeTicks(rawMin, rawMax);
  const min = ticks[0];
  const range = ticks[2] - ticks[0];
  const points = data.map((point, index) => {
    const x = LEFT + (index / Math.max(1, data.length - 1)) * PLOT_WIDTH;
    const y = TOP + PLOT_HEIGHT - (((point[value] ?? 0) - min) / range) * PLOT_HEIGHT;
    return { x, y, point };
  });
  const path = points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const area = points.length > 0
    ? `${path} L${points.at(-1)!.x},${TOP + PLOT_HEIGHT} L${points[0]!.x},${TOP + PLOT_HEIGHT} Z`
    : "";

  const description = `기간 마지막 ${last.toLocaleString("ko-KR")}${unit}`;
  // 기간 내내 값이 같으면 평평한 선과 면은 아무것도 말하지 않으면서 화면만 차지한다.
  if (values.length > 0 && rawMin === rawMax) {
    return (
      <ChartFrame title={title} description={description}>
        <p className="text-2xl font-semibold tabular-nums text-ink">{last.toLocaleString("ko-KR")}{unit}</p>
        <p className="mt-1 text-sm text-ink-3">이 기간에는 변동이 없었습니다.</p>
      </ChartFrame>
    );
  }
  const change = last - first;

  return (
    <ChartFrame title={title} description={description}>
      <p className="-mt-2 mb-3 text-xs text-ink-3">
        <span className="font-semibold tabular-nums text-ink">{last.toLocaleString("ko-KR")}{unit}</span>
        <span className="ml-1.5">기간 중 {change >= 0 ? "+" : "−"}{Math.abs(change).toLocaleString("ko-KR")}{unit}</span>
      </p>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={title} className="h-auto w-full min-w-[500px] text-brand">
        {ticks.map((tick, index) => {
          const y = TOP + PLOT_HEIGHT - index * (PLOT_HEIGHT / 2);
          return (
            <g key={index}>
              <line x1={LEFT} x2={WIDTH - RIGHT} y1={y} y2={y} className="stroke-line" strokeWidth="1" />
              <text x={LEFT - 7} y={y + 4} textAnchor="end" className="fill-ink-3 text-[10px]">{tick.toLocaleString("ko-KR")}</text>
            </g>
          );
        })}
        <path d={area} className="fill-brand/10" />
        <path d={path} fill="none" className="stroke-brand" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map(({ x, y, point }, index) => (
          <circle key={point.date} cx={x} cy={y} r={tickIndexes(points.length).includes(index) ? 3 : 1.5} className="fill-panel stroke-brand" strokeWidth="1.5">
            <title>{`${point.date} ${(point[value] ?? 0).toLocaleString("ko-KR")}${unit}`}</title>
          </circle>
        ))}
        <DateTicks data={data} />
      </svg>
    </ChartFrame>
  );
}

function ChartFrame({
  title,
  description,
  legend = [],
  children,
}: {
  title: string;
  description: string;
  legend?: Array<{ label: string; className: string }>;
  children: React.ReactNode;
}) {
  return (
    <section className="card min-w-0 p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <HelpTip text={description} />
        </div>
        {legend.length > 0 && (
          <div className="flex flex-wrap gap-3 text-[11px] text-ink-3">
            {legend.map((item) => <span key={item.label} className="inline-flex items-center gap-1.5"><i className={`h-2 w-2 rounded-sm ${item.className}`} />{item.label}</span>)}
          </div>
        )}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

function Grid({ max }: { max: number }) {
  return countTicks(max).map((tick, index) => {
    const y = TOP + PLOT_HEIGHT - index * (PLOT_HEIGHT / 2);
    return (
      <g key={index}>
        <line x1={LEFT} x2={WIDTH - RIGHT} y1={y} y2={y} className="stroke-line" strokeWidth="1" />
        <text x={LEFT - 7} y={y + 4} textAnchor="end" className="fill-ink-3 text-[10px]">{tick.toLocaleString("ko-KR")}</text>
      </g>
    );
  });
}

function DateTicks({ data }: { data: readonly DailyStatisticsPoint[] }) {
  return tickIndexes(data.length).map((index) => {
    const point = data[index];
    if (!point) return null;
    const x = LEFT + (index / Math.max(1, data.length - 1)) * PLOT_WIDTH;
    return <text key={point.date} x={x} y={HEIGHT - 9} textAnchor={index === 0 ? "start" : index === data.length - 1 ? "end" : "middle"} className="fill-ink-3 text-[10px]">{shortDate(point.date)}</text>;
  });
}
