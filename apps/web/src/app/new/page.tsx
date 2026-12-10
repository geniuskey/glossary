import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { TermForm } from "@/components/term-form";
import { getCurrentUser } from "@/lib/auth/current-user";
import { newTermFormState } from "@/lib/terms/form-payload";
import { listAssignableUsers } from "@/lib/terms/owners";
import { listBusinessCategories } from "@/lib/terms/categories";
import { listDomains } from "@/lib/terms/domains";
import { termFacets } from "@/lib/terms/query";

export const metadata = { title: "새 용어" };

// R135: 이 화면은 이제 `/new`(최상위)다. 용어 슬러그는 `/g/` 아래에만 있으므로 더는
// 같은 네임스페이스에서 부딪히지 않지만, RESERVED_SLUGS의 "new"는 그대로 둔다 —
// 옛 주소 `/terms/new`가 next.config의 리다이렉트로 이 폼에 오기 때문에, 슬러그가
// "new"인 용어가 생기면 그 용어의 옛 링크가 폼으로 새어 들어간다.
export default async function NewTermPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "viewer") redirect("/sheet");
  const rawQuery = (await searchParams).q;
  const searchQuery = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;
  const [assignees, domainOptions, categoryOptions, facets] = await Promise.all([listAssignableUsers(), listDomains(), listBusinessCategories(), termFacets()]);

  return (
    <AppShell user={user} title="새 용어" current="sheet" roomy dense>
      {/* 편집 화면(edit/[slug]/page.tsx)과 같은 한 줄 헤더를 쓴다 — TermForm은 dense
          셸에서 한 줄 헤더를 뺀 높이(100dvh-6rem)를 채우도록 맞춰져 있다. */}
      <header className="mb-3 flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-2">
        <Link href="/sheet" className="shrink-0 text-xs text-ink-3 hover:text-ink">
          ← 시트
        </Link>
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="shrink-0 text-base font-semibold tracking-tight text-ink">새 용어</h1>
          {/* 표에서도 한 줄 추가가 되므로, 이 화면이 존재하는 이유(표기·정의까지
              한 번에 넣는 경우)를 한 줄로 알려준다. */}
          <p className="hidden min-w-0 truncate text-[11px] text-ink-3 sm:block">
            아는 정보까지만 등록해도 괜찮습니다. 초안으로 시작해 <Link href="/contribute" className="link">함께 정리</Link>에서 이어서 채운 뒤 공개합니다.
          </p>
        </div>
      </header>

      <TermForm initial={newTermFormState(searchQuery)} assignees={assignees} domainOptions={domainOptions} categoryOptions={categoryOptions} tagOptions={facets.topics.map((item) => item.value)} />
    </AppShell>
  );
}
