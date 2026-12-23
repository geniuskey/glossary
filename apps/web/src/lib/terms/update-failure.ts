import type { UpdateTermResult } from "./update";

/** 여러 용어를 따로 저장하는 API가 항목별로 돌려주는 실패 이유. 성공이면 null. */
export function updateFailure(result: UpdateTermResult): { code: string; message: string } | null {
  if ("notFound" in result) return { code: "term_not_found", message: "용어를 찾을 수 없습니다." };
  if ("conflict" in result) return { code: "revision_conflict", message: "다른 사람이 먼저 수정했습니다. 새로고침한 뒤 다시 확인해 주세요." };
  if ("invalid" in result) return { code: "validation_failed", message: result.issues.join(" ") };
  if ("slugConflict" in result) return { code: "operation_conflict", message: "URL 충돌을 먼저 해결해 주세요." };
  return null;
}
