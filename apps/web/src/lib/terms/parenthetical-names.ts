import { surfaceKeys } from "@glossary/db";
import type { SurfaceInput } from "./schema";
import { deriveSurfaces, pickExplicitSurfaces, type CanonicalNames } from "./surfaces";

/** 괄호를 풀 수 있는 이름 필드. 확장명은 `Gallium(III) Oxide`처럼 괄호가 이름의 일부인 경우가 많아 뺀다. */
export const PARENTHETICAL_FIELDS = ["nameEn", "nameKo"] as const;
export type ParentheticalField = typeof PARENTHETICAL_FIELDS[number];

export const PARENTHETICAL_ALIAS_KINDS = ["alias", "abbreviation"] as const;
export type ParentheticalAliasKind = typeof PARENTHETICAL_ALIAS_KINDS[number];

export interface ParentheticalNameChange {
  field: ParentheticalField;
  before: string;
  after: string;
}

export interface ParentheticalAlias {
  text: string;
  kind: ParentheticalAliasKind;
  /** 이름을 정리한 뒤에도 이 용어의 다른 표기로 남아 있어 새로 추가할 필요가 없다. */
  registered: boolean;
}

export interface ParentheticalPlan {
  names: ParentheticalNameChange[];
  aliases: ParentheticalAlias[];
  /** 괄호 안이 이미 등록된 표기이거나 영문 약어뿐이라 뜻을 따로 확인하지 않아도 되는가. */
  certain: boolean;
}

interface StoredSurface {
  text: string;
  lang: SurfaceInput["lang"];
  kind: SurfaceInput["kind"];
  caseSensitive: boolean;
}

const ABBREVIATION = /^[A-Z]{2,6}$/;

const looseKey = (text: string): string => surfaceKeys(text).normLoose;

/** `개구수(NA)` → `개구수` + `NA`. 괄호가 이름의 일부로 보이면 null. */
export function splitParenthetical(name: string): { base: string; inner: string } | null {
  const text = name.trim();
  // 마침표로 끝나면 이름이 아니라 정의 문장이 잘못 들어간 것이다. 괄호만 떼면 문제가 가려진다.
  if (/[.。]$/.test(text)) return null;
  const match = /^([^()（）]+)[(（]([^()（）]+)[)）]([^()（）]*)$/.exec(text);
  if (!match) return null;
  const [, before = "", rawInner = "", after = ""] = match;
  const inner = rawInner.trim();
  // `Gallium(III)`, `f(x)`, `TiO(2)`처럼 영문·숫자에 바로 붙은 괄호는 표기의 일부다.
  // `CMP(화학적 기계 연마)`처럼 안이 한글이면 풀이이므로 나눈다.
  if (/[A-Za-z0-9]$/.test(before) && !/[가-힣]/.test(inner)) return null;
  if (/^(?:[IVX]+|\d+)$/.test(inner)) return null;
  const separator = after.trim() && (/\s$/.test(before) || /^\s/.test(after)) ? " " : "";
  const base = `${before.trim()}${separator}${after.trim()}`;
  if (!looseKey(base) || !looseKey(inner) || looseKey(base) === looseKey(inner)) return null;
  return { base, inner };
}

/** 이름에서 떼어낸 뒤 남길 명시 표기. 새 대표명과 같아진 별칭은 중복이라 뺀다. */
export function remainingExplicitSurfaces(
  current: CanonicalNames,
  next: CanonicalNames,
  surfaces: readonly StoredSurface[],
): SurfaceInput[] {
  const nameKeys = new Set([next.nameEn, next.nameKo].flatMap((name) => name ? [looseKey(name)] : []));
  return pickExplicitSurfaces(current, surfaces)
    .filter((surface) => surface.kind !== "alias" || !nameKeys.has(looseKey(surface.text)))
    .map(({ text, lang, kind, caseSensitive }) => ({ text, lang, kind, caseSensitive }));
}

/**
 * 괄호가 든 대표 표기를 이름과 별칭으로 나누는 변경안.
 *
 * 괄호 안을 별칭으로만 더하고 대표명을 그대로 두면 안 된다. `개구수(NA)`가 표준 표기로 남아,
 * 문서 점검이 본문의 "개구수"를 비표준으로 보고 `개구수(NA)`로 고치라고 제안한다.
 */
export function planParentheticalNames(names: CanonicalNames, surfaces: readonly StoredSurface[]): ParentheticalPlan | null {
  const changes: ParentheticalNameChange[] = [];
  const inners = new Map<string, string>();
  const next: CanonicalNames = { ...names };
  for (const field of PARENTHETICAL_FIELDS) {
    const before = names[field];
    const split = before ? splitParenthetical(before) : null;
    if (!before || !split) continue;
    changes.push({ field, before, after: split.base });
    next[field] = split.base;
    if (!inners.has(looseKey(split.inner))) inners.set(looseKey(split.inner), split.inner);
  }
  if (changes.length === 0) return null;

  const kept = new Set(deriveSurfaces(next, remainingExplicitSurfaces(names, next, surfaces)).map((surface) => looseKey(surface.text)));
  const aliases = [...inners].map(([key, text]): ParentheticalAlias => ({
    text,
    kind: ABBREVIATION.test(text) ? "abbreviation" : "alias",
    registered: kept.has(key),
  }));
  return { names: changes, aliases, certain: aliases.every((alias) => alias.registered || alias.kind === "abbreviation") };
}
