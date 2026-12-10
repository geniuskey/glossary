import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { WikiEditor } from "@/components/wiki-editor";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listDomains } from "@/lib/terms/domains";
import { listWikiTagOptions } from "@/lib/wiki/store";

export const metadata = { title: "새 위키 문서" };

export default async function NewWikiPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "viewer") redirect("/w");
  const params = await searchParams;
  const fromMeeting = params.from === "meeting";
  const rawSourceUrl = Array.isArray(params.sourceUrl) ? params.sourceUrl[0] : params.sourceUrl;
  const initialSourceUrl = rawSourceUrl && /^https?:\/\//i.test(rawSourceUrl) ? rawSourceUrl.slice(0, 2_000) : null;
  const [domains, tags] = await Promise.all([listDomains(), listWikiTagOptions()]);
  return <AppShell user={user} title="새 위키 문서" current="wiki" roomy dense>
    {/* 좁은 화면의 윗줄은 제목 대신 검색칸을 보여 주므로, 무슨 화면인지와 돌아갈 곳을 여기 적는다.
        넓은 화면은 윗줄에 제목이 있고 편집기 높이가 화면에 맞춰져 있어 이 줄을 넣지 않는다. */}
    <header className="mb-3 flex items-center gap-3 border-b border-line pb-2 lg:hidden">
      <Link href="/w" className="shrink-0 text-xs text-ink-3 hover:text-ink">← 위키</Link>
      <h1 className="text-base font-semibold tracking-tight text-ink">새 위키 문서</h1>
    </header>
    <div className="space-y-3">
      {fromMeeting && <div className="note-ok"><p className="font-medium">회의록에서 지식 승격</p><p className="mt-1 text-xs leading-5">초안으로 저장한 뒤 출처 URL을 확인하고 공개하세요. 공개된 위키만 AI의 공식 맥락으로 사용됩니다.</p></div>}
      <WikiEditor initialPage={initialSourceUrl ? { title: "", summary: null, sourceUrl: initialSourceUrl, domain: [], tags: [], status: "draft", terms: [] } : null} domains={domains.map((domain) => ({ key: domain.key, label: domain.label }))} tagOptions={tags.map((tag) => tag.value)} canPublish={user.role === "admin"} />
    </div>
  </AppShell>;
}
