import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import { createDb, termRevisions, termSurfaces, terms, surfaceKeys, users } from "@glossary/db";
import { hashPassword } from "../src/lib/auth/password.js";

const databaseUrl = process.env.DATABASE_URL_TEST;
if (!databaseUrl) throw new Error("DATABASE_URL_TEST가 필요합니다.");
const db = createDb(databaseUrl);
const suffix = randomUUID().slice(0, 8);
const email = `e2e-parenthetical-${suffix}@example.com`;
const password = "e2e-parenthetical-password";
const termIds: string[] = [];

async function seed(nameKo: string, nameEn?: string) {
  const [term] = await db.insert(terms).values({ slug: `e2e-paren-${randomUUID()}`, nameKo, nameEn }).returning();
  const names = [{ text: nameKo, lang: "ko" as const }, ...(nameEn ? [{ text: nameEn, lang: "en" as const }] : [])];
  await db.insert(termSurfaces).values(names.map((name) => ({ termId: term!.id, ...name, kind: "canonical" as const, ...surfaceKeys(name.text) })));
  await db.insert(termRevisions).values({ termId: term!.id, revisionNumber: 1, snapshot: {}, message: "created" });
  termIds.push(term!.id);
  return term!.id;
}

test.beforeAll(async () => {
  await db.insert(users).values({ email, name: "괄호 정리 편집자", role: "editor", passwordHash: await hashPassword(password) });
});
test.afterAll(async () => {
  if (termIds.length) await db.delete(terms).where(inArray(terms.id, termIds));
  await db.delete(users).where(eq(users.email, email));
});

test("확실한 괄호 표기는 미리 선택되고, 고른 용어만 한 번에 정리한다", async ({ page }) => {
  const certain = await seed(`${suffix} 개구수(NAQ)`, `NAQ`);
  const alias = await seed(`${suffix} 규소(실리콘 ${suffix})`);
  const untouched = await seed(`${suffix} 회사(일본)`);
  await page.goto("/login");
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/contribute/fields?field=parenthetical");

  await expect(page.getByLabel(`${suffix} 개구수(NAQ) 선택`)).toBeChecked();
  await expect(page.getByLabel(`${suffix} 회사(일본) 선택`)).not.toBeChecked();
  await page.getByLabel(`${suffix} 규소(실리콘 ${suffix}) 선택`).check();
  await page.getByLabel(`${suffix} 규소(실리콘 ${suffix})에 추가할 표기`).fill(`실리콘 ${suffix} 수정`);
  await page.getByRole("button", { name: /선택한 \d+개 승인/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "괄호 표기를 정리했습니다" })).toBeVisible();
  await expect(page.getByLabel(`${suffix} 규소(실리콘 ${suffix}) 선택`)).toHaveCount(0);

  const saved = await db.select({ id: terms.id, nameKo: terms.nameKo }).from(terms).where(inArray(terms.id, [certain, alias, untouched]));
  expect(Object.fromEntries(saved.map((term) => [term.id, term.nameKo]))).toEqual({
    [certain]: `${suffix} 개구수`, [alias]: `${suffix} 규소`, [untouched]: `${suffix} 회사(일본)`,
  });
  const aliases = await db.select({ text: termSurfaces.text }).from(termSurfaces).where(eq(termSurfaces.termId, alias));
  expect(aliases.map((row) => row.text)).toContain(`실리콘 ${suffix} 수정`);

  await page.getByRole("listitem").filter({ hasText: `${suffix} 회사(일본)` }).getByRole("button", { name: "괄호 유지" }).click();
  await expect(page.getByRole("status").filter({ hasText: "괄호를 유지합니다" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(`${suffix} 회사(일본) 선택`)).toHaveCount(0);
});
