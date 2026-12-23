import { expect, test } from "vitest";
import { planParentheticalNames, splitParenthetical } from "../src/lib/terms/parenthetical-names";

const surface = (text: string, kind: "canonical" | "alias" | "abbreviation" | "full_name" | "discouraged", lang: "ko" | "en" = "en") => ({ text, kind, lang, caseSensitive: false });

test.each([
  ["개구수(NA)", "개구수", "NA"],
  ["규소（실리콘）", "규소", "실리콘"],
  ["LYTIA 710 (IMX917)", "LYTIA 710", "IMX917"],
  ["갤럭시코어 GC16B3 (GC16B3C) 이미지 센서", "갤럭시코어 GC16B3 이미지 센서", "GC16B3C"],
  ["CMP(화학적 기계 연마)", "CMP", "화학적 기계 연마"],
  ["이미지 센서(CIS)용 렌즈", "이미지 센서용 렌즈", "CIS"],
])("%s에서 이름과 괄호 안을 나눈다", (name, base, inner) => {
  expect(splitParenthetical(name)).toEqual({ base, inner });
});

test.each([
  ["Gallium(III) Oxide", "영문에 붙은 괄호는 표기의 일부"],
  ["f(x)", "영문에 붙은 괄호는 표기의 일부"],
  ["산화갈륨(III)", "산화수"],
  ["검사 단계(2)", "번호"],
  ["(주)삼성전자", "앞에 이름이 없음"],
  ["평가용 모듈(대개 회로 카드).", "이름 자리에 들어간 문장"],
  ["센서(CIS)(APS)", "괄호가 둘"],
  ["개구수(NA", "닫히지 않은 괄호"],
  ["노출(노출)", "안팎이 같음"],
  ["개구수()", "빈 괄호"],
])("%s는 나누지 않는다 — %s", (name) => {
  expect(splitParenthetical(name)).toBeNull();
});

test("괄호 안이 이미 대표 영문이면 이름만 정리하면 된다", () => {
  const plan = planParentheticalNames({ nameEn: "NA", nameKo: "개구수(NA)" }, [surface("NA", "canonical"), surface("개구수(NA)", "canonical", "ko")]);
  expect(plan).toEqual({
    names: [{ field: "nameKo", before: "개구수(NA)", after: "개구수" }],
    aliases: [{ text: "NA", kind: "abbreviation", registered: true }],
    certain: true,
  });
});

test("등록되지 않은 영문 약어는 추가하고, 한글 괄호는 사람이 뜻을 확인하게 한다", () => {
  expect(planParentheticalNames({ nameEn: "DUV Lithography", nameKo: "심자외선 리소그래피(DUV)" }, [])).toMatchObject({
    aliases: [{ text: "DUV", kind: "abbreviation", registered: false }], certain: true,
  });
  // "온너 테크놀로지즈(일본)"의 일본은 별칭이 아니다. 규칙만으로는 "규소(실리콘)"과 가를 수 없다.
  expect(planParentheticalNames({ nameKo: "온너 테크놀로지즈(일본)" }, [])).toMatchObject({
    aliases: [{ text: "일본", kind: "alias", registered: false }], certain: false,
  });
});

test("영문·국문에 같은 괄호가 있으면 두 이름을 함께 고치고 별칭은 하나만 만든다", () => {
  const plan = planParentheticalNames({ nameEn: "LYTIA 710 (IMX917)", nameKo: "소니 LYTIA 710 (IMX917) 이미지 센서" }, []);
  expect(plan?.names.map((name) => name.after)).toEqual(["LYTIA 710", "소니 LYTIA 710 이미지 센서"]);
  expect(plan?.aliases).toEqual([{ text: "IMX917", kind: "alias", registered: false }]);
});
