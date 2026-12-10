/**
 * 문서 점검을 "고치는 대로 다시 점검"하게 만드는 순수 함수들. 규칙 점검 응답은 수십 ms 뒤에 오므로
 * 그 사이 본문은 이미 바뀌어 있다. 옛 결과의 위치를 새 본문에 맞춰 옮겨 두면 강조가 글자를 칠
 * 때마다 사라졌다 나타나지 않는다.
 */

export interface TextSpan {
  start: number;
  end: number;
}

/** 두 본문이 갈라지는 구간. 앞뒤로 같은 부분을 빼고 남은 가운데가 바뀐 곳이다. */
export interface EditRegion {
  start: number;
  beforeEnd: number;
  afterEnd: number;
}

export function editRegion(before: string, after: string): EditRegion {
  const limit = Math.min(before.length, after.length);
  let start = 0;
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  let suffix = 0;
  while (
    suffix < limit - start
    && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) suffix += 1;
  return { start, beforeEnd: before.length - suffix, afterEnd: after.length - suffix };
}

/** 바뀐 구간 앞은 그대로, 뒤는 길이 차만큼 민다. 바뀐 구간에 걸친 위치는 다음 점검까지 버린다. */
export function rebaseSpan<T extends TextSpan>(span: T, region: EditRegion): T | null {
  if (span.end <= region.start) return span;
  if (span.start >= region.beforeEnd) {
    const delta = region.afterEnd - region.beforeEnd;
    return delta === 0 ? span : { ...span, start: span.start + delta, end: span.end + delta };
  }
  return null;
}

export function rebaseResult<R extends { findings: Array<{ span: TextSpan }>; highlights?: Array<{ span: TextSpan }> }>(
  result: R,
  before: string,
  after: string,
): R {
  if (before === after) return result;
  const region = editRegion(before, after);
  const move = <T extends { span: TextSpan }>(items: T[]): T[] => items.flatMap((item) => {
    const span = rebaseSpan(item.span, region);
    if (!span) return [];
    return [span === item.span ? item : { ...item, span }];
  });
  return {
    ...result,
    findings: move(result.findings),
    ...(result.highlights ? { highlights: move(result.highlights) } : {}),
  };
}

interface CandidateFinding {
  rule: string;
  matchedText: string;
  span: TextSpan;
}

/**
 * AI에게 새로 물어볼 후보. 이미 판정받은 표기는 다시 묻지 않는다 — 고칠 때마다 전부 다시 물으면
 * 로컬 모델 기준 수십 초가 걸리고 사용자별 한도(10분 40회)를 금방 쓴다.
 * 커서가 닿아 있는 후보는 아직 치는 중인 낱말("dishin")일 수 있어 뺀다. 이걸 묻고 기록하면
 * 후보 관리에 반쪽짜리 낱말이 쌓인다.
 */
export function pendingCandidates(findings: CandidateFinding[], judged: ReadonlySet<string>, caret: number | null): { ask: string[]; typing: string[] } {
  const ask = new Set<string>();
  const typing = new Set<string>();
  for (const finding of findings) {
    if (finding.rule !== "unregistered" || judged.has(finding.matchedText)) continue;
    if (caret !== null && finding.span.start <= caret && caret <= finding.span.end) typing.add(finding.matchedText);
    else ask.add(finding.matchedText);
  }
  for (const text of typing) ask.delete(text);
  return { ask: [...ask], typing: [...typing] };
}

/** 같은 표기는 나중 판정이 이긴다. 판정은 표기 단위라 위치가 바뀐 결과에도 그대로 쓸 수 있다. */
export function mergeVerdicts<T extends { text: string; surfaces: string[] }>(previous: T[], next: T[]): T[] {
  const bySurface = new Set(next.flatMap((item) => item.surfaces));
  return [...previous.filter((item) => !item.surfaces.some((surface) => bySurface.has(surface))), ...next];
}
