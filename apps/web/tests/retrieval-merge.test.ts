import { expect, test } from "vitest";
import { interleaveEvidence, mergeWikiHits } from "../src/lib/ai/retrieval.js";
import type { ChatEvidence } from "../src/lib/ai/grounding-values.js";
import type { WikiSearchHit } from "../src/lib/rag/wiki-search.js";

function hit(page: string, start: number, score: number): WikiSearchHit {
  return {
    id: `${page}:${start}`, wikiPageId: page, slug: page, title: page, summary: null, domain: [], revision: 1,
    content: "본문", startOffset: start, endOffset: start + 900, score, rerankScore: null, updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

test("낱말 검색 점수가 더 높아도 벡터가 짚은 구절을 버리지 않는다", () => {
  const merged = mergeWikiHits([hit("a", 5_000, 0.7)], [hit("a", 0, 1), hit("a", 5_100, 1), hit("a", 9_000, 1)], 8);
  expect(merged.map((item) => item.startOffset)).toEqual([5_000, 0]);
});

test("문서 순서는 가장 높은 점수를 따르고 상한은 문서 수로 센다", () => {
  const merged = mergeWikiHits([hit("a", 0, 0.5)], [hit("b", 0, 0.9), hit("b", 2_000, 0.9), hit("c", 0, 0.1)], 2);
  expect(merged.map((item) => item.wikiPageId)).toEqual(["b", "b", "a"]);
});

test("용어 근거가 많아도 회의록과 위키가 앞쪽에 섞인다", () => {
  const evidence = (id: string) => ({ id }) as ChatEvidence;
  const mixed = interleaveEvidence(["t1", "t2", "t3", "t4", "t5"].map(evidence), [evidence("m1")], ["w1", "w2"].map(evidence));
  expect(mixed.map((item) => item.id)).toEqual(["t1", "t2", "m1", "w1", "t3", "t4", "w2", "t5"]);
});
