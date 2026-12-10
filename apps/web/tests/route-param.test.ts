import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { decodeRouteParam } from "../src/lib/ui/route-param";

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "app");

test("퍼센트 인코딩된 경로 값을 저장된 한글 slug로 되돌린다", () => {
  expect(decodeRouteParam(encodeURIComponent("웨이퍼-검사-절차"))).toBe("웨이퍼-검사-절차");
  expect(decodeRouteParam("tape-out")).toBe("tape-out");
  expect(decodeRouteParam("%E0%A4%A")).toBe("%E0%A4%A");
});

function pages(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) { if (name !== "api") pages(full, out); }
    else if (name === "page.tsx") out.push(full);
  }
  return out;
}

// 한글 slug 위키 문서·용어의 상세/이력/편집이 운영에서 404였다. API 라우트와 용어 상세만 디코딩하고
// 나머지 화면은 params를 그대로 조회했기 때문이다. [slug] 화면이 새로 생겨도 같은 실수를 막는다.
test("[slug] 화면은 slug를 디코딩한 뒤 조회한다", () => {
  const slugPages = pages(appDir).filter((file) => file.includes(`${path.sep}[slug]${path.sep}`));
  expect(slugPages.length).toBeGreaterThan(0);
  for (const file of slugPages) {
    const source = readFileSync(file, "utf8");
    const delegates = source.includes("TermDetailPage");
    expect(delegates || source.includes("decodeRouteParam((await params).slug)"), path.relative(appDir, file)).toBe(true);
    expect(source, path.relative(appDir, file)).not.toMatch(/const \{ slug \} = await params/);
  }
});
