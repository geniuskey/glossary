import { readFileSync } from "node:fs";
import { normalizeSurface } from "@glossary/engine";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createDb, surfaceKeys, terms, termSurfaces } from "../src/index";

const url = process.env.DATABASE_URL_TEST;
if (!url) throw new Error("DATABASE_URL_TEST is required");
const db = createDb(url);

let termId: string;

beforeAll(async () => {
  const [row] = await db
    .insert(terms)
    .values({ slug: `parity-${Date.now()}`, nameEn: "Auto Exposure", status: "active" })
    .returning();
  termId = row!.id;
});

afterAll(async () => {
  await db.delete(terms).where(eq(terms.id, termId));
});

test("저장된 정규화 컬럼이 engine 함수 출력과 정확히 일치한다", async () => {
  const inputs = ["Auto Exposure", "White Balance", "MIPI Rx", "이미지 센서", "IMX999", "イメージ・センサー", "ﾃﾞｼﾞﾀﾙｹﾞｲﾝ", "图像 传感器", "ΔΣ ADC"];

  await db.insert(termSurfaces).values(
    inputs.map((text) => ({ termId, text, kind: "alias" as const, ...surfaceKeys(text) })),
  );

  const rows = await db.select().from(termSurfaces).where(eq(termSurfaces.termId, termId));

  for (const row of rows) {
    const expected = normalizeSurface(row.text);
    expect(row.normLoose).toBe(expected.loose);
    expect(row.normSpace).toBe(expected.space);
  }
});

test("0069 마이그레이션이 어말 시그마로 저장된 예전 키를 엔진 출력에 맞춘다", async () => {
  // 0069 이전 엔진이 "ΔΣ ADC"에 대해 저장하던 키다.
  const [stale] = await db.insert(termSurfaces)
    .values({ termId, text: "ΔΣ ADC", kind: "forbidden", normLoose: "δςadc", normSpace: "δς adc" })
    .returning();
  const migration = readFileSync(new URL("../migrations/0069_fold_final_sigma.sql", import.meta.url), "utf8");
  for (const statement of migration.split("--> statement-breakpoint")) await db.execute(sql.raw(statement));

  const [row] = await db.select().from(termSurfaces).where(eq(termSurfaces.id, stale!.id));
  expect({ loose: row!.normLoose, space: row!.normSpace }).toEqual(normalizeSurface("ΔΣ ADC"));
});
