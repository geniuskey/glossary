import { eq, or } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { completionStatus } from "@/lib/terms/completion";
import { computedStatus } from "@/lib/terms/completion-sql";
import { createDb, terms } from "@glossary/db";
import { createTerm } from "../src/lib/terms/create.js";
import { listClassificationReviewCandidates } from "../src/lib/terms/classification-review.js";
import {
  getTermByIdOrSlug,
  listContributionTerms,
  listGraphTermsWithTotal,
  listPublishedTermRows,
  listRelatedTerms,
  listTermRows,
  listTerms,
  recentlyUpdatedTerms,
  termFacets,
  termNeedsContribution,
} from "../src/lib/terms/query.js";

const db = createDb(process.env.DATABASE_URL_TEST!);
const ids: string[] = [];

test("관계도 총계는 표시 제한과 무관하며 도메인·분류·주제 필터를 따른다", async () => {
  const domain = `graph-count-${Date.now()}`;
  for (const [index, category, topic] of [[0, "design", "노출"], [1, "design", "노출"], [2, "process", "다른 주제"]] as const) {
    const fixture = await createTerm({ nameEn: `${domain}-${index}`, domain: [domain], category: [category], topic, status: "active", surfaces: [] }, null);
    ids.push(fixture.term.id);
  }
  const all = await listGraphTermsWithTotal({ domain, limit: 1 });
  expect(all.items).toHaveLength(1);
  expect(all.total).toBe(3);
  const filtered = await listGraphTermsWithTotal({ domain, category: "design", topic: "노출", limit: 1 });
  expect(filtered.items).toHaveLength(1);
  expect(filtered.total).toBe(2);
  const empty = await listGraphTermsWithTotal({ domain, category: "design", topic: "다른 주제" });
  expect(empty).toEqual({ items: [], total: 0 });
});

test("여러 태그는 각각 필터와 태그 목록에서 재사용된다", async () => {
  const tag = `태그-${Date.now()}`;
  const created = await createTerm({ nameEn: `tag-probe-${Date.now()}`, domain: [], category: [], tags: [tag, "공통"], surfaces: [] }, null);
  ids.push(created.term.id);
  const detail = await getTermByIdOrSlug(created.term.id);
  expect(detail?.tags).toEqual([tag, "공통"]);
  const { items } = await listTerms({ topic: tag, page: 1, pageSize: 20 });
  expect(items.map((term) => term.id)).toContain(created.term.id);
  const facets = await termFacets();
  expect(facets.topics.map((facet) => facet.value)).toContain(tag);
});

// R43: terms-create.test.ts도 nameEn "AE" -> slug "ae"로 같은 fixture를 만든다.
// 파일은 순차 실행되지만(fileParallelism: false), 그 파일이 afterEach/afterAll을
// 못 돌고 죽으면 "ae"가 남아있을 수 있다. 그러면 여기서 만드는 createTerm은
// "ae-2"를 받고, getTermByIdOrSlug("ae")로 문자열을 고정해 조회하면 남의 stale
// row를 조용히 읽게 된다. 그래서:
//   1) beforeAll에서 이 파일이 쓰는 슬러그 패턴을 앵커링된 정규식으로 먼저 지운다
//      (후보는 정확히 "ae"/"ae-2"/"ae-3" 세 개의 eq로만 좁히고, 최종 삭제는 JS
//      정규식으로 재확인한다 — LIKE는 쓰지 않는다. F9(리뷰): 이전 버전 주석이
//      "LIKE 'ae%'로 좁힌다"고 잘못 적혀 있었다).
//   2) 이후 모든 단언은 literal slug("ae")가 아니라 createTerm이 실제로 반환한
//      ae.term.slug를 사용한다.
async function purgeFixtures() {
  const exactPattern = /^ae(-\d+)?$/;
  const candidates = await db
    .select({ id: terms.id, slug: terms.slug })
    .from(terms)
    .where(or(eq(terms.slug, "ae"), eq(terms.slug, "ae-2"), eq(terms.slug, "ae-3")));
  const ids2 = candidates.filter((r) => exactPattern.test(r.slug)).map((r) => r.id);
  for (const id of ids2) await db.delete(terms).where(eq(terms.id, id));
}

