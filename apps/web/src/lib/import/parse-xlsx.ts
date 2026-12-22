import ExcelJS from "exceljs";
import { BUSINESS_CATEGORIES, TERM_STATUSES, type BusinessCategoryLiteral, type TermStatusLiteral } from "@/lib/terms/enums";
import { resolveDomainLabels } from "@/lib/terms/domain-label";
import { HEADER_TO_FIELD, LIST_SEPARATOR, normalizeHeader, type ImportField } from "./format";

export interface ImportRow {
  rowNumber: number;
  nameEn?: string;
  nameKo?: string;
  fullNameEn?: string;
  fullNameKo?: string;
  domain: string[];
  category?: BusinessCategoryLiteral;
  topic?: string;
  tags: string[];
  status: TermStatusLiteral;
  definitionMd?: string;
  bodyMd?: string;
  canonicalNames: string[];
  abbreviations: string[];
  aliases: string[];
  discouragedNames: string[];
  forbiddenNames: string[];
}

/** 특정 행에서 발생한 실패. rowNumber는 워크시트의 실제 행 번호(1-base)다. */
export interface RowError {
  rowNumber: number;
  message: string;
}

/**
 * R122: "시트를 찾을 수 없습니다"/"인식 가능한 헤더가 없습니다"는 행 단위
 * 실패가 아니다 — 아직 행이라는 개념 자체가 성립하지 않는 파일 단위 실패다.
 * 계획서 스케치는 이걸 rowNumber 0/1을 붙여 RowError로 흘려보내는데, 그러면
 * `total = rows.length + errors.length` 계산과 "N행 중 M행 등록 가능" 문구가
 * "그 파일에 실제로 몇 번째 행이 잘못됐는지"를 암시하게 되어 거짓말이 된다.
 * 별도 타입으로 분리해 total 계산에서 아예 빼고, 화면에는 "파일 자체를 읽을
 * 수 없습니다" 같은 별도 섹션으로 보여준다.
 */
export interface FileError {
  message: string;
}

export interface ParseResult {
  rows: ImportRow[];
  errors: RowError[];
  fileErrors: FileError[];
  /** R124: 인정하는 헤더가 아니어서 무시된 헤더 원문(등장 순서, 중복 제거). */
  ignoredHeaders: string[];
}

// 인정하는 값 목록은 enums.ts 하나만 본다 — 여기에 리터럴을 다시 적으면 DB
// enum과의 드리프트를 막는 tests/terms-enums.test.ts의 사정권 밖에 놓인다.
const STATUS_SET = new Set<string>(TERM_STATUSES);

function splitList(value: string): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const raw of value.split(new RegExp(`[${LIST_SEPARATOR}\\r\\n]+`))) {
    const item = raw.trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    values.push(item);
  }
  return values;
}

/**
 * 셀 값을 글자로 바꾼다. exceljs는 #N/A 같은 오류, 계산값이 없는 수식, 서식 있는 링크를 객체로
 * 주므로 String()에 맡기면 정의 칸에 "[object Object]"가 그대로 등록된다. 읽을 값이 없는
 * 오류·수식은 빈 칸으로 본다.
 */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  // 엑셀 날짜에는 시간대가 없고 exceljs가 UTC로 담아 준다. 로컬 시각으로 풀면 날짜가 밀린다.
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().replace(/T00:00:00\.000Z$/, "");
  if (typeof value !== "object") return String(value).trim();
  if ("richText" in value) return (value.richText as { text: string }[]).map((part) => part.text).join("").trim();
  if ("text" in value) return cellText(value.text);
  if ("result" in value) return cellText(value.result);
  return "";
}

export interface ImportCategory { key: string; label: string; labelEn?: string | null }

/** 내보낸 파일의 키와, 화면에서 보고 적은 이름을 모두 받는다. */
function categoryLookup(categories: readonly (string | ImportCategory)[]): Map<string, string> {
  const lookup = new Map<string, string>();
  const add = (name: string | null | undefined, key: string) => {
    const normalized = name?.trim().toLowerCase();
    if (normalized && !lookup.has(normalized)) lookup.set(normalized, key);
  };
  for (const category of categories) add(typeof category === "string" ? category : category.key, typeof category === "string" ? category : category.key);
  for (const category of categories) {
    if (typeof category === "string") continue;
    add(category.label, category.key);
    add(category.labelEn, category.key);
  }
  return lookup;
}

export async function parseGlossaryWorkbook(
  buffer: ArrayBuffer,
  categories: readonly (string | ImportCategory)[] = BUSINESS_CATEGORIES,
  selectedFields?: readonly ImportField[],
  domainLabels?: readonly string[],
): Promise<ParseResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  return parseWorksheet(wb.worksheets[0], categoryLookup(categories), selectedFields, domainLabels);
}

export function parseGlossaryMatrix(
  matrix: readonly string[][],
  categories: readonly (string | ImportCategory)[] = BUSINESS_CATEGORIES,
  selectedFields?: readonly ImportField[],
  domainLabels?: readonly string[],
): ParseResult {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("glossary");
  for (const line of matrix) ws.addRow(line);
  return parseWorksheet(ws, categoryLookup(categories), selectedFields, domainLabels);
}

