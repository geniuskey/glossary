-- 엔진 정규화가 어말 시그마 ς를 σ로 접게 바뀌었다(packages/engine/src/normalize.ts의 foldCase).
-- 저장된 키를 고치지 않으면 "ΔΣ ADC"처럼 Σ로 끝나는 낱말이 있는 표기는 문서 검증·검색·lookup에서
-- 계속 에러 없이 빠진다. 바꾸는 것은 ς → σ 하나뿐이라 SQL로 그대로 옮길 수 있다.
-- 같은 용어·종류에 σ 키 행이 이미 있으면 건너뛴다. 유니크 인덱스를 깨고 마이그레이션을 멈추느니,
-- 매칭은 이미 그 행이 맡고 있으니 그대로 둔다. 후보 표도 같은 이유로 건너뛴다.
UPDATE "term_surfaces" AS s
SET "norm_loose" = replace(s."norm_loose", 'ς', 'σ'),
    "norm_space" = replace(s."norm_space", 'ς', 'σ')
WHERE (s."norm_loose" LIKE '%ς%' OR s."norm_space" LIKE '%ς%')
  AND NOT EXISTS (
    SELECT 1 FROM "term_surfaces" AS t
    WHERE t."term_id" = s."term_id" AND t."kind" = s."kind" AND t."id" <> s."id"
      AND t."norm_loose" = replace(s."norm_loose", 'ς', 'σ')
  );--> statement-breakpoint
UPDATE "unregistered_candidates" AS c
SET "norm_loose" = replace(c."norm_loose", 'ς', 'σ')
WHERE c."norm_loose" LIKE '%ς%'
  AND NOT EXISTS (
    SELECT 1 FROM "unregistered_candidates" AS d
    WHERE d."id" <> c."id" AND d."norm_loose" = replace(c."norm_loose", 'ς', 'σ')
  );
