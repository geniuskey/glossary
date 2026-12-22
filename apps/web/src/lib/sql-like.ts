/**
 * LIKE/ILIKE 패턴에 넣을 사용자 입력을 이스케이프한다. `%`와 `_`는 와일드카드라 그대로 넣으면
 * "50%"가 "50"으로 시작하는 모든 값에 걸린다. 에러 없이 결과만 틀리므로 패턴을 만드는 곳은
 * 모두 이 함수를 거친다.
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
