"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { performRevert } from "@/lib/terms/revert-request";

// R95(보안 불변식): 되돌리기는 쓰기다. `<Link href="/api/...">`나 form action으로
// 만들면 GET 한 번으로 남의 용어를 되돌릴 수 있게 되어 출처 검증과 SameSite=Lax
// 쿠키를 사용하는 이 사이트의 CSRF 방어가 뚫린다 — fetch POST를 쓴다.
export function RevertButton({
  slug,
  revisionNumber,
  expectedRevision,
}: {
  slug: string;
  revisionNumber: number;
  expectedRevision: number;
}) {
  const router = useRouter();
  const [reverting, setReverting] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = reverting || refreshing;
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setReverting(true);
    setError(null);
    const outcome = await performRevert(fetch, slug, revisionNumber, expectedRevision);
    if (!outcome.ok) {
      setError(outcome.message ?? "되돌리지 못했습니다.");
      setReverting(false);
      return;
    }
    // 새 리비전이 하나 더 생겼으므로 목록을 다시 읽는다. refresh는 새 props를 줄 뿐 이 컴포넌트를
    // 새로 만들지 않으므로, 끝나는 때를 transition으로 알아내 버튼을 풀어 준다.
    startRefresh(() => router.refresh());
    setReverting(false);
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={onClick} disabled={busy} className="btn-ghost btn-sm">
        {busy ? "되돌리는 중" : "이 버전으로 되돌리기"}
      </button>
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </span>
  );
}
