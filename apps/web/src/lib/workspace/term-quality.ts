import "server-only";

import { eq, ne } from "drizzle-orm";
import { terms, workspaceSettings } from "@glossary/db";
import { getDb } from "@/lib/db";
import { queueAllRagTerms } from "@/lib/rag/indexer";
import { computedStatus } from "@/lib/terms/completion-sql";
import { termCompletion } from "@/lib/terms/completion";
import { DEFAULT_HOME_CONTENT } from "./home-content-values";
import { DEFAULT_TERM_QUALITY, type TermQualitySettings } from "./term-quality-values";

export async function getTermQualitySettings(db: Pick<ReturnType<typeof getDb>, "select"> = getDb()): Promise<TermQualitySettings> {
  const [row] = await db
    .select({
      definitionMinChars: workspaceSettings.definitionMinChars,
      bodyMinChars: workspaceSettings.bodyMinChars,
    })
    .from(workspaceSettings)
    .where(eq(workspaceSettings.id, "default"))
    .limit(1);

  return row ?? DEFAULT_TERM_QUALITY;
}

export async function saveTermQualitySettings(settings: TermQualitySettings, updatedBy: string): Promise<TermQualitySettings> {
  return getDb().transaction(async (tx) => {
    const updatedAt = new Date();
    const [saved] = await tx
      .insert(workspaceSettings)
      .values({
        id: "default",
        homeEyebrow: DEFAULT_HOME_CONTENT.eyebrow,
        homeTitle: DEFAULT_HOME_CONTENT.title,
        homeDescription: DEFAULT_HOME_CONTENT.description,
        ...settings,
        updatedBy,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: workspaceSettings.id,
        set: { ...settings, updatedBy, updatedAt },
      })
      .returning({
        definitionMinChars: workspaceSettings.definitionMinChars,
        bodyMinChars: workspaceSettings.bodyMinChars,
      });

    // 설정·상태 캐시·재색인 요청은 함께 반영한다.
    const status = computedStatus(saved!);
    await tx.update(terms).set({ status }).where(ne(terms.status, status));
    await queueAllRagTerms(tx);
    return saved!;
  });
}

export interface TermQualityOverview {
  total: number;
  complete: number;
  incomplete: number;
  profiles: Record<"mapping" | "context" | "guidance", { total: number; complete: number }>;
}

export async function getTermQualityOverview(settings: TermQualitySettings): Promise<TermQualityOverview> {
  const rows = await getDb().select({
    qualityProfile: terms.qualityProfile,
    nameEn: terms.nameEn,
    nameKo: terms.nameKo,
    fullNameEn: terms.fullNameEn,
    fullNameKo: terms.fullNameKo,
    definitionMd: terms.definitionMd,
    bodyMd: terms.bodyMd,
    domain: terms.domain,
    categories: terms.category,
    status: terms.status,
  }).from(terms);

  const profiles: TermQualityOverview["profiles"] = {
    mapping: { total: 0, complete: 0 },
    context: { total: 0, complete: 0 },
    guidance: { total: 0, complete: 0 },
  };
  let complete = 0;
  for (const row of rows) {
    const result = termCompletion(row, settings);
    profiles[result.resolvedProfile].total += 1;
    if (result.complete) {
      profiles[result.resolvedProfile].complete += 1;
      complete += 1;
    }
  }
  return { total: rows.length, complete, incomplete: rows.length - complete, profiles };
}
