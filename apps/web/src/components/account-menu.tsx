"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CurrentUser } from "@/lib/auth/current-user";
import { cx } from "@/lib/ui/format";
import { LogoutButton } from "./logout-button";
import { DensityToggle } from "./density-toggle";
import { ThemeToggle } from "./theme-toggle";

const ROLE_LABEL: Record<CurrentUser["role"], string> = { admin: "관리자", editor: "편집자", viewer: "뷰어" };

export function AccountMenu({
  user,
  current,
  placement = "sidebar",
  profileHref,
}: {
  user: CurrentUser;
  current?: string;
  placement?: "sidebar" | "topbar";
  /** 리더보드 메뉴를 끈 설치에서는 프로필도 열리지 않으므로 셸이 넘길 때만 그린다. */
  profileHref?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const label = user.name || user.email;

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();

    function closeOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
    }}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        aria-haspopup="menu"
        aria-controls="account-submenu"
        aria-expanded={open}
        aria-label={`${label} 계정 메뉴`}
        title={`${label}${user.organization ? ` · ${user.organization}` : ""} · ${ROLE_LABEL[user.role]}`}
        className={cx(
          "flex items-center gap-2 rounded-lg px-1 py-1 text-left transition hover:bg-panel-2",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
          placement === "sidebar" ? "sidebar-account-trigger w-full lg:bg-panel-2 lg:px-2 lg:py-2" : "shrink-0 sm:px-2",
          current === "settings" || current === "admin" ? "text-brand" : "text-ink",
        )}
      >
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-[11px] font-semibold text-brand-on" aria-hidden>
          {label.slice(0, 1).toUpperCase()}
        </span>
        <span className={cx(
          "hidden min-w-0 max-w-40 flex-1 flex-col leading-tight lg:flex",
          placement === "sidebar" && "sidebar-expanded-only",
        )}>
          <span className="truncate text-xs font-medium">{label}</span>
          <span className="truncate text-[10px] text-ink-3">
            {[user.organization, ROLE_LABEL[user.role]].filter(Boolean).join(" · ")}
          </span>
        </span>
        <ChevronIcon open={open} placement={placement} />
      </button>

      <div
        ref={menuRef}
        id="account-submenu"
        role="menu"
        hidden={!open}
        onKeyDown={(event) => {
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          // 밀도 선택(menuitemradio)도 화살표로 닿아야 한다.
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'));
          const index = items.indexOf(document.activeElement as HTMLElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          items[next]?.focus();
        }}
        className={cx(
          "account-popover absolute z-50 w-56 rounded-xl border border-line bg-panel p-1.5 shadow-xl shadow-ink/10",
          placement === "sidebar"
            ? "right-0 top-full mt-2 lg:bottom-full lg:left-0 lg:right-auto lg:top-auto lg:mb-2 lg:mt-0 lg:w-full lg:min-w-52"
            : "right-0 top-full mt-2",
        )}
      >
        {profileHref && (
          <AccountLink href={profileHref} label="내 레벨" hint="경험치 · 활동" active={false} onSelect={() => setOpen(false)}>
            <TrophyIcon />
          </AccountLink>
        )}
        <AccountLink href="/settings" label="설정" hint="계정 · 화면" active={current === "settings"} onSelect={() => setOpen(false)}>
          <SettingsIcon />
        </AccountLink>
        {placement === "topbar" && (
          <AccountLink href="/settings/api-keys" label="API 키" hint="발급 · 관리" active={false} onSelect={() => setOpen(false)}>
            <KeyIcon />
          </AccountLink>
        )}
        {user.role === "admin" && (
          <AccountLink href="/admin" label="관리자" hint="사용자 관리" active={current === "admin"} onSelect={() => setOpen(false)}>
            <AdminIcon />
          </AccountLink>
        )}
        <AccountLink href="/help" label="도움말" hint="사용 안내" active={false} onSelect={() => setOpen(false)}>
          <HelpIcon />
        </AccountLink>
        <div className="my-1 border-t border-line" />
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <span className="text-xs text-ink-3">화면 테마</span>
          <ThemeToggle alwaysShowLabel menuItem />
        </div>
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <span className="text-xs text-ink-3">정보 밀도</span>
          <DensityToggle menuItem />
        </div>
        <LogoutButton alwaysShowLabel menuItem />
      </div>
    </div>
  );
}

function AccountLink({
  href,
  label,
  hint,
  active,
  onSelect,
  children,
}: {
  href: string;
  label: string;
  hint: string;
  active: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      role="menuitem"
      onClick={onSelect}
      className={cx(
        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
        active ? "bg-brand-soft font-medium text-brand" : "text-ink-2 hover:bg-panel-2 hover:text-ink",
      )}
    >
      <span className="shrink-0 text-ink-3">{children}</span>
      <span>{label}</span>
      <span className="ml-auto text-[10px] text-ink-3">{hint}</span>
    </Link>
  );
}

function ChevronIcon({ open, placement }: { open: boolean; placement: "sidebar" | "topbar" }) {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden className={cx("hidden shrink-0 text-ink-3 lg:block", placement === "sidebar" && "sidebar-expanded-only")}>
      <path d={open ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="8" r="2.25" />
      <path d="M6.9 1.8h2.2l.45 1.55c.4.16.78.38 1.12.65l1.57-.4 1.1 1.9-1.12 1.17c.03.22.05.44.05.66s-.02.44-.05.66l1.12 1.17-1.1 1.9-1.57-.4c-.34.27-.72.49-1.12.65L9.1 12.85H6.9l-.45-1.54a5 5 0 0 1-1.12-.65l-1.57.4-1.1-1.9 1.12-1.17a4.7 4.7 0 0 1 0-1.32L2.66 5.5l1.1-1.9 1.57.4c.34-.27.72-.49 1.12-.65z" strokeLinejoin="round" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M4.75 2.5h6.5v3.25a3.25 3.25 0 0 1-6.5 0V2.5Z" strokeLinejoin="round" />
      <path d="M4.75 3.75H2.5v.75a2.25 2.25 0 0 0 2.4 2.25M11.25 3.75h2.25v.75a2.25 2.25 0 0 1-2.4 2.25M8 9v2.5m-2.5 2h5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AdminIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="5" r="2.5" />
      <path d="M3.5 13.5c.25-3 1.75-4.5 4.5-4.5s4.25 1.5 4.5 4.5" strokeLinecap="round" />
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="5.25" cy="10.75" r="2.75" />
      <path d="m7.2 8.8 6.3-6.3m-2 2 1.7 1.7m-3.7.3 1.7 1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HelpIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="8" r="6" />
      <path d="M6.5 6.1a1.6 1.6 0 0 1 3.1.55c0 1.35-1.6 1.45-1.6 2.55" strokeLinecap="round" />
      <circle cx="8" cy="11.65" r=".7" fill="currentColor" stroke="none" />
    </svg>
  );
}
