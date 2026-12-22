import { expect, test, type Page } from "@playwright/test";
import { eq, inArray, like } from "drizzle-orm";
import { createDb, terms, users } from "@glossary/db";
import { hashPassword } from "../src/lib/auth/password.js";

// 포커스 이동, 끌어서 채우기, 연속 Enter는 렌더 없이는 확인할 수 없다. 구조 테스트가 통과한 채로
// 셋 다 고장 나 있었다.
const email = "e2e-sheet@example.com";
const password = "e2e-sheet-password";
const databaseUrl = process.env.DATABASE_URL_TEST;
if (!databaseUrl) throw new Error("DATABASE_URL_TEST가 필요합니다.");
const db = createDb(databaseUrl);

async function clean() {
  const rows = await db.select({ id: terms.id }).from(terms).where(like(terms.nameEn, "E2ESheet%"));
  if (rows.length) await db.delete(terms).where(inArray(terms.id, rows.map((row) => row.id)));
  await db.delete(users).where(eq(users.email, email));
}

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await clean();
  await db.insert(users).values({ email, name: "시트 테스트 관리자", passwordHash: await hashPassword(password), role: "admin" });
});
test.afterAll(clean);

let seeded = false;
test.beforeEach(async ({ page, baseURL }) => {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  if (!seeded) {
    for (const [index, nameKo] of ["하나", "둘", "셋"].entries()) {
      const response = await page.request.post("/api/v1/terms", { headers: { origin: baseURL! }, data: { nameEn: `E2ESheet ${index + 1}`, nameKo } });
      expect(response.status()).toBe(201);
    }
    seeded = true;
  }
  await page.goto("/sheet?q=E2ESheet&sort=nameEn&dir=asc");
});

const cell = (page: Page, name: string) => page.locator("[data-cell]").filter({ hasText: name }).first();
const nameKoOf = async (nameEn: string) => (await db.select({ nameKo: terms.nameKo }).from(terms).where(eq(terms.nameEn, nameEn)))[0]?.nameKo;

test("셀을 고치다 새 용어 칸을 누르면 저장하고 그 칸에 바로 입력된다", async ({ page }) => {
  await cell(page, "하나").dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("첫째");
  const draft = page.getByLabel("새 용어 영문명");
  await draft.click();
  await page.waitForTimeout(100);
  await page.keyboard.type("abc");
  await expect(draft).toHaveValue("abc");
  await expect.poll(() => nameKoOf("E2ESheet 1")).toBe("첫째");
});

test("채우기 손잡이를 끌면 아래 줄에 저장된다", async ({ page }) => {
  const source = cell(page, "둘");
  await source.click();
  const [row, column] = (await source.getAttribute("data-cell"))!.split(":").map(Number);
  const target = page.locator(`[data-cell="${row! + 1}:${column}"]`);
  const box = (await target.boundingBox())!;
  await page.getByTitle("아래로 끌어 채우기").hover();
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => nameKoOf("E2ESheet 3")).toBe("둘");
  expect(await nameKoOf("E2ESheet 2")).toBe("둘");
});

test("Enter를 연달아 눌러도 하나만 만들고, 목록이 새로 와도 입력하던 셀은 남는다", async ({ page }) => {
  const draft = page.getByLabel("새 용어 영문명");
  await draft.fill("E2ESheet 0");
  // 응답이 오기 전에 다음 칸을 고치기 시작한 상황을 만든다.
  await page.route("**/api/v1/terms", async (route) => { await new Promise((resolve) => setTimeout(resolve, 600)); await route.continue(); });
  await draft.press("Enter");
  await draft.press("Enter");
  await cell(page, "첫째").dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("고치는 중");
  await expect(cell(page, "E2ESheet 0")).toBeVisible();
  await page.keyboard.type("입니다");
  await page.keyboard.press("Enter");
  await expect.poll(() => nameKoOf("E2ESheet 1")).toBe("고치는 중입니다");
  expect(await db.select().from(terms).where(eq(terms.nameEn, "E2ESheet 0"))).toHaveLength(1);
});
