"use client";

import Link from "next/link";
import { type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { mergeVerdicts, pendingCandidates, rebaseResult } from "@/lib/validation/live-check";
import { CandidateCleanup } from "./candidate-cleanup";

export interface CandidateView {
  id: string;
  text: string;
  status: "open" | "dismissed" | "promoted";
  occurrenceCount: number;
  sampleContext: string | null;
  source: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lexiconVersion: string | null;
  promotedTermId: string | null;
  decisionNote: string | null;
}

interface ValidationFinding {
  rule: string;
  severity: "error" | "warning" | "info";
  matchedText: string;
  message: string;
  span: { start: number; end: number; line: number; col: number; endLine: number; endCol: number };
}

interface ValidationHighlight {
  kind: "registered" | "unregistered";
  matchedText: string;
  span: { start: number; end: number };
  termId?: string;
  slug?: string;
  surfaceKind?: string;
}

interface ValidationResult {
  stats: { matched: number; errors: number; warnings: number; unregistered: number };
  findings: ValidationFinding[];
  highlights?: ValidationHighlight[];
  highlightsTruncated?: boolean;
}

interface RefinementItem {
  text: string;
  surfaces: string[];
  count: number;
  keep: boolean;
  reason: string | null;
}

/**
 * 2차(AI) 정제 상태. 1차 규칙 결과는 먼저 보여 주고, 판정이 도착하면 일반어를 걷어 낸다.
 * 판정(items)은 본문을 고치는 동안 계속 쌓인다 — 새 판정을 기다리는 중에도 이미 받은 판정으로
 * 일반어를 가려 두어야, 고칠 때마다 걸러 낸 일반어가 잠깐씩 되살아나지 않는다.
 */
interface Refinement {
  status: "running" | "done" | "failed";
  mode: "ai" | "rules" | null;
  notice: string | null;
  message?: string;
  items: RefinementItem[];
}

const LIVE_CHECK_DELAY_MS = 450;
// 규칙 점검은 수십 ms지만 AI 판정은 로컬 모델에서 수십 초다. 손을 잠깐 멈춘 정도로는 부르지 않는다.
const LIVE_REFINE_DELAY_MS = 1_500;

type CheckView = "check" | "candidates";
type DisplayKind = "error" | "warning" | "unregistered" | "registered";
type ResultFilter = "all" | DisplayKind;
interface DisplayHighlight extends ValidationHighlight {
  displayKind: DisplayKind;
  message?: string;
}
interface ResultGroup {
  key: string;
  kind: DisplayKind;
  text: string;
  message?: string;
  spans: Array<{ start: number; end: number }>;
}

const KIND_LABEL: Record<DisplayKind, string> = {
  error: "오류",
  warning: "주의",
  unregistered: "후보",
  registered: "등록",
};
const FILTERS: Array<{ value: ResultFilter; label: string }> = [
  { value: "all", label: "전체" },
  { value: "error", label: "오류" },
  { value: "warning", label: "주의" },
  { value: "unregistered", label: "후보" },
  { value: "registered", label: "등록" },
];

export function CandidateCheckPanel({
  initialCandidates,
  total,
  page,
  pageSize,
  query,
  initialView,
}: {
  initialCandidates: CandidateView[];
  total: number;
  page: number;
  pageSize: number;
  query: string;
  initialView: CheckView;
}) {
  const router = useRouter();
  const [view, setView] = useState<CheckView>(initialView);
  const [content, setContent] = useState("");
  const [result, setResult] = useState<ValidationResult | null>(null);
  // result가 계산된 본문. 응답을 기다리는 사이 바뀐 본문에는 rebaseResult로 위치를 옮겨 맞춘다.
  const [resultContent, setResultContent] = useState("");
  const [checking, setChecking] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const [resultQuery, setResultQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(100);
  const [showAllTerms, setShowAllTerms] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedStart, setSelectedStart] = useState<number | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const [refinement, setRefinement] = useState<Refinement | null>(null);
  const [showDropped, setShowDropped] = useState(false);
  const runRef = useRef<{ id: number; abort: AbortController | null }>({ id: 0, abort: null });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const refinementRef = useRef<Refinement | null>(null);
  // 커서 때문에 AI에 묻지 않고 남겨 둔 후보가 있는 마지막 규칙 결과. 입력칸을 벗어나면 마저 묻는다.
  const deferredRef = useRef<{ text: string; findings: ValidationFinding[] } | null>(null);
  refinementRef.current = refinement;
  const resultRef = useRef(result);
  resultRef.current = result;

  const liveResult = useMemo(() => result ? rebaseResult(result, resultContent, content) : null, [result, resultContent, content]);
  const effectiveResult = useMemo(() => liveResult ? applyRefinement(liveResult, refinement) : null, [liveResult, refinement]);
  const stale = result !== null && resultContent !== content;
  const droppedItems = refinement?.items.filter((item) => !item.keep) ?? [];
  const highlights = useMemo(() => effectiveResult ? buildHighlights(content, effectiveResult) : [], [content, effectiveResult]);
  const groups = useMemo(() => buildGroups(highlights), [highlights]);
  const lineStarts = useMemo(() => result ? getLineStarts(content) : [0], [content, result]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    // 화면을 떠난 뒤 AI 판정이 도착해 이미 옮겨 간 화면을 새로고침하지 않게 한다.
    runRef.current.abort?.abort();
    runRef.current = { id: runRef.current.id + 1, abort: null };
  }, []);
  const unregisteredTerms = groups.filter((group) => group.kind === "unregistered").map((group) => group.text);
  const unregisteredText = unregisteredTerms.join(", ");
  const filteredGroups = groups.filter((group) =>
    (resultFilter === "all" || group.kind === resultFilter)
    && group.text.toLocaleLowerCase().includes(resultQuery.trim().toLocaleLowerCase()),
  );
  const shownGroups = filteredGroups.slice(0, visibleCount);

  useEffect(() => {
    const onPopState = () => setView(new URL(window.location.href).searchParams.get("view") === "candidates" ? "candidates" : "check");
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (view === "check" && selectedKey) document.getElementById(resultItemId(selectedKey))?.scrollIntoView({ block: "nearest" });
  }, [selectedKey, resultFilter, view, visibleCount]);

  function switchView(next: CheckView) {
    if (next === view) return;
    const url = new URL(window.location.href);
    if (next === "candidates") url.searchParams.set("view", "candidates");
    else url.searchParams.delete("view");
    window.history.pushState(null, "", url);
    setError(null);
    setView(next);
  }

  function selectHighlight(highlight: DisplayHighlight) {
    const key = groupKey(highlight.displayKind, highlight.matchedText);
    setSelectedKey(key);
    setSelectedStart(highlight.span.start);
    setResultFilter("all");
    setResultQuery("");
    setVisibleCount(Math.max(100, groups.findIndex((group) => group.key === key) + 1));
  }

  function jumpToGroup(group: ResultGroup) {
    const currentIndex = group.spans.findIndex((span) => span.start === selectedStart);
    const next = group.spans[selectedKey === group.key ? (currentIndex + 1) % group.spans.length : 0];
    if (!next) return;
    setSelectedKey(group.key);
    setSelectedStart(next.start);
    // 본문은 입력칸 그대로라 표시는 뒤판(backdrop)에 있다. 뒤판의 표시 위치로 입력칸을 굴리고,
    // 그 표기를 선택해 두어 바로 고쳐 쓸 수 있게 한다.
    const textarea = textareaRef.current;
    const mark = document.getElementById(markId(next.start, next.end));
    if (!textarea) return;
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(next.start, next.end);
    if (mark) textarea.scrollTop = Math.max(0, mark.offsetTop - textarea.clientHeight / 2);
    textarea.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  // 입력칸 위의 표시는 누를 수 없으니(입력칸이 덮고 있다) 커서가 놓인 표기를 결과 목록에서 골라 준다.
  function selectAtCaret() {
    const caret = textareaRef.current?.selectionStart;
    if (caret === undefined || !textareaRef.current || textareaRef.current.selectionEnd !== caret) return;
    const hit = highlights.find((highlight) => highlight.span.start <= caret && caret <= highlight.span.end);
    if (hit) selectHighlight(hit);
  }

  function syncBackdrop() {
    if (backdropRef.current && textareaRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
      backdropRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  }

  async function copyTerms() {
    try {
      await navigator.clipboard.writeText(unregisteredText);
      setCopyStatus("복사했습니다.");
    } catch {
      setCopyStatus("복사하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  function cancelRun() {
    runRef.current.abort?.abort();
    runRef.current = { id: runRef.current.id + 1, abort: null };
  }

  function clearTimer() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }

  // 1차(규칙)는 /validate로 바로 보여 주고, 2차(AI)는 /validate/refine이 끝나면 덧씌운다.
  // 후보 누적은 2차가 맡는다 — 1차에서 누적하면 AI가 거를 일반어까지 후보 관리에 쌓인다.
  // live: 타이핑으로 다시 점검하는 경우. 결과 목록의 필터·선택을 지우지 않고, AI는 손을 더 오래
  // 멈춘 뒤에만 부르며, 커서가 닿은 낱말은 묻지 않는다.
  async function runCheck(text: string, live = false) {
    clearTimer();
    if (!text.trim()) {
      if (live) return;
      setError("점검할 문서를 입력해 주세요.");
      textareaRef.current?.focus();
      return;
    }
    cancelRun();
    const abort = new AbortController();
    const id = runRef.current.id;
    runRef.current.abort = abort;
    const current = () => runRef.current.id === id;
    setChecking(true);
    setError(null);
    let findings: ValidationFinding[];
    try {
      const response = await fetch("/api/v1/validate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: text, format: "markdown", options: { collectCandidates: false } }),
        signal: abort.signal,
      });
      const body = await response.json().catch(() => null) as ValidationResult & { error?: { message?: string } } | null;
      if (!response.ok || !body?.findings || !body?.stats) throw new Error(body?.error?.message ?? "문서를 점검하지 못했습니다. 다시 시도해 주세요.");
      if (!current()) return;
      // 타이머 안에서 불리면 이 함수가 본 result는 예전 값이라 ref로 지금 값을 본다.
      const fresh = resultRef.current === null;
      setResult(body);
      setResultContent(text);
      if (fresh) {
        setCopyStatus("");
        setResultFilter("all");
        setResultQuery("");
        setVisibleCount(100);
        setSelectedKey(null);
        setSelectedStart(null);
      }
      setChecking(false);
      findings = body.findings;
    } catch (cause) {
      if (!current()) return;
      setChecking(false);
      if (abort.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "문서를 점검하지 못했습니다.");
      return;
    }
    await refineCandidates(text, findings, { live, abort, current });
  }

  async function refineCandidates(text: string, findings: ValidationFinding[], run: { live: boolean; abort: AbortController; current: () => boolean }) {
    const previous = refinementRef.current;
    const judged = new Set((previous?.items ?? []).flatMap((item) => item.surfaces));
    const textarea = textareaRef.current;
    const caret = run.live && textarea && document.activeElement === textarea && textarea.selectionStart === textarea.selectionEnd ? textarea.selectionStart : null;
    const { ask, typing } = pendingCandidates(findings, judged, caret);
    deferredRef.current = typing.length ? { text, findings } : null;
    if (!ask.length) return;
    if (run.live) {
      await new Promise((resolve) => setTimeout(resolve, LIVE_REFINE_DELAY_MS));
      if (!run.current()) return;
    }
    const base = previous ?? { status: "running" as const, mode: null, notice: null, items: [] };
    setRefinement({ ...base, status: "running" });
    try {
      const response = await fetch("/api/v1/validate/refine", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // 이미 판정받은 표기와 아직 치는 중인 낱말은 빼고 묻는다. 서버는 뺀 표기를 판정도 기록도 하지 않는다.
        body: JSON.stringify({ content: text, format: "markdown", options: { collectCandidates: true, ignoredCandidates: [...judged, ...typing].slice(0, 1_000) } }),
        signal: run.abort.signal,
      });
      const body = await response.json().catch(() => null) as { mode?: "ai" | "rules"; notice?: string | null; items?: RefinementItem[]; error?: { message?: string } } | null;
      if (!response.ok || !body?.mode || !Array.isArray(body.items)) throw new Error(body?.error?.message ?? "AI 정제를 마치지 못했습니다.");
      if (!run.current()) return;
      const items = body.items;
      setRefinement((now) => ({ status: "done", mode: body.mode ?? null, notice: body.notice ?? null, items: mergeVerdicts(now?.items ?? [], items) }));
      router.refresh();
    } catch (cause) {
      if (!run.current() || run.abort.signal.aborted) return;
      setRefinement((now) => ({ ...(now ?? base), status: "failed", message: cause instanceof Error ? cause.message : "AI 정제를 마치지 못했습니다." }));
    }
  }

  function checkDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runCheck(content);
  }

  // 붙여넣기·끌어놓기는 입력이 끝난 것이라 바로 점검하고, 타이핑은 손을 멈추면 다시 점검한다.
  // 본문은 점검 뒤에도 같은 입력칸이라 다시 붙여 넣거나 고치면 그 자리에서 결과가 바뀐다.
  function onContentChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const next = event.target.value;
    setContent(next);
    if (!next.trim()) {
      clearTimer();
      cancelRun();
      setChecking(false);
      setResult(null);
      setResultContent("");
      return;
    }
    const inputType = (event.nativeEvent as InputEvent).inputType;
    if (inputType === "insertFromPaste" || inputType === "insertFromDrop") {
      void runCheck(next);
      return;
    }
    clearTimer();
    timerRef.current = setTimeout(() => void runCheck(next, true), LIVE_CHECK_DELAY_MS);
  }

  function onContentKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void runCheck(content);
    }
  }

  // 커서 때문에 미뤄 둔 후보는 입력칸을 벗어나면 마저 묻는다. 그 사이 본문이 바뀌었으면 다음 점검이 맡는다.
  function onContentBlur() {
    const deferred = deferredRef.current;
    if (!deferred || deferred.text !== content || timerRef.current) return;
    deferredRef.current = null;
    cancelRun();
    const abort = new AbortController();
    const id = runRef.current.id;
    runRef.current.abort = abort;
    void refineCandidates(deferred.text, deferred.findings, { live: false, abort, current: () => runRef.current.id === id });
  }

  function startNewDocument() {
    clearTimer();
    cancelRun();
    setChecking(false);
    setResult(null);
    setResultContent("");
    setRefinement(null);
    setShowDropped(false);
    setSelectedKey(null);
    setSelectedStart(null);
    setContent("");
    setError(null);
    deferredRef.current = null;
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  async function dismiss(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/v1/candidates/${id}/dismiss`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? "후보를 무시하지 못했습니다.");
      }
      router.refresh();
      setActiveId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "후보를 무시하지 못했습니다.");
    } finally {
      setBusyId(null);
    }
  }

  async function promote(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nameEn = String(form.get("nameEn") ?? "").trim();
    const nameKo = String(form.get("nameKo") ?? "").trim();
    if (!nameEn && !nameKo) {
      setError("영문명 또는 국문명을 하나 이상 입력해 주세요.");
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(`/api/v1/candidates/${id}/promote`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(nameEn ? { nameEn } : {}),
          ...(nameKo ? { nameKo } : {}),
          definitionMd: String(form.get("definitionMd") ?? "").trim() || undefined,
        }),
      });
      const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(body?.error?.message ?? "후보를 용어로 등록하지 못했습니다.");
      setActiveId(null);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "후보를 용어로 등록하지 못했습니다.");
    } finally {
      setBusyId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const candidatePageLinks = totalPages > 1 ? (
    <nav aria-label="후보 페이지" className="flex items-center gap-2 text-xs">
      <span className="mr-1 tabular-nums text-ink-3">{page} / {totalPages}</span>
      {page > 1 && <Link className="btn-quiet h-8 px-2.5" href={`/check?${new URLSearchParams({ ...(query ? { q: query } : {}), view: "candidates", page: String(page - 1) })}`}>이전</Link>}
      {page < totalPages && <Link className="btn-quiet h-8 px-2.5" href={`/check?${new URLSearchParams({ ...(query ? { q: query } : {}), view: "candidates", page: String(page + 1) })}`}>다음</Link>}
    </nav>
  ) : null;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 border-b border-line pb-2">
        <div className="flex gap-1" aria-label="문서 점검 보기">
          <button type="button" onClick={() => switchView("check")} aria-current={view === "check" ? "page" : undefined} className={`rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${view === "check" ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-panel-2"}`}>점검</button>
          <button type="button" onClick={() => switchView("candidates")} aria-current={view === "candidates" ? "page" : undefined} className={`rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${view === "candidates" ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-panel-2"}`}>후보 관리 <span className="ml-1 text-xs">{total}</span></button>
        </div>
        <Link href="/api" className="link shrink-0 text-xs">API 자동화</Link>
      </div>

      {view === "check" ? (
        <section className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-stretch">
          <form className="flex min-w-0 flex-col rounded-xl border border-line bg-panel-2 p-3 shadow-sm xl:h-[calc(100dvh-8.5rem)] xl:min-h-[36rem]" onSubmit={checkDocument}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="document-content" className="text-sm font-semibold text-ink">문서 본문</label>
              <div className="flex items-center gap-3">
                {result && <span role="status" className="text-xs text-ink-3">{checking || stale ? "다시 점검하는 중…" : "고치면 바로 다시 점검합니다"}</span>}
                <span className="text-xs tabular-nums text-ink-3">{content.length.toLocaleString("ko-KR")} / 1,000,000자</span>
                {result && <button type="button" className="btn-quiet h-8 px-2.5 text-xs" onClick={startNewDocument}>새 문서</button>}
              </div>
            </div>
            {/* 점검 뒤에도 입력칸을 바꾸지 않는다. 표시는 같은 글꼴·여백·줄바꿈의 뒤판에 그리고
                입력칸 글자를 투명하게 해 겹쳐 보인다 — 강조 보기로 바꾸면 고치려면 "본문 수정"을
                눌러 결과를 버려야 했다. */}
            <div className={`relative flex min-w-0 flex-col ${result ? "" : "flex-1"} xl:min-h-0 xl:flex-1`}>
              {result && <div ref={backdropRef} aria-hidden="true" className={`${DOCUMENT_TEXT_CLASS} pointer-events-none absolute inset-0 overflow-hidden border-transparent bg-panel text-ink`}>
                <HighlightedDocument content={content} highlights={highlights} selectedStart={selectedStart} />
              </div>}
              <textarea
                ref={textareaRef}
                id="document-content"
                name="content"
                value={content}
                onChange={onContentChange}
                onKeyDown={onContentKeyDown}
                onBlur={onContentBlur}
                onScroll={syncBackdrop}
                onClick={selectAtCaret}
                onKeyUp={(event) => { if (event.key.startsWith("Arrow")) selectAtCaret(); }}
                aria-busy={checking}
                aria-describedby={error ? "check-error check-hint" : "check-hint"}
                spellCheck={false}
                className={`${DOCUMENT_TEXT_CLASS} relative border-line-strong shadow-sm ${result
                  ? "max-h-[60dvh] min-h-40 resize-none bg-transparent text-transparent caret-ink [field-sizing:content] selection:bg-brand/25 selection:text-transparent xl:max-h-none xl:min-h-0 xl:flex-1 xl:[field-sizing:fixed]"
                  : "min-h-[30rem] flex-1 resize-y bg-panel text-ink xl:min-h-0"}`}
                placeholder={"# 문서 제목\n\n본문을 붙여 넣으면 바로 점검합니다…"}
                maxLength={1_000_000}
              />
            </div>
            {error && <p id="check-error" role="alert" className="mt-2 rounded-lg border border-danger/35 bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
            {!result && <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <span id="check-hint" className="text-xs text-ink-3">붙여 넣거나 입력을 멈추면 바로 점검합니다. 바로 점검하려면 <kbd className="rounded border border-line bg-panel px-1 font-sans text-[11px]">Ctrl</kbd>/<kbd className="rounded border border-line bg-panel px-1 font-sans text-[11px]">⌘</kbd>+<kbd className="rounded border border-line bg-panel px-1 font-sans text-[11px]">Enter</kbd> 또는 버튼을 누르세요.</span>
              <button type="submit" className="btn-primary shrink-0" disabled={checking}>{checking ? "점검 중…" : "문서 점검"}</button>
            </div>}
            {result && <p id="check-hint" className="mt-2 text-xs text-ink-3">표시된 표기를 누르면 결과에서 찾아 줍니다. 다시 붙여 넣거나 고치면 그 자리에서 다시 점검합니다.</p>}
          </form>

          <aside aria-label="문서 점검 결과" className={`flex min-h-[20rem] min-w-0 flex-col rounded-xl border border-line bg-panel p-3 shadow-sm xl:h-[calc(100dvh-8.5rem)] xl:min-h-[36rem] ${result ? "h-[min(65dvh,40rem)]" : ""}`}>
            {effectiveResult ? (
              <>
                <h3 className="text-sm font-semibold text-ink">점검 결과</h3>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs tabular-nums text-ink-2" aria-live="polite">
                  <span className="rounded-md bg-panel-2 px-2 py-1">등록 매칭 {effectiveResult.stats.matched}</span>
                  <span className="rounded-md bg-danger-soft px-2 py-1 text-danger">오류 {effectiveResult.stats.errors}</span>
                  <span className="rounded-md bg-warn-soft px-2 py-1 text-warn">주의 {effectiveResult.stats.warnings}</span>
                  <span className="rounded-md bg-warn-soft px-2 py-1 text-warn">미등록 후보 {effectiveResult.stats.unregistered}</span>
                </div>
                <div className="mt-3 rounded-lg border border-warn/25 bg-warn-soft/30 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-ink">미등록 후보 · {unregisteredTerms.length}개</h4>
                    {unregisteredTerms.length > 0 && <button type="button" className="link shrink-0 text-xs" onClick={copyTerms}>전체 복사</button>}
                  </div>
                  <RefinementStatus refinement={refinement} droppedCount={droppedItems.length} showDropped={showDropped} onToggleDropped={() => setShowDropped((value) => !value)} />
                  {showDropped && droppedItems.length > 0 && <ul aria-label="AI가 제외한 일반어" className="mt-1.5 max-h-36 space-y-1 overflow-y-auto rounded-md border border-line bg-panel px-2 py-1.5 text-xs">
                    {droppedItems.map((item) => <li key={item.text} className="flex min-w-0 items-baseline justify-between gap-2"><span className="min-w-0 truncate text-ink-2 line-through decoration-ink-3/60" title={item.text}>{item.text}</span><span className="shrink-0 text-ink-3">{item.reason}</span></li>)}
                  </ul>}
                  <p className={`mt-1.5 break-words text-xs leading-5 text-ink-2 ${showAllTerms ? "max-h-40 overflow-y-auto" : "max-h-[3.75rem] overflow-hidden"}`}>{unregisteredText || (refinement?.status === "running" ? "후보를 고르는 중입니다…" : "미등록 후보가 발견되지 않았습니다.")}</p>
                  {unregisteredText.length > 100 && <button type="button" className="link mt-1 text-xs" onClick={() => setShowAllTerms((value) => !value)} aria-expanded={showAllTerms}>{showAllTerms ? "접기" : "전체 보기"}</button>}
                  {copyStatus && <p role="status" className="mt-1 text-xs text-ink-3">{copyStatus}</p>}
                </div>
                <div className="mt-3 flex flex-wrap gap-1" aria-label="결과 종류 필터">
                  {FILTERS.map((filter) => <button key={filter.value} type="button" aria-pressed={resultFilter === filter.value} onClick={() => { setResultFilter(filter.value); setVisibleCount(100); }} className={`rounded-md px-2 py-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${resultFilter === filter.value ? "bg-brand text-brand-on" : "bg-panel-2 text-ink-2 hover:bg-brand-soft hover:text-brand"}`}>{filter.label}</button>)}
                </div>
                <label htmlFor="result-query" className="sr-only">결과 단어 검색</label>
                <input id="result-query" type="search" value={resultQuery} onChange={(event) => { setResultQuery(event.target.value); setVisibleCount(100); }} className="field mt-2 h-9 text-xs" placeholder="결과 단어 검색…" autoComplete="off" />
                <p className="my-2 text-xs tabular-nums text-ink-3">{filteredGroups.length.toLocaleString("ko-KR")}개 표기 · 선택하면 본문으로 이동</p>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line" aria-label="점검 결과 목록">
                  {shownGroups.length > 0 ? <ul className="divide-y divide-line">
                    {shownGroups.map((group) => <li key={group.key} id={resultItemId(group.key)}>
                      <button type="button" onClick={() => jumpToGroup(group)} aria-current={selectedKey === group.key ? "true" : undefined} className={`flex w-full min-w-0 items-start gap-2 px-1 py-2.5 text-left text-xs hover:bg-panel-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${selectedKey === group.key ? "bg-brand-soft/50" : ""}`}>
                        <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-semibold ${kindBadgeClass(group.kind)}`}>{KIND_LABEL[group.kind]}</span>
                        <span className="min-w-0 flex-1 break-words"><strong className="font-medium text-ink">{group.text}</strong>{group.message && <span className="mt-0.5 block text-ink-3">{group.message}</span>}</span>
                        <span className="shrink-0 text-right tabular-nums text-ink-3">{linePosition(lineStarts, group.spans[0]!.start)}<span className="block">{group.spans.length}회</span></span>
                      </button>
                    </li>)}
                  </ul> : <p className="px-2 py-6 text-center text-xs text-ink-3">{groups.length === 0 ? "표시할 표기가 없습니다." : "검색 조건에 맞는 표기가 없습니다."}</p>}
                  {filteredGroups.length > visibleCount && <button type="button" className="btn-quiet my-2 w-full text-xs" onClick={() => setVisibleCount((count) => count + 100)}>100개 더 보기</button>}
                </div>
                {effectiveResult.highlightsTruncated && <p className="mt-2 text-xs text-ink-3">강조 표기 5,000개 이후는 표시되지 않았습니다.</p>}
              </>
            ) : <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm leading-6 text-ink-3">
              {checking ? <p role="status">규칙으로 1차 점검하는 중…</p> : <>
                <p>본문을 붙여 넣으면 바로 점검해 결과를 여기에 보여 줍니다.</p>
                <ol className="space-y-1.5 text-left text-xs leading-5">
                  {["규칙 점검 — 등록·금지·비권장 표기와 미등록 후보", "AI 정제 — 일반어를 빼고 반도체 전문 용어만 후보로"].map((step, index) => (
                    <li key={step} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-2">
                      <span aria-hidden="true" className="mt-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-panel-2 text-[10px] font-semibold text-ink-2">{index + 1}</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </>}
            </div>}
          </aside>
        </section>
      ) : <section className="rounded-xl border border-line bg-panel p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div><h3 className="text-base font-semibold text-ink">미등록 후보 <span className="ml-1 text-sm font-normal tabular-nums text-ink-3">{total.toLocaleString("ko-KR")}개</span></h3><p className="mt-0.5 text-xs text-ink-3">발견 빈도순 · 후보를 열면 문맥을 볼 수 있습니다.</p></div>
          <form className="flex gap-2" action="/check">
            <input type="hidden" name="view" value="candidates" />
            <label className="sr-only" htmlFor="candidate-query">후보 검색</label>
            <input id="candidate-query" name="q" defaultValue={query} className="field h-9 w-48 text-xs" placeholder="후보 검색…" autoComplete="off" />
            <button className="btn-quiet h-9 px-3 text-xs" type="submit">검색</button>
          </form>
        </div>
        {total > 0 && <CandidateCleanup />}
        {error && <p role="alert" className="mt-3 rounded-xl border border-danger/35 bg-danger-soft px-4 py-3 text-xs text-danger">{error}</p>}
        {initialCandidates.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-dashed border-line px-5 py-10 text-center"><p className="text-sm text-ink-2">열린 후보가 없습니다.</p><p className="mt-1 text-xs text-ink-3">문서 점검에서 발견된 미등록 후보가 이곳에 쌓입니다.</p></div>
        ) : (
          <>
          <div className="flex items-center justify-between gap-2 py-2 text-xs text-ink-3">
            <span className="tabular-nums">{((page - 1) * pageSize + 1).toLocaleString("ko-KR")}–{Math.min(page * pageSize, total).toLocaleString("ko-KR")} / {total.toLocaleString("ko-KR")}</span>
            {candidatePageLinks}
          </div>
          <div className="hidden grid-cols-[minmax(0,1fr)_5rem_7rem_8.5rem] gap-2 border-y border-line bg-panel-2 px-3 py-1.5 text-[11px] font-medium text-ink-3 md:grid">
            <span>후보</span><span className="text-right">발견</span><span className="text-right">최근 발견</span><span className="text-right">작업</span>
          </div>
          <ul className="divide-y divide-line border-y border-line md:border-t-0">
            {initialCandidates.map((candidate) => (
              <li key={candidate.id} className="min-w-0">
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 px-2 py-1.5 md:grid-cols-[minmax(0,1fr)_5rem_7rem_8.5rem] md:px-3">
                  <button type="button" aria-expanded={expandedId === candidate.id} aria-controls={`candidate-detail-${candidate.id}`} onClick={() => setExpandedId(expandedId === candidate.id ? null : candidate.id)} className="min-w-0 truncate rounded py-1 text-left text-sm font-medium text-ink hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand" title={candidate.text}><span aria-hidden="true" className="mr-1.5 text-ink-3">{expandedId === candidate.id ? "▾" : "▸"}</span>{candidate.text}</button>
                  <span className="text-right text-xs tabular-nums text-ink-2 md:col-start-2">{candidate.occurrenceCount.toLocaleString("ko-KR")}회</span>
                  <span className="hidden text-right text-xs text-ink-3 md:block">{formatDate(candidate.lastSeenAt)}</span>
                  <div className="flex justify-end gap-1">
                    <button type="button" className="btn-quiet h-7 px-2 text-xs" onClick={() => setActiveId(activeId === candidate.id ? null : candidate.id)} disabled={busyId === candidate.id}>{activeId === candidate.id ? "닫기" : "등록"}</button>
                    <button type="button" className="btn-quiet h-7 px-2 text-xs" onClick={() => dismiss(candidate.id)} disabled={busyId === candidate.id}>무시</button>
                  </div>
                </div>
                <div id={`candidate-detail-${candidate.id}`} hidden={expandedId !== candidate.id} className="border-t border-line bg-panel-2 px-3 py-2 text-xs leading-5 text-ink-2"><p>{candidate.sampleContext ?? "샘플 문맥 없음"}</p><p className="mt-1 text-ink-3">최근 {formatDate(candidate.lastSeenAt)}{candidate.source ? ` · ${candidate.source}` : ""}</p></div>
                {activeId === candidate.id && <div className="border-t border-line bg-panel-2 px-3 pb-3"><PromotionForm candidate={candidate} onSubmit={promote} busy={busyId === candidate.id} /></div>}
              </li>
            ))}
          </ul>
          </>
        )}
        {candidatePageLinks && <div className="mt-3 flex justify-center">{candidatePageLinks}</div>}
      </section>}
    </div>
  );
}

function RefinementStatus({ refinement, droppedCount, showDropped, onToggleDropped }: {
  refinement: Refinement | null;
  droppedCount: number;
  showDropped: boolean;
  onToggleDropped: () => void;
}) {
  if (!refinement) return null;
  if (refinement.status === "running") {
    return <p role="status" className="mt-1 flex items-center gap-1.5 text-xs text-ink-3"><span aria-hidden="true" className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-brand/30 border-t-brand motion-reduce:animate-none" />{refinement.items.length ? "AI가 새 후보를 거르는 중…" : "AI가 일반어를 거르는 중… 규칙 결과를 먼저 보여 줍니다."}</p>;
  }
  if (refinement.status === "failed") {
    return <p role="status" className="mt-1 text-xs text-ink-3">AI 정제를 마치지 못해 {refinement.items.length ? "새 후보는 " : ""}규칙 결과만 표시합니다. {refinement.message}</p>;
  }
  return (
    <p role="status" className="mt-1 text-xs text-ink-3">
      {refinement.mode === "ai" ? <>AI 정제 완료{droppedCount > 0 ? <> · 일반어 {droppedCount}개 제외 <button type="button" className="link" onClick={onToggleDropped} aria-expanded={showDropped}>{showDropped ? "숨기기" : "보기"}</button></> : " · 제외한 일반어 없음"}</> : "규칙 기반 결과"}
      {refinement.notice && <span className="block">{refinement.notice}</span>}
    </p>
  );
}

/**
 * AI가 일반어로 판정한 표기를 1차 결과에서 걷어 내고, 남은 후보에는 AI 판단 이유를 붙인다.
 * 위치(span)는 1차 결과 그대로 쓴다 — 2차 응답은 표기만 돌려준다.
 */
function applyRefinement(result: ValidationResult, refinement: Refinement | null): ValidationResult {
  if (!refinement?.items.length) return result;
  const dropped = new Set<string>();
  const reasons = new Map<string, string>();
  for (const item of refinement.items) {
    for (const surface of item.surfaces) {
      if (!item.keep) dropped.add(surface);
      else if (item.reason) reasons.set(surface, item.reason);
    }
  }
  if (!dropped.size && !reasons.size) return result;
  const findings = result.findings
    .filter((finding) => finding.rule !== "unregistered" || !dropped.has(finding.matchedText))
    .map((finding) => finding.rule === "unregistered" && reasons.has(finding.matchedText)
      ? { ...finding, message: `AI 판단: ${reasons.get(finding.matchedText)}` }
      : finding);
  const highlights = result.highlights?.filter((highlight) => highlight.kind !== "unregistered" || !dropped.has(highlight.matchedText));
  return {
    ...result,
    findings,
    ...(highlights ? { highlights } : {}),
    stats: { ...result.stats, unregistered: findings.filter((finding) => finding.rule === "unregistered").length },
  };
}

function groupKey(kind: DisplayKind, text: string) {
  return `${kind}:${text.toLocaleLowerCase()}`;
}

function markId(start: number, end: number) {
  return `check-mark-${start}-${end}`;
}

function resultItemId(key: string) {
  return `check-result-${encodeURIComponent(key)}`;
}

function getLineStarts(content: string) {
  const starts = [0];
  for (let index = 0; index < content.length; index += 1) {
    if (content.charCodeAt(index) === 10) starts.push(index + 1);
  }
  return starts;
}

function linePosition(starts: number[], offset: number) {
  let low = 0;
  let high = starts.length;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle]! <= offset) low = middle;
    else high = middle;
  }
  return `${low + 1}:${offset - starts[low]! + 1}`;
}

function priority(kind: DisplayKind) {
  return { error: 0, warning: 1, unregistered: 2, registered: 3 }[kind];
}

function buildHighlights(content: string, result: ValidationResult): DisplayHighlight[] {
  const bySpan = new Map<string, DisplayHighlight>();
  const add = (highlight: DisplayHighlight) => {
    const { start, end } = highlight.span;
    if (start < 0 || end <= start || end > content.length || content.slice(start, end) !== highlight.matchedText) return;
    const key = `${start}:${end}`;
    const previous = bySpan.get(key);
    if (!previous || priority(highlight.displayKind) < priority(previous.displayKind)) bySpan.set(key, highlight);
  };

  for (const highlight of result.highlights ?? []) add({ ...highlight, displayKind: highlight.kind });

  for (const finding of result.findings) {
    const displayKind: DisplayKind = finding.rule === "unregistered" ? "unregistered" : finding.severity === "error" ? "error" : "warning";
    const matching = bySpan.get(`${finding.span.start}:${finding.span.end}`);
    if (matching) {
      bySpan.set(`${finding.span.start}:${finding.span.end}`, { ...matching, displayKind, message: finding.message });
      continue;
    }
    if (result.highlights?.length) {
      add({ kind: displayKind === "unregistered" ? "unregistered" : "registered", matchedText: finding.matchedText, span: finding.span, displayKind, message: finding.message });
      continue;
    }
    // Older API responses have findings but no per-occurrence highlights.
    if (!finding.matchedText) continue;
    let start = content.indexOf(finding.matchedText);
    while (start !== -1) {
      add({ kind: displayKind === "unregistered" ? "unregistered" : "registered", matchedText: finding.matchedText, span: { start, end: start + finding.matchedText.length }, displayKind, message: finding.message });
      start = content.indexOf(finding.matchedText, start + finding.matchedText.length);
    }
  }

  const ordered = [...bySpan.values()].sort((a, b) => a.span.start - b.span.start || priority(a.displayKind) - priority(b.displayKind) || b.span.end - a.span.end);
  const visible: DisplayHighlight[] = [];
  let cursor = 0;
  for (const highlight of ordered) {
    if (highlight.span.start < cursor) continue;
    visible.push(highlight);
    cursor = highlight.span.end;
  }
  return visible;
}

function buildGroups(highlights: DisplayHighlight[]): ResultGroup[] {
  const byKey = new Map<string, ResultGroup>();
  for (const highlight of highlights) {
    const key = groupKey(highlight.displayKind, highlight.matchedText);
    const group = byKey.get(key);
    if (group) {
      group.spans.push(highlight.span);
      if (!group.message && highlight.message) group.message = highlight.message;
    } else {
      byKey.set(key, { key, kind: highlight.displayKind, text: highlight.matchedText, message: highlight.message, spans: [highlight.span] });
    }
  }
  return [...byKey.values()].sort((a, b) => priority(a.kind) - priority(b.kind) || a.spans[0]!.start - b.spans[0]!.start);
}

function kindBadgeClass(kind: DisplayKind) {
  if (kind === "error") return "bg-danger-soft text-danger";
  if (kind === "warning" || kind === "unregistered") return "bg-warn-soft text-warn";
  return "bg-brand-soft text-brand";
}

// 입력칸과 뒤판이 글자 하나까지 같은 자리에 놓여야 한다. 글꼴·여백·줄바꿈·스크롤바 자리를 여기 한 곳에 둔다.
const DOCUMENT_TEXT_CLASS = "field w-full min-w-0 overflow-y-scroll whitespace-pre-wrap break-words p-3 font-mono text-sm leading-7";

// 뒤판의 표시는 글자 폭을 바꾸면 안 된다(굵기·좌우 여백 금지). 색과 밑줄(box-shadow)만 쓴다.
function markClass(kind: DisplayKind, selected: boolean) {
  const color = kind === "error"
    ? "bg-danger-soft text-danger shadow-[inset_0_-2px_0_rgb(var(--danger))]"
    : kind === "warning"
      ? "bg-warn-soft text-warn shadow-[inset_0_-2px_0_rgb(var(--warn))]"
      : kind === "unregistered"
        ? "bg-warn/25 text-ink shadow-[inset_0_-2px_0_rgb(var(--warn))]"
        : "bg-brand/20 text-ink shadow-[inset_0_-2px_0_rgb(var(--brand))]";
  return `rounded-sm ${color} ${selected ? "outline outline-2 outline-brand" : ""}`;
}

function HighlightedDocument({ content, highlights, selectedStart }: {
  content: string;
  highlights: DisplayHighlight[];
  selectedStart: number | null;
}) {
  const pieces: ReactNode[] = [];
  let cursor = 0;
  for (const highlight of highlights) {
    const { start, end } = highlight.span;
    if (start > cursor) pieces.push(content.slice(cursor, start));
    pieces.push(<mark key={markId(start, end)} id={markId(start, end)} className={markClass(highlight.displayKind, selectedStart === start)}>{content.slice(start, end)}</mark>);
    cursor = end;
  }
  if (cursor < content.length) pieces.push(content.slice(cursor));
  // 마지막 줄바꿈 뒤의 빈 줄은 입력칸에는 높이가 있지만 뒤판에서는 사라져 스크롤 끝이 어긋난다.
  pieces.push(" ");
  return <>{pieces}</>;
}

function PromotionForm({ candidate, onSubmit, busy }: { candidate: CandidateView; onSubmit: (event: FormEvent<HTMLFormElement>, id: string) => void; busy: boolean }) {
  const likelyEnglish = /^[\u0000-\u007f]+$/.test(candidate.text);
  return (
    <form onSubmit={(event) => onSubmit(event, candidate.id)} className="mt-4 border-t border-line pt-4">
      <p className="text-xs font-medium text-ink-2">용어 기본 정보</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-ink-2">영문명<input name="nameEn" defaultValue={likelyEnglish ? candidate.text : ""} className="field mt-1.5 w-full" maxLength={200} /></label>
        <label className="text-xs text-ink-2">국문명<input name="nameKo" defaultValue={likelyEnglish ? "" : candidate.text} className="field mt-1.5 w-full" maxLength={200} /></label>
      </div>
      <label className="mt-3 block text-xs text-ink-2">한줄 정의 <span className="text-ink-3">(선택)</span><textarea name="definitionMd" className="field mt-1.5 min-h-20 w-full resize-y text-sm" placeholder="이 용어가 무엇을 뜻하는지 간단히 적어 주세요." maxLength={20_000} /></label>
      <div className="mt-3 flex justify-end"><button type="submit" className="btn-primary h-9 px-3 text-xs" disabled={busy}>{busy ? "등록 중…" : "초안으로 등록"}</button></div>
    </form>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}