function parseWorksheet(
  ws: ExcelJS.Worksheet | undefined,
  categoryByName: ReadonlyMap<string, string>,
  selectedFields?: readonly ImportField[],
  domainCatalog?: readonly string[],
): ParseResult {
  if (!ws) {
    return { rows: [], errors: [], fileErrors: [{ message: "시트를 찾을 수 없습니다." }], ignoredHeaders: [] };
  }

  const columnMap = new Map<number, ImportField>();
  const ignoredHeaders: string[] = [];
  const duplicateHeaders: string[] = [];
  ws.getRow(1).eachCell((cell, col) => {
    const raw = cellText(cell.value);
    if (!raw) return;
    const mapped = HEADER_TO_FIELD[normalizeHeader(raw)];
    if (mapped && (!selectedFields || selectedFields.includes(mapped))) {
      if ([...columnMap.values()].includes(mapped)) duplicateHeaders.push(raw);
      columnMap.set(col, mapped);
    }
    // R124: 관대한 매핑 자체는 유지하되(기존 엑셀이 어떤 헤더를 쓰는지 미리
    // 알 수 없다는 근거가 타당하다), 못 알아본 헤더는 조용히 사라지지 않고
    // 리포트에 남는다 — dry-run의 존재 이유가 "무엇이 유실되는지 미리
    // 보여주는 것"이다.
    else if (!ignoredHeaders.includes(raw)) ignoredHeaders.push(raw);
  });

  if (duplicateHeaders.length) {
    return { rows: [], errors: [], ignoredHeaders, fileErrors: [{ message: `같은 항목에 연결되는 열이 여러 개입니다: ${duplicateHeaders.join(", ")}` }] };
  }

  if (selectedFields && (!Array.from(columnMap.values()).includes("nameEn") || !Array.from(columnMap.values()).includes("nameKo"))) {
    return { rows: [], errors: [], ignoredHeaders, fileErrors: [{ message: "영문·한글 두 열이 모두 필요합니다. 열 이름을 확인해 주세요." }] };
  }

  if (columnMap.size === 0) {
    return {
      rows: [],
      errors: [],
      fileErrors: [{ message: "인식 가능한 헤더가 없습니다." }],
      ignoredHeaders,
    };
  }

  const rows: ImportRow[] = [];
  const errors: RowError[] = [];

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const raw: Record<string, string> = {};
    for (const [col, field] of columnMap) raw[field] = cellText(row.getCell(col).value);

    // R123: exceljs의 기본 eachRow는 셀이 하나도 설정되지 않은 행 자체를
    // 방문하지 않으므로, "완전히 빈 행"은 이 콜백에 아예 도달하지 않는다.
    // 이 가드가 실제로 의미를 갖는 경우는 "매핑된 칸에는 값이 있어(그래서
    // eachRow가 방문했지만) 전부 빈 문자열인" 행이다(예: 서식만 남기고 내용을
    // 지운 셀). tests/import-parse.test.ts가 정확히 이 시나리오로 이 줄을
    // 지우면 실패하는지 직접 확인했다 — 계획서가 준 원래 테스트(완전히 빈
    // `[]` 행)는 exceljs가 아예 방문하지 않아 이 줄과 무관하게 통과해
    // 공허했다.
    if (Object.values(raw).every((v) => v === "")) return;

    const nameEn = raw.nameEn || undefined;
    const nameKo = raw.nameKo || undefined;
    if (!nameEn && !nameKo) {
      errors.push({ rowNumber, message: "영문 또는 한글 표준 표기가 필요합니다." });
      return;
    }

    const listed = splitList(raw.domain ?? "");
    // 가져오기는 분류 체계를 거치지 않고 terms.domain을 쓰는 통로였다. 여기서
    // 걸러 내지 않으면 분류 체계 밖 도메인이 붙은 용어가 생기고, 그 용어는 편집
    // 화면에서 "분류 체계에 없는 도메인"으로 저장이 막힌다. 자동 등록은 하지
    // 않는다 — 도메인 색상 팔레트가 24칸뿐이라 파일 하나가 분류 체계를 채워 버린다.
    const resolvedDomains = domainCatalog ? resolveDomainLabels(listed, domainCatalog) : { labels: listed, unknown: [] };
    const domain = resolvedDomains.labels;
    const unknownDomains = resolvedDomains.unknown;
    if (unknownDomains.length) {
      errors.push({
        rowNumber,
        message: `분류 체계에 없는 도메인입니다: ${unknownDomains.join(", ")}. 도메인 관리에서 먼저 추가해 주세요.`,
      });
      return;
    }

    const category = categoryByName.get((raw.category ?? "").toLowerCase()) as BusinessCategoryLiteral | undefined;
    const status = STATUS_SET.has(raw.status ?? "") ? (raw.status as TermStatusLiteral) : "draft";

    const tags = splitList(raw.topic || (raw.category && !category ? raw.category : ""));
    rows.push({
      rowNumber,
      nameEn,
      nameKo,
      fullNameEn: raw.fullNameEn || undefined,
      fullNameKo: raw.fullNameKo || undefined,
      domain,
      category,
      topic: tags[0],
      tags,
      status,
      definitionMd: raw.definitionMd || undefined,
      bodyMd: raw.bodyMd || undefined,
      canonicalNames: splitList(raw.canonicalNames ?? ""),
      abbreviations: splitList(raw.abbreviations ?? ""),
      aliases: splitList(raw.aliases ?? ""),
      discouragedNames: splitList(raw.discouragedNames ?? ""),
      forbiddenNames: splitList(raw.forbiddenNames ?? ""),
    });
  });

  return { rows, errors, fileErrors: [], ignoredHeaders };
}
