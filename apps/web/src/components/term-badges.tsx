import Link from "next/link";
import { businessCategoryLabel, TERM_STATUS_LABEL, type BusinessCategoryLiteral, type TermStatusLiteral } from "@/lib/terms/enums";
import { cx } from "@/lib/ui/format";
import { userProfileHref } from "@/components/user-link";

// F6/P1(query.ts의 규약): lookup 테이블은 `Record<유니온, T>`로 선언하고 `??`
// 폴백을 두지 않는다 — 폴백이 있으면 DB enum에 값이 추가돼도 tsc가 조용히
// 통과시켜 화면만 어긋난다. 라벨은 enums.ts의 TERM_STATUS_LABEL 하나만 쓴다
// (여기 두 번째 사본이 있으면 그게 곧 드리프트의 출처가 된다).
// 시트에서는 대부분의 행이 draft라 채움색을 쓰면 경고색이 화면을 뒤덮는다.
// 상태는 읽히되 표의 내용보다 앞서지 않도록 선과 글자색만 쓴다.
export const STATUS_TONE: Record<TermStatusLiteral, string> = {
  draft: "text-warn ring-1 ring-inset ring-warn/30",
  active: "text-ink-3",
};

export function StatusBadge({ status, className }: { status: TermStatusLiteral; className?: string }) {
  return (
    <span className={cx("rounded px-2 py-0.5 text-xs font-medium", STATUS_TONE[status], className)}>
      {TERM_STATUS_LABEL[status]}
    </span>
  );
}

export function DomainBadges({ domain }: { domain: string[] }) {
  if (domain.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {domain.map((d) => (
        <span key={d} className="chip">
          {d}
        </span>
      ))}
    </span>
  );
}

export function CategoryBadge({ category, label }: { category: BusinessCategoryLiteral | null; label?: string | null }) {
  if (!category) return null;
  return <span className="chip border-brand/25 bg-brand-soft/60 text-brand">업무 분류 · {businessCategoryLabel(category, label)}</span>;
}

export function CategoryBadges({ categories, labels = [] }: { categories: BusinessCategoryLiteral[]; labels?: string[] }) {
  if (categories.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {categories.map((category, index) => (
        <CategoryBadge key={category} category={category} label={labels[index]} />
      ))}
    </span>
  );
}

export function TagBadges({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return <span className="flex flex-wrap gap-1">{tags.map((tag) => <span key={tag} className="chip">#{tag}</span>)}</span>;
}

export function OwnerBadge({ ownerName, ownerId, mine = false }: { ownerName: string | null; ownerId?: string | null; mine?: boolean }) {
  if (!ownerName) return <span className="chip text-ink-3">담당자 미지정</span>;
  const label = mine ? "내 담당" : `담당 · ${ownerName}`;
  if (ownerId) return <Link href={userProfileHref(ownerId)} className={cx("chip", mine && "chip-on")}>{label}</Link>;
  return <span className={cx("chip", mine && "chip-on")}>{label}</span>;
}
