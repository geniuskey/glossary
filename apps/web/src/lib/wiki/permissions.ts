import type { WikiPage } from "./store";

type WikiStatus = WikiPage["status"];

/**
 * 관리자가 아니면 초안만 고치고, 고친 뒤에도 초안이어야 한다. 바뀔 상태만 보면 공개 문서를
 * 초안으로 저장하는 요청이 통과해, 편집자의 저장 한 번에 문서가 공개 화면과 AI 근거에서 내려간다.
 */
export function canSaveWikiPage(canPublish: boolean, current: WikiStatus, next: WikiStatus = current): boolean {
  return canPublish || (current === "draft" && next === "draft");
}