let aeSlug = "";
let nakedAbbreviationId = "";
let nakedName = "";
let completeDraftId = "";
let relatedTermId = "";
let koreanOnlySlug = "";

beforeAll(async () => {
  await purgeFixtures();

  const ae = await createTerm(
    {
      nameEn: "AE",
      fullNameEn: "Auto Exposure",
      nameKo: "자동노출",
      domain: ["ISP"],
      category: ["design", "process"],
      topic: "QueryRelationProbe",
      status: "active",
      qualityProfile: "context",
      surfaces: [
        { text: "AE", lang: "en", kind: "abbreviation" },
        { text: "오토익스포저", lang: "ko", kind: "discouraged" },
      ],
    },
    null,
  );
  const hw = await createTerm(
    {
      nameEn: "AE",
      fullNameEn: "Application Engineer",
      domain: ["PM"],
      status: "active",
      surfaces: [],
    },
    null,
  );
  // R61(F4): 동음이의어 dedup을 증명하려면 "ae"와 normLoose가 겹치는 표기를
  // *두 개* 가진 term이 필요하다 — "AE"(-> "ae")와 "Auto Exposure"(-> "autoexposure")
  // 둘 다 ae.term의 표기 normLoose와 정확히 같다. selectDistinctOn이 없으면 이
  // term이 homonyms에 두 번 나온다.
  const dupe = await createTerm(
    {
      nameEn: "AE Dedup Probe",
      domain: ["QA"],
      status: "active",
      surfaces: [
        { text: "AE", lang: "en", kind: "discouraged" },
        { text: "Auto Exposure", lang: "en", kind: "discouraged" },
      ],
    },
    null,
  );
  const naked = await createTerm(
    {
      nameEn: `NKT${Date.now()}`,
      domain: [],
      status: "active",
      surfaces: [],
    },
    null,
  );
  const draft = await createTerm(
    {
      nameEn: "CompleteDraftQueryProbe",
      domain: ["QA"],
      status: "draft",
      definitionMd: "검토만 남은 완성된 초안.",
      surfaces: [],
    },
    null,
  );
  const related = await createTerm(
    {
      nameEn: `Related Exposure ${Date.now()}`,
      domain: ["ISP", "Sensor"],
      category: ["design"],
      topic: "QueryRelationProbe",
      status: "active",
      definitionMd: "상세 화면 관련 용어 테스트.",
      surfaces: [],
    },
    null,
  );
  const koreanOnly = await createTerm(
    {
      nameKo: `한글 URL 테스트 ${Date.now()}`,
      domain: [],
      status: "active",
      surfaces: [],
    },
    null,
  );
  ids.push(ae.term.id, hw.term.id, dupe.term.id, naked.term.id, draft.term.id, related.term.id, koreanOnly.term.id);
  aeSlug = ae.term.slug;
  nakedAbbreviationId = naked.term.id;
  nakedName = naked.term.nameEn!;
  completeDraftId = draft.term.id;
  relatedTermId = related.term.id;
  koreanOnlySlug = koreanOnly.term.slug;
});

afterAll(async () => {
  for (const id of ids) await db.delete(terms).where(eq(terms.id, id));
});

test("홈의 최근 용어는 시트의 최신 6개와 순서가 같고 추가 표기만 보여 준다", async () => {
  const nameEn = `Home-${Date.now()}`;
  const { term } = await createTerm({
    nameEn, domain: [], definitionMd: "홈에 보이는 정의",
    surfaces: [
      { text: nameEn, lang: "en", kind: "abbreviation" },
      { text: "다른 이름", lang: "ko", kind: "alias" },
      { text: "금지된 이름", lang: "ko", kind: "forbidden" },
    ],
  }, null);
  ids.push(term.id);
  const recent = await recentlyUpdatedTerms();
  const sheet = await listTerms({ page: 1, pageSize: 6, sort: "updatedAt", dir: "desc" });
  expect(recent.map((item) => item.id)).toEqual(sheet.items.map((item) => item.id));
  expect(recent.find((item) => item.id === term.id)).toMatchObject({
    definitionMd: "홈에 보이는 정의", surfaces: [{ text: "다른 이름", kind: "alias" }],
  });
});

