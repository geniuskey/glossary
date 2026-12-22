"use client";

import { useEffect } from "react";

// 루트 레이아웃까지 실패했을 때의 화면이다. 레이아웃이 없으므로 globals.css의 클래스와 색을 쓸 수 없다.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <html lang="ko" style={{ colorScheme: "light dark" }}>
      <body style={{ alignItems: "center", display: "flex", flexDirection: "column", fontFamily: "system-ui, sans-serif", justifyContent: "center", margin: 0, minHeight: "100vh", textAlign: "center" }}>
        <title>오류 · Glossary</title>
        <h1 style={{ fontSize: "1.125rem", margin: 0 }}>화면을 불러오지 못했습니다</h1>
        <p style={{ fontSize: "0.875rem" }}>잠시 후 다시 시도해 주세요. 계속되면 관리자에게 알려 주세요.</p>
        <button type="button" onClick={() => retry()} style={{ font: "inherit", padding: "0.5rem 1rem" }}>다시 시도</button>
      </body>
    </html>
  );
}
