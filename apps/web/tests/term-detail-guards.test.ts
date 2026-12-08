import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
// 용어 화면은 `/g/[slug]`에서 공용 컴포넌트를 렌더링한다. `/w/[slug]`는 이제 위키
// 문서 화면이므로, 용어 상세의 UI 불변식은 실제 구현이 있는 공용 컴포넌트를 읽는다.
const detailSource = readFileSync(path.join(testDir, "..", "src", "components", "term-detail-page.tsx"), "utf8");
const searchSource = readFileSync(path.join(testDir, "..", "src", "components", "search-box.tsx"), "utf8");

test("용어 상세는 관련 용어와 현재 맥락의 관계도 진입점을 제공한다", () => {
  expect(detailSource).toContain("listRelatedTerms(term, 6)");
  expect(detailSource).toContain("같이 보면 좋은 용어");
  expect(detailSource).toContain("관계도에서 보기");
  expect(detailSource).toContain("related.sharedDomains.map");
});

test("관련 용어 링크는 키보드 포커스를 명확히 표시한다", () => {
  expect(detailSource).toContain("focus-visible:ring-2 focus-visible:ring-brand/40");
});

test("같은 개념의 표기는 다른 페이지로 오해하지 않도록 비상호작용 목록으로 보여준다", () => {
  const surfaceList = detailSource.slice(
    detailSource.indexOf('<section className="mt-6" aria-labelledby="surfaces-heading">'),
    detailSource.indexOf("{relatedTerms.length > 0"),
  );
  expect(surfaceList).toContain("surfaceGroups.map");
  expect(surfaceList).toContain("group.surfaces.map");
  expect(surfaceList).toContain("이 개념을 가리키는 표기");
  expect(surfaceList).toContain('<HelpTip text="아래 표현으로 검색해도 모두 이 개념으로 연결됩니다." />');
  expect(surfaceList).not.toContain('<p className="mt-1 text-xs');
  expect(surfaceList).not.toContain("<Link");
  expect(surfaceList).not.toContain("<IconArrow");
});

test("관련 용어의 부연 설명은 상시 문구 대신 도움말로 제공한다", () => {
  expect(detailSource).toContain('<HelpTip text="같은 도메인, 업무 분류나 태그에서 이어지는 개념입니다." />');
});

test("정의, 표기, 자세한 설명 순서로 읽고 관리 정보는 마지막에 확인한다", () => {
  expect(detailSource.indexOf('id="definition-heading"')).toBeLessThan(detailSource.indexOf('id="surfaces-heading"'));
  expect(detailSource.indexOf('id="surfaces-heading"')).toBeLessThan(detailSource.indexOf('>자세한 설명과 사용 맥락</h2>'));
  expect(detailSource.indexOf('>자세한 설명과 사용 맥락</h2>')).toBeLessThan(detailSource.indexOf('aria-label="관리 정보"'));
});

test("공용 검색창은 모바일 키보드를 임의로 열지 않도록 자동 포커스가 기본 해제된다", () => {
  expect(searchSource).toContain("autoFocus = false");
});

test("옛 약어 slug로 들어오면 그 약어를 ?from=으로 넘겨 넘어옴을 보여준다", () => {
  const canonicalRedirect = detailSource.slice(
    detailSource.indexOf("const requested = decodeSlugParam(slug);"),
    detailSource.indexOf("const fromKey"),
  );
  expect(canonicalRedirect).toContain("isUuid(requested)");
  expect(canonicalRedirect).toContain("surfaceKeys(requested).normLoose");
  expect(canonicalRedirect).toContain("?from=${encodeURIComponent(via)}");
});

test("표기는 써도 되는 것과 피해야 할 것으로 나눠 보여준다", () => {
  expect(detailSource).toContain('const AVOID_KINDS: ReadonlySet<SurfaceKind> = new Set(["discouraged", "forbidden"]);');
  expect(detailSource).toContain('label: "써도 되는 표기"');
  expect(detailSource).toContain('label: "피해야 할 표기"');
});

test("검색한 표현과 동음이의어 경고는 정의보다 먼저, 미완성 안내는 표기 목록보다 먼저 읽힌다", () => {
  const definition = detailSource.indexOf('id="definition-heading"');
  expect(detailSource.indexOf("검색한 표현")).toBeLessThan(definition);
  expect(detailSource.indexOf("같은 표기의 다른 용어가 있습니다")).toBeLessThan(definition);
  expect(detailSource.indexOf('id="completion-heading"')).toBeGreaterThan(definition);
  expect(detailSource.indexOf('id="completion-heading"')).toBeLessThan(detailSource.indexOf('id="surfaces-heading"'));
});

test("viewer에게는 /edit로 가는 버튼을 보여주지 않는다 — /edit가 viewer를 되돌려 보낸다", () => {
  expect(detailSource).toContain('const canEdit = user.role !== "viewer";');
  for (const match of detailSource.matchAll(/href=\{`\/edit\//g)) {
    expect(detailSource.slice(Math.max(0, match.index - 120), match.index)).toContain("canEdit &&");
  }
});
