import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, test } from "vitest";
import { vi } from "vitest";
import { AccountMenu } from "../src/components/account-menu.js";
import { AppShell, getAppNavigation } from "../src/components/app-shell.js";
import { DEFAULT_WORKSPACE_MENU_SETTINGS } from "../src/lib/workspace/menu-settings-values.js";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

test("목적별 메뉴는 숨김·권한·그룹 내 사용자 순서를 유지한다", async () => {
  const groups = await getAppNavigation(
    { id: "editor-1", email: "editor@example.com", name: "편집자", role: "editor" },
    { ...DEFAULT_WORKSPACE_MENU_SETTINGS, graph: false, order: ["chat", "sheet", "wiki"] },
  );
  expect(groups.map((group) => group.label)).toEqual(["찾고 이해하기", "함께 다듬기", "운영·연동"]);
  expect(groups[0]?.items.map((item) => item.key)).toEqual(["chat", "sheet", "wiki"]);
  expect(groups.flatMap((group) => group.items).map((item) => item.key)).toContain("statistics");
  const publicGroups = await getAppNavigation(null, DEFAULT_WORKSPACE_MENU_SETTINGS);
  expect(publicGroups.flatMap((group) => group.items).map((item) => item.key)).toContain("statistics");
});

test("사이드바 탐색과 상단 검색·생성·계정 영역을 분리한다", async () => {
  const html = renderToStaticMarkup(await AppShell({
    user: { id: "editor-1", email: "editor@example.com", name: "편집자", role: "editor" },
    title: "시트",
    children: "본문",
  }));

  expect(html).toContain('id="primary-navigation"');
  expect(html).not.toContain('title="검색 · 홈"');
  expect(html).toContain('role="search"');
  expect(html).toContain('<h1 class="sr-only min-w-0 truncate text-sm font-semibold tracking-tight text-ink lg:not-sr-only">시트</h1>');
  expect(html).toContain('placeholder="전체 용어집에서 검색…"');
  expect(html).toContain('aria-keyshortcuts="/"');
  expect(html).toContain('aria-label="새 용어 추가"');
  expect(html).toContain('href="/help"');
  expect(html).toContain('aria-label="편집자 계정 메뉴"');
  expect(html).toContain('aria-label="Glossary 앱 버전 v0.3.13"');
  expect(html).toContain('mt-auto hidden shrink-0');
  expect(html).toContain('aria-label="함께 정리 · 용어별로 채우기"');
  expect(html).toContain('aria-label="분류 체계 · 도메인 · 업무"');
  expect(html).toContain('sidebar-expanded-only hidden whitespace-nowrap lg:inline');
  expect(html).not.toContain('sidebar-expanded-only ml-auto hidden text-[10px]');
  expect(html).toContain('title="사이드바 접기"');
  expect(html).toContain('relative z-[70]');
  expect(html).toContain('lg:sticky lg:top-0');
  expect(html).not.toContain('sticky top-14');
  expect(html).toContain('lg:grid-cols-[minmax(4rem,1fr)_minmax(0,42rem)_auto]');
  expect(html).toContain('min-w-0 truncate text-sm');
  expect(html).not.toContain('minmax(16rem,42rem)_minmax(0,1fr)');
  expect(html.indexOf('role="search"')).toBeLessThan(html.indexOf('aria-label="편집자 계정 메뉴"'));
});

test("설정과 관리자, 도움말 링크는 개인 계정 하위 메뉴에 있다", () => {
  const html = renderToStaticMarkup(createElement(AccountMenu, {
    user: { id: "admin-1", email: "admin@example.com", name: "관리자", role: "admin" },
    current: "admin",
  }));

  expect(html).toContain('aria-haspopup="menu"');
  expect(html).toContain('href="/settings"');
  expect(html).toContain('href="/admin"');
  expect(html).toContain('href="/help"');
  expect(html).toContain('>도움말</span>');
  expect(html).toContain('id="account-submenu"');
  expect(html).not.toContain('앱 버전 v0.3.13');
});

test("roomy 본문은 문서 여백을 유지하면서 편집 화면 폭을 넓힌다", async () => {
  const html = renderToStaticMarkup(await AppShell({
    user: null,
    title: "새 용어",
    roomy: true,
    children: "편집 폼",
  }));

  expect(html).toContain("max-w-7xl");
  expect(html).toContain("px-5 py-8 lg:px-8");
  expect(html).not.toContain("max-w-4xl");
  expect(html).not.toContain('aria-label="새 용어 추가"');
});

test("dense 본문은 작업 화면의 바깥 여백을 줄이고 더 넓게 쓴다", async () => {
  const html = renderToStaticMarkup(await AppShell({
    user: null,
    title: "용어 편집",
    dense: true,
    children: "편집 폼",
  }));

  expect(html).toContain("max-w-[90rem]");
  expect(html).toContain("px-4 py-3 lg:px-6");
});
