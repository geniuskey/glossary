import type { ReactNode } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { headers } from "next/headers";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "katex/dist/katex.min.css";
import { InlineScript } from "@/components/inline-script";
import { getWorkspaceMenuSettings } from "@/lib/workspace/menu-settings";
import { DEFAULT_WORKSPACE_MENU_SETTINGS } from "@/lib/workspace/menu-settings-values";
import "./globals.css";

function resolveMetadataBase(requestHeaders: Headers) {
  const candidates = [
    process.env.GLOSSARY_BASE_URL?.trim(),
    process.env.GLOSSARY_ALLOWED_ORIGINS?.split(",")[0]?.trim(),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === "http:" || url.protocol === "https:") return new URL(url.origin);
    } catch {
      // Try the next configured public URL.
    }
  }

  const host = (requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"))?.split(",")[0]?.trim();
  const protocol = (requestHeaders.get("x-forwarded-proto") ?? "http").split(",")[0]?.trim();
  if (host && (protocol === "http" || protocol === "https")) {
    try {
      return new URL(`${protocol}://${host}`);
    } catch {
      // Use the local development default for malformed request headers.
    }
  }
  return new URL("http://localhost:3000");
}

const description = "우리가 쓰는 말을 우리의 기준으로. 누구나 찾고, 제안하고, 함께 다듬는 팀 용어집.";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: resolveMetadataBase(await headers()),
    title: { default: "Glossary 용어집", template: "%s · Glossary" },
    description,
    openGraph: {
      title: "Glossary 용어집",
      description,
      type: "website",
      locale: "ko_KR",
      siteName: "Glossary 용어집",
    },
    twitter: {
      card: "summary_large_image",
      title: "Glossary 용어집",
      description,
    },
  };
}

// 첫 페인트 전에 저장된 테마를 <html>에 건다. 여기서 하지 않고 컴포넌트의
// effect로 미루면 밝은 화면이 한 프레임 번쩍인다(브라우저는 HTML을 파싱하는
// 도중 이 스크립트를 동기 실행한다). 값이 없으면 아무것도 하지 않고 시스템
// 설정(prefers-color-scheme)을 그대로 따른다.
// 정보 밀도(density-toggle.tsx)도 같은 이유로 여기서 건다 — 늦게 걸면 화면 전체가 한 번 줄어든다.
const THEME_SCRIPT = `(function(){try{var d=document.documentElement,t=localStorage.getItem("glossary.theme");if(t==="dark"||t==="light")d.setAttribute("data-theme",t);if(localStorage.getItem("glossary.density")==="compact")d.setAttribute("data-density","compact")}catch(e){}})()`;

// 대표 색은 body로 포털되는 팝오버까지 닿아야 해서 셸이 아니라 <html>에 건다.
// connection()이 없으면 빌드가 정적 화면(소개·도움말)을 사전 렌더링하면서 DB에
// 붙는다. DB를 못 읽는 순간에도 화면은 떠야 하므로 기본 색으로 물러난다.
async function loadBrandPreset() {
  await connection();
  try {
    return (await getWorkspaceMenuSettings()).brandPreset;
  } catch {
    return DEFAULT_WORKSPACE_MENU_SETTINGS.brandPreset;
  }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const brand = await loadBrandPreset();
  return (
    <html lang="ko" data-brand={brand === DEFAULT_WORKSPACE_MENU_SETTINGS.brandPreset ? undefined : brand} suppressHydrationWarning>
      <head>
        <InlineScript html={THEME_SCRIPT} />
      </head>
      <body className="font-sans">{children}</body>
    </html>
  );
}
