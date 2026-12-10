/**
 * 동적 경로의 params는 퍼센트 인코딩된 채로 온다(`/w/웨이퍼` → `%EC%9B%A8…`). 저장된 slug는
 * 디코딩된 한글이라 그대로 조회하면 ASCII slug만 맞고 한글 slug 화면은 전부 조용히 404가 된다.
 * 잘못된 인코딩(`%E0`)은 원문 그대로 두어 "없음"으로 끝나게 한다.
 */
export function decodeRouteParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
