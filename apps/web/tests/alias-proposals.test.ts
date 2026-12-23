import { expect, test } from "vitest";
import { aliasKey, aliasPrompt, isProductModelName, parseAliasProposals, storedAliasProposals } from "../src/lib/ai/alias-proposals";

const answer = (results: unknown) => JSON.stringify({ results });
const none = new Set<string>();

test("제품 모델명은 묻지 않고, 숫자가 든 일반 용어는 묻는다", () => {
  expect(isProductModelName({ nameEn: "IMX921", nameKo: "소니 IMX921 이미지 센서" })).toBe(true);
  expect(isProductModelName({ nameEn: "LYTIA 901", nameKo: "소니 LYTIA 901 이미지 센서" })).toBe(true);
  expect(isProductModelName({ nameEn: "3D IC", nameKo: "3차원 집적회로" })).toBe(false);
  expect(isProductModelName({ nameEn: "BSI", nameKo: "BSI 센서" })).toBe(false);
  expect(isProductModelName({ nameEn: "IMX921", nameKo: null })).toBe(false);
});

test("이미 있는 표기, 중복, 확신이 낮은 제안을 버리고 용어마다 셋까지만 남긴다", () => {
  const parsed = parseAliasProposals(answer([{ id: 1, aliases: [
    { text: "NOISE", kind: "alias", confidence: 0.9 },
    { text: "노이즈", kind: "alias", confidence: 0.9 },
    { text: "노 이즈", kind: "alias", confidence: 0.9 },
    { text: "소음", kind: "alias", confidence: 0.3 },
    { text: "가", kind: "alias", confidence: 0.6 }, { text: "나", kind: "alias", confidence: 0.6 }, { text: "다", kind: "alias", confidence: 0.6 },
  ] }]), [new Set([aliasKey("Noise")])]);
  expect(parsed?.[0]?.map((item) => item.text)).toEqual(["노이즈", "가", "나"]);
});

test("응답에서 빠지거나 범위를 벗어난 id가 다른 용어의 제안을 밀지 않는다", () => {
  const item = { text: "노이즈", kind: "alias", confidence: 0.9 };
  const parsed = parseAliasProposals(answer([{ id: 2, aliases: [item] }, { id: 9, aliases: [item] }, { id: 0, aliases: [item] }]), [none, none]);
  expect(parsed?.map((list) => list.length)).toEqual([0, 1]);
});

test("해석할 수 없는 응답은 빈 제안으로 저장하지 않게 null로 알린다", () => {
  expect(parseAliasProposals("죄송합니다", [none])).toBeNull();
  expect(parseAliasProposals("{}", [none])).toBeNull();
});

test("한글이 섞인 약어는 별칭으로 바꾸고, 형식이 틀린 항목은 버린다", () => {
  expect(storedAliasProposals([
    { text: "ps 분해능", kind: "abbreviation", confidence: 0.6 },
    { text: " ULK ", kind: "abbreviation", confidence: 2 },
    { text: "", kind: "alias", confidence: 1 }, { text: 3 }, null, { text: "가\n나", confidence: 1 },
  ])).toEqual([
    { text: "ps 분해능", kind: "alias", confidence: 0.6 },
    { text: "ULK", kind: "abbreviation", confidence: 1 },
  ]);
  expect(storedAliasProposals("깨진 값")).toEqual([]);
});

test("프롬프트의 id는 응답을 나누는 순서와 같다", () => {
  const term = { nameKo: null, fullNameEn: null, domain: [], definition: "" };
  const user = aliasPrompt([{ ...term, nameEn: "A" }, { ...term, nameEn: "B" }])[1]!.content;
  expect(JSON.parse(user.replace("TERMS=", "")).map((item: { id: number; nameEn: string }) => [item.id, item.nameEn])).toEqual([[1, "A"], [2, "B"]]);
});
