import { HelpTip } from "@/components/help-tip";
import { userActivityScore, type UserActivityRow } from "@/lib/admin/statistics-series";
import { UserLink } from "@/components/user-link";

const DATE_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const ROLE_LABELS: Record<UserActivityRow["role"], string> = { admin: "관리자", editor: "편집자", viewer: "뷰어" };

export function UserActivityTable({ rows, days }: { rows: readonly UserActivityRow[]; days: number }) {
  return (
    <section className="mt-8" aria-labelledby="user-activity-heading">
      <div className="mb-3 flex items-center gap-1.5">
        <h2 id="user-activity-heading" className="text-base font-semibold text-ink">사용자별 활동 · {days}일</h2>
        <HelpTip text="관리자에게만 보입니다. 기간 안에 접속했거나 기여한 사용자를 기여 합계순으로 최대 100명까지 표시합니다. 용어 등록은 첫 리비전, 용어 편집은 그 뒤 리비전 수이며 API 키로 만든 변경은 포함하지 않습니다." />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-panel-2 text-xs text-ink-3">
              <th scope="col" className="px-4 py-3 font-medium">사용자</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">접속일</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">용어 등록</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">용어 편집</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">댓글</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">위키 편집</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">기여 합계</th>
              <th scope="col" className="px-4 py-3 font-medium">마지막 접속</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-xs text-ink-3">이 기간에 기록된 활동이 없습니다.</td></tr>
            )}
            {rows.map((row) => (
              <tr key={row.userId} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5">
                  <p className="font-medium text-ink"><UserLink id={row.userId}>{row.name}</UserLink></p>
                  <p className="text-[11px] text-ink-3">{row.email} · {ROLE_LABELS[row.role]}</p>
                </td>
                <Num value={row.visitDays} suffix={`/${days}`} />
                <Num value={row.termsCreated} />
                <Num value={row.termEdits} />
                <Num value={row.comments} />
                <Num value={row.wikiEdits} />
                <Num value={userActivityScore(row)} strong />
                <td className="px-4 py-2.5 text-xs text-ink-2">{row.lastSeenAt ? DATE_TIME_FORMAT.format(new Date(row.lastSeenAt)) : "기록 없음"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Num({ value, suffix, strong }: { value: number; suffix?: string; strong?: boolean }) {
  return (
    <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${strong ? "font-semibold text-ink" : value === 0 ? "text-ink-3" : "text-ink-2"}`}>
      {value.toLocaleString("ko-KR")}{suffix && <span className="text-[11px] text-ink-3">{suffix}</span>}
    </td>
  );
}
