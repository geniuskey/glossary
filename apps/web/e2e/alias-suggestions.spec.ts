import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import { aliasSuggestions, createDb, termRevisions, termSurfaces, terms, surfaceKeys, users } from "@glossary/db";
import { hashPassword } from "../src/lib/auth/password.js";

const databaseUrl = process.env.DATABASE_URL_TEST;
if (!databaseUrl) throw new Error("DATABASE_URL_TEST가 필요합니다.");
const db = createDb(databaseUrl);
const suffix = randomUUID().slice(0, 8);
const email = `e2e-alias-${suffix}@example.com`;
const password = "e2e-alias-password";
const termIds: string[] = [];

async function seed(nameKo: string, pending: Array<{ text: string; kind: string; confidence: number }>) {
  const [term] = await db.insert(terms).values({ slug: `e2e-alias-${randomUUID()}`, nameKo, definitionMd: "화면 시험용 정의" }).returning();
  await db.insert(termSurfaces).values({ termId: term!.id, text: nameKo, lang: "ko", kind: "canonical", ...surfaceKeys(nameKo) });
  await db.insert(termRevisions).values({ termId: term!.id, revisionNumber: 1, snapshot: {}, message: "created" });
  const nameKey = createHash("sha256").update(JSON.stringify([null, nameKo, null, null])).digest("hex");
  await db.insert(aliasSuggestions).values({ termId: term!.id, nameKey, pending });
  termIds.push(term!.id);
  return term!.id;
}

test.beforeAll(async () => {
  await db.insert(users).values({ email, name: "별칭 편집자", role: "editor", passwordHash: await hashPassword(password) });
});
test.afterAll(async () => {
  if (termIds.length) await db.delete(terms).where(inArray(terms.id, termIds));
  await db.delete(users).where(eq(users.email, email));
});

test("고른 별칭만 저장하고, 제외한 제안은 다시 보이지 않는다", async ({ page }) => {
  const noise = await seed(`${suffix} 잡음`, [{ text: `${suffix} 노이즈`, kind: "alias", confidence: 0.9 }, { text: `${suffix} 소음`, kind: "alias", confidence: 0.6 }]);
  await page.goto("/login");
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/contribute/fields?field=alias");

  const good = page.getByLabel(`${suffix} 잡음의 별칭 ${suffix} 노이즈 선택`);
  await expect(good).not.toBeChecked();
  await good.check();
  await page.getByRole("button", { name: "선택한 1개 승인" }).click();
  await expect(page.getByRole("status").filter({ hasText: "별칭 1개를 저장했습니다" })).toBeVisible();
  const saved = await db.select({ text: termSurfaces.text }).from(termSurfaces).where(eq(termSurfaces.termId, noise));
  expect(saved.map((row) => row.text).sort()).toEqual([`${suffix} 노이즈`, `${suffix} 잡음`].sort());

  await page.getByRole("button", { name: `${suffix} 잡음의 별칭 ${suffix} 소음 제외` }).click();
  await expect(page.getByRole("status").filter({ hasText: "제안 1개를 제외했습니다" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(`${suffix} 잡음의 별칭 ${suffix} 소음 선택`)).toHaveCount(0);
});
