import { CALENDAR_LEVEL_FLOORS, type ActivityCalendar } from "@/lib/gamification/activity-calendar";

const CELL = 11;
const GAP = 3;
const LEFT = 22;
const TOP = 16;
// 마지막 열 위에 달린 월 이름("12월")이 격자 오른쪽 끝을 넘어 잘리지 않을 여백.
const RIGHT = 18;
const WEEKDAY_LABELS = [[0, "월"], [2, "수"], [4, "금"]] as const;
// 칸 색은 대표 색의 농도로만 낸다 — 테마·대표 색 프리셋이 바뀌어도 따로 손댈 곳이 없다.
const LEVEL_FILL = ["rgb(var(--panel-2))", "rgb(var(--brand) / 0.28)", "rgb(var(--brand) / 0.5)", "rgb(var(--brand) / 0.74)", "rgb(var(--brand))"];

export function ActivityCalendarChart({ calendar }: { calendar: ActivityCalendar }) {
  const width = LEFT + calendar.weeks.length * (CELL + GAP) + RIGHT;
  const height = TOP + 7 * (CELL + GAP);
  return (
    <div>
      {/* 좁은 화면에서는 가로로 스크롤된다. 스크롤 상자를 rtl로 두면 처음 위치가 오른쪽 끝(최근 주)이
          된다 — 기본(왼쪽 끝)이면 1년 전 빈 칸부터 보여 막 쌓은 활동이 화면 밖에 있었다. */}
      {/* w-fit: 다 들어가는 넓은 화면에서 rtl 때문에 격자가 오른쪽으로 붙지 않게 내용 폭으로 줄인다. */}
      <div className="w-fit max-w-full overflow-x-auto" dir="rtl">
      <div dir="ltr" className="w-max">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="최근 1년 일별 경험치" className="block">
        {calendar.months.map((month) => (
          <text key={`${month.week}-${month.label}`} x={LEFT + month.week * (CELL + GAP)} y={10} className="fill-ink-3 text-[10px]">{month.label}</text>
        ))}
        {WEEKDAY_LABELS.map(([row, label]) => (
          <text key={label} x={0} y={TOP + row * (CELL + GAP) + CELL - 2} className="fill-ink-3 text-[10px]">{label}</text>
        ))}
        {calendar.weeks.map((week, column) => week.map((cell, row) => cell.future ? null : (
          <rect
            key={cell.day}
            x={LEFT + column * (CELL + GAP)}
            y={TOP + row * (CELL + GAP)}
            width={CELL}
            height={CELL}
            rx={2.5}
            style={{ fill: LEVEL_FILL[cell.level] }}
          >
            <title>{`${cell.day} · ${cell.xp.toLocaleString("ko-KR")} XP`}</title>
          </rect>
        )))}
      </svg>
      </div>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-ink-3" aria-hidden>
        <span className="mr-1">적음</span>
        {LEVEL_FILL.map((fill, level) => (
          <span key={level} title={level === 0 ? "0 XP" : `${CALENDAR_LEVEL_FLOORS[level - 1]} XP 이상`} className="inline-block h-[11px] w-[11px] rounded-[2.5px]" style={{ background: fill }} />
        ))}
        <span className="ml-1">많음</span>
      </div>
    </div>
  );
}
