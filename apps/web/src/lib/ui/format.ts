// 화면 전반이 함께 쓰는 순수 표시 함수들. 날짜 라이브러리를 새로 들이지 않는다
// (번들 크기가 이 앱의 제약이다) — 필요한 건 상대 시간 하나뿐이라 직접 만든다.

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/** 로컬 타임존 기준 자정 사이의 "날짜 수" 차이. 시간 차(24h)로 계산하면
 *  23:50 → 00:10이 "어제"가 아니라 "방금"으로 나온다. */
function calendarDaysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / DAY);
}

export function isoDate(value: Date): string {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * "누가 언제 고쳤는지"가 함께 쓰는 사전에서는 가장 자주 읽히는 정보라, 목록의
 * 모든 행에 ISO 날짜를 그대로 박아두면 눈이 그걸 훑지 못한다. 최근 것만 상대
 * 시간으로 보여주고 오래된 것은 날짜로 되돌린다.
 */
export function relativeTime(value: Date, now: Date = new Date()): string {
  const diff = now.getTime() - value.getTime();
  if (diff < 0) return isoDate(value);
  if (diff < MINUTE) return "방금";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}분 전`;
  if (diff < 6 * HOUR) return `${Math.floor(diff / HOUR)}시간 전`;

  const days = calendarDaysBetween(value, now);
  if (days === 0) return `${Math.floor(diff / HOUR)}시간 전`;
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  return isoDate(value);
}

/**
 * 표처럼 같은 정보가 반복되는 화면에서 쓰는 짧은 상대 시간.
 * 오래된 날짜도 ISO 문자열로 바꾸지 않고 달·년 단위까지 유지해, 최근 수정
 * 열의 폭을 일정하게 만든다.
 */
export function compactRelativeTime(value: Date, now: Date = new Date()): string {
  const diff = now.getTime() - value.getTime();
  if (diff <= 0) return "방금";
  if (diff < MINUTE) return `${Math.max(1, Math.floor(diff / 1_000))}초 전`;
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}분 전`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}시간 전`;
  if (diff < MONTH) return `${Math.floor(diff / DAY)}일 전`;
  if (diff < YEAR) return `${Math.floor(diff / MONTH)}달 전`;
  return `${Math.floor(diff / YEAR)}년 전`;
}

/**
 * 용어마다 고정된 "책등 색". 목록에서 같은 용어를 다시 찾을 때 위치가 아니라
 * 색으로 기억하게 하려는 장치다 — slug에서 결정론적으로 나오므로 서버 렌더와
 * 클라이언트 렌더가 항상 같은 값을 낸다(저장할 컬럼이 필요 없다).
 */
export function spineHue(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 360;
}

/** 이름이 없는 용어(둘 다 비어 있는 상태)도 목록에서 빈칸으로 사라지면 안 된다. */
export function displayName(term: { nameEn?: string | null; nameKo?: string | null; slug: string }): string {
  return term.nameEn ?? term.nameKo ?? term.slug;
}

/**
 * 필터 목록의 "반도체 35" 같은 표기는 그 35가 개수인지 코드인지 순번인지 읽는
 * 사람이 알 수 없다(실제로 그 질문을 받았다). 구분자와 단위를 붙여 수를 수로
 * 읽히게 한다. 세 자리 구분도 함께 넣는다 — 1234개는 한눈에 안 들어온다.
 */
export function withCount(label: string, count: number): string {
  return `${label} · ${count.toLocaleString("ko-KR")}개`;
}

// 영문 글자·숫자는 읽는 소리로 받침을 정한다(L=엘, M=엠, N=엔, R=알 / 1=일, 3=삼 …).
// "SoC"는 "씨"로 끝나 "를", "PLL"은 "엘"로 끝나 "을"이다.
const LATIN_WITH_BATCHIM = new Set(["l", "m", "n", "r"]);
const DIGIT_WITH_BATCHIM = new Set(["0", "1", "3", "6", "7", "8"]);

/**
 * 받침이 있으면 `withBatchim`, 없으면 `withoutBatchim`. 검색어처럼 무엇이 올지 모르는
 * 말 뒤에 조사를 고정해 두면 "“단말”를"처럼 화면 제목이 틀린 한국어가 된다.
 * 끝의 따옴표·괄호·공백은 건너뛰고, 판단할 수 없는 글자(기호 등)는 받침 없음으로 둔다.
 */
export function josa(word: string, withBatchim: string, withoutBatchim: string): string {
  const last = [...word.replace(/[\s"'“”‘’)\]}>.,!?]+$/u, "")].at(-1)?.toLowerCase() ?? "";
  const code = last.charCodeAt(0);
  let batchim = false;
  if (code >= 0xac00 && code <= 0xd7a3) batchim = (code - 0xac00) % 28 !== 0;
  else if (LATIN_WITH_BATCHIM.has(last) || DIGIT_WITH_BATCHIM.has(last)) batchim = true;
  return batchim ? withBatchim : withoutBatchim;
}
