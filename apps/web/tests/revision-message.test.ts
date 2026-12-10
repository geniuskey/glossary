import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { revisionMessageLabel } from "../src/lib/terms/revision-message";

const srcDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

test("용어 리비전 메시지를 한국어로 옮기고 모르는 메시지는 원문을 둔다", () => {
  expect(revisionMessageLabel("created")).toBe("새로 등록");
  expect(revisionMessageLabel("updated")).toBe("수정");
  expect(revisionMessageLabel("batch update")).toBe("시트·API 일괄 수정");
  expect(revisionMessageLabel("merged into /wafer")).toBe("/wafer 용어로 병합되어 정리됨");
  expect(revisionMessageLabel("merged from /die")).toBe("/die 용어를 병합함");
  expect(revisionMessageLabel("merged import row 12")).toBe("가져오기 12행을 병합함");
  expect(revisionMessageLabel("chat:abc123 · 정의 보강")).toBe("챗봇 수정 제안 적용 · 정의 보강");
  expect(revisionMessageLabel("정의 오타 수정")).toBe("정의 오타 수정");
  expect(revisionMessageLabel("  ")).toBeNull();
  expect(revisionMessageLabel(null)).toBeNull();
});

// 메시지를 쓰는 곳과 옮기는 곳은 손으로 맞춰 둔 두 곳이다. 쓰는 쪽 문구가 바뀌면 화면에는
// 영문 원문이 조용히 다시 나온다.
test("리비전 메시지를 쓰는 곳의 문구가 번역 규칙과 맞는다", () => {
  const read = (file: string) => readFileSync(path.join(srcDir, file), "utf8");
  expect(read("lib/terms/create.ts")).toContain('message: "created"');
  expect(read("lib/terms/update.ts")).toContain('message = "updated"');
  expect(read("app/api/v1/terms/batch/route.ts")).toContain('"batch update"');
  expect(read("lib/terms/merge.ts")).toContain("`merged into /${target.slug}`");
  expect(read("lib/terms/merge.ts")).toContain("`merged from /${source.slug}`");
  expect(read("app/api/v1/import/review/route.ts")).toContain("`merged import row ${row.rowNumber}`");
  expect(read("app/api/v1/chat/actions/route.ts")).toContain("`chat:${actionId} · ${proposal.reason}`");
});
