import { caseSensitiveKey, foldCase, normalizeSurface } from "./normalize.js";
import { isGeneralEnglish, isGeneralKorean, isGeneralTitlePhrase, leadingTitleWords } from "./general-vocabulary.js";

export type SurfaceKind =
  | "canonical"
  | "abbreviation"
  | "full_name"
  | "alias"
  | "discouraged"
  | "forbidden";

export type ValidationRule = "forbidden" | "non_standard" | "ambiguous" | "unregistered";
export type ValidationSeverity = "error" | "warning" | "info";

export interface LexiconEntry {
  termId: string;
  slug: string;
  text: string;
  kind: SurfaceKind;
  /** The preferred spelling to suggest for discouraged/forbidden surfaces. */
  replacement?: { text: string; slug?: string } | null;
  /** 대소문자까지 같아야 매칭한다. "IT"가 문장 속 "it"을 잡지 않게 한다. */
  caseSensitive?: boolean;
}

export interface ValidationCandidate {
  termId: string;
  slug: string;
  text: string;
  kind: SurfaceKind;
}

export interface ValidationFinding {
  rule: ValidationRule;
  severity: ValidationSeverity;
  message: string;
  text: string;
  start: number;
  end: number;
  termId?: string;
  slug?: string;
  surfaceKind?: SurfaceKind;
  replacement?: { text: string; slug?: string } | null;
  candidates?: ValidationCandidate[];
}

export interface ValidationHighlight {
  kind: "registered" | "unregistered";
  text: string;
  start: number;
  end: number;
  termId?: string;
  slug?: string;
  surfaceKind?: SurfaceKind;
}

export interface ValidationStats {
  matched: number;
  errors: number;
  warnings: number;
  unregistered: number;
}

export interface ValidationResult {
  findings: ValidationFinding[];
  highlights?: ValidationHighlight[];
  highlightsTruncated?: boolean;
  stats: ValidationStats;
  lexiconVersion?: string;
}

export interface ValidateOptions {
  /** Markdown skips code, links, image destinations, URLs, and front matter. */
  format?: "markdown" | "plain";
  extractUnregistered?: boolean;
  ignoredCandidates?: readonly string[];
  maxFindings?: number;
  /** Include source spans for registered and unregistered surfaces. */
  includeHighlights?: boolean;
  lexiconVersion?: string;
}

interface CompiledEntry extends LexiconEntry {
  normLoose: string;
  pattern: readonly string[];
  /** caseSensitive 표기만 갖는다. 문서 쪽 원문 구간의 caseSensitiveKey와 비교한다. */
  caseKey?: string;
}

interface TrieNode {
  next: Map<string, number>;
  fail: number;
  outputs: number[];
}

interface ProjectedChar {
  char: string;
  start: number;
  end: number;
}

interface SourceRange {
  start: number;
  end: number;
}

interface Occurrence {
  text: string;
  start: number;
  end: number;
}

interface RawMatch {
  entryIndexes: number[];
  start: number;
  end: number;
  patternLength: number;
}

export interface CompiledLexicon {
  readonly entries: readonly LexiconEntry[];
  readonly version?: string;
  /** @internal */
  readonly nodes: readonly TrieNode[];
  /** @internal */
  readonly compiledEntries: readonly CompiledEntry[];
  /** @internal */
  readonly knownNorms: ReadonlySet<string>;
}

const SURFACE_PRIORITY: Record<SurfaceKind, number> = {
  forbidden: 0,
  discouraged: 1,
  canonical: 2,
  abbreviation: 3,
  full_name: 4,
  alias: 5,
};

