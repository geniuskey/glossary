"use client";

import Link from "next/link";
import { useEffect } from "react";

// 이 파일이 없으면 화면 하나의 오류가 영어로 된 Next 기본 오류 화면으로 바뀌고, 다시 시도할 방법도 없다.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  // 운영에서는 서버 오류의 내용이 가려지고 digest만 온다. 서버 로그와 맞춰 볼 수 있게 그대로 보여 준다.
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <h1 className="text-lg font-semibold tracking-tight">화면을 불러오지 못했습니다</h1>
      <p className="mt-1 max-w-sm text-sm text-ink-2">잠시 후 다시 시도해 주세요. 계속되면 관리자에게 알려 주세요.</p>
      {digest && <p className="mt-2 font-mono text-xs text-ink-3">오류 번호 {digest}</p>}
      <div className="mt-5 flex items-center gap-2">
        <button type="button" onClick={() => retry()} className="btn-primary">다시 시도</button>
        <Link href="/" className="btn-ghost">검색으로</Link>
      </div>
    </main>
  );
}
