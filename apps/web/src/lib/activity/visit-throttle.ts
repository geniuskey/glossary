/** 같은 사용자의 접속 기록을 다시 쓰기까지의 최소 간격. last_seen_at의 해상도이기도 하다. */
export const VISIT_REFRESH_MS = 10 * 60_000;
/** 프로세스 메모리에 들고 있는 사용자 수 상한. 넘으면 가장 오래된 항목부터 버린다. */
const MAX_TRACKED_USERS = 5_000;

export interface VisitMark {
  day: string;
  at: number;
}

/**
 * getCurrentUser는 페이지·API 요청마다 불린다. 매번 upsert하면 화면 하나에 쓰기가
 * 여러 번 붙으므로, 날짜가 바뀌었거나 간격이 지났을 때만 기록한다. 프로세스마다
 * 따로 들고 있어 인스턴스가 여럿이면 몇 번 더 쓰일 뿐 집계는 (day, user) 기본키로
 * 한 행에 모인다.
 */
export function shouldRecordVisit(
  marks: Map<string, VisitMark>,
  userId: string,
  day: string,
  now: number,
): boolean {
  const mark = marks.get(userId);
  if (mark && mark.day === day && now - mark.at < VISIT_REFRESH_MS) return false;
  marks.delete(userId);
  marks.set(userId, { day, at: now });
  if (marks.size > MAX_TRACKED_USERS) {
    const oldest = marks.keys().next().value;
    if (oldest !== undefined) marks.delete(oldest);
  }
  return true;
}

export function seoulDay(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
