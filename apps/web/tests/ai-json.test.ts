import { expect, test } from "vitest";
import { parseAiJson } from "../src/lib/ai/json.js";

test("모델의 think·코드블록·설명 포장을 제거하고 JSON을 복원한다", () => {
  expect(parseAiJson('설명입니다. <think>중간 사고 {"bad":true}</think> ```json\n{"ok":true,"text":"} 안의 문자"}\n```')).toEqual({ ok: true, text: "} 안의 문자" });
});

test("균형이 맞지 않는 응답은 null로 남겨 안전한 상위 폴백을 선택하게 한다", () => {
  expect(parseAiJson('{"items":[1,2]')).toBeNull();
});

test("온전한 JSON은 본문 안의 코드 블록과 think 표기를 그대로 둔다", () => {
  const value = { bodyMd: "예시\n```json\n{\"a\":1}\n```\n<think>표기</think>" };
  expect(parseAiJson(JSON.stringify(value))).toEqual(value);
  expect(parseAiJson("```json\n" + JSON.stringify(value) + "\n```")).toMatchObject({ bodyMd: expect.stringContaining("```json") });
});

test("설명 속 각주보다 객체를 고르고, 배열뿐이면 배열을 쓴다", () => {
  expect(parseAiJson('근거 [1]입니다. {"done":true}')).toEqual({ done: true });
  expect(parseAiJson('결과: [{"id":1}]')).toEqual([{ id: 1 }]);
});
