import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { PROJECT_COPYRIGHT, SITE_OPERATOR } from "../src/lib/project-links.js";

const srcDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (file: string) => readFileSync(path.join(srcDir, file), "utf8");

test("사이트 하단·소개는 운영 주체(Euiyun Lab)를, 법적 고지는 NOTICE의 저작권자를 쓴다", () => {
  expect(SITE_OPERATOR).toBe("Euiyun Lab");
  const notice = readFileSync(path.join(srcDir, "..", "..", "..", "NOTICE"), "utf8");
  expect(notice).toContain(`Copyright ${PROJECT_COPYRIGHT.replace("© ", "")}`);
  expect(read("components/info-links.tsx")).not.toContain("PROJECT_COPYRIGHT");
  expect(read("app/about/page.tsx")).not.toContain("Euiyun Kim");
});

test("비밀번호 칸은 보기 토글을 가진 공용 입력을 쓴다", () => {
  for (const file of ["app/login/login-form.tsx", "app/signup/signup-form.tsx", "app/setup/setup-form.tsx"]) {
    const source = read(file);
    expect(source).toContain("<PasswordInput");
    expect(source).not.toContain('type="password"');
    expect(source).not.toContain("example.com…");
  }
});

test("통계 요약 숫자는 코딩 폰트를 쓰지 않고, 기간 탭은 별도 띠를 만들지 않는다", () => {
  const source = read("app/statistics/page.tsx");
  expect(source).not.toContain("font-mono text-2xl");
  expect(source).not.toContain("PLATFORM HEALTH");
  expect(source).toContain("grid grid-cols-2 gap-3");
});

test("홈의 면책 문구는 상시 문단이 아니라 도움말이고, 금지·비권장 안내는 그런 결과가 있을 때만 보인다", () => {
  const source = read("app/page.tsx");
  expect(source).not.toContain('text-[11px] leading-5 text-ink-3">기준 충족은');
  expect(source).toContain('hits.some((hit) => hit.matchedKind === "discouraged" || hit.matchedKind === "forbidden")');
  expect(source).toContain('<div className="home-example hidden min-w-0 lg:block"><ConceptConvergence /></div>');
});
