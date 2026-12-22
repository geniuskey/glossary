import { createHash } from "node:crypto";

/** meeting_documents.content_hash 값. 도메인 변경과 동기화 CLI도 같은 값을 써야 해서 server-only인 store 밖에 둔다. */
export function meetingContentHash(input: { title: string; source: string; team: string; domain: string[]; content: string }): string {
  return createHash("sha256").update(JSON.stringify({
    title: input.title,
    source: input.source,
    team: input.team,
    domain: input.domain,
    content: input.content,
  }), "utf8").digest("hex");
}
