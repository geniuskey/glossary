import { expect, test } from "vitest";
import { editRegion, mergeVerdicts, pendingCandidates, rebaseResult, rebaseSpan } from "../src/lib/validation/live-check";

test("바뀐 구간 앞의 위치는 두고, 뒤는 밀고, 걸친 위치는 버린다", () => {
  const before = "CMP 뒤 dishing 확인";
  const after = "CMP 공정 뒤 dishing 확인";
  const region = editRegion(before, after);
  expect(region).toEqual({ start: 4, beforeEnd: 4, afterEnd: 7 });
  expect(rebaseSpan({ start: 0, end: 3 }, region)).toEqual({ start: 0, end: 3 });
  expect(rebaseSpan({ start: 6, end: 13 }, region)).toEqual({ start: 9, end: 16 });
  expect(after.slice(9, 16)).toBe("dishing");

  const typo = editRegion("wafer test", "wafr test");
  expect(rebaseSpan({ start: 0, end: 5 }, typo)).toBeNull();
  expect(rebaseSpan({ start: 6, end: 10 }, typo)).toEqual({ start: 5, end: 9 });
});

test("같은 글자가 이어진 곳을 지워도 앞뒤 공통 부분이 겹치지 않는다", () => {
  expect(editRegion("aaa", "aa")).toEqual({ start: 2, beforeEnd: 3, afterEnd: 2 });
  expect(editRegion("", "abc")).toEqual({ start: 0, beforeEnd: 0, afterEnd: 3 });
  expect(editRegion("abc", "abc")).toEqual({ start: 3, beforeEnd: 3, afterEnd: 3 });
});

test("응답을 기다리는 사이 바뀐 본문에 결과 위치를 맞춘다", () => {
  const result = {
    stats: { matched: 1 },
    findings: [{ rule: "unregistered", matchedText: "dishing", span: { start: 6, end: 13 } }],
    highlights: [{ matchedText: "CMP", span: { start: 0, end: 3 } }, { matchedText: "dishing", span: { start: 6, end: 13 } }],
  };
  const moved = rebaseResult(result, "CMP 뒤 dishing", "CMP 공정 뒤 dishing");
  expect(moved.findings[0]!.span).toEqual({ start: 9, end: 16 });
  expect(moved.highlights.map((item) => item.span.start)).toEqual([0, 9]);
  expect(rebaseResult(result, "같음", "같음")).toBe(result);
});

test("이미 판정받은 표기와 커서가 닿은 낱말은 AI에 묻지 않는다", () => {
  const findings = [
    { rule: "unregistered", matchedText: "dishing", span: { start: 0, end: 7 } },
    { rule: "unregistered", matchedText: "slurr", span: { start: 10, end: 15 } },
    { rule: "unregistered", matchedText: "glossary", span: { start: 20, end: 28 } },
    { rule: "registered", matchedText: "CMP", span: { start: 30, end: 33 } },
  ];
  expect(pendingCandidates(findings, new Set(["glossary"]), 15)).toEqual({ ask: ["dishing"], typing: ["slurr"] });
  expect(pendingCandidates(findings, new Set(["glossary"]), null)).toEqual({ ask: ["dishing", "slurr"], typing: [] });
  // 같은 표기가 다른 곳에도 있어도 지금 치는 중이면 묻지 않는다.
  const repeated = [...findings, { rule: "unregistered", matchedText: "slurr", span: { start: 40, end: 45 } }];
  expect(pendingCandidates(repeated, new Set(), 12).ask).not.toContain("slurr");
});

test("새 판정이 같은 표기의 예전 판정을 대신한다", () => {
  const merged = mergeVerdicts(
    [{ text: "dishing", surfaces: ["dishing"], keep: true }, { text: "glossary", surfaces: ["glossary"], keep: false }],
    [{ text: "Dishing", surfaces: ["dishing", "Dishing"], keep: false }],
  );
  expect(merged.map((item) => item.text)).toEqual(["glossary", "Dishing"]);
});
