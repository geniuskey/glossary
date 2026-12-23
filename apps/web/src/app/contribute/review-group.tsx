import { useId } from "react";

/** 여러 용어를 골라 한 번에 승인하는 화면의 묶음. 제목 옆에서 묶음 전체를 고를 수 있다. */
export function ReviewGroup({ title, description, count, allSelected, disabled, onToggleAll, children }: {
  title: string;
  description: string;
  count: number;
  allSelected: boolean;
  disabled: boolean;
  onToggleAll: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id={headingId} className="text-sm font-semibold text-ink">{title} <span className="font-mono text-xs text-ink-3">{count}</span></h3>
          <p className="mt-0.5 text-xs text-ink-3">{description}</p>
        </div>
        <label className="flex items-center gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={allSelected} disabled={disabled} onChange={(event) => onToggleAll(event.target.checked)} />모두 선택
        </label>
      </div>
      <ul className="card divide-y divide-line">{children}</ul>
    </section>
  );
}