test("슬러그로 상세를 조회한다", async () => {
  const detail = await getTermByIdOrSlug(aeSlug);
  expect(detail?.nameEn).toBe("AE");
  expect(detail?.categories).toEqual(["design", "process"]);
  expect(detail?.categoryLabels).toEqual(["설계", "공정"]);
  expect(detail?.surfaces.length).toBeGreaterThanOrEqual(3);
});

test("percent-encoded 한글 전용 slug로도 상세를 조회한다", async () => {
  const detail = await getTermByIdOrSlug(encodeURIComponent(koreanOnlySlug));
  expect(detail?.slug).toBe(koreanOnlySlug);
});

test("두 번째 업무 분류로도 용어를 필터링한다", async () => {
  const result = await listTerms({ category: "process", page: 1, pageSize: 20 });
  expect(result.items.map((term) => term.id)).toContain(ids[0]);
});

// R60(F3): isUuid 분기의 반대쪽(byId)은 아무도 실행하지 않았다 — query.ts:70의
// 삼항을 뒤집어 UUID도 slug 쪽으로 보내도 그린이었다. term.id로 직접 조회한다.
test("id로 상세를 조회한다 (R60)", async () => {
  const detail = await getTermByIdOrSlug(ids[0]!);
  expect(detail?.slug).toBe(aeSlug);
  expect(detail?.nameEn).toBe("AE");
});

test("동음이의어를 상세에 함께 싣는다", async () => {
  const detail = await getTermByIdOrSlug(aeSlug);
  expect(detail?.homonyms.map((h) => h.id)).toContain(ids[1]);
  // R61(F4): 자기 자신은 동음이의어 목록에 나오면 안 된다 —
  // ne(terms.id, term.id)를 지워도 이 단언이 없으면 그린으로 남는다.
  expect(detail?.homonyms.map((h) => h.id)).not.toContain(ids[0]);
});

// R61(F4): dupe term은 ae의 표기 두 개("ae", "autoexposure")와 동시에 매치되는
// 표기를 가진다 — selectDistinctOn을 평범한 select로 되돌려도 위의
// "동음이의어를 상세에 함께 싣는다" 테스트는 여전히 그린이다(toContain은 중복을
// 못 잡는다). 정확히 한 번만 나오는지 직접 센다.
test("동음이의어는 표기가 여러 개 겹쳐도 한 번만 나온다 (R61)", async () => {
  const detail = await getTermByIdOrSlug(aeSlug);
  const occurrences = detail?.homonyms.filter((h) => h.id === ids[2]) ?? [];
  expect(occurrences.length).toBe(1);
});

test("관련 용어는 같은 도메인·카테고리에서 찾고 자기 자신과 초안은 제외한다", async () => {
  const detail = await getTermByIdOrSlug(aeSlug);
  expect(detail).not.toBeNull();
  if (!detail) return;

  const related = await listRelatedTerms(detail, 20);
  const probe = related.find((term) => term.id === relatedTermId);
  expect(probe).toMatchObject({ sameCategory: true, sameTopic: true, sharedDomains: ["ISP"] });
  expect(related.map((term) => term.id)).not.toContain(detail.id);
  expect(related.map((term) => term.id)).not.toContain(completeDraftId);
});

test("도메인과 카테고리가 모두 없으면 관련 용어 조회는 빈 배열이다", async () => {
  await expect(listRelatedTerms({ id: ids[3]!, domain: [], categories: [], category: null, topic: null, tags: [] })).resolves.toEqual([]);
});

test("비권장 표기로 검색해도 해당 용어가 나온다", async () => {
  const { items } = await listTerms({ q: "오토익스포저", page: 1, pageSize: 20 });
  expect(items.map((t) => t.id)).toContain(ids[0]);
});

