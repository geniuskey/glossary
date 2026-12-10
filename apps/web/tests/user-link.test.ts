import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isValidElement } from "react";
import { expect, test } from "vitest";
import { UserLink, userProfileHref } from "../src/components/user-link";

const srcDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (file: string) => readFileSync(path.join(srcDir, file), "utf8");

test("사람 이름은 프로필로 잇고, 지워진 계정은 글자로 둔다", () => {
  const linked = UserLink({ id: "4583bd99-01c7-4b0d-b955-38d3dee5338a", children: "김의윤" });
  expect(isValidElement(linked)).toBe(true);
  expect((linked.props as { href?: string }).href).toBe("/u/4583bd99-01c7-4b0d-b955-38d3dee5338a");
  const plain = UserLink({ id: null, children: "탈퇴한 사용자" });
  expect(plain.type).toBe("span");
  expect(userProfileHref("abc")).toBe("/u/abc");
});

// 이름이 나오는 화면마다 손으로 링크를 단다. 새로 고치다 링크가 빠지면 이름만 남아 조용히 막힌다.
test("통계·이력·댓글·담당·관리자 사용자 목록의 이름이 프로필로 이어진다", () => {
  expect(read("app/statistics/user-activity-table.tsx")).toContain("<UserLink id={row.userId}>{row.name}</UserLink>");
  expect(read("app/history/[slug]/page.tsx")).toContain("<UserLink id={r.authorId}");
  const comments = read("components/term-comments.tsx");
  expect(comments).toContain("<UserLink id={node.authorName ? node.authorId : null}");
  expect(comments).toContain("href={userProfileHref(segment.userId)}");
  expect(read("components/term-badges.tsx")).toContain("href={userProfileHref(ownerId)}");
  expect(read("components/term-detail-page.tsx")).toContain("ownerId={term.ownerId}");
  expect(read("app/admin/users-panel.tsx")).toContain("<UserLink id={user.id}>");
});
