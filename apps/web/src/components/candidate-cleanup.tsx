"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Proposal {
  id: string;
  text: string;
  occurrenceCount: number;
  reason: string;
  by: "rules" | "ai";
}

type CleanupState =
  | { step: "idle" }
  | { step: "reviewing" }
  | { step: "review"; proposals: Proposal[]; selected: Set<string>; reviewed: number; mode: "ai" | "rules"; notice: string | null }
  | { step: "applying"; done: number; total: number }
  | { step: "finished"; message: string };

const DISMISS_CONCURRENCY = 4;

/**
 * 후보 관리의 "일반어 정리". 규칙·AI가 고른 일반어를 먼저 보여 주고, 사람이 고른 것만 무시한다 —
 * 무시한 후보는 화면에서 되돌릴 수 없어 자동으로 무시하지 않는다.
 */
export function CandidateCleanup({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<CleanupState>({ step: "idle" });
  const [error, setError] = useState<string | null>(null);

  async function review() {
    setError(null);
    setState({ step: "reviewing" });
    try {
      const response = await fetch("/api/v1/candidates/review", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const body = await response.json().catch(() => null) as { proposals?: Proposal[]; reviewed?: number; mode?: "ai" | "rules"; notice?: string | null; error?: { message?: string } } | null;
      if (!response.ok || !Array.isArray(body?.proposals)) throw new Error(body?.error?.message ?? "후보를 검토하지 못했습니다.");
      if (!body.proposals.length) {
        setState({ step: "finished", message: `열린 후보 ${body.reviewed ?? 0}개를 살펴봤지만 일반어로 보이는 후보가 없습니다.${body.notice ? ` ${body.notice}` : ""}` });
        return;
      }
      setState({ step: "review", proposals: body.proposals, selected: new Set(body.proposals.map((proposal) => proposal.id)), reviewed: body.reviewed ?? 0, mode: body.mode ?? "rules", notice: body.notice ?? null });
    } catch (cause) {
      setState({ step: "idle" });
      setError(cause instanceof Error ? cause.message : "후보를 검토하지 못했습니다.");
    }
  }

  async function apply(proposals: Proposal[]) {
    setError(null);
    const queue = [...proposals];
    let done = 0;
    let failed = 0;
    setState({ step: "applying", done, total: proposals.length });
    const worker = async () => {
      for (let proposal = queue.shift(); proposal; proposal = queue.shift()) {
        const response = await fetch(`/api/v1/candidates/${proposal.id}/dismiss`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ note: `일반어 정리(${proposal.by === "ai" ? "AI" : "규칙"}): ${proposal.reason}`.slice(0, 500) }),
        }).catch(() => null);
        if (!response?.ok) failed += 1;
        done += 1;
        setState({ step: "applying", done, total: proposals.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(DISMISS_CONCURRENCY, proposals.length) }, worker));
    router.refresh();
    setState({ step: "finished", message: failed ? `${proposals.length - failed}개를 무시했고 ${failed}개는 처리하지 못했습니다. 다시 시도해 주세요.` : `${proposals.length}개를 무시했습니다. 같은 표기는 앞으로 점검 후보에 나오지 않습니다.` });
  }

  function toggle(id: string) {
    if (state.step !== "review") return;
    const selected = new Set(state.selected);
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    setState({ ...state, selected });
  }

  function toggleAll() {
    if (state.step !== "review") return;
    const all = state.selected.size === state.proposals.length;
    setState({ ...state, selected: all ? new Set() : new Set(state.proposals.map((proposal) => proposal.id)) });
  }

  if (state.step === "idle" || state.step === "reviewing") {
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel-2 px-3 py-2 text-xs text-ink-3">
        <p>{state.step === "reviewing" ? "열린 후보를 규칙으로 다시 거르고 AI에 묻는 중입니다. 후보가 많으면 1분 정도 걸립니다." : "문서·회의·CEO처럼 전문 용어가 아닌 후보를 찾아 한 번에 무시할 수 있습니다."}</p>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <button type="button" className="btn-quiet h-8 shrink-0 px-3" onClick={review} disabled={disabled || state.step === "reviewing"} aria-busy={state.step === "reviewing"}>
          {state.step === "reviewing" ? "검토 중…" : "일반어 정리"}
        </button>
      </div>
    );
  }

  return (
    <section aria-label="일반어 정리" className="mt-3 rounded-lg border border-line bg-panel-2 p-3 text-xs">
      {state.step === "review" && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-ink-2">
            열린 후보 {state.reviewed.toLocaleString("ko-KR")}개 중 <strong className="text-ink">{state.proposals.length}개</strong>가 일반어로 보입니다. 무시할 후보를 확인해 주세요.
            {state.mode === "rules" && <span className="block text-ink-3">AI 없이 규칙으로만 골랐습니다.</span>}
            {state.notice && <span className="block text-ink-3">{state.notice}</span>}
          </p>
          <div className="flex gap-1.5">
            <button type="button" className="btn-quiet h-8 px-2.5" onClick={() => setState({ step: "idle" })}>취소</button>
            <button type="button" className="btn-primary h-8 px-3" disabled={!state.selected.size} onClick={() => apply(state.proposals.filter((proposal) => state.selected.has(proposal.id)))}>선택한 {state.selected.size}개 무시</button>
          </div>
        </div>
        <label className="mt-2 flex items-center gap-2 border-b border-line pb-1.5 text-ink-3">
          <input type="checkbox" checked={state.selected.size === state.proposals.length} ref={(element) => { if (element) element.indeterminate = state.selected.size > 0 && state.selected.size < state.proposals.length; }} onChange={toggleAll} />
          전체 선택
        </label>
        <ul className="max-h-72 divide-y divide-line overflow-y-auto">
          {state.proposals.map((proposal) => (
            <li key={proposal.id}>
              <label className="flex min-w-0 cursor-pointer items-center gap-2 py-1.5 hover:bg-panel">
                <input type="checkbox" checked={state.selected.has(proposal.id)} onChange={() => toggle(proposal.id)} />
                <span className="min-w-0 flex-1 truncate font-medium text-ink" title={proposal.text}>{proposal.text}</span>
                <span className="hidden shrink-0 text-ink-3 sm:inline">{proposal.reason}</span>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${proposal.by === "ai" ? "bg-brand-soft text-brand" : "bg-panel text-ink-2"}`}>{proposal.by === "ai" ? "AI" : "규칙"}</span>
                <span className="w-10 shrink-0 text-right tabular-nums text-ink-3">{proposal.occurrenceCount}회</span>
              </label>
            </li>
          ))}
        </ul>
      </>}
      {state.step === "applying" && <p role="status" className="text-ink-2">무시하는 중… {state.done} / {state.total}</p>}
      {state.step === "finished" && <div className="flex items-center justify-between gap-2">
        <p role="status" className="text-ink-2">{state.message}</p>
        <button type="button" className="btn-quiet h-8 px-2.5" onClick={() => setState({ step: "idle" })}>닫기</button>
      </div>}
    </section>
  );
}
