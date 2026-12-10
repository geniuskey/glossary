import type { ReactNode } from "react";
import type { DailyStatisticsPoint } from "@/lib/admin/statistics-series";
import { HelpTip } from "@/components/help-tip";
import { cx } from "@/lib/ui/format";

/*
 * 축 글자와 막대는 HTML로, 선과 면만 SVG로 그린다. 예전에는 차트 전체가 viewBox 720짜리
 * SVG였는데, SVG 글자는 viewBox와 함께 늘고 줄어서 같은 10px 글자가 반 칸 카드(545px)에서는
 * 7.6px, 두 칸을 차지하는 일별 접속자 차트에서는 16px로 그려졌고 차트 높이도 135px와
 * 370px로 갈렸다. 모바일에서는 글자가 읽히도록 min-w 560px를 걸어 가로 스크롤을 만들었다.
 * HTML 글자는 카드 폭과 상관없이 11px, 그림 높이는 160px로 고정된다.
 */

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

function percent(value: number, top: number): string {
  return `${top > 0 ? Math.min(100, (value / top) * 100) : 0}%`;
}

export function DailyGrowthChart({ data }: { data: readonly DailyStatisticsPoint[] }) {
  const showUsers = data.some((point) => point.usersCreated !== undefined);
  const ticks = countTicks(Math.max(1, ...data.flatMap((point) => [point.termsCreated, point.usersCreated ?? 0])));
  const top = ticks[2];

  return (
    <ChartFrame
      title="일별 신규 등록"
      description={showUsers ? "날짜별 신규 용어와 신규 사용자를 비교합니다." : "날짜별 신규 공개 용어 수입니다."}
      legend={showUsers
        ? [{ label: "신규 용어", className: "bg-brand" }, { label: "신규 사용자", className: "bg-accent" }]
        : [{ label: "신규 용어", className: "bg-brand" }]}
    >
      <Plot
        label={showUsers ? "일별 신규 용어 및 사용자" : "일별 신규 용어"}
        description={showUsers ? "선택 기간 동안 날짜별로 등록된 용어와 사용자의 수를 막대로 표시합니다." : "선택 기간 동안 날짜별로 등록된 공개 용어의 수를 막대로 표시합니다."}
        ticks={ticks}
        dates={<DateTicks data={data} align="column" />}
      >
        <Columns
          data={data}
          tooltip={(point) => showUsers
            ? `${point.date} 신규 용어 ${point.termsCreated}개 · 신규 사용자 ${point.usersCreated ?? 0}명`
            : `${point.date} 신규 용어 ${point.termsCreated}개`}
        >
          {(point) => <>
            <Bar height={percent(point.termsCreated, top)} className={cx("bg-brand", showUsers ? "w-[34%] max-w-[7px]" : "w-[68%] max-w-3")} />
            {showUsers && <Bar height={percent(point.usersCreated ?? 0, top)} className="w-[34%] max-w-[7px] bg-accent" />}
          </>}
        </Columns>
      </Plot>
    </ChartFrame>
  );
}

export function RevisionActivityChart({ data }: { data: readonly DailyStatisticsPoint[] }) {
  const ticks = countTicks(Math.max(1, ...data.map((point) => point.revisions)));

  return (
    <ChartFrame title="일별 편집 활동" description="리비전 생성 건수로 실제 용어 관리 활동을 확인합니다." legend={[
      { label: "편집 리비전", className: "bg-ok" },
    ]}>
      <Plot
        label="일별 용어 편집 활동"
        description="선택 기간 동안 날짜별로 생성된 용어 리비전 수를 막대로 표시합니다."
        ticks={ticks}
        dates={<DateTicks data={data} align="column" />}
      >
        <Columns data={data} tooltip={(point) => `${point.date} 편집 ${point.revisions}건`}>
          {(point) => <Bar height={percent(point.revisions, ticks[2])} className="w-[68%] max-w-3 bg-ok" />}
        </Columns>
      </Plot>
    </ChartFrame>
  );
}