test("표기 변형으로 검색해도 찾는다", async () => {
  const { items } = await listTerms({ q: "auto-exposure", page: 1, pageSize: 20 });
  expect(items.map((t) => t.id)).toContain(ids[0]);
});

test("구분 기호만 있는 검색어는 빈 결과를 반환하고 DB 유사도 연산을 실행하지 않는다", async () => {
  await expect(listTerms({ q: "--- · _", page: 1, pageSize: 20 })).resolves.toEqual({
    items: [],
    total: 0,
  });
});

test("정리 대기열은 비어 있는 핵심 정보를 함께 돌려준다", async () => {
  const queue = await listContributionTerms(500);
  const naked = queue.items.find((item) => item.id === nakedAbbreviationId);
  expect(naked?.completion).toMatchObject({
    complete: false,
    completed: 0,
    total: 2,
    missing: ["definition", "context"],
  });
  expect(queue.total).toBeGreaterThanOrEqual(queue.items.length);
});

test("기존 명시 기준과 관계없이 Full name이 있는 약어는 자동 판정되어 정리 대기열에서 제외된다", async () => {
  const queue = await listContributionTerms(500);
  expect(queue.items.map((item) => item.id)).not.toContain(ids[0]);
});

test("기준을 만족한 용어는 요청 상태와 무관하게 공동 정리 대기열에서 제외된다", async () => {
  const queue = await listContributionTerms(500);
  expect(queue.items.map((item) => item.id)).not.toContain(completeDraftId);
});

test("제안 검토에서 지정한 용어는 제한된 공동 정리 목록에 우선 포함한다", async () => {
  const queue = await listContributionTerms(1, undefined, nakedAbbreviationId);
  expect(queue.items[0]?.id).toBe(nakedAbbreviationId);
});

test("분류 축별 정리 목록은 해당 축이 비어 있는 용어만 돌려준다", async () => {
  const domains = await listClassificationReviewCandidates("domain", 500);
  const categories = await listClassificationReviewCandidates("category", 500);
  const filteredDomains = await listClassificationReviewCandidates("domain", 500, nakedName);
  expect(domains.map((item) => item.id)).toContain(nakedAbbreviationId);
  expect(categories.map((item) => item.id)).toContain(nakedAbbreviationId);
  expect(domains.map((item) => item.id)).not.toContain(ids[0]);
  expect(categories.map((item) => item.id)).not.toContain(ids[0]);
  expect(domains.find((item) => item.id === nakedAbbreviationId)?.revision).toBe(1);
  expect(filteredDomains.map((item) => item.id)).toEqual([nakedAbbreviationId]);
});

test("제안 검토 목록에서 선택한 용어를 우선 정렬하지 않을 수 있다", async () => {
  const baseline = await listContributionTerms(2);
  expect(baseline.items.length).toBeGreaterThan(1);
  const selectedId = baseline.items[1]!.id;
  const preserved = await listContributionTerms(2, undefined, selectedId, { preservePreferredOrder: true });
  expect(preserved.items.map((item) => item.id)).toEqual(baseline.items.map((item) => item.id));
});

test("정리 상태는 목록과 공유 화면의 노출을 제어하지 않는다", async () => {
  const baseParams = { q: "CompleteDraftQueryProbe", page: 1, pageSize: 20 };
  expect((await listTerms(baseParams)).items.map((term) => term.id)).toContain(completeDraftId);
  expect((await listTerms({ ...baseParams, status: "active" })).items.map((term) => term.id)).toContain(completeDraftId);
  expect((await listTermRows(baseParams)).items.map((term) => term.id)).toContain(completeDraftId);
  expect((await listPublishedTermRows(baseParams)).items.map((term) => term.id)).toContain(completeDraftId);
});

