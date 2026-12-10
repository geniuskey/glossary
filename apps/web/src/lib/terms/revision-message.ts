/**
 * 리비전 메시지는 기계가 쓰는 짧은 영문 식별자로 저장된다(`created`, `batch update`,
 * `merged into /slug`). API·동기화가 이 값을 그대로 읽으므로 저장값은 바꾸지 않고,
 * 사람이 읽는 화면에서만 한국어로 옮긴다. 모르는 메시지는 원문 그대로 둔다.
 */
export function revisionMessageLabel(message: string | null | undefined): string | null {
  const text = message?.trim();
  if (!text) return null;
  if (text === "created") return "새로 등록";
  if (text === "updated") return "수정";
  if (text === "batch update") return "시트·API 일괄 수정";
  let match = /^merged into \/(.+)$/.exec(text);
  if (match) return `/${match[1]} 용어로 병합되어 정리됨`;
  match = /^merged from \/(.+)$/.exec(text);
  if (match) return `/${match[1]} 용어를 병합함`;
  match = /^merged import row (\d+)$/.exec(text);
  if (match) return `가져오기 ${match[1]}행을 병합함`;
  match = /^chat:[^·]+·\s*(.*)$/.exec(text);
  if (match) return match[1] ? `챗봇 수정 제안 적용 · ${match[1]}` : "챗봇 수정 제안 적용";
  return text;
}
