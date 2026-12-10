export interface NormalizedSurface {
  /** 구분자를 모두 제거한 키. "auto-exposure" -> "autoexposure" */
  loose: string;
  /** 구분자를 단일 공백으로 축약한 키. "auto-exposure" -> "auto exposure" */
  space: string;
}

const SEPARATORS = /[\s\-_/.·・]+/g;

function splitCamelCase(input: string): string {
  return input
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

/**
 * 표기 키와 문서 검증이 함께 쓰는 소문자화. 문자열 전체를 소문자로 바꾸면 "ΔΣ"의 Σ는
 * 어말 시그마 ς가 되지만, 문서는 글자 단위로 바꾸므로 σ가 된다. 저장 키와 문서 쪽이
 * 이렇게 갈라져 "ΔΣ ADC"가 에러 없이 매칭 0건이었다. 그래서 어말 시그마를 σ로 접는다.
 */
export function foldCase(text: string): string {
  return text.toLowerCase().replace(/ς/g, "σ");
}

export function normalizeSurface(text: string): NormalizedSurface {
  const nfkc = text.normalize("NFKC");
  const spaced = foldCase(splitCamelCase(nfkc))
    .replace(SEPARATORS, " ")
    .trim();

  return { loose: spaced.replace(/ /g, ""), space: spaced };
}

/**
 * 대소문자를 구분하는 표기(`caseSensitive`)를 비교할 때 쓰는 키. loose 키처럼 NFKC를
 * 적용하고 구분자를 지우지만 대소문자는 그대로 둔다. "A-E"와 "AE"는 같고 "ae"와는 다르다.
 */
export function caseSensitiveKey(text: string): string {
  return text.normalize("NFKC").replace(SEPARATORS, "");
}
