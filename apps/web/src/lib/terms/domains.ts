import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";
import { domains, meetingDocuments, terms, wikiPages } from "@glossary/db";
import { getDb } from "@/lib/db";
import { getTermQualitySettings } from "@/lib/workspace/term-quality";
import { moveDocumentDomain, recordCatalogChanges } from "./catalog-revisions";
import { firstUnusedDomainColor } from "./domain-colors";
import { uniqueDomainKey } from "./domain-catalog";
import { domainLabelKey, normalizeDomainLabel, resolveDomainLabels, unknownDomainsMessage, type ResolvedDomains } from "./domain-label";
import { apiError } from "@/lib/api-error";

export interface DomainOption {
  key: string;
  label: string;
  labelEn: string | null;
  color: string;
}

export interface ManagedDomain extends DomainOption {
  sortOrder: number;
  usageCount: number;
}

export async function listDomains(): Promise<DomainOption[]> {
  return getDb()
    .select({ key: domains.key, label: domains.label, labelEn: domains.labelEn, color: domains.color })
    .from(domains)
    .orderBy(asc(domains.sortOrder), asc(domains.key));
}

export async function listManagedDomains(): Promise<ManagedDomain[]> {
  return getDb()
    .select({
      key: domains.key,
      label: domains.label,
      labelEn: domains.labelEn,
      color: domains.color,
      sortOrder: domains.sortOrder,
      usageCount: sql<number>`(
        select count(*)::int from ${terms}
        where ${terms.domain} @> array[${domains.label}]::text[]
      )`,
    })
    .from(domains)
    .orderBy(asc(domains.sortOrder), asc(domains.key));
}

/** 입력 도메인을 분류 체계 이름으로 맞춘다. 비교 규칙은 domain-label.ts가 소유한다. */
export async function resolveDomains(labels: readonly string[], kept: readonly string[] = []): Promise<ResolvedDomains> {
  if (labels.length === 0) return { labels: [], unknown: [] };
  const catalog = await getDb().select({ label: domains.label }).from(domains);
  return resolveDomainLabels(labels, catalog.map((domain) => domain.label), kept);
}

export async function domainsExist(labels: readonly string[]): Promise<boolean> {
  return (await resolveDomains(labels)).unknown.length === 0;
}

/** 어떤 값이 없는지 메시지와 details에 싣는다 — 값이 빠져 있으면 원인을 짚을 방법이 없다. */
export function unknownDomainsResponse(unknown: readonly string[]): Response {
  const message = unknownDomainsMessage(unknown);
  // fieldErrors가 있어야 편집 폼이 도메인 칸을 빨갛게 표시하고 접힌 "분류 및 관리"를 연다.
  return apiError("validation_failed", message, 400, { field: "domain", unknown, fieldErrors: { domain: [message] } });
}

export async function createDomain(label: string, labelEn?: string | null): Promise<ManagedDomain | "duplicate" | "palette_full"> {
  const db = getDb();
  const normalized = normalizeDomainLabel(label);
  const normalizedEn = labelEn?.trim() || null;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glossary_domain_catalog'))`);
    const current = await tx.select({ key: domains.key, label: domains.label, labelEn: domains.labelEn, color: domains.color }).from(domains);
    if (current.some((domain) => domainLabelKey(domain.label) === domainLabelKey(normalized) || (normalizedEn && domain.labelEn && domainLabelKey(domain.labelEn) === domainLabelKey(normalizedEn)))) return "duplicate" as const;
    const color = firstUnusedDomainColor(new Set(current.map((domain) => domain.color)));
    if (!color) return "palette_full" as const;
    const [orderRow] = await tx
      .select({ nextOrder: sql<number>`coalesce(max(${domains.sortOrder}), -1)::int + 1` })
      .from(domains);
    const key = uniqueDomainKey(normalized, new Set(current.map((domain) => domain.key)));
    const [created] = await tx
      .insert(domains)
      .values({ key, label: normalized, labelEn: normalizedEn, color, sortOrder: orderRow?.nextOrder ?? 0 })
      .returning();
    return { ...created!, usageCount: 0 };
  });
}

