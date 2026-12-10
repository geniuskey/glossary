import type { terms, termSurfaces } from "@glossary/db";

type TermRow = typeof terms.$inferSelect;
type SurfaceShape = Pick<typeof termSurfaces.$inferSelect, "text" | "lang" | "kind" | "caseSensitive" | "normLoose" | "normSpace">;

// 배열 열(domain·category·tags)은 순서도 화면에 그대로 보이는 값이라 순서까지 같아야 같다.
function sameValue(next: unknown, current: unknown): boolean {
  if (Array.isArray(next) || Array.isArray(current)) return JSON.stringify(next ?? []) === JSON.stringify(current ?? []);
  return (next ?? null) === (current ?? null);
}

/** patch에 든 열 가운데 하나라도 현재 행과 다르면 true. patch에 없는 열은 보지 않는다. */
export function termFieldsChanged(patch: Partial<TermRow>, current: TermRow): boolean {
  return Object.entries(patch).some(([key, value]) => !sameValue(value, current[key as keyof TermRow]));
}

// 정규화 키까지 비교한다. 엔진의 정규화 규칙이 바뀐 뒤에는 같은 표기를 다시 저장해야
// 저장된 키가 새 규칙으로 갱신되는데, 텍스트만 비교하면 그 저장을 무변경으로 삼킨다.
function surfaceKey(surface: SurfaceShape): string {
  return JSON.stringify([surface.text, surface.lang, surface.kind, surface.caseSensitive, surface.normLoose, surface.normSpace]);
}

/** 표기 집합이 다르면 true. 행 순서는 의미가 없어 비교하지 않는다. */
export function surfacesChanged(next: SurfaceShape[], current: SurfaceShape[]): boolean {
  if (next.length !== current.length) return true;
  const nextKeys = next.map(surfaceKey).sort();
  const currentKeys = current.map(surfaceKey).sort();
  return nextKeys.some((key, index) => key !== currentKeys[index]);
}
