import { sql, type AnyColumn } from "drizzle-orm";
import { terms } from "@glossary/db";
import type { TermQualitySettings } from "@/lib/workspace/term-quality-values";
import { ABBREVIATION_PATTERN } from "./completion";

// termCompletion과 같은 두 가지 자동 판정. 표기 매핑은 이름만으로 이미
// 요건을 채웠으므로 맥락 설명에만 정의·분류 누락을 검사한다.
const trimChars = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
const trimmed = (column: AnyColumn) => sql`btrim(coalesce(${column}, ''), ${trimChars})`;
export const mapping = sql`(
  (${trimmed(terms.nameEn)} <> '' and ${trimmed(terms.nameKo)} <> '')
  or ((${trimmed(terms.fullNameEn)} <> '' or ${trimmed(terms.fullNameKo)} <> '')
      and (${trimmed(terms.nameEn)} ~ ${ABBREVIATION_PATTERN.source}
        or ${trimmed(terms.nameKo)} ~ ${ABBREVIATION_PATTERN.source}))
)`;
export const missingContext = sql`not exists (
  select 1 from unnest(${terms.domain} || ${terms.category}) as labels(label)
  where btrim(label, ${trimChars}) <> ''
)`;
export function missingDefinition(settings: TermQualitySettings) {
  return sql`char_length(${trimmed(terms.definitionMd)}) < ${Math.max(1, settings.definitionMinChars)}`;
}

export function incompleteTerm(settings: TermQualitySettings) {
  return sql`not ${mapping} and (${missingDefinition(settings)} or ${missingContext})`;
}

export function computedStatus(settings: TermQualitySettings) {
  return sql<"draft" | "active">`(case when ${incompleteTerm(settings)} then 'draft' else 'active' end)::term_status`;
}
