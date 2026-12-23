"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import type { ParentheticalAliasKind } from "@/lib/terms/parenthetical-names";
import type { ParentheticalCandidate } from "@/lib/terms/parenthetical-review";
import { TERM_NAME_MAX } from "@/lib/terms/limits";
import { cx, josa } from "@/lib/ui/format";

type AliasDraft = { text: string; kind: ParentheticalAliasKind | "skip" };
type Message = { kind: "ok" | "bad"; text: string } | null;
type ApplyResult = { termId: string; ok: boolean; error?: { message?: string } | null };

const FIELD_LABEL = { nameEn: "영문", nameKo: "국문" } as const;
const NETWORK_ERROR = "네트워크 오류로 저장하지 못했습니다. 새로고침해 저장 여부를 확인해 주세요.";

function initialDrafts(candidate: ParentheticalCandidate): AliasDraft[] {
  return candidate.aliases.filter((alias) => !alias.registered).map(({ text, kind }) => ({ text, kind }));
}

export function ParentheticalReviewPanel({ initialCandidates, total }: { initialCandidates: ParentheticalCandidate[]; total: number }) {
  const router = useRouter();
  const [candidates, setCandidates] = useState(initialCandidates);
  const [selected, setSelected] = useState(() => new Set(initialCandidates.filter((candidate) => candidate.ready).map((candidate) => candidate.id)));
  const [drafts, setDrafts] = useState<Record<string, AliasDraft[]>>(() => Object.fromEntries(initialCandidates.map((candidate) => [candidate.id, initialDrafts(candidate)])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  const chosen = candidates.filter((candidate) => selected.has(candidate.id));
  const blankAlias = chosen.some((candidate) => (drafts[candidate.id] ?? []).some((draft) => draft.kind !== "skip" && !draft.text.trim()));
  const remaining = total - (initialCandidates.length - candidates.length);
  const groups = [
    { key: "ready", title: "바로 정리할 수 있는 표기", description: "괄호 안이 이미 등록된 표기이거나 영문 약어입니다. 미리 선택해 두었습니다.", items: candidates.filter((candidate) => candidate.ready) },
    { key: "check", title: "뜻을 확인할 표기", description: "괄호 안이 별칭이 아니라 설명이거나, 다른 용어와 겹칠 수 있습니다. 확인한 것만 선택해 주세요.", items: candidates.filter((candidate) => !candidate.ready) },
  ];

  function toggle(ids: readonly string[], checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function editAlias(id: string, index: number, patch: Partial<AliasDraft>) {
    setDrafts((current) => ({ ...current, [id]: (current[id] ?? []).map((draft, position) => position === index ? { ...draft, ...patch } : draft) }));
  }

  function removeCandidates(ids: ReadonlySet<string>) {
    setCandidates((current) => current.filter((candidate) => !ids.has(candidate.id)));
    toggle([...ids], false);
  }

  async function approve() {
    if (busy || chosen.length === 0 || blankAlias) return;
    setBusy(true);
    setMessage(null);
    setErrors({});
    try {
      const response = await fetch("/api/v1/contributions/parenthetical-names", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: chosen.map((candidate) => ({
            termId: candidate.id,
            expectedRevision: candidate.revision,
            aliases: (drafts[candidate.id] ?? []).flatMap((draft) => draft.kind === "skip" ? [] : [{ text: draft.text.trim(), kind: draft.kind }]),
          })),
        }),
      });
      const body = await response.json().catch(() => null) as { results?: ApplyResult[]; error?: { message?: string } } | null;
      if (!response.ok || !body?.results) {
        setMessage({ kind: "bad", text: body?.error?.message ?? `괄호 표기를 정리하지 못했습니다 (${response.status}).` });
        return;
      }
      const failed = body.results.filter((result) => !result.ok);
      removeCandidates(new Set(body.results.filter((result) => result.ok).map((result) => result.termId)));
      setErrors(Object.fromEntries(failed.map((result) => [result.termId, result.error?.message ?? "정리하지 못했습니다."])));
      const saved = body.results.length - failed.length;
      setMessage(failed.length > 0
        ? { kind: "bad", text: `${saved}개를 정리했고 ${failed.length}개는 저장하지 못했습니다. 아래에서 이유를 확인해 주세요.` }
        : { kind: "ok", text: `${saved}개 용어의 괄호 표기를 정리했습니다.` });
    } catch {
      setMessage({ kind: "bad", text: NETWORK_ERROR });
    } finally {
      setBusy(false);
    }
  }

  async function keep(candidate: ParentheticalCandidate) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/v1/contributions/parenthetical-names", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ termId: candidate.id, expectedRevision: candidate.revision }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        setErrors((current) => ({ ...current, [candidate.id]: body?.error?.message ?? `저장하지 못했습니다 (${response.status}).` }));
        return;
      }
      removeCandidates(new Set([candidate.id]));
      setMessage({ kind: "ok", text: `‘${candidate.name}’${josa(candidate.name, "은", "는")} 괄호를 유지합니다. 이름을 바꾸기 전에는 다시 표시하지 않습니다.` });
    } catch {
      setMessage({ kind: "bad", text: NETWORK_ERROR });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="괄호 표기 정리" className="space-y-6">
      <div className="sticky top-14 z-20 flex flex-wrap items-center gap-3 border-b border-line bg-paper/95 py-3 backdrop-blur">
        <p role={message?.kind === "bad" ? "alert" : "status"} className={cx("min-w-0 flex-1 text-sm", message?.kind === "bad" ? "text-danger" : message ? "text-ok" : "text-ink-2")}>
          {message?.text ?? `대표 표기에서 괄호를 떼고 괄호 안을 별칭으로 옮깁니다. 남은 용어 ${remaining.toLocaleString("ko-KR")}개`}
        </p>
        {remaining > candidates.length && <button type="button" className="btn-quiet btn-sm" disabled={busy} onClick={() => router.refresh()}>목록 새로고침</button>}
        <button type="button" className="btn-primary btn-sm" disabled={busy || chosen.length === 0 || blankAlias} onClick={() => void approve()}>
          {busy ? "저장 중…" : `선택한 ${chosen.length}개 승인`}
        </button>
      </div>

      {candidates.length === 0 && (
        <div className="card px-5 py-12 text-center">
          <p className="text-sm font-medium text-ink">{remaining > 0 ? "이 화면의 용어를 모두 처리했습니다." : "정리할 괄호 표기가 없습니다."}</p>
          {remaining > 0 && <p className="mt-1 text-xs text-ink-3">목록 새로고침을 누르면 남은 용어를 이어서 보여 줍니다.</p>}
        </div>
      )}

      {groups.map((group) => group.items.length > 0 && (
        <CandidateGroup key={group.key} title={group.title} description={group.description} count={group.items.length}
          allSelected={group.items.every((candidate) => selected.has(candidate.id))} disabled={busy}
          onToggleAll={(checked) => toggle(group.items.map((candidate) => candidate.id), checked)}>
          {group.items.map((candidate) => (
            <li key={candidate.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 py-3">
              <input type="checkbox" className="mt-1" checked={selected.has(candidate.id)} disabled={busy} aria-label={`${candidate.name} 선택`} onChange={(event) => toggle([candidate.id], event.target.checked)} />
              <div className="min-w-0 flex-1 basis-64">
                {candidate.names.map((name) => (
                  <p key={name.field} className="break-words text-sm text-ink">
                    <span className="mr-2 text-[11px] text-ink-3">{FIELD_LABEL[name.field]}</span>
                    <span className="text-ink-3">{name.before}</span>
                    <span aria-label="다음으로 변경" className="mx-1.5 text-ink-3">→</span>
                    <span className="font-semibold">{name.after}</span>
                  </p>
                ))}
                {candidate.domain.length > 0 && <p className="mt-1 text-[11px] text-ink-3">{candidate.domain.join(" · ")}</p>}
                {candidate.conflicts.map((conflict) => (
                  <p key={`${conflict.text}:${conflict.slug}`} className="mt-1 text-xs text-warn">
                    ‘{conflict.text}’{josa(conflict.text, "은", "는")} <Link href={`/g/${conflict.slug}`} target="_blank" rel="noreferrer" className="underline">다른 용어</Link>에도 있습니다. 같은 개념이면 중복 정리가 먼저입니다.
                  </p>
                ))}
                {errors[candidate.id] && <p role="alert" className="mt-1 text-xs text-danger">{errors[candidate.id]}</p>}
              </div>
              <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
                {candidate.aliases.filter((alias) => alias.registered).map((alias) => (
                  <p key={alias.text} className="py-1 text-xs text-ink-3">‘{alias.text}’{josa(alias.text, "은", "는")} 이미 등록된 표기입니다.</p>
                ))}
                {(drafts[candidate.id] ?? []).map((draft, index) => (
                  <div key={index} className="flex gap-2">
                    <input value={draft.text} maxLength={TERM_NAME_MAX} disabled={busy || draft.kind === "skip"} aria-label={`${candidate.name}에 추가할 표기`} className="field min-w-0 flex-1 p-1.5 text-sm" onChange={(event) => editAlias(candidate.id, index, { text: event.target.value })} />
                    <select value={draft.kind} disabled={busy} aria-label={`${candidate.name}의 괄호 안 표기 처리`} className="field w-auto shrink-0 p-1.5 text-xs" onChange={(event) => editAlias(candidate.id, index, { kind: event.target.value as AliasDraft["kind"] })}>
                      <option value="alias">별칭으로 추가</option>
                      <option value="abbreviation">약어로 추가</option>
                      <option value="skip">추가 안 함</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="flex shrink-0 gap-1">
                <Link href={`/edit/${candidate.slug}`} className="btn-quiet btn-sm">직접 편집</Link>
                <button type="button" className="btn-quiet btn-sm" disabled={busy} onClick={() => void keep(candidate)}>괄호 유지</button>
              </div>
            </li>
          ))}
        </CandidateGroup>
      ))}
    </section>
  );
}

function CandidateGroup({ title, description, count, allSelected, disabled, onToggleAll, children }: {
  title: string;
  description: string;
  count: number;
  allSelected: boolean;
  disabled: boolean;
  onToggleAll: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id={headingId} className="text-sm font-semibold text-ink">{title} <span className="font-mono text-xs text-ink-3">{count}</span></h3>
          <p className="mt-0.5 text-xs text-ink-3">{description}</p>
        </div>
        <label className="flex items-center gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={allSelected} disabled={disabled} onChange={(event) => onToggleAll(event.target.checked)} />모두 선택
        </label>
      </div>
      <ul className="card divide-y divide-line">{children}</ul>
    </section>
  );
}
