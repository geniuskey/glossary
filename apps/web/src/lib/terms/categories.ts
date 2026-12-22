import "server-only";

import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { businessCategories, terms } from "@glossary/db";
import { getDb } from "@/lib/db";
import { queueAllRagTerms, scheduleRagIndexing } from "@/lib/rag/indexer";
import { getTermQualitySettings } from "@/lib/workspace/term-quality";
import { recordCatalogChanges } from "./catalog-revisions";
import { slugify } from "./slug";

export interface BusinessCategoryOption {
  key: string;
  /** 기본 표시 이름. labelKo는 기존 API와의 호환을 위해 같은 값을 돌려준다. */
  label: string;
  labelKo: string;
  labelEn: string | null;
}

export interface ManagedBusinessCategory extends BusinessCategoryOption {
  sortOrder: number;
  usageCount: number;
}

export async function listBusinessCategories(): Promise<BusinessCategoryOption[]> {
  return getDb()
    .select({
      key: businessCategories.key,
      label: businessCategories.label,
      labelKo: businessCategories.label,
      labelEn: businessCategories.labelEn,
    })
    .from(businessCategories)
    .orderBy(asc(businessCategories.sortOrder), asc(businessCategories.key));
}

export async function listManagedBusinessCategories(): Promise<ManagedBusinessCategory[]> {
  return getDb()
    .select({
      key: businessCategories.key,
      label: businessCategories.label,
      labelKo: businessCategories.label,
      labelEn: businessCategories.labelEn,
      sortOrder: businessCategories.sortOrder,
      usageCount: sql<number>`count(${terms.id})::int`,
    })
    .from(businessCategories)
    .leftJoin(terms, sql`${businessCategories.key} = any(${terms.category})`)
    .groupBy(
      businessCategories.key,
      businessCategories.label,
      businessCategories.labelEn,
      businessCategories.sortOrder,
    )
    .orderBy(asc(businessCategories.sortOrder), asc(businessCategories.key));
}

export async function businessCategoryExists(key: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ key: businessCategories.key })
    .from(businessCategories)
    .where(eq(businessCategories.key, key))
    .limit(1);
  return Boolean(row);
}

export async function businessCategoriesExist(keys: readonly string[]): Promise<boolean> {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return true;
  const rows = await getDb()
    .select({ key: businessCategories.key })
    .from(businessCategories)
    .where(inArray(businessCategories.key, unique));
  return rows.length === unique.length;
}

async function uniqueCategoryKey(db: Pick<ReturnType<typeof getDb>, "select">, label: string): Promise<string> {
  const base = slugify(label).slice(0, 64) || "category";
  const rows = await db.select({ key: businessCategories.key }).from(businessCategories);
  const taken = new Set(rows.map((row) => row.key));
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base.slice(0, Math.max(1, 63 - String(suffix).length))}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export async function createBusinessCategory(
  labelKo: string,
  labelEn?: string | null,
): Promise<ManagedBusinessCategory | null> {
  return getDb().transaction(async (db) => {
    // 이름 중복 검사와 쓰기 사이에 같은 이름이 끼어들지 않게 분류 체계 전체를 한 줄로 세운다.
    await db.execute(sql`select pg_advisory_xact_lock(hashtext('glossary_domain_catalog'))`);
    const normalizedKo = labelKo.trim();
    const normalizedEn = labelEn?.trim() || null;
    const [duplicate] = await db
      .select({ key: businessCategories.key })
      .from(businessCategories)
      .where(or(
        sql`lower(${businessCategories.label}) = lower(${normalizedKo})`,
        normalizedEn ? sql`lower(${businessCategories.labelEn}) = lower(${normalizedEn})` : undefined,
      ))
      .limit(1);
    if (duplicate) return null;

    const [orderRow] = await db
      .select({ nextOrder: sql<number>`coalesce(max(${businessCategories.sortOrder}), -1)::int + 1` })
      .from(businessCategories);
    const key = await uniqueCategoryKey(db, normalizedKo);
    const [created] = await db
      .insert(businessCategories)
      .values({ key, label: normalizedKo, labelEn: normalizedEn, sortOrder: orderRow?.nextOrder ?? 0 })
      .returning();
    return created ? {
      key: created.key,
      label: created.label,
      labelKo: created.label,
      labelEn: created.labelEn,
      sortOrder: created.sortOrder,
      usageCount: 0,
    } : null;
  });
}

export async function renameBusinessCategory(
  key: string,
  labelKo: string,
  labelEn?: string | null,
): Promise<"ok" | "not_found" | "duplicate"> {
  return getDb().transaction(async (db) => {
    // 이름 중복 검사와 쓰기 사이에 같은 이름이 끼어들지 않게 분류 체계 전체를 한 줄로 세운다.
    await db.execute(sql`select pg_advisory_xact_lock(hashtext('glossary_domain_catalog'))`);
    const normalizedKo = labelKo.trim();
    const normalizedEn = labelEn?.trim() || null;
    const [duplicate] = await db
      .select({ key: businessCategories.key })
      .from(businessCategories)
      .where(and(
        sql`${businessCategories.key} <> ${key}`,
        or(
          sql`lower(${businessCategories.label}) = lower(${normalizedKo})`,
          normalizedEn ? sql`lower(${businessCategories.labelEn}) = lower(${normalizedEn})` : undefined,
        ),
      ))
      .limit(1);
    if (duplicate) return "duplicate";
    const [updated] = await db
      .update(businessCategories)
      .set({ label: normalizedKo, labelEn: normalizedEn, updatedAt: new Date() })
      .where(eq(businessCategories.key, key))
      .returning({ key: businessCategories.key });
    if (updated) {
      await queueAllRagTerms(db);
      scheduleRagIndexing(8);
    }
    return updated ? "ok" : "not_found";
  });
}

export async function reorderBusinessCategories(keys: readonly string[]): Promise<boolean> {
  const db = getDb();
  const current = await listBusinessCategories();
  if (keys.length !== current.length || new Set(keys).size !== keys.length) return false;
  const known = new Set(current.map((category) => category.key));
  if (keys.some((key) => !known.has(key))) return false;
  await db.transaction(async (tx) => {
    for (const [sortOrder, key] of keys.entries()) {
      await tx.update(businessCategories).set({ sortOrder, updatedAt: new Date() }).where(eq(businessCategories.key, key));
    }
  });
  return true;
}

export async function deleteBusinessCategory(
  key: string,
  allowInUse = false,
): Promise<"ok" | "not_found" | "in_use"> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glossary_domain_catalog'))`);
    const [category] = await tx.select().from(businessCategories).where(eq(businessCategories.key, key)).for("update");
    if (!category) return "not_found" as const;
    const usesCategory = sql`${key} = any(${terms.category})`;
    if (!allowInUse) {
      const [used] = await tx.select({ id: terms.id }).from(terms).where(usesCategory).limit(1);
      if (used) return "in_use" as const;
    } else {
      const changed = await tx.update(terms).set({
        category: sql`array_remove(${terms.category}, ${key})`,
      }).where(usesCategory).returning({ id: terms.id });
      await recordCatalogChanges(tx, changed, `업무 분류 삭제 · ${category.label}`, await getTermQualitySettings(tx));
    }
    await tx.delete(businessCategories).where(eq(businessCategories.key, key));
    return "ok" as const;
  });
}
