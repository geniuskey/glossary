import type { SurfaceLangLiteral } from "./enums";

const HANGUL_PATTERN = /[ᄀ-ᇿ㄰-㆏가-힯]/;
// 가운뎃점(U+30FB)은 중국어 표기에도 섞여 들어오므로 가나 판정에서 뺀다.
const KANA_PATTERN = /[ぁ-ゟァ-ヺー-ヿㇰ-ㇿｦ-ﾟ]/;
const HAN_PATTERN = /\p{Script=Han}/u;
const LATIN_PATTERN = /[a-z]/i;

/** 한자만으로는 중국어인지 일본어인지 정할 수 없다(画像, 半導体, 传感器). */
export const HAN_SURFACE_LANGS = ["zh", "ja"] as const;
export type HanSurfaceLang = (typeof HAN_SURFACE_LANGS)[number];

/** 이 표기의 언어를 사용자가 골라야 하는가 — 한글·가나 없이 한자가 있는 경우뿐이다. */
export function needsSurfaceLangChoice(text: string): boolean {
  return !HANGUL_PATTERN.test(text) && !KANA_PATTERN.test(text) && HAN_PATTERN.test(text);
}

/**
 * 표기 문자열로 저장 언어를 결정한다. 사용자가 보낸 언어는 문자열로 판정할 수
 * 없는 경우(한자만 있는 표기)에만 받는다 — 그 밖에는 문자열이 단일 진실 공급원이라
 * T/O를 ko로, イメージ를 zh로 저장하는 모순이 생기지 않는다.
 * 한글과 영문이 섞인 현업 표기(A컷, e커머스)는 국문, 가나가 있으면 일문,
 * 한자가 섞인 영문 표기(API接口)는 한자 쪽 언어로 본다.
 */
export function inferSurfaceLang(text: string, requested?: string | null): SurfaceLangLiteral {
  if (HANGUL_PATTERN.test(text)) return "ko";
  if (KANA_PATTERN.test(text)) return "ja";
  if (HAN_PATTERN.test(text)) {
    return HAN_SURFACE_LANGS.includes(requested as HanSurfaceLang) ? requested as HanSurfaceLang : "neutral";
  }
  if (LATIN_PATTERN.test(text)) return "en";
  return "neutral";
}