export function DailyVisitorsChart({ data }: { data: readonly DailyStatisticsPoint[] }) {
  const ticks = countTicks(Math.max(1, ...data.map((point) => point.visitors ?? 0)));

  return (
    <ChartFrame title="일별 접속자" description="그날 로그인한 상태로 한 번 이상 접속한 사용자 수입니다. 같은 사용자는 하루에 한 번만 셉니다. 비로그인 방문은 포함하지 않습니다." legend={[
      { label: "접속 사용자", className: "bg-accent" },
    ]}>
      <Plot
        label="일별 접속 사용자"
        description="선택 기간 동안 날짜별로 접속한 사용자 수를 막대로 표시합니다."
        ticks={ticks}
        dates={<DateTicks data={data} align="column" />}
      >
        <Columns data={data} tooltip={(point) => `${point.date} 접속 ${point.visitors ?? 0}명`}>
          {(point) => <Bar height={percent(point.visitors ?? 0, ticks[2])} className="w-[68%] max-w-3 bg-accent" />}
        </Columns>
      </Plot>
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

  const ticks = cumulativeTicks(rawMin, rawMax);
  const min = ticks[0];
  const range = ticks[2] - ticks[0];
  const majors = new Set(tickIndexes(data.length));
  // 90·180일이면 모바일 280px에 점이 1.5px 간격으로 붙어 선이 굵은 띠처럼 보였다.
  const showMinorPoints = data.length <= 31;
  // 좌표는 그림 영역의 백분율(0~100)이다. SVG는 preserveAspectRatio="none"으로 늘리고
  // 선 두께는 non-scaling-stroke로 지킨다. 점은 늘리면 타원이 되므로 HTML로 얹는다.
  const points = data.map((point, index) => ({
    x: (index / Math.max(1, data.length - 1)) * 100,
    y: 100 - (((point[value] ?? 0) - min) / range) * 100,
    point,
    major: majors.has(index),
  }));
  const path = points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const area = points.length > 0 ? `${path} L${points.at(-1)!.x},100 L${points[0]!.x},100 Z` : "";
  const change = last - first;

  return (
    <ChartFrame title={title} description={description}>
      <p className="-mt-2 mb-3 text-xs text-ink-3">
        <span className="font-semibold tabular-nums text-ink">{last.toLocaleString("ko-KR")}{unit}</span>
        <span className="ml-1.5">기간 중 {change >= 0 ? "+" : "−"}{Math.abs(change).toLocaleString("ko-KR")}{unit}</span>
      </p>
      <Plot label={title} description={description} ticks={ticks} dates={<DateTicks data={data} align="point" />}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
          <path d={area} className="fill-brand/10" />
          <path d={path} fill="none" className="stroke-brand" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.filter(({ major }) => major || showMinorPoints).map(({ x, y, point, major }) => (
          <span
            key={point.date}
            title={`${point.date} ${(point[value] ?? 0).toLocaleString("ko-KR")}${unit}`}
            className={cx("absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-brand bg-panel", major ? "h-[7px] w-[7px] border-[1.5px]" : "h-1 w-1 border")}
            style={{ left: `${x}%`, top: `${y}%` }}
          />
        ))}
      </Plot>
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
  children: ReactNode;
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
      {children}
    </section>
  );
}

/** 눈금 세 개(아래·가운데·위)와 그 높이의 가로줄, 아래 날짜 줄을 가진 그림 틀. */
function Plot({
  label,
  description,
  ticks,
  dates,
  children,
}: {
  label: string;
  description: string;
  ticks: readonly [number, number, number];
  dates: ReactNode;
  children: ReactNode;
}) {
  const labels = ticks.map((tick) => tick.toLocaleString("ko-KR"));
  const widest = labels.reduce((longest, text) => (text.length > longest.length ? text : longest), "");
  return (
    <div role="img" aria-label={`${label}. ${description}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-[11px] tabular-nums leading-none text-ink-3">
      <div aria-hidden className="relative h-40 text-right">
        {/* 눈금 글자는 절대 위치라 칸 폭을 만들지 못한다. 가장 긴 글자를 숨겨 두어 폭을 잡는다. */}
        <span className="invisible block">{widest}</span>
        {labels.map((text, index) => (
          <span key={index} className="absolute right-0 -translate-y-1/2" style={{ top: `${100 - index * 50}%` }}>{text}</span>
        ))}
      </div>
      <div className="relative h-40">
        {ticks.map((_, index) => (
          <span key={index} aria-hidden className="absolute inset-x-0 border-t border-line" style={{ top: `${100 - index * 50}%` }} />
        ))}
        {children}
      </div>
      <span aria-hidden />
      {dates}
    </div>
  );
}

/** 날짜마다 한 칸. 칸 전체가 툴팁 영역이라 높이가 0인 날도 가리켜 값을 볼 수 있다. */
function Columns({
  data,
  tooltip,
  children,
}: {
  data: readonly DailyStatisticsPoint[];
  tooltip: (point: DailyStatisticsPoint) => string;
  children: (point: DailyStatisticsPoint) => ReactNode;
}) {
  return (
    <div className="absolute inset-0 flex">
      {data.map((point) => (
        <div key={point.date} title={tooltip(point)} className="flex h-full min-w-0 flex-1 items-end justify-center gap-px hover:bg-panel-2/70">
          {children(point)}
        </div>
      ))}
    </div>
  );
}

function Bar({ height, className }: { height: string; className: string }) {
  return <span className={cx("block min-w-px rounded-t-[2px]", className)} style={{ height }} />;
}

/**
 * 날짜 눈금. 막대 차트는 칸 가운데(column), 누적 선은 점 위치(point)에 맞춘다. 양 끝 글자는
 * 가운데 정렬하면 카드 밖으로 반쯤 나가므로 시작·끝에 붙인다.
 */
function DateTicks({ data, align }: { data: readonly DailyStatisticsPoint[]; align: "column" | "point" }) {
  const indexes = tickIndexes(data.length);
  return (
    <div aria-hidden className="relative mt-2 h-3">
      {indexes.map((index) => {
        const point = data[index];
        if (!point) return null;
        const first = index === 0;
        const last = index === data.length - 1 && data.length > 1;
        const position = align === "column"
          ? (first ? 0 : last ? 100 : ((index + 0.5) / data.length) * 100)
          : (index / Math.max(1, data.length - 1)) * 100;
        return (
          <span
            key={point.date}
            className={cx("absolute whitespace-nowrap", first ? "" : last ? "-translate-x-full" : "-translate-x-1/2")}
            style={{ left: `${position}%` }}
          >
            {shortDate(point.date)}
          </span>
        );
      })}
    </div>
  );
}
