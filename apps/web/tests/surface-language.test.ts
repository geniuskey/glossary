import { expect, test } from "vitest";
import { inferSurfaceLang, needsSurfaceLangChoice } from "../src/lib/terms/surface-language.js";

test("한글이 포함된 표기는 국문으로 판정한다", () => {
  expect(inferSurfaceLang("티오")).toBe("ko");
  expect(inferSurfaceLang("A컷")).toBe("ko");
});

test("한글 없이 영문자가 있는 표기는 영문으로 판정한다", () => {
  expect(inferSurfaceLang("T/O")).toBe("en");
  expect(inferSurfaceLang("ISO 9001")).toBe("en");
});

test("숫자와 기호만 있는 표기는 공통으로 판정한다", () => {
  expect(inferSurfaceLang("123")).toBe("neutral");
  expect(inferSurfaceLang("10:1")).toBe("neutral");
});

test("가나가 있는 표기는 일문으로 판정하고 요청 언어를 무시한다", () => {
  expect(inferSurfaceLang("イメージセンサー")).toBe("ja");
  expect(inferSurfaceLang("画像センサ", "zh")).toBe("ja");
  expect(inferSurfaceLang("ｾﾝｻｰ")).toBe("ja");
});

test("한자만 있는 표기는 요청한 zh/ja를 받고, 없으면 공통으로 둔다", () => {
  expect(inferSurfaceLang("传感器")).toBe("neutral");
  expect(inferSurfaceLang("传感器", "zh")).toBe("zh");
  expect(inferSurfaceLang("半導体", "ja")).toBe("ja");
  expect(inferSurfaceLang("API接口", "zh")).toBe("zh");
  expect(inferSurfaceLang("图像・传感器", "zh")).toBe("zh");
  expect(inferSurfaceLang("半導体", "ko")).toBe("neutral");
});

test("문자열로 판정할 수 있는 표기는 요청 언어를 믿지 않는다", () => {
  expect(inferSurfaceLang("T/O", "ko")).toBe("en");
  expect(inferSurfaceLang("티오", "zh")).toBe("ko");
});

test("언어 선택은 한자만 있는 표기에서만 연다", () => {
  expect(needsSurfaceLangChoice("传感器")).toBe(true);
  expect(needsSurfaceLangChoice("API接口")).toBe(true);
  expect(needsSurfaceLangChoice("画像センサ")).toBe(false);
  expect(needsSurfaceLangChoice("漢字어")).toBe(false);
  expect(needsSurfaceLangChoice("Sensor")).toBe(false);
});
