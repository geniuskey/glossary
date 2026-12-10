"use client";

import { useLayoutEffect, useState } from "react";
import { cx } from "@/lib/ui/format";

export type Density = "normal" | "compact";

export const DENSITY_STORAGE_KEY = "glossary.density";

const OPTIONS: Array<{ value: Density; label: string }> = [
  { value: "normal", label: "보통" },
  { value: "compact", label: "촘촘" },
];

/**
 * 화면 전체의 정보 밀도. html의 data-density 하나로 표현하고, globals.css가 그 값으로
 * --density를 바꿔 여백·간격·컨트롤 높이를 함께 줄인다(tailwind.config.ts의 spacing 참고).
 * 첫 페인트 전 적용은 layout.tsx의 인라인 스크립트가 맡는다 — 여기서 하면 화면이 한 번 줄어든다.
 * 표의 행 높이는 시트의 "밀도" 메뉴가 따로 맡는다.
 */
export function DensityToggle({ menuItem = false }: { menuItem?: boolean }) {
  const [density, setDensity] = useState<Density>("normal");

  // ThemeToggle과 같은 이유로 저장값을 다시 걸어 둔다 — 개발 모드의 StrictMode 재마운트가
  // 인라인 스크립트가 붙인 <html> 속성을 지운다.
  useLayoutEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(DENSITY_STORAGE_KEY);
    } catch {
      // 저장소를 못 쓰면 보통으로 둔다.
    }
    if (saved === "compact") {
      setDensity("compact");
      document.documentElement.setAttribute("data-density", "compact");
    }
  }, []);

  function apply(next: Density) {
    setDensity(next);
    if (next === "compact") document.documentElement.setAttribute("data-density", "compact");
    else document.documentElement.removeAttribute("data-density");
    try {
      if (next === "compact") localStorage.setItem(DENSITY_STORAGE_KEY, next);
      else localStorage.removeItem(DENSITY_STORAGE_KEY);
    } catch {
      // 저장하지 못해도 지금 화면에는 적용된다.
    }
  }

  return (
    <div role="group" aria-label="정보 밀도" className="inline-flex shrink-0 rounded-lg border border-line bg-panel-2 p-0.5">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          role={menuItem ? "menuitemradio" : "radio"}
          aria-checked={density === option.value}
          onClick={() => apply(option.value)}
          className={cx(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
            density === option.value ? "bg-panel text-ink shadow-xs" : "text-ink-3 hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
