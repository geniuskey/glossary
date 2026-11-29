import { describe, expect, test } from "vitest";
import { compileLexicon, validateDocument, type LexiconEntry } from "../src/index.js";

const lexicon: LexiconEntry[] = [
  { termId: "ae", slug: "auto-exposure", text: "Auto Exposure", kind: "canonical" },
  { termId: "ae", slug: "auto-exposure", text: "AE", kind: "abbreviation" },
  { termId: "ae", slug: "auto-exposure", text: "자동노출", kind: "discouraged" },
  { termId: "sensor", slug: "image-sensor", text: "이미지 센서", kind: "canonical" },
  { termId: "gain", slug: "gain-control", text: "Gain Control", kind: "canonical" },
  { termId: "gain", slug: "gain-control", text: "GainCtrl", kind: "forbidden", replacement: { text: "Gain Control", slug: "gain-control" } },
  { termId: "ambiguous-a", slug: "a", text: "ISP", kind: "canonical" },
  { termId: "ambiguous-b", slug: "b", text: "ISP", kind: "canonical" },
];

describe("validateDocument", () => {
  test("표기 위치를 보존하면서 비권장·금지 표기를 찾는다", () => {
    const result = validateDocument("AE와 자동노출을 거쳐 GainCtrl을 조정합니다.", lexicon, { extractUnregistered: false });
    expect(result.findings).toEqual([
      expect.objectContaining({ rule: "non_standard", text: "자동노출", start: 4, end: 8, replacement: { text: "Auto Exposure", slug: "auto-exposure" } }),
      expect.objectContaining({ rule: "forbidden", text: "GainCtrl", replacement: { text: "Gain Control", slug: "gain-control" } }),
    ]);
    expect(result.stats).toMatchObject({ matched: 3, errors: 1, warnings: 1 });
  });

  test("공백·하이픈·CamelCase 변형을 하나의 표기로 매칭한다", () => {
    const result = validateDocument("Auto-Exposure, AutoExposure, auto exposure", lexicon, { extractUnregistered: false });
    expect(result.stats.matched).toBe(3);
    expect(result.findings).toHaveLength(0);
  });

  test("동음이의어는 후보를 함께 돌려준다", () => {
    const result = validateDocument("ISP 설정", lexicon, { extractUnregistered: false });
    expect(result.findings[0]).toMatchObject({ rule: "ambiguous", text: "ISP", start: 0, end: 3 });
    expect(result.findings[0]?.candidates).toHaveLength(2);
  });

  test("한국어 조사는 허용하지만 더 긴 단어 안쪽 매칭은 거부한다", () => {
    const result = validateDocument("이미지 센서의 이미지센서티브 값을 확인합니다.", lexicon, { extractUnregistered: false });
    expect(result.stats.matched).toBe(1);
    expect(result.findings).toHaveLength(0);
  });

  test("Markdown 코드·URL·front matter는 검사하지 않는다", () => {
    const document = [
      "---",
      "title: AE",
      "---",
      "본문의 AE는 검사합니다.",
      "`GainCtrl`은 코드입니다.",
      "```ts",
      "const value = GainCtrl;",
      "```",
      "https://example.com/AE",
    ].join("\n");
    const result = validateDocument(document, lexicon, { extractUnregistered: false });
    expect(result.stats.matched).toBe(1);
    expect(result.findings).toHaveLength(0);
  });

  test("등록되지 않은 약어 후보를 추출하고 무시 목록을 적용한다", () => {
    const result = validateDocument("MIPI와 AWB, TODO를 확인합니다.", lexicon, { ignoredCandidates: ["TODO"] });
    expect(result.findings.filter((finding) => finding.rule === "unregistered").map((finding) => finding.text)).toEqual(["MIPI", "AWB"]);
  });

  test("컴파일된 사전을 재사용하고 사전 버전을 응답에 포함한다", () => {
    const compiled = compileLexicon(lexicon, "sha256:test");
    const result = validateDocument("AE", compiled, { extractUnregistered: false });
    expect(result.lexiconVersion).toBe("sha256:test");
  });
});