// 겹쳐 붙는 조사("에서는", "으로부터", "와의")는 목록에 따로 넣지 않고 이어 읽는다.
const KOREAN_PARTICLES = [
  // 격조사
  "이", "가", "께서", "을", "를", "의", "에", "께", "에게", "한테", "에서", "에게서", "한테서",
  "로", "으로", "로서", "으로서", "로써", "으로써", "와", "과", "랑", "이랑", "하고",
  "보다", "처럼", "같이", "만큼",
  // 보조사
  "은", "는", "도", "만", "부터", "까지", "마다", "조차", "마저", "밖에", "뿐", "대로",
  "나", "이나", "든지", "이든지", "라도", "이라도", "야", "이야", "요",
  // 서술격 조사 '이다'의 활용형
  "이다", "이며", "이고", "이면", "이라", "이라고", "이라는", "이란", "란", "라고", "라는",
  "이지만", "이므로", "인", "임", "입니다", "이에요", "예요", "이었다", "였다", "이던", "이었던", "였던",
  "이거나", "거나", "이었습니다", "였습니다", "이었고", "였고", "이었으며", "였으며",
  // 복수 접미사. 뒤에 조사가 이어 붙는다("센서들은").
  "들",
  // "인지"는 넣지 않는다. "상황인지", "맥락인지"처럼 앞말과 합쳐진 다른 용어가 많다.
];
const MAX_KOREAN_PARTICLES = 3;

const WORD_CHAR = /^[\p{Letter}\p{Number}]$/u;
function isWordChar(value: string | undefined): boolean {
  return Boolean(value && WORD_CHAR.test(value));
}

// 중국어·일본어는 띄어쓰기가 없어서 "용어 앞뒤에 글자가 붙으면 거부"를 그대로 쓰면
// `使用图像传感器的`, `イメージセンサーの` 같은 거의 모든 문장에서 매칭이 0건이 된다
// (에러 없이). 그래서 한자·히라가나와 맞닿은 경계는 검사하지 않는다. 가타카나끼리는
// 외래어 복합어 안쪽 오탐(`ブロック` 안의 `ロック`, `センサー` 안의 `センサ`)이 커서
// 영문·한글처럼 경계를 지킨다 — 대신 `イメージセンサー` 안의 `センサー`는 놓친다.
// 장음 부호 ー는 Script=Common이라 Script_Extensions로 가타카나에 붙인다.
type BoundaryClass = "spaced" | "katakana" | "unspaced";
const KATAKANA_CHAR = /^\p{Script_Extensions=Katakana}$/u;
const UNSPACED_CHAR = /^[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}]$/u;
function boundaryClass(value: string | undefined): BoundaryClass | null {
  if (!value || !isWordChar(value)) return null;
  if (KATAKANA_CHAR.test(value)) return "katakana";
  if (UNSPACED_CHAR.test(value)) return "unspaced";
  return "spaced";
}

function joinsWord(left: string | undefined, right: string | undefined): boolean {
  const a = boundaryClass(left);
  return a !== null && a !== "unspaced" && a === boundaryClass(right);
}

function previousCodePoint(text: string, offset: number): string | undefined {
  if (offset <= 0) return undefined;
  // CJK 확장 B 이후 한자(𠮷 등)는 서로게이트 쌍이다. offset-1만 읽으면 짝 없는 하위
  // 서로게이트가 나와 글자가 아닌 것으로 판정된다.
  const low = text.charCodeAt(offset - 1);
  const at = low >= 0xdc00 && low <= 0xdfff && offset >= 2 ? offset - 2 : offset - 1;
  const point = text.codePointAt(at);
  if (point === undefined) return undefined;
  return String.fromCodePoint(point);
}

function nextCodePoint(text: string, offset: number): string | undefined {
  const point = text.codePointAt(offset);
  return point === undefined ? undefined : String.fromCodePoint(point);
}

// 조사를 다 읽은 자리가 단어 경계여야 받는다. 첫 글자가 조사로 시작하는지만 보면
// "전기도금"이 "전기"+"도", "데이터과학"이 "데이터"+"과"로 통과해 다른 낱말 안에서
// 용어를 찾아냈다. 같은 조사를 연달아 읽지 않는 것은 "바나나"를 "바"+"나"+"나"로
// 읽지 않기 위해서다.
function endsWithKoreanParticles(text: string, offset: number, count = 0, previous?: string): boolean {
  if (count > 0 && !joinsWord(previousCodePoint(text, offset), nextCodePoint(text, offset))) return true;
  if (count === MAX_KOREAN_PARTICLES) return false;
  return KOREAN_PARTICLES.some((particle) => particle !== previous
    && text.startsWith(particle, offset)
    && endsWithKoreanParticles(text, offset + particle.length, count + 1, particle));
}

