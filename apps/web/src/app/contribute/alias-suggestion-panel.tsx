"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AliasProposalKind } from "@/lib/ai/alias-proposals";
import type { AliasBatchResult, AliasCandidate, AliasOverview } from "@/lib/ai/alias-suggestions";
import { TERM_NAME_MAX } from "@/lib/terms/limits";
import { cx, josa } from "@/lib/ui/format";
import { ReviewGroup } from "./review-group";

type Message = { kind: "ok" | "bad"; text: string } | null;
type ApplyResult = { termId: string; ok: boolean; revision?: number; error?: { message?: string } | null };

const ENDPOINT = "/api/v1/contributions/alias-suggestions";
const NETWORK_ERROR = "네트워크 오류로 처리하지 못했습니다. 새로고침해 저장 여부를 확인해 주세요.";
/** 한 묶음의 실패는 다음 묶음에서 풀리는 일이 많다. 연달아 실패하면 AI 연결 문제로 보고 멈춘다. */
const MAX_FAILURES = 2;
/** 행마다 입력칸이 있어 너무 많이 쌓으면 화면이 느려진다. 넘치는 제안은 개수만 센다. */
const MAX_ROWS = 200;

async function send(method: string, body?: unknown): Promise<Response> {
  return fetch(ENDPOINT, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function failureText(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `${fallback} (${response.status}).`;
}

function byTerm(items: readonly AliasCandidate[]): AliasCandidate[][] {
  const groups = new Map<string, AliasCandidate[]>();
  for (const item of items) groups.set(item.termId, [...(groups.get(item.termId) ?? []), item]);
  return [...groups.values()];
}

export function AliasSuggestionPanel({ initial, aiAvailable }: { initial: AliasOverview; aiAvailable: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(initial.items);
  const [total, setTotal] = useState(initial.total);
  const [unasked, setUnasked] = useState(initial.unasked);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [edits, setEdits] = useState<Record<string, { text?: string; kind?: AliasProposalKind }>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const keepGoing = useRef(false);
  // 화면을 떠나면 진행 중인 묶음까지만 받고 멈춘다. 받은 제안은 서버에 저장되어 있다.
  useEffect(() => () => { keepGoing.current = false; }, []);

  const textOf = (item: AliasCandidate) => edits[item.key]?.text ?? item.text;
  const kindOf = (item: AliasCandidate) => edits[item.key]?.kind ?? item.kind;
  const chosen = items.filter((item) => selected.has(item.key));
  const blank = chosen.some((item) => !textOf(item).trim());
  const groups = [
    { key: "confident", title: "확신이 높은 제안", description: "AI가 실제로 쓰는 표기라고 확신하고, 다른 용어와 겹치지 않습니다.", items: items.filter((item) => item.confident) },
    { key: "check", title: "확인이 필요한 제안", description: "뜻이 조금 다르거나 드물게 쓰는 표기일 수 있습니다. 맞는 것만 골라 주세요.", items: items.filter((item) => !item.confident) },
  ];

  function toggle(keys: readonly string[], checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (checked) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  function remove(done: readonly AliasCandidate[]) {
    const keys = new Set(done.map((item) => item.key));
    setItems((current) => current.filter((item) => !keys.has(item.key)));
    setTotal((current) => Math.max(0, current - keys.size));
    toggle([...keys], false);
  }

  async function generate() {
    if (generating) return;
    keepGoing.current = true;
    setGenerating(true);
    setMessage(null);
    let found = 0;
    let failures = 0;
    let lastError = "";
    while (keepGoing.current && failures < MAX_FAILURES) {
      try {
        const response = await send("POST");
        if (!response.ok) throw new Error(await failureText(response, "AI 제안을 받지 못했습니다"));
        const batch = await response.json() as AliasBatchResult;
        failures = 0;
        found += batch.items.length;
        setUnasked(batch.unasked);
        setTotal((current) => current + batch.items.length);
        setItems((current) => {
          const known = new Set(current.map((item) => item.key));
          return [...current, ...batch.items.filter((item) => !known.has(item.key))].slice(0, Math.max(MAX_ROWS, current.length));
        });
        if (batch.unasked === 0) break;
      } catch (error) {
        failures += 1;
        lastError = error instanceof Error ? error.message : NETWORK_ERROR;
      }
    }
    keepGoing.current = false;
    setGenerating(false);
    setMessage(failures >= MAX_FAILURES
      ? { kind: "bad", text: `${lastError} 그 전까지 받은 제안 ${found}개는 저장했습니다.` }
      : { kind: "ok", text: `새 제안 ${found}개를 받았습니다.` });
  }

  async function approve() {
    if (busy || chosen.length === 0 || blank) return;
    setBusy(true);
    setMessage(null);
    setErrors({});
    let saved = 0;
    let failed = 0;
    try {
      // 서버는 한 번에 100개 용어까지 받는다.
      const terms = byTerm(chosen);
      for (let start = 0; start < terms.length; start += 100) {
        const part = terms.slice(start, start + 100);
        const response = await send("PATCH", {
          items: part.map((group) => ({
            termId: group[0]!.termId,
            expectedRevision: group[0]!.revision,
            aliases: group.map((item) => ({ proposal: item.text, text: textOf(item).trim(), kind: kindOf(item) })),
          })),
        });
        if (!response.ok) {
          setMessage({ kind: "bad", text: await failureText(response, "별칭을 저장하지 못했습니다") });
          return;
        }
        const { results } = await response.json() as { results: ApplyResult[] };
        const outcome = new Map(results.map((result) => [result.termId, result]));
        const done = part.filter((group) => outcome.get(group[0]!.termId)?.ok).flat();
        saved += done.length;
        failed += part.flat().length - done.length;
        remove(done);
        // 같은 용어의 남은 제안은 방금 올라간 리비전을 기준으로 승인해야 충돌하지 않는다.
        setItems((current) => current.map((item) => ({ ...item, revision: outcome.get(item.termId)?.revision ?? item.revision })));
        setErrors((current) => ({ ...current, ...Object.fromEntries(results.filter((result) => !result.ok).map((result) => [result.termId, result.error?.message ?? "저장하지 못했습니다."])) }));
      }
      setMessage(failed > 0
        ? { kind: "bad", text: `별칭 ${saved}개를 저장했고 ${failed}개는 저장하지 못했습니다. 아래에서 이유를 확인해 주세요.` }
        : { kind: "ok", text: `별칭 ${saved}개를 저장했습니다.` });
    } catch {
      setMessage({ kind: "bad", text: NETWORK_ERROR });
    } finally {
      setBusy(false);
    }
  }

  async function reject(targets: readonly AliasCandidate[]) {
    if (busy || targets.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const terms = byTerm(targets);
      for (let start = 0; start < terms.length; start += 100) {
        const part = terms.slice(start, start + 100);
        const response = await send("DELETE", { items: part.map((group) => ({ termId: group[0]!.termId, texts: group.map((item) => item.text) })) });
        if (!response.ok) {
          setMessage({ kind: "bad", text: await failureText(response, "제안을 제외하지 못했습니다") });
          return;
        }
        remove(part.flat());
      }
      setMessage({ kind: "ok", text: `제안 ${targets.length}개를 제외했습니다. 다시 제안하지 않습니다.` });
    } catch {
      setMessage({ kind: "bad", text: NETWORK_ERROR });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="AI 별칭 제안" className="space-y-6">
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-sm font-medium text-ink">{unasked > 0 ? `아직 묻지 않은 용어 ${unasked.toLocaleString("ko-KR")}개` : "물어볼 용어가 없습니다"}</p>
          <p className="mt-1 text-xs leading-5 text-ink-3">별칭이 없고 정의나 본문이 있는 용어만 AI에 묻습니다. 제품 모델명은 뺍니다. 이 화면을 열어 둔 동안 이어서 받고, 받은 제안은 바로 저장되어 나중에 검토해도 됩니다.</p>
          {!aiAvailable && <p className="mt-1 text-xs text-warn">AI 연결이 꺼져 있어 새 제안을 받을 수 없습니다.</p>}
        </div>
        {generating
          ? <button type="button" className="btn-ghost btn-sm" onClick={() => { keepGoing.current = false; setMessage({ kind: "ok", text: "받고 있는 묶음까지만 받고 멈춥니다." }); }}>제안 받기 중지</button>
          : <button type="button" className="btn-primary btn-sm" disabled={!aiAvailable || unasked === 0} onClick={() => void generate()}>AI 제안 받기</button>}
      </div>

      <div className="sticky top-14 z-20 flex flex-wrap items-center gap-3 border-b border-line bg-paper/95 py-3 backdrop-blur">
        <p role={message?.kind === "bad" ? "alert" : "status"} className={cx("min-w-0 flex-1 text-sm", message?.kind === "bad" ? "text-danger" : message ? "text-ok" : "text-ink-2")}>
          {message?.text ?? (generating ? `AI가 제안을 만들고 있습니다. 검토할 제안 ${total.toLocaleString("ko-KR")}개` : `검토할 제안 ${total.toLocaleString("ko-KR")}개`)}
        </p>
        {total > items.length && !generating && <button type="button" className="btn-quiet btn-sm" disabled={busy} onClick={() => router.refresh()}>목록 새로고침</button>}
        <button type="button" className="btn-quiet btn-sm" disabled={busy || chosen.length === 0} onClick={() => void reject(chosen)}>선택 제외</button>
        <button type="button" className="btn-primary btn-sm" disabled={busy || chosen.length === 0 || blank} onClick={() => void approve()}>
          {busy ? "저장 중…" : `선택한 ${chosen.length}개 승인`}
        </button>
      </div>

      {items.length === 0 && (
        <div className="card px-5 py-12 text-center">
          <p className="text-sm font-medium text-ink">{total > 0 ? "이 화면의 제안을 모두 처리했습니다." : "검토할 별칭 제안이 없습니다."}</p>
          <p className="mt-1 text-xs text-ink-3">{total > 0 ? "목록 새로고침을 누르면 남은 제안을 이어서 보여 줍니다." : unasked > 0 ? "AI 제안 받기를 누르면 열 개 용어씩 물어봅니다." : "새 용어를 등록하면 다시 물어볼 수 있습니다."}</p>
        </div>
      )}

      {groups.map((group) => group.items.length > 0 && (
        <ReviewGroup key={group.key} title={group.title} description={group.description} count={group.items.length}
          allSelected={group.items.every((item) => selected.has(item.key))} disabled={busy}
          onToggleAll={(checked) => toggle(group.items.map((item) => item.key), checked)}>
          {group.items.map((item) => (
            <li key={item.key} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
              <input type="checkbox" className="mt-2" checked={selected.has(item.key)} disabled={busy} aria-label={`${item.termName}의 별칭 ${item.text} 선택`} onChange={(event) => toggle([item.key], event.target.checked)} />
              <div className="flex min-w-0 flex-1 basis-64 gap-2">
                <input value={textOf(item)} maxLength={TERM_NAME_MAX} disabled={busy} aria-label={`${item.termName}에 추가할 표기`} className="field min-w-0 flex-1 p-1.5 text-sm" onChange={(event) => { const text = event.target.value; setEdits((current) => ({ ...current, [item.key]: { ...current[item.key], text } })); }} />
                <select value={kindOf(item)} disabled={busy} aria-label={`${item.text}의 표기 종류`} className="field w-auto shrink-0 p-1.5 text-xs" onChange={(event) => { const kind = event.target.value as AliasProposalKind; setEdits((current) => ({ ...current, [item.key]: { ...current[item.key], kind } })); }}>
                  <option value="alias">별칭</option>
                  <option value="abbreviation">약어</option>
                </select>
              </div>
              <div className="min-w-0 flex-[1.6] basis-72">
                <p className="break-words text-sm text-ink"><Link href={`/g/${item.slug}`} target="_blank" rel="noreferrer" className="font-medium hover:text-brand">{item.termName}</Link> <span className="ml-1 text-[11px] tabular-nums text-ink-3">확신 {Math.round(item.confidence * 100)}%</span></p>
                {item.definition && <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-ink-3">{item.definition}</p>}
                {item.conflicts.map((slug) => (
                  <p key={slug} className="mt-0.5 text-xs text-warn">‘{item.text}’{josa(item.text, "은", "는")} <Link href={`/g/${slug}`} target="_blank" rel="noreferrer" className="underline">다른 용어</Link>에도 있습니다. 같은 개념이면 중복 정리가 먼저입니다.</p>
                ))}
                {errors[item.termId] && <p role="alert" className="mt-0.5 text-xs text-danger">{errors[item.termId]}</p>}
              </div>
              <button type="button" className="btn-quiet btn-sm shrink-0" disabled={busy} aria-label={`${item.termName}의 별칭 ${item.text} 제외`} onClick={() => void reject([item])}>제외</button>
            </li>
          ))}
        </ReviewGroup>
      ))}
    </section>
  );
}