export async function updateDomain(
  key: string,
  input: { label?: string; labelEn?: string | null; color?: string },
): Promise<"ok" | "not_found" | "duplicate_label" | "duplicate_color"> {
  const db = getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glossary_domain_catalog'))`);
    const [current] = await tx.select().from(domains).where(eq(domains.key, key)).limit(1);
    if (!current) return "not_found" as const;
    const normalized = input.label === undefined ? undefined : normalizeDomainLabel(input.label);
    const normalizedEn = input.labelEn === undefined ? undefined : input.labelEn?.trim() || null;
    if (normalized !== undefined) {
      const others = await tx.select({ label: domains.label, labelEn: domains.labelEn }).from(domains).where(sql`${domains.key} <> ${key}`);
      if (others.some((domain) => domainLabelKey(domain.label) === domainLabelKey(normalized) || (normalizedEn && domain.labelEn && domainLabelKey(domain.labelEn) === domainLabelKey(normalizedEn)))) return "duplicate_label" as const;
    } else if (normalizedEn) {
      const others = await tx.select({ labelEn: domains.labelEn }).from(domains).where(sql`${domains.key} <> ${key}`);
      if (others.some((domain) => domain.labelEn && domainLabelKey(domain.labelEn) === domainLabelKey(normalizedEn))) return "duplicate_label" as const;
    }
    if (input.color !== undefined) {
      const [duplicate] = await tx
        .select({ key: domains.key })
        .from(domains)
        .where(and(sql`${domains.key} <> ${key}`, eq(domains.color, input.color)))
        .limit(1);
      if (duplicate) return "duplicate_color" as const;
    }
    await tx.update(domains).set({
      ...(normalized !== undefined ? { label: normalized } : {}),
      ...(normalizedEn !== undefined ? { labelEn: normalizedEn } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      updatedAt: new Date(),
    }).where(eq(domains.key, key));
    if (normalized !== undefined && current.label !== normalized) {
      const changed = await tx
        .update(terms)
        .set({ domain: sql`array_replace(${terms.domain}, ${current.label}, ${normalized})` })
        .where(sql`${terms.domain} @> array[${current.label}]::text[]`)
        .returning({ id: terms.id });
      const message = `도메인 이름 변경 · ${current.label}`;
      await recordCatalogChanges(tx, changed, message, await getTermQualitySettings(tx));
      await moveDocumentDomain(tx, current.label, normalized, message);
    }
    return "ok" as const;
  });
}

export async function reorderDomains(keys: readonly string[]): Promise<boolean> {
  const db = getDb();
  const current = await listDomains();
  if (keys.length !== current.length || new Set(keys).size !== keys.length) return false;
  const known = new Set(current.map((domain) => domain.key));
  if (keys.some((key) => !known.has(key))) return false;
  await db.transaction(async (tx) => {
    for (const [sortOrder, key] of keys.entries()) {
      await tx.update(domains).set({ sortOrder, updatedAt: new Date() }).where(eq(domains.key, key));
    }
  });
  return true;
}

export async function deleteDomain(key: string, allowInUse = false): Promise<"ok" | "not_found" | "in_use"> {
  const db = getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glossary_domain_catalog'))`);
    const [current] = await tx.select().from(domains).where(eq(domains.key, key)).limit(1);
    if (!current) return "not_found" as const;
    const [usage] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(terms)
      .where(sql`${terms.domain} @> array[${current.label}]::text[]`);
    if (!allowInUse) {
      // 위키·회의록만 쓰는 도메인도 사용 중이다. 관리자가 아니면 공개 문서의 분류를 뗄 수 없다.
      const label = sql`array[${current.label}]::text[]`;
      const [documents] = await tx.select({
        used: sql<boolean>`exists (select 1 from ${wikiPages} where ${wikiPages.domain} @> ${label})
          or exists (select 1 from ${meetingDocuments} where ${meetingDocuments.domain} @> ${label})`,
      }).from(sql`(select 1) as one`);
      if ((usage?.count ?? 0) > 0 || documents?.used) return "in_use" as const;
    }
    const message = `도메인 삭제 · ${current.label}`;
    await moveDocumentDomain(tx, current.label, null, message);
    if ((usage?.count ?? 0) > 0) {
      const changed = await tx
        .update(terms)
        .set({ domain: sql`array_remove(${terms.domain}, ${current.label})` })
        .where(sql`${terms.domain} @> array[${current.label}]::text[]`)
        .returning({ id: terms.id });
      await recordCatalogChanges(tx, changed, message, await getTermQualitySettings(tx));
    }
    await tx.delete(domains).where(eq(domains.key, key));
    return "ok" as const;
  });
}
