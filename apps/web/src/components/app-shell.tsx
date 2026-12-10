import Link from "next/link";
import { redirect } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import type { CurrentUser } from "@/lib/auth/current-user";
import { cx } from "@/lib/ui/format";
import { getWorkspaceMenuSettings } from "@/lib/workspace/menu-settings";
import { isWorkspaceMenuKey, type ResolvedWorkspaceMenuSettings } from "@/lib/workspace/menu-settings-values";
import { AccountMenu } from "./account-menu";
import { NotificationMenu } from "./notification-menu";
import { CollapsibleSidebar } from "./collapsible-sidebar";
import { SearchBox } from "./search-box";

export type NavKey = "contribute" | "leaderboard" | "check" | "field-completion" | "sheet" | "classifications" | "graph" | "chat" | "meetings" | "wiki" | "api" | "import" | "statistics" | "settings" | "admin";

export const APP_NAV_ITEMS: Array<{ key: NavKey; href: string; label: string; hint: string; icon: ReactNode; adminOnly?: true; editorOnly?: true; alwaysOn?: true }> = [
  { key: "contribute", href: "/contribute", label: "함께 정리", hint: "용어별로 채우기", icon: <IconContribute />, editorOnly: true },
  { key: "leaderboard", href: "/leaderboard", label: "리더보드", hint: "경험치 · 티어", icon: <IconTrophy /> },
  { key: "check", href: "/check", label: "문서 점검", hint: "미등록 후보", icon: <IconCheck />, editorOnly: true },
  { key: "field-completion", href: "/contribute/fields", label: "항목별 보완", hint: "빈 항목만 모아 채우기", icon: <IconFields />, editorOnly: true },
  { key: "sheet", href: "/sheet", label: "시트", hint: "표 편집", icon: <IconGrid />, alwaysOn: true },
  { key: "classifications", href: "/classifications", label: "분류 체계", hint: "도메인 · 업무", icon: <IconClassification />, editorOnly: true },
  { key: "graph", href: "/graph", label: "관계도", hint: "맥락 탐색", icon: <IconGraph /> },
  { key: "chat", href: "/chat", label: "용어 챗봇", hint: "AI 질문", icon: <IconChat /> },
  { key: "meetings", href: "/meetings", label: "회의 지식", hint: "Confluence 출처", icon: <IconMeeting /> },
  { key: "wiki", href: "/w", label: "위키", hint: "업무 맥락", icon: <IconWiki /> },
  { key: "api", href: "/api", label: "API", hint: "개발자 연동", icon: <IconApi /> },
  { key: "import", href: "/import", label: "가져오기", hint: "엑셀", icon: <IconImport />, editorOnly: true },
  { key: "statistics", href: "/statistics", label: "통계", hint: "운영 현황", icon: <IconStatistics /> },
];

export const APP_NAV_GROUPS = [
  { label: "찾고 이해하기", keys: ["sheet", "graph", "wiki", "chat"] },
  { label: "함께 다듬기", keys: ["contribute", "leaderboard", "check", "field-completion", "classifications", "meetings"] },
  { label: "운영·연동", keys: ["import", "api", "statistics"] },
] as const;

export async function getAppNavigation(user: CurrentUser | null, configuredSettings?: ResolvedWorkspaceMenuSettings) {
  const menuSettings = configuredSettings ?? await getWorkspaceMenuSettings();
  const order = new Map<string, number>(menuSettings.order.map((key, index) => [key, index]));
  return APP_NAV_GROUPS.map((group) => ({
    label: group.label,
    items: APP_NAV_ITEMS.filter((item) =>
      (group.keys as readonly string[]).includes(item.key)
      && (item.alwaysOn || (isWorkspaceMenuKey(item.key) && menuSettings[item.key]))
      && (!item.adminOnly || user?.role === "admin")
      && (!item.editorOnly || user?.role === "admin" || user?.role === "editor"),
    ).sort((left, right) => (order.get(left.key) ?? 99) - (order.get(right.key) ?? 99)),
  })).filter((group) => group.items.length > 0);
}

