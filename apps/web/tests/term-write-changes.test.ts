import { expect, test } from "vitest";
import { surfacesChanged, termFieldsChanged } from "../src/lib/terms/write-changes";

type Row = Parameters<typeof termFieldsChanged>[1];

const current = {
  slug: "black-level", nameEn: "Black Level", nameKo: null, domain: ["ISP", "센서"], category: ["design"],
  tags: ["노출"], topic: "노출", definitionMd: "검은 기준값", bodyMd: null, ownerId: null, status: "active",
} as unknown as Row;

test("patch의 값이 모두 현재와 같으면 바뀌지 않은 것이다", () => {
  expect(termFieldsChanged({ nameEn: "Black Level", domain: ["ISP", "센서"], status: "active" }, current)).toBe(false);
  expect(termFieldsChanged({}, current)).toBe(false);
});

test("null과 빈 값 사이, 배열 순서, 텍스트 한 글자도 변경으로 본다", () => {
  expect(termFieldsChanged({ bodyMd: "" }, current)).toBe(true);
  expect(termFieldsChanged({ domain: ["센서", "ISP"] }, current)).toBe(true);
  expect(termFieldsChanged({ definitionMd: "검은 기준값." }, current)).toBe(true);
  expect(termFieldsChanged({ status: "draft" }, current)).toBe(true);
});

const surface = { text: "BLC", lang: "en", kind: "abbreviation", caseSensitive: true, normLoose: "blc", normSpace: "blc" } as const;
const alias = { text: "블랙레벨", lang: "ko", kind: "alias", caseSensitive: false, normLoose: "블랙레벨", normSpace: "블랙레벨" } as const;

test("표기 집합은 순서와 무관하게 비교한다", () => {
  expect(surfacesChanged([surface, alias], [alias, surface])).toBe(false);
});

test("대소문자 구분이나 정규화 키만 달라도 변경이다 — 규칙이 바뀐 뒤 재저장으로 키를 갱신해야 한다", () => {
  expect(surfacesChanged([{ ...surface, caseSensitive: false }], [surface])).toBe(true);
  expect(surfacesChanged([{ ...surface, normLoose: "b-l-c" }], [surface])).toBe(true);
  expect(surfacesChanged([surface], [surface, alias])).toBe(true);
});
