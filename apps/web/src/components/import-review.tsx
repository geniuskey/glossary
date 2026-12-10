"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { DEFAULT_SPLIT_OPTIONS, needsReview, REVIEW_OPTIONAL_COLUMNS, reviewColumns, type ReviewOptionalColumn, type ReviewDecision, type ReviewReport, type ReviewRow } from "@/lib/import/review";
import { MAX_IMPORT_BYTES } from "@/lib/import/format";
import type { DuplicateCandidate } from "@/lib/ai/duplicate-review";
import { useUnsavedChanges } from "@/lib/ui/use-unsaved-changes";

export function ImportReview({ initialText = "", onApplied, onBusyChange, onDirtyChange }: { initialText?: string; onApplied?: () => void; onBusyChange?: (busy: boolean) => void; onDirtyChange?: (dirty: boolean) => void }) {
  const [text, setText] = useState(initialText);
  const [file, setFile] = useState<File | null>(null);
  const [hasHeaders, setHasHeaders] = useState(false);
  const [options, setOptions] = useState(DEFAULT_SPLIT_OPTIONS);
  const [selectedColumns, setSelectedColumns] = useState<ReviewOptionalColumn[]>([]);
  const columns = reviewColumns(selectedColumns);
  const [report, setReport] = useState<ReviewReport | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [index, setIndex] = useState(0);
  const [onlyPending, setOnlyPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [finished, setFinished] = useState(false);
  const [completed, setCompleted] = useState<number[]>([]);
  const [uncertain, setUncertain] = useState(false);
  const [duplicates, setDuplicates] = useState<{ rowNumber: number; candidates: DuplicateCandidate[] } | null>(null);
  const [dragging, setDragging] = useState(false);
  const sourceInput = useRef<HTMLInputElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const hasUnsavedWork = !finished && (Boolean(file) || Boolean(text.trim()) || Boolean(report) || dirty);
  useUnsavedChanges(hasUnsavedWork);
  useEffect(() => onDirtyChange?.(hasUnsavedWork), [hasUnsavedWork, onDirtyChange]);

  function reset() {
    setReport(null); setIndex(0); setDirty(false); setError(""); setMessage("");
    setFinished(false); setCompleted([]); setUncertain(false);
    setDuplicates(null);
  }

  // 붙여넣기·파일 선택 직후에는 setFile/setText가 아직 반영되기 전이라, 방금 받은 값을 직접 넘긴다.
  async function inspect(apply = false, source: { file: File | null; text: string } = { file, text }) {
    if (busyRef.current || (!source.file && !source.text.trim())) return;
    busyRef.current = true; setBusy(true); onBusyChange?.(true); setError(""); setMessage("");
    const body = new FormData();
    if (source.file) body.set("file", source.file); else body.set("text", source.text);
    body.set("hasHeaders", String(hasHeaders));
    const clean = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];
    body.set("review", JSON.stringify({ options, columns: selectedColumns, decisions: report?.rows.map(({ rowNumber, en, ko, skip, approval, mergeIntoRow, mergeIntoTerm }) => ({ rowNumber, en: clean(en), ko: clean(ko), skip, approval, mergeIntoRow, mergeIntoTerm })) ?? [] }));
    body.set("apply", String(apply));
    try {
      const response = await fetch("/api/v1/import/review", { method: "POST", body });
      const result = await response.json();
      if (!response.ok || !result.report) throw new Error(result.error?.message ?? "검토 결과를 읽지 못했습니다.");
      const next = result.report as ReviewReport;
      setDuplicates(null);
      const saved = [...completed, ...(result.completed as number[] | undefined ?? [])];
      setCompleted(saved);
      const savedSet = new Set(saved);
      next.rows = next.rows.map((row) => savedSet.has(row.rowNumber) ? { ...row, skip: true } : row);
      const firstPreview = !report && !apply;
      setReport(next); setDirty(false);
      // 미리보기 결과는 입력 칸 아래에 생겨 화면 밖에 있다. 처음 볼 때만 결과로 데려간다.
      if (firstPreview) requestAnimationFrame(() => summaryRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
      if (result.needsReview) {
        setMessage("검사 결과가 바뀐 행이 있습니다. 내용을 확인하고 다시 승인해 주세요.");
        setOnlyPending(true); setIndex(0);
      } else if (apply) {
        const failure = result.failures?.[0];
        setMessage(`${saved.length}개 원본 행을 반영했습니다.${failure ? ` ${failure.rowNumber}행에서 저장이 중단됐습니다. 완료한 행은 재등록하지 않습니다.` : ""}`);
        if (failure) { setError(failure.message); setDirty(true); }
        else setFinished(true);
        onApplied?.();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "네트워크 오류가 발생했습니다.");
      if (apply) {
        setUncertain(true);
        setMessage("저장 응답을 확인하지 못했습니다. 시트에서 등록 결과를 확인한 뒤 새로 검사해 주세요.");
      }
    } finally { busyRef.current = false; setBusy(false); onBusyChange?.(false); }
  }

  function update(row: ReviewRow, patch: Partial<ReviewDecision>) {
    if (completed.includes(row.rowNumber)) return;
    setReport((previous) => previous && ({ ...previous, rows: previous.rows.map((r) => r.rowNumber === row.rowNumber ? { ...r, ...patch, approval: undefined } : r) }));
    setDirty(true);
    setDuplicates(null);
  }

  async function inspectDuplicates(row: ReviewRow) {
    if (busyRef.current || !report) return;
    busyRef.current = true; setBusy(true); onBusyChange?.(true); setError(""); setDuplicates(null);
    const candidate = (r: ReviewRow) => ({ id: `row:${r.rowNumber}`, nameEn: r.en[0], nameKo: r.ko[0],
      fullNameEn: r.en.slice(1).join("; "), fullNameKo: r.ko.slice(1).join("; "), definitionMd: r.definitionMd, bodyMd: r.bodyMd, domain: r.domain });
    // Prefer nearby spellings, then nearby rows; bound each AI request.
    const names = [...row.en, ...row.ko].map((s) => s.toLocaleLowerCase().replace(/\s/g, ""));
    const similarity = (r: ReviewRow) => [...r.en, ...r.ko].reduce((score, s) => score + Number(names.some((name) => name && (s.toLocaleLowerCase().replace(/\s/g, "").includes(name) || name.includes(s.toLocaleLowerCase().replace(/\s/g, ""))))), 0);
    const others = report.rows.filter((r) => r.rowNumber !== row.rowNumber && !r.skip && !r.mergeIntoRow && !completed.includes(r.rowNumber))
      .sort((a, b) => similarity(b) - similarity(a) || Math.abs(a.rowNumber - row.rowNumber) - Math.abs(b.rowNumber - row.rowNumber)).slice(0, 30);
    try {
      const response = await fetch("/api/v1/contributions/duplicates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: candidate(row), candidates: others.map(candidate) }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error?.message ?? "중복 검토를 완료하지 못했습니다.");
      setDuplicates({ rowNumber: row.rowNumber, candidates: body.candidates });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "중복 검토를 완료하지 못했습니다."); }
    finally { busyRef.current = false; setBusy(false); onBusyChange?.(false); }
  }

  function chooseFile(next: File | null) {
    reset();
    if (next && (next.size > MAX_IMPORT_BYTES || !next.name.toLowerCase().endsWith(".xlsx"))) {
      setError("10MB 이하의 xlsx 파일을 선택해 주세요."); setFile(null);
      if (sourceInput.current) sourceInput.current.value = "";
      return;
    }
    setFile(next);
    if (next) { setText(""); void inspect(false, { file: next, text: "" }); }
  }

  function clearFile() {
    reset(); setFile(null);
    if (sourceInput.current) sourceInput.current.value = "";
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault(); setDragging(false);
    if (busy || report) return;
    chooseFile(event.dataTransfer.files?.[0] ?? null);
  }

  const pending = report?.rows.filter(needsReview) ?? [];
  const visible = report?.rows.filter((row) => !onlyPending || needsReview(row)) ?? [];
  const position = Math.min(index, Math.max(0, visible.length - 1));
  const current = visible[position];
  const included = report?.rows.filter((row) => !row.skip && !row.mergeIntoRow).length ?? 0;

  function approve(row: ReviewRow) {
    if (dirty || row.errors.length) return;
    setReport((previous) => previous && ({ ...previous, rows: previous.rows.map((r) => r.rowNumber === row.rowNumber ? { ...r, approval: r.fingerprint } : r) }));
    if (!onlyPending) setIndex(Math.min(position + 1, visible.length - 1));
  }

  function downloadReview() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ source: file?.name ?? "엑셀 붙여넣기", options, columns: selectedColumns, report, completed }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "glossary-review.json"; link.click();
    URL.revokeObjectURL(url);
  }

  return <section className="space-y-5" aria-label="영문·한글 용어 가져오기">
    <div>
      <h2 className="text-lg font-semibold">가져올 열 선택</h2>
      <p className="mt-1 text-sm text-ink-2">한 행에 하나의 개념을 넣어 주세요. 여러 표기는 나누어 검색에 사용하며, 첫 표기를 대표로 보여줍니다. 약어·확장명 구분은 나중에 해도 됩니다.</p>
    </div>
    <fieldset disabled={busy || !!report} className="space-y-3 disabled:opacity-60">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked disabled />영문 (필수)</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked disabled />한글 (필수)</label>
        {REVIEW_OPTIONAL_COLUMNS.map((column) => <label key={column.key} className="flex items-center gap-1.5">
          <input type="checkbox" checked={selectedColumns.includes(column.key)} onChange={(event) => {
            reset();
            setSelectedColumns((previous) => event.target.checked ? [...previous, column.key] : previous.filter((key) => key !== column.key));
          }} />{column.label}
        </label>)}
      </div>
      <p className="rounded border border-line bg-panel-2 px-3 py-2 text-sm" aria-live="polite">입력 열 순서: {columns.map((column, i) => `${i + 1}. ${column.label}`).join(" → ")}</p>
      <p className="text-xs text-ink-3">영문·한글 두 열은 항상 포함해 주세요. 한쪽 언어의 값은 비워둘 수 있습니다. 선택한 추가 열은 위 순서로 뒤에 붙이고, 값이 없으면 셀을 비워두세요.</p>
      <div>
        <p className="text-sm font-medium">xlsx 파일 <span className="font-normal text-ink-3">(첫 행은 열 이름)</span></p>
        <label
          onDragOver={(event) => { event.preventDefault(); if (!busy && !report) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`mt-2 flex min-h-16 cursor-pointer flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3 text-sm transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-brand ${dragging ? "border-brand bg-brand-soft/50" : "border-line-strong bg-panel hover:bg-panel-2"}`}
        >
          <input ref={sourceInput} className="sr-only" type="file" accept=".xlsx" onChange={(event: ChangeEvent<HTMLInputElement>) => chooseFile(event.target.files?.[0] ?? null)} />
          {file ? <span className="min-w-0 truncate font-medium text-ink">{file.name} <span className="font-normal text-ink-3">· {Math.max(1, Math.round(file.size / 1024)).toLocaleString("ko-KR")}KB</span></span>
            : <span className="text-ink-2">{dragging ? "여기에 놓으면 바로 미리 봅니다" : "xlsx 파일을 끌어다 놓거나 눌러서 고르세요"}</span>}
          <span className="btn-quiet btn-sm shrink-0" aria-hidden="true">{file ? "다른 파일" : "파일 선택"}</span>
        </label>
        {file && !report && !busy && <button type="button" className="link mt-1 text-xs" onClick={clearFile}>파일 지우고 붙여넣기로 하기</button>}
      </div>
      <label className="block text-sm font-medium">또는 엑셀에서 복사해 붙여넣기
        <textarea className="mt-2 min-h-28 w-full rounded border border-line bg-panel p-3 font-mono text-sm" value={text}
          placeholder={`${columns.map((column) => column.label).join("\t")}\n${columns.map((column) => column.example).join("\t")}`}
          onChange={(event) => {
            const next = event.target.value;
            reset(); setText(next); setFile(null); if (sourceInput.current) sourceInput.current.value = "";
            // 붙여넣기는 입력이 끝난 것이라 바로 미리 본다. 타이핑 중에는 기다린다.
            const inputType = (event.nativeEvent as InputEvent).inputType;
            if ((inputType === "insertFromPaste" || inputType === "insertFromDrop") && next.trim()) void inspect(false, { file: null, text: next });
          }} />
      </label>
      {!file && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hasHeaders} onChange={(event) => { reset(); setHasHeaders(event.target.checked); }} />첫 행이 열 이름입니다 (영문·한글 헤더는 자동 인식)</label>}
      <div className="flex flex-wrap items-center gap-4 text-sm"><span>표기 구분자</span>
        {([["comma", "쉼표 ,"], ["semicolon", "세미콜론 ;"], ["newline", "셀 안 줄바꿈"]] as const).map(([key, label]) =>
          <label key={key} className="flex items-center gap-1.5"><input type="checkbox" checked={options[key]} onChange={(event) => { reset(); setOptions({ ...options, [key]: event.target.checked }); }} />{label}</label>)}
      </div>
      <p className="text-xs text-ink-3">괄호·따옴표 안 구분자는 유지합니다. 헤더가 없으면 위 열 순서대로 읽고, 헤더가 있으면 열 이름으로 연결합니다. 도메인은 쉼표·줄바꿈으로 구분하며, 한줄 정의·본문은 나누지 않습니다. 최대 5,000행.</p>
    </fieldset>
    {!report && <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary" disabled={busy || (!file && !text.trim())} onClick={() => void inspect()}>분리 결과 미리보기</button>
      <span className="text-xs text-ink-3">파일을 고르거나 붙여 넣으면 바로 미리 봅니다. 열·구분자를 바꾼 뒤에는 버튼을 눌러 주세요.</span>
    </div>}
    {busy && <p role="status" className="text-sm text-ink-2">{report ? "검사·저장 처리 중…" : "표기를 나누고 충돌을 검사하고 있습니다…"}</p>}
    {error && <p role="alert" className="note-danger">{error}</p>}
    {message && <p role="status" className="note-warn">{message}</p>}
    {report && <>
      <div ref={summaryRef} className="flex scroll-mt-20 flex-wrap items-center gap-3 text-sm">
        <span>전체 {report.rows.length + report.errors.length}행 · 검토 필요 {pending.length}행 · 등록 대상 {included}행</span>
        <button type="button" className="btn-quiet btn-sm" disabled={busy} onClick={downloadReview}>원본·검토 기록 내려받기</button>
        <button type="button" className="btn-quiet btn-sm" disabled={busy} onClick={reset}>입력부터 다시 시작</button>
      </div>
      {report.fileErrors.map((item, i) => <p key={i} className="note-danger">{item.message}</p>)}
      {report.ignoredHeaders.length > 0 && <p className="note-warn">가져오지 않는 열: {report.ignoredHeaders.join(", ")}</p>}
      {report.errors.length > 0 && <details className="note-warn"><summary>가져올 수 없는 {report.errors.length}행 (등록에서 제외)</summary>
        {report.errors.map((item) => <p key={item.rowNumber}>{item.rowNumber}행: {item.message}</p>)}
      </details>}
      {!finished && <fieldset disabled={busy || uncertain} className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyPending} onChange={(event) => { setOnlyPending(event.target.checked); setIndex(0); }} />검토 필요한 행만</label>
          <button className="btn-quiet btn-sm" type="button" disabled={position === 0} onClick={() => setIndex(position - 1)}>이전</button>
          <span className="text-sm tabular-nums">{visible.length ? position + 1 : 0} / {visible.length}</span>
          <button className="btn-quiet btn-sm" type="button" disabled={position >= visible.length - 1} onClick={() => setIndex(position + 1)}>다음</button>
          <label className="text-sm">행 찾기 <input aria-label="원본 행 번호로 이동" type="number" min={1} className="w-20 rounded border border-line bg-panel px-2 py-1" onChange={(event) => {
            const target = visible.findIndex((row) => row.rowNumber === Number(event.target.value)); if (target >= 0) setIndex(target);
          }} /></label>
        </div>
        {current ? <article className="card space-y-4 p-4" aria-label={`${current.rowNumber}행 검토`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">원본 {current.rowNumber}행 {completed.includes(current.rowNumber) ? "· 등록 완료" : current.skip ? "· 건너뜀" : current.approval === current.fingerprint ? "· 승인됨" : current.reasons.length ? "· 검토 필요" : "· 등록 가능"}</h3>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={completed.includes(current.rowNumber)} checked={current.skip} onChange={(event) => update(current, { skip: event.target.checked })} />이 행 건너뛰기</label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-xs text-ink-3">원본 영문</p><p className="whitespace-pre-wrap break-words text-sm">{current.originalEn || "—"}</p></div>
            <div><p className="text-xs text-ink-3">원본 한글</p><p className="whitespace-pre-wrap break-words text-sm">{current.originalKo || "—"}</p></div>
          </div>
          {current.reasons.length > 0 && <ul className="note-warn list-inside list-disc text-sm">{current.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
          {current.errors.length > 0 && <ul className="note-danger list-inside list-disc text-sm">{current.errors.map((reason, i) => <li key={i}>{reason}</li>)}</ul>}
          <div className="space-y-2 rounded border border-line p-3">
            <button type="button" className="btn-quiet btn-sm" disabled={current.skip || completed.includes(current.rowNumber)} onClick={() => void inspectDuplicates(current)}>AI로 같은 개념 찾기</button>
            <p className="text-xs text-ink-3">파일 내 표기가 비슷하거나 가까운 최대 30행과 기존 용어 후보를 비교합니다. 병합 선택 후 다시 검사하여 저장될 내용을 승인하세요.</p>
            {(current.mergeIntoRow || current.mergeIntoTerm) && <p className="text-sm">병합 선택됨: {current.mergeIntoRow ? `${current.mergeIntoRow}행` : "기존 용어"} <button type="button" className="link" onClick={() => update(current, { mergeIntoRow: undefined, mergeIntoTerm: undefined })}>병합 취소</button></p>}
            {current.mergePreview && <details><summary className="cursor-pointer text-sm">병합 후 저장 내용</summary><pre className="max-h-60 overflow-auto whitespace-pre-wrap text-xs">{current.mergePreview}</pre></details>}
            {duplicates?.rowNumber === current.rowNumber && <div className="space-y-2">
              {duplicates.candidates.length === 0 && <p className="text-sm">비교할 후보가 없습니다.</p>}
              {duplicates.candidates.map((candidate) => <div key={candidate.id} className="rounded bg-panel-2 p-2 text-sm">
                <p className="font-medium">{candidate.nameKo || candidate.nameEn} · {candidate.id.startsWith("row:") ? `${candidate.id.slice(4)}행` : `/${candidate.slug}`}</p>
                <p>{candidate.verdict === "same" ? "같은 개념" : candidate.verdict === "different" ? "다른 개념" : "판단 보류"}: {candidate.reason}</p>
                {candidate.verdict === "same" && <button type="button" className="btn-primary btn-sm mt-2" onClick={() => update(current, candidate.id.startsWith("row:")
                  ? { mergeIntoRow: Number(candidate.id.slice(4)), mergeIntoTerm: undefined }
                  : { mergeIntoTerm: { id: candidate.id, revision: candidate.revision! }, mergeIntoRow: undefined })}>이 후보로 합치기</button>}
              </div>)}
            </div>}
          </div>
          <p className="text-xs text-ink-2">한 줄에 표기 하나씩 입력하세요. 첫 줄이 대표 표기입니다. 분리가 잘못됐다면 한 줄로 합치거나 새 줄로 나누고, 대표로 쓸 표기를 첫 줄로 옮겨 주세요.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["en", "ko"] as const).map((lang) => <label key={lang} className="text-sm font-medium">{lang === "en" ? "영문 표기" : "한글 표기"}
              <textarea disabled={current.skip || completed.includes(current.rowNumber)} className="mt-2 min-h-28 w-full rounded border border-line bg-panel p-2 text-sm" value={current[lang].join("\n")}
                onChange={(event) => update(current, { [lang]: event.target.value.split("\n") })} />
            </label>)}
          </div>
          {selectedColumns.length > 0 && <dl className="space-y-3 rounded border border-line bg-panel-2 p-3 text-sm">
            {REVIEW_OPTIONAL_COLUMNS.filter((column) => selectedColumns.includes(column.key)).map((column) => <div key={column.key}>
              <dt className="text-xs text-ink-3">{column.label}</dt>
              <dd className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words">{column.key === "domain" ? current.domain?.join(", ") || "—" : current[column.key] || "—"}</dd>
            </div>)}
          </dl>}
          <button type="button" className="btn-primary" disabled={dirty || current.skip || current.errors.length > 0} onClick={() => approve(current)}>이 행 승인하고 다음</button>
        </article> : <p className="text-sm text-ink-2">검토할 행이 없습니다. 전체 행을 보려면 필터를 해제하세요.</p>}
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          {dirty && <button type="button" className="btn-primary" onClick={() => void inspect()}>수정 결과 다시 검사</button>}
          <button type="button" className="btn-primary" disabled={dirty || pending.length > 0 || included === 0 || report.fileErrors.length > 0} onClick={() => void inspect(true)}>{included}개 용어 저장하기</button>
          <p className="text-xs text-ink-2">{dirty ? "수정 후 다시 검사하면 행별 승인을 할 수 있습니다." : "애매한 행은 각각 승인하거나 건너뛰어야 등록할 수 있습니다."}</p>
        </div>
      </fieldset>}
    </>}
  </section>;
}