describe("중국어·일본어 문서", () => {
  const cjk: LexiconEntry[] = [
    { termId: "is-zh", slug: "image-sensor", text: "图像传感器", kind: "canonical" },
    { termId: "sensor-zh", slug: "sensor", text: "传感器", kind: "canonical" },
    { termId: "is-ja", slug: "image-sensor", text: "イメージセンサー", kind: "canonical" },
    { termId: "lock", slug: "lock", text: "ロック", kind: "canonical" },
    { termId: "sensa", slug: "sensor", text: "センサ", kind: "forbidden" },
    { termId: "api", slug: "api", text: "API", kind: "canonical" },
    { termId: "kichi", slug: "kichi", text: "𠮷野", kind: "canonical" },
  ];
  const matched = (document: string) =>
    validateDocument(document, cjk, { extractUnregistered: false, includeHighlights: true, format: "plain" })
      .highlights!.map((highlight) => highlight.text);

  test("띄어쓰기 없는 한자·히라가나 사이에서도 용어를 찾는다", () => {
    expect(matched("使用图像传感器的分辨率")).toEqual(["图像传感器"]);
    expect(matched("这个传感器很好")).toEqual(["传感器"]);
    expect(matched("イメージセンサーの解像度")).toEqual(["イメージセンサー"]);
    expect(matched("画像センサ。")).toEqual(["センサ"]);
    expect(matched("使用API接口")).toEqual(["API"]);
  });

  test("가타카나 복합어 안쪽은 매칭하지 않는다", () => {
    expect(matched("ブロックを解除")).toEqual([]);
    expect(matched("センサーを交換")).toEqual([]);
  });

  test("영문·한글 경계 규칙은 그대로다", () => {
    expect(matched("XAPI와")).toEqual([]);
  });

  test("반각 가타카나도 저장된 표기와 같은 결과로 정규화한다", () => {
    expect(matched("ｲﾒｰｼﾞｾﾝｻｰの解像度")).toEqual(["ｲﾒｰｼﾞｾﾝｻｰ"]);
  });

  test("서로게이트 쌍 한자 앞뒤 경계를 글자로 읽는다", () => {
    expect(matched("𠮷野家")).toEqual(["𠮷野"]);
    // 𝐀(U+1D400)도 서로게이트 쌍이다. 앞 글자를 잘못 읽으면 단어 안쪽 매칭을 허용한다.
    expect(matched("𝐀API")).toEqual([]);
  });

  const candidates = (document: string) =>
    validateDocument(document, [{ termId: "res", slug: "resolution", text: "解像度", kind: "canonical" }])
      .findings.filter((finding) => finding.rule === "unregistered").map((finding) => finding.text);

  test("가타카나 3자 이상 구간을 미등록 후보로 뽑는다", () => {
    expect(candidates("イメージセンサーモジュールの解像度を確認します。")).toEqual(["イメージセンサーモジュール"]);
    expect(candidates("イメージ・センサーとデータ。ドアを開ける。")).toEqual(["イメージ・センサー", "データ"]);
  });

  test("정의문과 원어 병기에서만 한자 후보를 뽑는다", () => {
    expect(candidates("画像処理とは、画像を加工する技術です。")).toEqual(["画像処理"]);
    expect(candidates("这里的图像传感器是指一种器件。")).toEqual(["图像传感器"]);
    expect(candidates("所谓自动曝光，就是自动调整。")).toEqual(["自动曝光"]);
    expect(candidates("“白平衡”是相机的功能。")).toEqual(["白平衡"]);
    expect(candidates("图像传感器（Image Sensor）\n的自动曝光（Auto Exposure）")).toEqual(["图像传感器", "Image Sensor", "自动曝光", "Auto Exposure"]);
  });

  test("경계가 불확실한 중국어 문장에서는 한자 후보를 만들지 않는다", () => {
    expect(candidates("使用图像传感器（Image Sensor）获取图像。")).toEqual(["Image Sensor"]);
    expect(candidates("这是一个很好的方法，我们使用它来处理。")).toEqual([]);
  });

  test("중국어 문장 속 영문 단어는 원어 병기 후보다", () => {
    expect(candidates("使用sensor获取数据")).toEqual(["sensor"]);
  });
});
