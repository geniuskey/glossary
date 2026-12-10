import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { WikiEditor } from "@/components/wiki-editor";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listDomains } from "@/lib/terms/domains";
import { getWikiPageBySlug, listWikiTagOptions, toWikiPageWire } from "@/lib/wiki/store";
import { decodeRouteParam } from "@/lib/ui/route-param";

export const metadata = { title: "위키 문서 편집" };

export default async function EditWikiPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const slug = decodeRouteParam((await params).slug);
  if (user.role === "viewer") redirect(`/w/${encodeURIComponent(slug)}`);
  const [page, domains, tags] = await Promise.all([getWikiPageBySlug(slug), listDomains(), listWikiTagOptions()]);
  if (!page) notFound();
  return <AppShell user={user} title={`${page.title} 편집`} current="wiki" roomy dense>
    {/* w/new와 같은 이유로 좁은 화면에서만 제목과 돌아갈 곳을 적는다. */}
    <header className="mb-3 flex min-w-0 items-center gap-3 border-b border-line pb-2 lg:hidden">
      <Link href={`/w/${page.slug}`} className="shrink-0 text-xs text-ink-3 hover:text-ink">← 문서</Link>
      <h1 className="min-w-0 truncate text-base font-semibold tracking-tight text-ink">{page.title}</h1>
      <span className="shrink-0 text-[11px] text-ink-3">편집</span>
    </header>
    <div>
    <WikiEditor initialPage={toWikiPageWire(page, true)} domains={domains.map((domain) => ({ key: domain.key, label: domain.label }))} tagOptions={tags.map((tag) => tag.value)} canPublish={user.role === "admin"} />
    </div>
  </AppShell>;
}
