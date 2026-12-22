import { expect, test } from "vitest";
import type { ValidationFinding } from "@glossary/engine";
import { wireFindings } from "../src/lib/validation/response.js";

test("지적 위치를 1부터 세는 줄·열로 바꾼다", () => {
  const content = "첫 줄\n둘째 AE\n\nBE";
  const finding = (text: string): ValidationFinding => ({
    rule: "forbidden", severity: "error", message: "", text, start: content.indexOf(text), end: content.indexOf(text) + text.length,
  });
  expect(wireFindings(content, [finding("BE"), finding("AE"), finding("첫")]).map((item) => item.span)).toMatchObject([
    { line: 4, col: 1, endLine: 4, endCol: 3 },
    { line: 2, col: 4, endLine: 2, endCol: 6 },
    { line: 1, col: 1, endLine: 1, endCol: 2 },
  ]);
});
