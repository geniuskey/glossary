import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/ui/format";

export function userProfileHref(id: string): string {
  return `/u/${id}`;
}

/**
 * 화면에 나온 사람 이름은 그 사람의 활동 프로필(/u/[id])로 이어진다. 계정이 지워져 id가 없으면
 * (ON DELETE SET NULL) 이름만 글자로 둔다 — 눌러서 404가 나는 링크보다 낫다.
 */
export function UserLink({ id, children, className }: { id: string | null | undefined; children: ReactNode; className?: string }) {
  if (!id) return <span className={className}>{children}</span>;
  return (
    <Link href={userProfileHref(id)} className={cx("link", className)}>
      {children}
    </Link>
  );
}
