import type { TermRow } from "./grid";
import type { TermWriteResponse } from "./wire";

/** Keep edits in submission order, including after a rejected operation. */
export function createSaveQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(save: () => Promise<T>): Promise<T> {
    const result = tail.then(save);
    tail = result.catch(() => undefined);
    return result;
  };
}
// 리비전은 서버 응답을 쓴다. 바뀐 것이 없는 저장은 리비전을 남기지 않아 "보낸 리비전 + 1"로
// 어림하면 다음 셀 저장이 409가 된다. 그런 저장은 마지막 수정자도 바뀌지 않는다.
export function savedGridRow(before: TermRow, saved: Pick<TermWriteResponse, "term" | "revision">, editorName: string): TermRow {
  const changed = saved.revision !== before.revision;
  return {
    ...before,
    ...saved.term,
    topic: saved.term.tags.join(", ") || null,
    revision: saved.revision,
    editorName: changed ? editorName : before.editorName,
  };
}