// "auto-exposure"는 구분자만 다를 뿐 normLoose가 "Auto Exposure"와 정확히
// 같아서("autoexposure"), eq(normLoose) 단독으로도 통과한다 — 위 테스트는
// pg_trgm의 `%` 유사도 연산자를 실제로는 exercise하지 않는다. 오타처럼
// normLoose/normSpace 어느 쪽과도 정확히 같지 않은 질의로 pg_trgm 경로를
// 직접 겨냥한다.
test("오타가 섞인 표기도 pg_trgm 유사도로 찾는다", async () => {
  const { items } = await listTerms({ q: "Auto Exposuer", page: 1, pageSize: 20 });
  expect(items.map((t) => t.id)).toContain(ids[0]);
});

test("domain으로 필터링한다", async () => {
  const { items } = await listTerms({ domain: "PM", page: 1, pageSize: 20 });
  expect(items.map((t) => t.id)).toContain(ids[1]);
  expect(items.map((t) => t.id)).not.toContain(ids[0]);
});

test("없는 슬러그는 null을 반환한다", async () => {
  await expect(getTermByIdOrSlug("does-not-exist")).resolves.toBeNull();
});

// R40: TermDetail이 실제로 응답에 없는 컬럼(createdBy 등)을 실어 보내지 않고,
// 인터페이스에 있는 updatedAt은 실어 보내는지 직접 확인한다. 이 단언이 없으면
// getTermByIdOrSlug가 db.select().from(terms) 전체 컬럼을 spread하도록 되돌려도
// 위의 "상세를 조회한다" 테스트는 여전히 그린이다 — nameEn/surfaces만 보기
// 때문이다.
test("상세 응답은 TermDetail 필드만 싣고 원본 테이블의 다른 컬럼은 새지 않는다 (R40)", async () => {
  const detail = await getTermByIdOrSlug(aeSlug);
  expect(detail?.updatedAt).toBeInstanceOf(Date);

  const keys = Object.keys(detail ?? {}).sort();
  expect(keys).toEqual(
    [
      "id", "slug", "qualityProfile", "nameEn", "nameKo", "domain", "categories", "category", "categoryLabel", "categoryLabels", "topic", "tags",
      "ownerId", "ownerName", "status",
      "fullNameEn", "fullNameKo", "definitionMd", "bodyMd", "updatedAt",
      "surfaces", "homonyms",
    ].sort(),
  );
});

test("status로 필터링한다", async () => {
  const { items } = await listTerms({ status: "active", domain: "PM", page: 1, pageSize: 20 });
  expect(items.map((t) => t.id)).toContain(ids[1]);
});

// pagination/total: page/pageSize가 무시되지 않고, total이 매칭 건수 전체(현재
// 페이지 건수가 아니라)를 반영하는지 확인한다. q="AE"는 ae/hw 두 term 모두와
// 매칭되므로(둘 다 nameEn "AE"), pageSize를 1로 좁혀도 total은 여전히 2여야
// 한다 — total을 `items.length`로 잘못 계산하면 이 좁힌 페이지에서 1로
// 줄어들어 잡힌다.
test("pageSize로 페이지당 개수를 제한해도 total은 전체 매칭 건수를 반환한다", async () => {
  const full = await listTerms({ q: "AE", page: 1, pageSize: 20 });
  expect(full.total).toBeGreaterThanOrEqual(2);

  const limited = await listTerms({ q: "AE", page: 1, pageSize: 1 });
  expect(limited.items.length).toBe(1);
  expect(limited.total).toBe(full.total);
});

test("page 2는 1페이지와 다른 결과를 반환한다 (pageSize=1)", async () => {
  const page1 = await listTerms({ q: "AE", page: 1, pageSize: 1 });
  const page2 = await listTerms({ q: "AE", page: 2, pageSize: 1 });
  expect(page1.items[0]?.id).not.toBe(page2.items[0]?.id);
});

