import type { CSSProperties } from "react";
import { cx } from "@/lib/ui/format";
import type { LevelProgress, TierKey, TierStanding } from "@/lib/gamification/rules";

// 티어 클래스는 globals.css의 @layer components에 있다. Tailwind는 소스에 글자 그대로 나온
// 클래스만 남기므로 "tier-" 뒤에 키를 이어 붙여 조립하면 운영 빌드에서 색이 통째로 빠진다.
export const TIER_CLASS: Record<TierKey, string> = {
  unranked: "tier-unranked",
  iron: "tier-iron",
  bronze: "tier-bronze",
  silver: "tier-silver",
  gold: "tier-gold",
  platinum: "tier-platinum",
  emerald: "tier-emerald",
  diamond: "tier-diamond",
  master: "tier-master",
  grandmaster: "tier-grandmaster",
  challenger: "tier-challenger",
};

const LIGHT: CSSProperties = { fill: "rgb(var(--tier-light))" };
const DEEP: CSSProperties = { fill: "rgb(var(--tier-deep))" };
const STAR = "M24 20.5 25.9 25.4 31.1 25.7 27 29 28.4 34.1 24 31.2 19.6 34.1 21 29 16.9 25.7 22.1 25.4Z";
const CHEVRONS: Partial<Record<TierKey, number>> = { iron: 1, bronze: 2, silver: 3 };

/**
 * 방패 하나에 문양을 더해 가며 높은 티어를 표시한다 — 갈매기표(아이언~실버) → 별(골드·플래티넘)
 * → 보석(에메랄드·다이아) → 보석+왕관(마스터 이상). 색이 비슷한 티어(실버·플래티넘 등)도
 * 모양으로 구별된다.
 */
export function TierEmblem({ tier, size = 32, className }: { tier: TierKey; size?: number; className?: string }) {
  const chevrons = CHEVRONS[tier] ?? 0;
  const star = tier === "gold" || tier === "platinum";
  const crowned = tier === "master" || tier === "grandmaster" || tier === "challenger";
  const gem = tier === "emerald" || tier === "diamond" || crowned;
  return (
    <svg width={size} height={size * (52 / 48)} viewBox="0 0 48 52" aria-hidden className={cx("shrink-0", TIER_CLASS[tier], className)}>
      <path d="M24 8 40 13.5V27c0 10-7 17-16 21.5C15 44 8 37 8 27V13.5Z" style={{ ...DEEP, stroke: "rgb(var(--tier-light))", strokeWidth: 1.5 }} />
      <path d="M24 12.5 36 16.8V27c0 7.6-5.2 13-12 16.6C17.2 40 12 34.6 12 27V16.8Z" style={{ ...LIGHT, opacity: 0.28 }} />
      {tier === "unranked" && <circle cx="24" cy="28" r="5" fill="none" style={{ stroke: "rgb(var(--tier-light))", strokeWidth: 2, strokeDasharray: "3 2.5" }} />}
      {Array.from({ length: chevrons }, (_, index) => {
        const y = 24 + index * 5 - (chevrons - 1) * 2.5;
        return <path key={index} d={`M17 ${y} 24 ${y + 5} 31 ${y}`} fill="none" style={{ stroke: "rgb(var(--tier-light))", strokeWidth: 2.6, strokeLinecap: "round", strokeLinejoin: "round" }} />;
      })}
      {star && <path d={STAR} style={LIGHT} />}
      {gem && (
        <>
          <path d="M24 19 31 27 24 37 17 27Z" style={LIGHT} />
          <path d="M17 27h14M21 27l3-8 3 8-3 10" fill="none" style={{ stroke: "rgb(var(--tier-deep))", strokeWidth: 0.9, opacity: 0.55 }} />
        </>
      )}
      {crowned && <path d="M14 10.5 15.5 3 20 7.2 24 1.5 28 7.2 32.5 3 34 10.5Z" style={{ ...LIGHT, stroke: "rgb(var(--tier-deep))", strokeWidth: 1, strokeLinejoin: "round" }} />}
    </svg>
  );
}

export function TierLabel({ standing, size = 24, className }: { standing: TierStanding; size?: number; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5", className)}>
      <TierEmblem tier={standing.tier} size={size} />
      <span className={cx("whitespace-nowrap font-medium", standing.tier === "unranked" ? "text-ink-3" : "text-ink")}>{standing.label}</span>
    </span>
  );
}

export function LevelBadge({ level, className }: { level: number; className?: string }) {
  return (
    <span className={cx("inline-flex shrink-0 items-center rounded-md bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-brand", className)}>
      Lv.{level}
    </span>
  );
}

/** 막대 색은 장식이다. 수치는 늘 옆의 글자로 함께 적는다. */
export function ProgressBar({ ratio, tier, label, className }: { ratio: number; tier?: TierKey; label: string; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cx("block h-1.5 overflow-hidden rounded-full bg-panel-2", tier && TIER_CLASS[tier], className)}
    >
      <span
        className={cx("block h-full rounded-full", !tier && "bg-brand")}
        style={{ width: `${percent}%`, ...(tier ? { background: "rgb(var(--tier-deep))" } : {}) }}
      />
    </span>
  );
}

export function LevelProgressBar({ level, className }: { level: LevelProgress; className?: string }) {
  return <ProgressBar ratio={level.ratio} label={`레벨 ${level.level} 진행률`} className={className} />;
}

export function UserAvatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={cx(
        "grid shrink-0 place-items-center rounded-full bg-brand-soft font-semibold text-brand",
        size === "sm" && "h-7 w-7 text-[11px]",
        size === "md" && "h-9 w-9 text-sm",
        size === "lg" && "h-16 w-16 text-2xl",
      )}
    >
      {(name.trim() || "?").slice(0, 1).toUpperCase()}
    </span>
  );
}

/** 시상대 1~3위 표시. 금·은·동 테두리에 글자는 ink로 둬 테마와 무관하게 읽힌다. */
const MEDAL_TIER: Record<number, TierKey> = { 1: "gold", 2: "silver", 3: "bronze" };

export function RankMark({ rank, className }: { rank: number; className?: string }) {
  const medal = MEDAL_TIER[rank];
  if (!medal) {
    return <span className={cx("inline-block min-w-7 text-center text-sm font-semibold tabular-nums text-ink-2", className)}>{rank}</span>;
  }
  return (
    <span
      className={cx("inline-grid h-7 w-7 place-items-center rounded-full border-2 text-xs font-bold tabular-nums text-ink", TIER_CLASS[medal], className)}
      style={{ borderColor: "rgb(var(--tier-deep))", background: "rgb(var(--tier-light) / 0.3)" }}
    >
      {rank}
    </span>
  );
}
