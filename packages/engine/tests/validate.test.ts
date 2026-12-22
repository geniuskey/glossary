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

  describe("한국어 조사 뒤 경계", () => {
    const matchedIn = (document: string, text: string) =>
      validateDocument(document, [{ termId: "t", slug: "t", text, kind: "canonical" }], { extractUnregistered: false, includeHighlights: true })
        .highlights!.map((highlight) => highlight.text);

    test("조사처럼 시작하는 더 긴 낱말 안에서는 용어를 찾지 않는다", () => {
      expect(matchedIn("전기도금 공정", "전기")).toEqual([]);
      expect(matchedIn("데이터과학 팀", "데이터")).toEqual([]);
      expect(matchedIn("전기의자", "전기")).toEqual([]);
      expect(matchedIn("바나나", "바")).toEqual([]);
    });

    test("겹친 조사와 '이다' 활용형은 받는다", () => {
      expect(matchedIn("전기도 끊겼다", "전기")).toEqual(["전기"]);
      expect(matchedIn("데이터에서는 보이지 않는다", "데이터")).toEqual(["데이터"]);
      expect(matchedIn("센서로부터, 센서와의 거리", "센서")).toEqual(["센서", "센서"]);
      expect(matchedIn("AE란 무엇인가", "AE")).toEqual(["AE"]);
      expect(matchedIn("핵심 부품은 이미지센서이며 렌즈가 아니다.", "이미지센서")).toEqual(["이미지센서"]);
      expect(matchedIn("칩입니다.", "칩")).toEqual(["칩"]);
    });
  });

  describe("대소문자 구분 표기", () => {
    const itSurface: LexiconEntry = { termId: "it", slug: "it", text: "IT", kind: "forbidden", caseSensitive: true };
    const findings = (document: string, entries: LexiconEntry[] = [itSurface]) =>
      validateDocument(document, entries, { extractUnregistered: false }).findings.map((finding) => finding.text);

    test("대소문자가 다르면 매칭하지 않는다", () => {
      expect(findings("it is fine")).toEqual([]);
      expect(findings("It works.")).toEqual([]);
      expect(findings("IT 부서와 I-T 표기")).toEqual(["IT", "I-T"]);
    });

    test("구분하지 않는 표기는 그대로 대소문자를 무시한다", () => {
      expect(findings("it is fine", [{ ...itSurface, caseSensitive: false }])).toEqual(["it"]);
      expect(findings("it is fine", [{ ...itSurface, caseSensitive: undefined }])).toEqual(["it"]);
    });

    test("같은 키의 다른 용어가 구분하지 않으면 그 용어로 매칭한다", () => {
      const result = validateDocument("it", [itSurface, { termId: "other", slug: "other", text: "it", kind: "canonical" }], { extractUnregistered: false, includeHighlights: true });
      expect(result.findings).toEqual([]);
      expect(result.highlights).toEqual([expect.objectContaining({ text: "it", termId: "other" })]);
    });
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

describe("일반어는 미등록 후보가 아니다", () => {
  const candidates = (document: string) =>
    validateDocument(document, [], { format: "plain" })
      .findings.filter((finding) => finding.rule === "unregistered").map((finding) => finding.text);

  test("한국어 문장 속 일반 영단어·업무 약어를 거른다", () => {
    expect(candidates("이 glossary 문서는 CEO 보고용이며 USD 기준 Update 내역을 담는다.")).toEqual([]);
    expect(candidates("공정 담당자가 CMP slurry와 wafer 상태를 GLOSSARY에 적었다.")).toEqual(["CMP", "slurry", "wafer"]);
  });

  test("정의문의 일반 한국어 낱말과 형용사 관형형을 거른다", () => {
    expect(candidates("문서란 기록이다. 커다란 웨이퍼를 쓴다. 식각이란 막을 깎는 공정이다.")).toEqual(["식각"]);
  });

  test("일반 수식어 하이픈 복합어는 거르고 기술 복합어는 남긴다", () => {
    expect(candidates("real-world 조건과 high-speed 인터페이스, five-year 계획")).toEqual([]);
    expect(candidates("The sensor uses time-of-flight and single-photon detection.")).toEqual(["time-of-flight", "single-photon"]);
  });

  test("영어 문장의 제목·이름 구절은 후보가 아니고 약어를 정의할 때만 받는다", () => {
    expect(candidates("Late Breaking News: Jeffrey Mathews joins the Editorial Team.")).toEqual([]);
    expect(candidates("The Image Signal Processor (ISP) handles demosaicing.")).toEqual(["Image Signal Processor", "ISP"]);
    expect(candidates("이 블록은 Image Signal Processor 역할을 한다.")).toEqual(["Image Signal Processor"]);
    expect(candidates("자세한 내용은 Recent Comments 메뉴에 있다.")).toEqual([]);
  });

  test("웹 주소 형태의 표기는 후보가 아니다", () => {
    expect(candidates("출처는 kilopixel.net 블로그다.")).toEqual([]);
  });
});

// DB에 저장하는 표기 키(normalizeSurface)와 문서 쪽 투영이 갈라지면 매칭이 에러 없이
// 0건이 된다. 표기를 그대로 문서로 넣었을 때 표기 전체가 잡히는지로 두 쪽을 맞춰 본다.
describe("표기 정규화와 문서 투영의 일치", () => {
  test.each([
    "Auto Exposure", "MIPI Rx", "IMX999", "이미지 센서", "ＡＥ",
    "イメージ・センサー", "ﾃﾞｼﾞﾀﾙｹﾞｲﾝ", "图像 传感器", "𠮷野",
    "ΔΣ ADC", "ΣΔ", "ΣΔ-ADC", "δς", "İSO", "ẞ",
  ])("%s", (text) => {
    const result = validateDocument(text, [{ termId: "t", slug: "t", text, kind: "forbidden" }], { format: "plain", extractUnregistered: false });
    expect(result.findings).toEqual([expect.objectContaining({ start: 0, end: text.length })]);
  });
});

describe("Markdown 구조와 문장 경계", () => {
  const lexicon = compileLexicon([
    { termId: "1", slug: "exposure-time", text: "노출시간", kind: "canonical" },
    { termId: "2", slug: "image-sensor", text: "이미지센서", kind: "canonical" },
    { termId: "3", slug: "old", text: "노광", kind: "forbidden" },
  ]);
  const found = (document: string) => validateDocument(document, lexicon, { includeHighlights: true, extractUnregistered: false })
    .highlights!.map((item) => item.text);

  test("제목·문단·목록·문장을 넘어 이어 붙인 글자는 용어가 아니다", () => {
    for (const document of ["## 노출\n\n시간을 줄인다.", "# 노출\n시간", "노출\r\n\r\n시간", "- 노출\n- 시간", "노출\n1. 시간", "값은 노출. 시간은 길다"]) {
      expect(found(document), JSON.stringify(document)).toEqual([]);
    }
  });

  test("문단 안에서 접힌 줄과 약어 마침표는 그대로 잇는다", () => {
    expect(found("이미지\n센서를 쓴다")).toEqual(["이미지\n센서"]);
    expect(found("이미지-센서와 이미지 센서")).toEqual(["이미지-센서", "이미지 센서"]);
    const names = compileLexicon([{ termId: "1", slug: "us", text: "U.S. Army", kind: "canonical" }]);
    expect(validateDocument("U.S. Army", names).stats.matched).toBe(1);
  });

  test("한 줄 코드가 문서 끝까지 검사를 끄지 않고, 긴 펜스 안의 짧은 펜스는 본문이다", () => {
    expect(found("```npm install``` 를 실행한다.\n\n노광 금지")).toEqual(["노광"]);
    expect(validateDocument("````\n```\n노광\n```\n````\n노광", lexicon).findings.map((item) => item.start)).toEqual([21]);
    expect(found("```\n노광\n``` 아님\n노광\n```")).toEqual([]);
  });

  test("링크 주소는 검사하지 않고 링크 글자는 검사한다", () => {
    expect(found("[노광](docs/노광_(1).md)")).toEqual(["노광"]);
  });

  test("복수 접미사와 '이다' 과거형도 받는다", () => {
    expect(found("이미지센서들은 이미지센서였습니다. 이미지센서이거나")).toHaveLength(3);
    expect(found("이미지센서인지")).toEqual([]);
  });

  test("매칭과 코드 조각이 수만 개인 문서도 선형 시간에 끝난다", () => {
    const document = "`code` 이미지센서의 노출시간은 노광 WidgetX\n".repeat(40_000);
    const started = performance.now();
    const result = validateDocument(document, lexicon, { includeHighlights: true });
    expect(result.stats.matched).toBe(120_000);
    // 제곱으로 느려지던 구현은 이 크기에서 1분을 넘겼다. 느린 CI에서도 흔들리지 않게 넉넉히 잡는다.
    expect(performance.now() - started).toBeLessThan(15_000);
  }, 120_000);
});