/**
 * 화면 뼈대. 현재 위치는 usePathname 대신 각 화면이 넘기는 `current`로 받는다 —
 * 그 훅 하나 때문에 셸 전체가 Client Component가 되면 헤더·네비게이션이 통째로
 * 클라이언트 번들에 실린다(LogoutButton/ThemeToggle만 클라이언트인 이유와 같다).
 *
 * `wide`는 용어 표(그리드) 화면처럼 가로를 끝까지 써야 하는 경우다. 본문 폭을
 * 화면마다 제각각 정하면 사이드바와의 간격이 화면마다 달라 보인다.
 */
export async function AppShell({
  user,
  title,
  current,
  wide = false,
  roomy = false,
  dense = false,
  search = true,
  children,
}: {
  user: CurrentUser | null;
  title: string;
  current?: NavKey;
  wide?: boolean;
  /** 문서형 여백은 유지하되, 편집기처럼 가로 공간이 더 필요한 화면에 쓴다. */
  roomy?: boolean;
  /** 편집기처럼 한 화면에 많은 정보를 보여줘야 하는 작업 화면의 여백을 줄인다. */
  dense?: boolean;
  /** 홈처럼 본문이 검색창과 h1을 직접 가지는 화면은 상단 검색을 빼고 제목을
   *  h1이 아닌 문단으로 둔다 — 같은 검색창·h1이 한 화면에 두 번 생긴다. */
  search?: boolean;
  children: ReactNode;
}) {
  const TitleTag = search ? "h1" : "p";
  const menuSettings = await getWorkspaceMenuSettings();
  if (current && isWorkspaceMenuKey(current) && !menuSettings[current]) redirect("/");
  const navigation = await getAppNavigation(user, menuSettings);

  return (
    <div className="min-h-screen lg:flex">
      <a
        href="#main-content"
        className="sr-only fixed left-3 top-3 z-50 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-brand-on focus:not-sr-only"
      >
        본문으로 건너뛰기
      </a>
      {/* 좁은 화면: 상단 바. 넓은 화면: 왼쪽 고정 사이드바. 하나의 마크업으로
          둘 다 처리해서 네비게이션 항목이 두 곳에 중복되지 않게 한다. */}
      <CollapsibleSidebar
        brand={(
          <Link href="/" title="Glossary 홈" className="sidebar-brand flex items-center gap-2.5 lg:min-w-0 lg:flex-1 lg:px-2" aria-label="Glossary 홈">
            <BrandMark />
            <span className="sidebar-expanded-only hidden min-w-0 flex-col leading-none lg:flex">
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Glossary</span>
              <span className="mt-1 text-[11px] text-ink-3">
                용어집
              </span>
            </span>
          </Link>
        )}
        navigation={(
          <nav id="primary-navigation" aria-label="주 메뉴" className="nav-scroll-fade flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pr-8 lg:min-h-0 lg:flex-col lg:items-stretch lg:gap-px lg:overflow-y-auto lg:pl-3 lg:pr-3 lg:py-1">
            {navigation.map((group) => <Fragment key={group.label}>
              <p className="sidebar-expanded-only hidden px-2.5 pb-1.5 pt-5 text-[11px] font-semibold tracking-wide text-ink-3 first:pt-1 lg:block">{group.label}</p>
              {group.items.map((item) => {
              const active = item.key === current;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={`${item.label} · ${item.hint}`}
                  title={`${item.label} · ${item.hint}`}
                  className={cx(
                    "sidebar-nav-link group flex h-11 min-w-14 shrink-0 flex-col gap-0.5 items-center justify-center rounded-lg px-2 text-sm transition-colors",
                    "lg:h-auto lg:w-auto lg:flex-row lg:justify-start lg:gap-2.5 lg:px-2.5 lg:py-[7px] lg:text-[13.5px]",
                    active
                      ? "bg-brand-soft font-semibold text-ink"
                      : "text-ink-2 hover:bg-panel-2 hover:text-ink",
                  )}
                >
                  <span className={cx("shrink-0", active ? "text-brand" : "text-ink-3 group-hover:text-ink-2")}>
                    {item.icon}
                  </span>
                  <span className="sidebar-expanded-only hidden whitespace-nowrap lg:inline">{item.label}</span>
                  <span className="whitespace-nowrap text-[10px] font-medium lg:hidden">{item.label}</span>
                </Link>
              );
              })}
            </Fragment>)}
          </nav>
        )}
      />

      <div className={cx(
        "min-w-0 flex-1",
        wide && "flex h-[calc(100dvh-3.5rem)] min-h-0 flex-col lg:h-dvh",
      )}>
        {/* 시트의 필터 바와 고정 표 머리글보다 높은 쌓임 맥락을 만든다. 자식인
            계정 팝오버의 z-index가 아무리 높아도 이 부모가 낮으면 표 아래로
            들어가므로, 앱 전역 상단 바 자체가 작업 영역보다 위에 있어야 한다.
            좁은 화면에서는 고정하지 않는다 — 메뉴 바(56px) 아래에 이 바까지 붙으면
            세로 844px 화면의 13%가 늘 가려졌다. 검색은 위로 스크롤하면 다시 닿는다. */}
        <header className="relative z-[70] shrink-0 border-b border-line bg-paper/85 px-4 py-2 backdrop-blur-md lg:sticky lg:top-0 lg:px-6">
          {/* 우측 액션은 실제 콘텐츠 폭을 먼저 확보하고, 검색창은 남은 폭 안에서
              42rem까지 유동적으로 늘고 줄어든다. 타이틀 열에는 한글 약 4자 폭을
              남겨 좁은 데스크톱에서도 제목이 여러 줄로 뭉개지지 않게 한다. */}
          <div className="flex w-full items-center gap-2 lg:grid lg:grid-cols-[minmax(4rem,1fr)_minmax(0,42rem)_auto] lg:gap-4">
            {/* 좁은 화면에서 제목을 숨기는 것은 검색창에 자리를 주기 위해서다. 검색창이 없는
                화면(홈)까지 숨기면 이 줄이 오른쪽 버튼 세 개만 남은 빈 줄이 된다. */}
            <TitleTag className={search
              ? "sr-only min-w-0 truncate text-sm font-semibold tracking-tight text-ink lg:not-sr-only"
              : "min-w-0 truncate text-sm font-semibold tracking-tight text-ink"}>
              {title}
            </TitleTag>
            {search && (
              <div className="min-w-0 flex-1 lg:col-start-2">
                <SearchBox defaultValue="" compact />
              </div>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-2 lg:col-start-3 lg:ml-0 lg:justify-self-end">
              {user && user.role !== "viewer" && <Link href="/new" className="btn-primary h-9 shrink-0 px-3" aria-label="새 용어 추가">
                <IconPlus />
                <span className="hidden sm:inline">용어 추가</span>
              </Link>}
              {user && <NotificationMenu />}
              {user && <AccountMenu user={user} current={current} placement="topbar" profileHref={menuSettings.leaderboard ? `/u/${user.id}` : undefined} />}
            </div>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className={cx(
            "min-w-0 flex-1",
            wide
              ? "flex min-h-0 flex-col"
              : dense
                ? "mx-auto w-full max-w-[90rem] px-4 py-3 lg:px-6"
                : cx("mx-auto w-full px-5 py-8 lg:px-8", roomy ? "max-w-7xl" : "max-w-4xl"),
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

/** Glossary의 G와 새로 보탠 지식을 뜻하는 점을 결합한 마크.
 * 홈·인증 화면·앱 셸이 한 컴포넌트를 공유해 브랜드가 언제나 같게 보인다. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="8" className="fill-brand" />
      <path d="M21.5 10.8a7.2 7.2 0 1 0 .25 9.8" fill="none" className="stroke-brand-on" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M16.7 17.2h6v5.3" fill="none" className="stroke-brand-on" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="27" cy="5" r="3.85" className="fill-panel" />
      <circle cx="27" cy="5" r="2.6" className="fill-accent" />
    </svg>
  );
}

function IconGrid() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
      <path d="M1.75 6.25h12.5M6 6.25v7" />
    </svg>
  );
}

function IconImport() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M8 1.75v7.5m0 0L5.25 6.5M8 9.25 10.75 6.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.25 10.5v2a1.5 1.5 0 0 0 1.5 1.5h8.5a1.5 1.5 0 0 0 1.5-1.5v-2" strokeLinecap="round" />
    </svg>
  );
}

function IconGraph() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="3" cy="8" r="1.6" />
      <circle cx="11.5" cy="3.5" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <path d="m4.4 7.2 5.7-3M4.5 8.7l6 2.5M11.7 5.1l.2 5.3" />
    </svg>
  );
}

function IconChat() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M2 3.75A1.75 1.75 0 0 1 3.75 2h8.5A1.75 1.75 0 0 1 14 3.75v5.5A1.75 1.75 0 0 1 12.25 11H7l-3.5 2.75V11.1A1.75 1.75 0 0 1 2 9.25v-5.5Z" strokeLinejoin="round" />
      <path d="M5 6.5h6M5 8.5h3.5" strokeLinecap="round" />
    </svg>
  );
}

function IconMeeting() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="2" y="2.25" width="12" height="11.5" rx="1.6" />
      <path d="M5 1.75v2.5M11 1.75v2.5M2.25 6h11.5M5 8.5h2M9 8.5h2M5 11h4" strokeLinecap="round" />
    </svg>
  );
}

function IconWiki() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M2.25 3.25A1.25 1.25 0 0 1 3.5 2h8.75a1.5 1.5 0 0 1 1.5 1.5v9.25a1.25 1.25 0 0 0-1.25-1.25H3.5a1.25 1.25 0 0 0-1.25 1.25V3.25Z" strokeLinejoin="round" />
      <path d="M4.5 4.5h6M4.5 7h4.25M4.5 9.5h2.75" strokeLinecap="round" />
    </svg>
  );
}

function IconApi() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="m5 3-3 5 3 5M11 3l3 5-3 5M9.5 2.25l-3 11.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconClassification() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="1.75" y="2" width="4" height="4" rx="1" />
      <rect x="10.25" y="2" width="4" height="4" rx="1" />
      <rect x="6" y="10" width="4" height="4" rx="1" />
      <path d="M3.75 6v1.25H8m4.25-1.25v1.25H8M8 7.25V10" strokeLinecap="round" />
    </svg>
  );
}

function IconTrophy() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M4.75 2.5h6.5v3.25a3.25 3.25 0 0 1-6.5 0V2.5Z" strokeLinejoin="round" />
      <path d="M4.75 3.75H2.5v.75a2.25 2.25 0 0 0 2.4 2.25M11.25 3.75h2.25v.75a2.25 2.25 0 0 1-2.4 2.25M8 9v2.5m-2.5 2h5M6.5 13.5l.25-2h2.5l.25 2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconStatistics() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M2.25 13.5h11.5" strokeLinecap="round" />
      <path d="M3.5 11V7.75h2V11h-2Zm3.5 0V3.5h2V11H7Zm3.5 0V5.75h2V11h-2Z" strokeLinejoin="round" />
    </svg>
  );
}

function IconContribute() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M2.25 4.25h7.5M2.25 8h5.5M2.25 11.75h4" strokeLinecap="round" />
      <path d="m10.2 10.7 3.45-3.45 1.1 1.1-3.45 3.45-1.65.55z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="3" y="2.5" width="10" height="11" rx="1.2" />
      <path d="m5.25 7.9 1.55 1.55 3.95-4.1M5.25 11.5h5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconFields() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="2" y="2.25" width="12" height="3" rx="1" />
      <rect x="2" y="6.5" width="12" height="3" rx="1" />
      <rect x="2" y="10.75" width="7" height="3" rx="1" />
      <path d="M11.25 12.25h2.5M12.5 11v2.5" strokeLinecap="round" />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <path d="M8 3v10M3 8h10" strokeLinecap="round" />
    </svg>
  );
}