function passesBoundary(text: string, start: number, end: number): boolean {
  if (joinsWord(previousCodePoint(text, start), nextCodePoint(text, start))) return false;
  if (!joinsWord(previousCodePoint(text, end), nextCodePoint(text, end))) return true;

  // Korean particles are intentionally accepted after a matched term. This lets
  // "이미지센서의" and "AE는" validate without accepting a longer unknown word.
  return endsWithKoreanParticles(text, end);
}

function mergeRanges(ranges: SourceRange[]): SourceRange[] {
  const sorted = [...ranges].filter((range) => range.end > range.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: SourceRange[] = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

function markdownExcludedRanges(document: string): SourceRange[] {
  const ranges: SourceRange[] = [];

  // YAML/TOML-style front matter is metadata, not prose to validate.
  if (/^---(?:\r?\n|$)/.test(document)) {
    const closing = document.indexOf("\n---", 4);
    if (closing >= 0) {
      const endLine = document.indexOf("\n", closing + 1);
      ranges.push({ start: 0, end: endLine >= 0 ? endLine + 1 : document.length });
    }
  }

  // Exclude fenced code blocks line by line so a term cannot match across the
  // skipped block and a surrounding sentence.
  const linePattern = /.*(?:\r?\n|$)/g;
  let offset = 0;
  let fence: { start: number; marker: string; length: number } | null = null;
  for (const line of document.match(linePattern) ?? []) {
    if (line.length === 0) break;
    const [, marker, rest] = line.match(/^[ \t]*(`{3,}|~{3,})([^\r\n]*)/u) ?? [];
    if (marker && !fence) {
      // CommonMark: 백틱 펜스의 정보 문자열에는 백틱이 올 수 없다. 이걸 보지 않으면
      // "```npm install``` 를 실행한다."로 시작하는 줄이 펜스로 읽혀 문서 끝까지 검사를 건너뛴다.
      if (marker[0] === "~" || !rest!.includes("`")) fence = { start: offset, marker: marker[0]!, length: marker.length };
    } else if (marker && fence && marker[0] === fence.marker && marker.length >= fence.length && !rest!.trim()) {
      // 닫는 펜스는 여는 것만큼 길고 뒤에 아무것도 없어야 한다. 네 개짜리 안의 세 개는 본문이다.
      ranges.push({ start: fence.start, end: offset + line.length });
      fence = null;
    }
    offset += line.length;
  }
  if (fence) ranges.push({ start: fence.start, end: document.length });

  // Inline code, URLs, and link/image destinations are not natural-language prose.
  // 대체 텍스트 길이를 묶어 두지 않으면 닫히지 않은 "![" 수만 개에서 매번 문서 끝까지 훑는다.
  for (const pattern of [
    /`[^`\r\n]*`/gu,
    /https?:\/\/[^\s<>()]+/giu,
    /!\[[^\]]{0,1000}\]\([^\r\n)]*\)/gu,
    /\]\([^\r\n()]*(?:\([^\r\n()]*\)[^\r\n()]*)*\)/gu,
  ]) {
    for (const match of document.matchAll(pattern)) {
      if (match.index !== undefined) ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }

  return mergeRanges(ranges);
}

/**
 * 앞에서 뒤로만 묻는 겹침 검사. 구간은 정렬돼 있고 서로 겹치지 않아야 하며, 묻는 시작 위치는
 * 줄어들지 않아야 한다. 매번 전체 구간을 훑으면 코드 조각이나 매칭이 많은 긴 문서에서 제곱으로
 * 느려져 서버의 다른 요청까지 멈춘다(100만 자에서 1분 이상).
 */
function forwardOverlap(ranges: readonly SourceRange[]): (start: number, end: number) => boolean {
  let index = 0;
  return (start, end) => {
    while (index < ranges.length && ranges[index]!.end <= start) index += 1;
    return index < ranges.length && ranges[index]!.start < end;
  };
}

/**
 * 표기가 이어질 수 없는 자리. 매칭은 공백·줄바꿈·하이픈·마침표를 지우고 비교하므로, 끊지 않으면
 * "## 노출" 다음 문단의 "시간을"이 "노출시간"으로 잡힌다. 문단 안에서 접힌 줄은 끊지 않는다.
 */
function blockBreaks(document: string): number[] {
  const breaks: number[] = [];
  // 빈 줄 앞, 그리고 목록·제목·인용이 시작하는 줄 앞.
  for (const match of document.matchAll(/\n(?=[ \t]*(?:\r?\n|(?:[-*+>]|#{1,6}|\d{1,9}[.)])[ \t]))/g)) breaks.push(match.index);
  for (const match of document.matchAll(/^[ \t]{0,3}#{1,6}[ \t][^\r\n]*/gm)) breaks.push(match.index + match[0].length);
  for (const match of document.matchAll(/\.(?=\s)/g)) {
    // "No. 1", "U.S. Army"의 마침표는 문장 끝이 아니다.
    if (!/(?:^|[^A-Za-z])[A-Za-z]{1,3}$/.test(document.slice(Math.max(0, match.index - 4), match.index))) breaks.push(match.index);
  }
  return breaks.sort((a, b) => a - b);
}

// NFKC는 글자 하나씩이 아니라 결합 문자까지 묶어서 적용해야 normalizeSurface(문자열
// 전체 NFKC)와 같은 결과가 난다. 반각 `ｼﾞ`를 글자별로 바꾸면 `シ`+결합 탁점으로 남아
// 저장된 `ジ`와 조용히 어긋난다 — `ｲﾒｰｼﾞｾﾝｻｰ`가 등록 표기와 같아도 매칭 0건이었다.
// 한글 옛 자모(L+V+T)의 조합도 같은 이유로 묶는다.
const JOINS_PREVIOUS = /^[\p{M}\uff9e\uff9f\u1160-\u11ff\ud7b0-\ud7ff]$/u;
function projectionUnits(document: string): string[] {
  const units: string[] = [];
  for (const point of Array.from(document)) {
    if (units.length > 0 && JOINS_PREVIOUS.test(point)) units[units.length - 1] += point;
    else units.push(point);
  }
  return units;
}

function projectDocument(document: string, excluded: readonly SourceRange[]): Array<ProjectedChar | null> {
  const projected: Array<ProjectedChar | null> = [];
  const isExcluded = forwardOverlap(excluded);
  const breaks = blockBreaks(document);
  let nextBreak = 0;
  let offset = 0;
  let blocked = false;

  for (const original of projectionUnits(document)) {
    const end = offset + original.length;
    while (nextBreak < breaks.length && breaks[nextBreak]! <= offset) {
      blocked = true;
      nextBreak += 1;
    }
    if (isExcluded(offset, offset + 1)) {
      blocked = true;
      offset = end;
      continue;
    }
    if (blocked) projected.push(null);
    blocked = false;

    const normalized = foldCase(original.normalize("NFKC"));
    for (const point of Array.from(normalized)) {
      // Match the same separator policy as normalizeSurface, while retaining
      // the source span of every emitted character.
      if (/^[\s\-_/.·・]$/u.test(point)) continue;
      projected.push({ char: point, start: offset, end });
    }
    offset = end;
  }
  return projected;
}

function buildTrie(entries: readonly CompiledEntry[]): TrieNode[] {
  const nodes: TrieNode[] = [{ next: new Map(), fail: 0, outputs: [] }];

  entries.forEach((entry, entryIndex) => {
    let nodeIndex = 0;
    for (const char of entry.pattern) {
      const next = nodes[nodeIndex]!.next.get(char);
      if (next !== undefined) {
        nodeIndex = next;
      } else {
        const created = nodes.length;
        nodes.push({ next: new Map(), fail: 0, outputs: [] });
        nodes[nodeIndex]!.next.set(char, created);
        nodeIndex = created;
      }
    }
    nodes[nodeIndex]!.outputs.push(entryIndex);
  });

  const queue: number[] = [];
  for (const child of nodes[0]!.next.values()) queue.push(child);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const [char, child] of nodes[current]!.next) {
      queue.push(child);
      let fallback = nodes[current]!.fail;
      while (fallback !== 0 && !nodes[fallback]!.next.has(char)) fallback = nodes[fallback]!.fail;
      const fallbackChild = nodes[fallback]!.next.get(char);
      nodes[child]!.fail = fallbackChild !== undefined && fallbackChild !== child ? fallbackChild : 0;
      nodes[child]!.outputs.push(...nodes[nodes[child]!.fail]!.outputs);
    }
  }

  return nodes;
}

export function compileLexicon(entries: readonly LexiconEntry[], version?: string): CompiledLexicon {
  const compiledEntries: CompiledEntry[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const normalized = normalizeSurface(entry.text).loose;
    if (!normalized) continue;
    const key = `${entry.termId}\u0000${entry.kind}\u0000${normalized}`;
    if (seen.has(key)) continue;
    seen.add(key);
    compiledEntries.push({
      ...entry,
      normLoose: normalized,
      pattern: Array.from(normalized),
      ...(entry.caseSensitive ? { caseKey: caseSensitiveKey(entry.text) } : {}),
    });
  }

  return {
    entries: compiledEntries,
    version,
    nodes: buildTrie(compiledEntries),
    compiledEntries,
    knownNorms: new Set(compiledEntries.map((entry) => entry.normLoose)),
  };
}

function rawMatches(document: string, lexicon: CompiledLexicon, excluded: readonly SourceRange[]): RawMatch[] {
  const projected = projectDocument(document, excluded);
  const matches: RawMatch[] = [];
  let state = 0;

  for (let index = 0; index < projected.length; index += 1) {
    const item = projected[index];
    if (!item) {
      state = 0;
      continue;
    }
    while (state !== 0 && !lexicon.nodes[state]!.next.has(item.char)) state = lexicon.nodes[state]!.fail;
    state = lexicon.nodes[state]!.next.get(item.char) ?? 0;
    for (const entryIndex of lexicon.nodes[state]!.outputs) {
      const entry = lexicon.compiledEntries[entryIndex]!;
      const startIndex = index - entry.pattern.length + 1;
      const startItem = projected[startIndex];
      if (!startItem || startIndex < 0) continue;
      const start = startItem.start;
      const end = item.end;
      if (entry.caseKey !== undefined && caseSensitiveKey(document.slice(start, end)) !== entry.caseKey) continue;
      if (passesBoundary(document, start, end)) {
        matches.push({ entryIndexes: [entryIndex], start, end, patternLength: entry.pattern.length });
      }
    }
  }

  const grouped = new Map<string, RawMatch>();
  for (const match of matches) {
    const key = `${match.start}:${match.end}`;
    const current = grouped.get(key);
    if (!current) grouped.set(key, match);
    else current.entryIndexes.push(...match.entryIndexes);
  }

  return [...grouped.values()]
    .map((match) => ({ ...match, entryIndexes: [...new Set(match.entryIndexes)] }))
    .sort((a, b) => a.start - b.start || b.patternLength - a.patternLength || b.end - a.end);
}

function chooseMatches(matches: readonly RawMatch[]): RawMatch[] {
  // 시작 위치순으로 들어오고 고른 것끼리 겹치지 않으므로 마지막으로 고른 것만 보면 된다.
  const chosen: RawMatch[] = [];
  for (const match of matches) {
    if (match.start >= (chosen.at(-1)?.end ?? 0)) chosen.push(match);
  }
  return chosen;
}

function bestEntry(entries: readonly CompiledEntry[], indexes: readonly number[]): CompiledEntry {
  return indexes.map((index) => entries[index]!).sort((a, b) => SURFACE_PRIORITY[a.kind] - SURFACE_PRIORITY[b.kind])[0]!;
}

function candidatesFor(entries: readonly CompiledEntry[], indexes: readonly number[]): ValidationCandidate[] {
  return indexes.map((index) => {
    const entry = entries[index]!;
    return { termId: entry.termId, slug: entry.slug, text: entry.text, kind: entry.kind };
  });
}

function replacementFor(entries: readonly CompiledEntry[], selected: CompiledEntry) {
  if (selected.replacement) return selected.replacement;
  const canonical = entries.find((entry) => entry.termId === selected.termId && entry.kind === "canonical");
  return canonical ? { text: canonical.text, slug: canonical.slug } : null;
}

const ENGLISH_FUNCTION_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "is", "it",
  "of", "on", "or", "the", "this", "that", "to", "was", "were", "with",
]);

// 한국어뿐 아니라 중국어·일본어 문장 속의 영문 단어도 원어 병기일 가능성이 높다.
function hasNonLatinSentenceContext(document: string, start: number, end: number): boolean {
  const before = document.slice(Math.max(0, start - 120), start).split(/[.!?。！？\r\n]/).at(-1) ?? "";
  const after = document.slice(end, Math.min(document.length, end + 120)).split(/[.!?。！？\r\n]/)[0] ?? "";
  return /[가-힣\p{Script=Han}\u3041-\u30ff]/u.test(before + after);
}

function isEnglishCandidate(document: string, text: string, start: number, end: number): boolean {
  if (text.length < 2 || (text === text.toLowerCase() && ENGLISH_FUNCTION_WORDS.has(text))) return false;
  if (/^[A-Za-z]\d+$/.test(text)) return false;
  const previous = previousCodePoint(document, start);
  const next = nextCodePoint(document, end);
  if ((previous && /[A-Za-z0-9_]/.test(previous)) || (next && /[A-Za-z0-9_]/.test(next))) return false;
  if (isGeneralEnglish(text)) return false;
  // Technical spelling carries evidence even in an English-only document.
  // 하이픈 복합어 중 일반 수식어(`real-world`, `fast-growing`)는 위 isGeneralEnglish가 먼저 거른다.
  // `time-of-flight`처럼 영어 문장 속 기술 복합어도 많아 영문 문맥이라는 이유로 버리지 않는다.
  if (/^[A-Z][A-Z0-9]{1,11}$/.test(text) || /[._/-]/.test(text)
    || /[a-z][A-Z]/.test(text) || /[A-Za-z]\d/.test(text)) return true;
  // A plain single English word is useful in Korean prose, but English prose
  // must not turn into a glossary candidate for every word.
  return hasNonLatinSentenceContext(document, start, end);
}

// 대문자로 시작하는 여러 낱말 구절. 영어 문서에서는 사람 이름·기사 제목·메뉴(`Jeffrey Mathews`,
// `Late Breaking News`, `Recent Comments`)가 전부 걸려 무시된 후보의 대다수를 차지했다(실측).
// 한국어·중국어·일본어 문장 속 원어 병기이거나 바로 뒤에 `(ISP)`처럼 약어를 정의할 때만 받는다.
function titlePhraseCandidate(document: string, text: string, start: number, end: number): Occurrence | null {
  // `The Image Signal Processor (ISP)`처럼 문장 첫 낱말이 붙어 잡힌다. 앞의 일반 낱말을 떼고 본다.
  const lead = leadingTitleWords(text);
  const trimmed = text.slice(lead);
  if (!/\s/.test(trimmed) || isGeneralTitlePhrase(trimmed)) return null;
  const occurrence = { text: trimmed, start: start + lead, end };
  if (/^\s*[（(]\s*[A-Z][A-Za-z0-9]{1,11}\s*[）)]/.test(document.slice(end, end + 20))) return occurrence;
  return hasNonLatinSentenceContext(document, occurrence.start, end) ? occurrence : null;
}

// 중국어·일본어는 형태소 분석 없이 단어를 자를 수 없다. 한자를 임의로 잘라 후보를
// 만들면 문서마다 잡음이 수백 개 나오므로, 한국어의 `~이란`처럼 단어 경계가 드러나는
// 신호만 쓴다. 중국어는 띄어쓰기가 없어 `使用图像传感器`처럼 앞의 동사가 딸려 오므로,
// 문장 부호·的·히라가나처럼 경계가 확실한 자리에서 시작한 경우만 받는다.
const KANA_BODY = "\\u30a1-\\u30fa\\u30fc-\\u30fe\\uff66-\\uff9f";
const KANA_HEAD = "\\u30a1-\\u30fa\\uff66-\\uff6f\\uff71-\\uff9d";
const HAN_WORD = "(?:(?!的)\\p{Script=Han})";
const CJK_WORD = `(?:(?!的)[\\p{Script=Han}${KANA_BODY}])`;
const ZH_START = "(?<=^|[\\s，。、；：！？,.;:!?「」『』“”\"（）()【】]|的)";
const CJK_CANDIDATE_PATTERNS = [
  // 가타카나 3자 이상은 대부분 외래어 기술 용어다. 가운뎃점으로 이은 복합어는 하나로 본다.
  new RegExp(`(?<![${KANA_BODY}・･])([${KANA_HEAD}][${KANA_BODY}]{2,}(?:[・･][${KANA_HEAD}][${KANA_BODY}]*)*)(?![${KANA_BODY}])`, "gu"),
  // 일본어 정의문: 히라가나가 앞 단어와의 경계가 된다.
  new RegExp(`(?<!${CJK_WORD})(${CJK_WORD}{2,20})とは`, "gu"),
  new RegExp(`[「『“"]([^」』”"\\r\\n]{2,30})[」』”"]\\s*とは`, "gu"),
  // 중국어 정의문
  new RegExp(`${ZH_START}(${HAN_WORD}{2,12}?)(?:是指|指的是)`, "gu"),
  new RegExp(`所谓[“"「]?(${HAN_WORD}{2,12}?)[”"」]?(?=[，,、]|是|就)`, "gu"),
  new RegExp(`[“"「](${HAN_WORD}{2,12})[”"」]\\s*(?:是指|指的是|是)`, "gu"),
  // 원어 괄호 병기: 앞뒤가 모두 경계(줄 끝·문장 부호·的·히라가나)일 때만 받는다.
  // `使用图像传感器（Image Sensor）获取`처럼 문장 한가운데 낀 병기는 앞 동사가 딸려 온다.
  new RegExp(`(?<=^|[\\s「『“"]|的|[\\u3041-\\u309f])(${CJK_WORD}{2,20})[（(]\\s*[A-Za-z][A-Za-z0-9 .\\-/]{1,60}[）)](?=$|[\\s，。、；：！？,.;:!?」』”"]|的|和|与|[\\u3041-\\u309f])`, "gmu"),
];

function addUnregisteredFindings(
  document: string,
  lexicon: CompiledLexicon,
  excluded: readonly SourceRange[],
  matched: readonly RawMatch[],
  findings: ValidationFinding[],
  ignoredCandidates: readonly string[],
  collectHighlights: boolean,
): ValidationHighlight[] {
  const ignored = new Set(ignoredCandidates.map((candidate) => normalizeSurface(candidate).loose).filter(Boolean));
  type Accept = (document: string, text: string, start: number, end: number) => Occurrence | null;
  const when = (test: (document: string, text: string, start: number, end: number) => boolean): Accept =>
    (document, text, start, end) => test(document, text, start, end) ? { text, start, end } : null;
  const always = when(() => true);
  const korean = when((_document, text) => !isGeneralKorean(text));
  const patterns: Array<{ expression: RegExp; accept: Accept }> = [
    { expression: /(?<![A-Za-z0-9_])([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+)+)(?![A-Za-z0-9_])/g, accept: titlePhraseCandidate },
    { expression: /(?<![A-Za-z0-9_])([A-Za-z](?:\+\+|#)|\.NET)(?![A-Za-z0-9_])/g, accept: always },
    { expression: /(?<![A-Za-z0-9_])([A-Za-z][A-Za-z0-9]*(?:[._/-][A-Za-z0-9]+)*)(?![A-Za-z0-9_])/g, accept: when(isEnglishCandidate) },
    // A Korean word is only a candidate when the author explicitly defines it.
    // Absence from the glossary is not evidence that every noun needs registration.
    { expression: /([가-힣]{2,20}?)(?:이란|란)(?=\s|[,:：])/g, accept: korean },
    { expression: /[“"‘']([가-힣]{2,20}(?:\s+[가-힣]{2,20}){0,3})[”"’']\s*(?:이란|란)(?=\s|[,:：])/g, accept: korean },
    ...CJK_CANDIDATE_PATTERNS.map((expression) => ({ expression, accept: always })),
  ];
  const seen = new Set<string>();
  const highlights: ValidationHighlight[] = [];
  const inExcluded = forwardOverlap(excluded);
  const inMatched = forwardOverlap(matched);

  const occurrences: Occurrence[] = [];
  for (const { expression, accept } of patterns) {
    for (const result of document.matchAll(expression)) {
      const text = result[1]!;
      const start = (result.index ?? -1) + result[0].indexOf(text);
      if (start < 0) continue;
      const occurrence = accept(document, text, start, start + text.length);
      if (occurrence) occurrences.push(occurrence);
    }
  }
  occurrences.sort((a, b) => a.start - b.start || b.end - a.end);

  let lastCandidateEnd = -1;
  for (const { text, start, end } of occurrences) {
    if (start < lastCandidateEnd || inExcluded(start, end) || inMatched(start, end)) continue;
    const normalized = normalizeSurface(text).loose;
    if (!normalized || ignored.has(normalized) || lexicon.knownNorms.has(normalized)) continue;
    lastCandidateEnd = end;
    if (collectHighlights) highlights.push({ kind: "unregistered", text, start, end });
    if (!seen.has(normalized)) {
      seen.add(normalized);
      findings.push({
        rule: "unregistered",
        severity: "info",
        message: "문서에 등장하지만 사전에 등록되지 않은 용어 후보입니다.",
        text,
        start,
        end,
      });
    }
  }
  return highlights;
}

export function validateDocument(
  document: string,
  lexicon: CompiledLexicon | readonly LexiconEntry[],
  options: ValidateOptions = {},
): ValidationResult {
  const compiled: CompiledLexicon = Array.isArray(lexicon)
    ? compileLexicon(lexicon, options.lexiconVersion)
    : lexicon as CompiledLexicon;
  const excluded = options.format === "plain" ? [] : markdownExcludedRanges(document);
  const matches = chooseMatches(rawMatches(document, compiled, excluded));
  const findings: ValidationFinding[] = [];
  const collectHighlights = options.includeHighlights === true;
  const highlights: ValidationHighlight[] = collectHighlights ? matches.map((match) => {
    const selected = bestEntry(compiled.compiledEntries, match.entryIndexes);
    return {
      kind: "registered",
      text: document.slice(match.start, match.end),
      start: match.start,
      end: match.end,
      termId: selected.termId,
      slug: selected.slug,
      surfaceKind: selected.kind,
    };
  }) : [];

  for (const match of matches) {
    const entries = match.entryIndexes.map((index) => compiled.compiledEntries[index]!);
    const selected = bestEntry(compiled.compiledEntries, match.entryIndexes);
    const distinctTerms = new Set(entries.map((entry) => entry.termId));
    const text = document.slice(match.start, match.end);
    const candidates = distinctTerms.size > 1 ? candidatesFor(compiled.compiledEntries, match.entryIndexes) : undefined;

    let finding: ValidationFinding | null = null;
    if (selected.kind === "forbidden") {
      finding = {
        rule: "forbidden",
        severity: "error",
        message: "금지된 표기입니다.",
        text,
        start: match.start,
        end: match.end,
        termId: selected.termId,
        slug: selected.slug,
        surfaceKind: selected.kind,
        replacement: replacementFor(compiled.compiledEntries, selected),
        candidates,
      };
    } else if (selected.kind === "discouraged") {
      finding = {
        rule: "non_standard",
        severity: "warning",
        message: "비권장 표기입니다.",
        text,
        start: match.start,
        end: match.end,
        termId: selected.termId,
        slug: selected.slug,
        surfaceKind: selected.kind,
        replacement: replacementFor(compiled.compiledEntries, selected),
        candidates,
      };
    } else if (distinctTerms.size > 1) {
      finding = {
        rule: "ambiguous",
        severity: "warning",
        message: "여러 용어에서 사용하는 표기입니다. 도메인을 확인해 주세요.",
        text,
        start: match.start,
        end: match.end,
        surfaceKind: selected.kind,
        candidates,
      };
    }
    if (finding) findings.push(finding);
  }

  if (options.extractUnregistered !== false) {
    highlights.push(...addUnregisteredFindings(document, compiled, excluded, matches, findings, options.ignoredCandidates ?? [], collectHighlights));
  }

  const maxFindings = Math.max(1, Math.floor(options.maxFindings ?? 5_000));
  const limited = findings.slice(0, maxFindings);
  if (collectHighlights) highlights.sort((a, b) => a.start - b.start || a.end - b.end);
  const stats: ValidationStats = {
    matched: matches.length,
    errors: limited.filter((finding) => finding.severity === "error").length,
    warnings: limited.filter((finding) => finding.severity === "warning").length,
    unregistered: limited.filter((finding) => finding.rule === "unregistered").length,
  };

  return {
    findings: limited,
    ...(collectHighlights ? {
      highlights: highlights.slice(0, maxFindings),
      highlightsTruncated: highlights.length > maxFindings,
    } : {}),
    stats,
    ...(compiled.version || options.lexiconVersion ? { lexiconVersion: compiled.version ?? options.lexiconVersion } : {}),
  };
}
