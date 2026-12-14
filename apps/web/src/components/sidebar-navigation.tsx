"use client";

import Link from "next/link";
import { Fragment, useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "@/lib/ui/format";

interface SidebarGroup {
  label: string | null;
  items: { key: string; href: string; label: string; hint: string; icon: ReactNode }[];
}

/** 주 메뉴와 관리자 메뉴에 같은 행, 그룹 간격, 선택 표시를 쓴다. */
export function SidebarNavigation({
  groups, current, className, ...nav
}: {
  id?: string;
  "aria-label": string;
  groups: SidebarGroup[];
  current?: string;
  className?: string;
}) {
  const menu = useRef<HTMLElement>(null);

  // 가로 메뉴나 낮은 창에서 현재 항목이 가려져도 본문의 스크롤 위치는 유지한다.
  useLayoutEffect(() => {
    const container = menu.current;
    const active = container?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!container || !active) return;
    const reveal = () => {
      const bounds = container.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (container.scrollWidth > container.clientWidth && (item.left < bounds.left || item.right > bounds.right - 40)) {
        container.scrollLeft += item.left - bounds.left + (item.width - bounds.width) / 2;
      }
      if (item.top < bounds.top || item.bottom > bounds.bottom) {
        container.scrollTop += item.top - bounds.top + (item.height - bounds.height) / 2;
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [current]);

  return (
    <nav
      ref={menu}
      {...nav}
      className={cx(
        "nav-scroll-fade flex min-w-0 items-center gap-1 overflow-x-auto pr-8",
        "lg:flex-col lg:items-stretch lg:gap-px lg:overflow-y-auto lg:px-3",
        className,
      )}
    >
      {groups.map((group) => (
        <Fragment key={group.label ?? group.items[0]?.key}>
          {group.label && (
            <h2 className="sidebar-expanded-only hidden shrink-0 px-2.5 pb-1.5 pt-5 text-[11px] font-semibold tracking-wide text-ink-3 first:pt-1 lg:block">
              {group.label}
            </h2>
          )}
          {group.items.map((item) => {
            const active = item.key === current;
            const title = `${item.label} · ${item.hint}`;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-label={title}
                title={title}
                className={cx(
                  "sidebar-nav-link group flex h-11 min-w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-sm transition-colors",
                  "lg:h-auto lg:w-auto lg:flex-row lg:justify-start lg:gap-2.5 lg:px-2.5 lg:py-[7px] lg:text-[13.5px]",
                  active ? "bg-brand-soft font-semibold text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink",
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
        </Fragment>
      ))}
    </nav>
  );
}
