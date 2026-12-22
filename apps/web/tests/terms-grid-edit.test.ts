import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { carryEdit, type TermRow } from "../src/lib/terms/grid.js";

const grid = readFileSync(path.resolve(import.meta.dirname, "../src/components/terms-grid.tsx"), "utf8");
const row = (id: string, nameKo: string) => ({ id, nameKo, nameEn: null }) as unknown as TermRow;

test("목록 앞에 새 줄이 끼어도 입력하던 칸은 같은 용어를 따라간다", () => {
  expect(carryEdit([row("a", "가"), row("b", "나")], [row("new", "새"), row("a", "가"), row("b", "나")], { r: 1, c: 0, value: "나중" }, "nameKo"))
    .toEqual({ edit: { r: 2, c: 0, value: "나중" }, changedElsewhere: false });
});

test("손대지 않은 칸은 새 값을 받고, 고치던 칸이 바뀌었으면 알린다", () => {
  const before = [row("a", "옛 값")], after = [row("a", "새 값")];
  expect(carryEdit(before, after, { r: 0, c: 0, value: "옛 값" }, "nameKo")).toEqual({ edit: { r: 0, c: 0, value: "새 값" }, changedElsewhere: false });
  expect(carryEdit(before, after, { r: 0, c: 0, value: "내 입력" }, "nameKo")).toEqual({ edit: { r: 0, c: 0, value: "내 입력" }, changedElsewhere: true });
});

test("새 목록에 없는 용어의 편집은 이어 가지 않는다", () => {
  expect(carryEdit([row("a", "가")], [row("b", "나")], { r: 0, c: 0, value: "가" }, "nameKo")).toBeNull();
});

test("채우기 손잡이를 놓으면 실제로 채우고, 셀 편집기는 한글 조합 중의 Enter를 넘긴다", () => {
  expect(grid).toContain('if (drag === "fill") fillDownRef.current();');
  expect(grid.match(/if \(e\.nativeEvent\.isComposing\) return;\n\s+if \(e\.key === "Escape"\)/g)).toHaveLength(3);
});