// R63(F6): updatedAt은 defaultNow() = 트랜잭션 시작 시각이라, 한 트랜잭션 안에서
// insert된 두 row는 updatedAt이 완전히 같다. 단순히 "page1과 page2를 각각 한 번씩
// 조회해서 다른지 비교"하는 테스트는 실제로는 이 버그를 못 잡는다 — 데이터가
// 바뀌지 않는 한 Postgres는 같은 쿼리를 반복 실행해도 동률의 상대 순서를 매번
// 동일하게 돌려주는 경향이 있어서, id 타이브레이커를 빼도 여전히 그린이다(직접
// 확인함). 진짜로 관찰 가능하게 만들려면 두 페이지 조회 "사이"에 물리적 저장
// 위치가 바뀌는 쓰기를 끼워 넣어야 한다 — updatedAt이 아닌 다른 컬럼을 UPDATE하면
// Postgres가 새 튜플 버전을 만들어 힙 안에서의 물리적 위치가 바뀌고, id
// 타이브레이커가 없으면 그 물리적 재배치가 정렬 결과에 새어 나온다.
test("동률 정렬 중 한 행이 갱신돼도 페이지마다 다른 결과를 반환한다 (R63)", async () => {
  const domain = `f6-tiebreaker-${Date.now()}`;
  const tieIds = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(terms)
      .values([
        { slug: `${domain}-a`, domain: [domain], status: "active" },
        { slug: `${domain}-b`, domain: [domain], status: "active" },
      ])
      .returning({ id: terms.id, updatedAt: terms.updatedAt });
    return rows;
  });
  for (const row of tieIds) ids.push(row.id);
  expect(tieIds[0]!.updatedAt.getTime()).toBe(tieIds[1]!.updatedAt.getTime());

  const page1 = await listTerms({ domain, page: 1, pageSize: 1 });
  const firstId = page1.items[0]?.id;
  expect(firstId).toBeDefined();

  // updatedAt은 건드리지 않는 컬럼을 갱신해 물리적 위치만 바꾼다 — 동률은
  // 그대로 유지된다.
  await db.update(terms).set({ nameKo: "터치됨" }).where(eq(terms.id, firstId!));

  const page2 = await listTerms({ domain, page: 2, pageSize: 1 });
  expect(page2.items[0]?.id).not.toBe(firstId);
});

// R66(재검토): 위 테스트는 실측 결과 87% 탐지기였다 — desc(terms.id)를 지워도
// 15번 중 13번만 실패하고 2번은 우연히 통과했다(재검토가 반복 실행으로 확인).
// page1/page2 비교는 한 번의 동전 던지기와 다를 게 없다. 완전히 결정적으로
// 만들려면 동률인 행을 5개보다 많이(6개) 만들고, "정확한 전체 순서"가
// id 내림차순과 완전히 일치하는지 단언한다 — 타이브레이커가 있으면 항상
// 성립하고, 없으면 우연히 맞을 확률이 1/6! = 1/720 미만이다. 기대값은
// listTerms/Postgres와 무관하게 JS 쪽에서 독립적으로 계산한다(삽입 직후
// 받은 id들을 문자열로 정렬해 뒤집는다) — Postgres의 uuid DESC 정렬이 정확히
// canonical 소문자 하이픈 문자열의 사전식 정렬과 같다는 것은 별도로 실측
// 확인했다(_probe3, 8개의 무작위 uuid로 100% 일치). 위 UPDATE-끼워넣기
// 테스트는 그대로 남긴다 — 힙 튜플 버전이 스캔 순서에 새어 나오는 것을 잡는
// 다른 메커니즘을 검증하므로 둘이 상호 보완적이다.
test("동률인 행이 6개 이상이면 id 내림차순 전체 순서와 정확히 일치한다 (R66)", async () => {
  const domain = `f6-deterministic-${Date.now()}`;
  const COUNT = 6;
  const rows = await db.transaction(async (tx) =>
    tx
      .insert(terms)
      .values(Array.from({ length: COUNT }, (_, i) => ({ slug: `${domain}-${i}`, domain: [domain], status: "active" as const })))
      .returning({ id: terms.id, updatedAt: terms.updatedAt }),
  );
  for (const row of rows) ids.push(row.id);

  // 실제로 동률을 만들었는지부터 확인한다 — 여기서 실패하면 테스트 픽스처
  // 자체가 잘못된 것이다.
  const uniqueUpdatedAt = new Set(rows.map((r) => r.updatedAt.getTime()));
  expect(uniqueUpdatedAt.size).toBe(1);

  // listTerms/Postgres와 무관한, JS 쪽 독립 계산.
  const expectedOrder = rows.map((r) => r.id).sort().reverse();

  const page = await listTerms({ domain, page: 1, pageSize: COUNT });
  expect(page.items.map((item) => item.id)).toEqual(expectedOrder);
});

