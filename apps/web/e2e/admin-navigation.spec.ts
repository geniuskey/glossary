import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { createDb, users } from "@glossary/db";
import { hashPassword } from "../src/lib/auth/password.js";

const databaseUrl = process.env.DATABASE_URL_TEST;
if (!databaseUrl) throw new Error("DATABASE_URL_TEST가 필요합니다.");
const db = createDb(databaseUrl);
const email = `admin-nav-${randomUUID()}@example.com`;
const password = randomUUID();

test.beforeAll(async () => {
  await db.insert(users).values({ email, name: "메뉴 관리자", role: "admin", passwordHash: await hashPassword(password) });
});

test.afterAll(async () => {
  await db.delete(users).where(eq(users.email, email));
});

test("관리자 메뉴가 주 메뉴와 같은 높이로 표시되고 작은 화면에서도 현재 위치가 보인다", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/login");
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/admin");

  const main = page.getByRole("navigation", { name: "주 메뉴" });
  const admin = page.getByRole("navigation", { name: "관리자 하위 메뉴" });
  const rowHeight = await main.getByRole("link").first().evaluate((link) => link.getBoundingClientRect().height);
  const heights = await admin.getByRole("link").evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
  expect(new Set(heights)).toEqual(new Set([rowHeight]));
  const backup = admin.getByRole("link", { name: /^백업 · 동기화/ });
  await expect(backup).toBeInViewport({ ratio: 1 });
  await backup.click();
  await expect(backup).toHaveAttribute("aria-current", "page");
  await expect(admin.locator('[aria-current="page"]')).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(backup).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