// 필터 드롭다운은 "전체 N개" 옆에 항목별 개수를 늘어놓는다. 두 수의 기준이
// 어긋나면(예: total만 현재 필터를 반영하면) 부분이 전체보다 커 보이는 화면이
// 나온다 — 상태는 NOT NULL이라 합이 정확히 total이어야 한다.
test("termFacets: total은 상태 합과 같은 기준(사전 전체)이다", async () => {
  const facets = await termFacets();

  const sum = (list: Array<{ count: number }>) => list.reduce((acc, f) => acc + f.count, 0);
  expect(facets.total).toBeGreaterThan(0);
  expect(sum(facets.statuses)).toBe(facets.total);
  expect(facets.needsContribution).toBeGreaterThan(0);
  expect(facets.needsContribution).toBeLessThanOrEqual(facets.total);
});


test("기여 목록 검색과 분야·누락 필터는 총계에도 적용된다", async () => {
  const fixture = await createTerm({ nameEn: "ContributionFilterProbe", domain: [], status: "draft", category: ["process"], qualityProfile: "context", surfaces: [] }, null);
  ids.push(fixture.term.id);
  const result = await listContributionTerms(60, undefined, undefined, { q: "ContributionFilterProbe", category: "process", missing: "definition" });
  expect(result.items.map((term) => term.id)).toEqual([fixture.term.id]);
  expect(result.total).toBe(1);
  const absent = await listContributionTerms(60, undefined, undefined, { q: "ContributionFilterProbe", category: "process", missing: "context" });
  expect(absent.items).toEqual([]);
  expect(absent.total).toBe(0);
});

test("기여 목록 다음 페이지는 중복 없이 나머지 항목을 반환한다", async () => {
  for (const nameEn of ["ContributionPageProbeOne", "ContributionPageProbeTwo"]) {
    const fixture = await createTerm({ nameEn, domain: [], status: "draft", surfaces: [] }, null);
    ids.push(fixture.term.id);
  }
  const first = await listContributionTerms(1, undefined, undefined, { q: "ContributionPageProbe", page: 1 });
  const second = await listContributionTerms(1, undefined, undefined, { q: "ContributionPageProbe", page: 2 });
  expect(first.items).toHaveLength(1);
  expect(second.items).toHaveLength(1);
  expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
  expect(first.total).toBe(second.total);
});

test("정리 대기열과 저장 상태는 한영 대응·약어·정의 길이·분류를 같은 기준으로 판정한다", async () => {
  const examples = [
    { nameEn: "Database", nameKo: "데이터베이스" },
    { nameEn: "A/B", fullNameEn: "Alpha Beta" },
    { nameKo: "AI", fullNameKo: "인공지능" },
    { nameEn: "Meaning", definitionMd: "  두글  ", category: ["test"] },
    { nameEn: "Definition", definitionMd: "한글 세 글자" },
    { nameEn: "Context only", domain: ["QA"], definitionMd: "\n\t\u3000" },
    { nameEn: "Context", domain: ["QA"], definitionMd: "용어 뜻" },
  ];
  for (const example of examples) {
    const { term } = await createTerm({ domain: [], surfaces: [], ...example }, null);
    ids.push(term.id);
    expect(await termNeedsContribution(term.id)).toBe(term.status === "draft");
    const settings = { definitionMinChars: 3, bodyMinChars: 0 };
    const [sqlResult] = await db.select({ status: computedStatus(settings) }).from(terms).where(eq(terms.id, term.id));
    expect(sqlResult?.status).toBe(completionStatus({ ...term, categories: term.category }, settings));
  }
});
