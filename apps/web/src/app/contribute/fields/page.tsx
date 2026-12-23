import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getAliasOverview } from "@/lib/ai/alias-suggestions";
import { loadAiConfig, publicAiConfig } from "@/lib/ai/config";
import { listBusinessCategories } from "@/lib/terms/categories";
import { countFieldGaps, filterClassificationReviewCandidates, listClassificationReviewCandidates, type ClassificationReviewKind } from "@/lib/terms/classification-review";
import { listDomains } from "@/lib/terms/domains";
import { listParentheticalCandidates } from "@/lib/terms/parenthetical-review";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listDefinitionReviewCandidates } from "@/lib/ai/definition-review";
import { IDENTITY_REVIEW_PAGE_SIZE, listIdentityReviewCandidatePage } from "@/lib/ai/identity-review";
import { HelpTip } from "@/components/help-tip";
import { ClassificationReviewPanel } from "../classification-review-panel";
import { DefinitionReviewPanel } from "../definition-review-panel";
import { IdentityReviewPanel, type IdentityReviewView } from "../identity-review-panel";
import { AliasSuggestionPanel } from "../alias-suggestion-panel";
import { ParentheticalReviewPanel } from "../parenthetical-review-panel";

export const metadata: Metadata = {
  title: "항목별 보완",
  description: "대표 표기·확장명·추가 표기와 한줄 정의·분류를 AI와 함께 정비합니다.",
};

type FieldKey = "identity" | "parenthetical" | "alias" | "definition" | "domain" | "category";
const DEFINITION_REVIEW_PAGE_SIZE = 20;
const CLASSIFICATION_REVIEW_PAGE_SIZE = 40;

const FIELD_ITEMS: ReadonlyArray<{
  key: FieldKey;
  label: string;
  summary: string;
  help: string;
  href: string;
}> = [
  {
    key: "identity",
    label: "표기 정비",
    summary: "대표명·확장명·별칭·약어 정리",
    help: "표기 언어·중복·잘못된 표기 종류를 찾고, 도메인 문맥으로 보완할 수 있는 대표명·확장명·별칭을 AI 제안으로 승인합니다.",
    href: "/contribute/fields?field=identity",
  },
  {
    key: "parenthetical",
    label: "괄호 표기",
    summary: "이름 속 괄호를 별칭으로 분리",
    help: "‘개구수(NA)’처럼 괄호가 든 대표 표기를 이름과 별칭으로 나눕니다. AI를 쓰지 않으며, 여러 용어를 골라 한 번에 승인할 수 있습니다.",
    href: "/contribute/fields?field=parenthetical",
  },
  {
    key: "alias",
    label: "별칭 제안",
    summary: "AI가 찾은 다른 이름을 골라 추가",
    help: "별칭이 없는 용어에 대해 AI가 한글 음차·다른 번역어·약어를 제안합니다. 승인한 표기만 저장되며, 저장하면 그 이름으로도 검색되고 문서 점검이 같은 용어로 알아봅니다.",
    href: "/contribute/fields?field=alias",
  },
  {
    key: "definition",
    label: "한줄 정의",
    summary: "용어를 한 문장으로 정의",
    help: "본문 근거와 AI 제안을 비교해 한줄 정의를 다듬고 승인합니다.",
    href: "/contribute/fields?field=definition",
  },
  {
    key: "domain",
    label: "도메인",
    summary: "제품·기술·사업 영역 분류",
    help: "도메인이 비어 있는 용어만 표시합니다. 참고 내용을 보고 도메인을 선택해 저장하면 다음 용어로 넘어갑니다.",
    href: "/contribute/fields?field=domain",
  },
  {
    key: "category",
    label: "업무 분류",
    summary: "용어가 쓰이는 업무 분야 분류",
    help: "업무 분류가 비어 있는 용어만 표시합니다. 현재 도메인과 참고 내용을 보고 업무 분류를 선택해 저장합니다.",
    href: "/contribute/fields?field=category",
  },
];

function scalar(params: Record<string, string | string[] | undefined>, key: string): string {
  return typeof params[key] === "string" ? params[key] : "";
}

function parseField(value: string): FieldKey | undefined {
  return value === "identity" || value === "parenthetical" || value === "alias" || value === "definition" || value === "domain" || value === "category" ? value : undefined;
}

function parsePositivePage(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(1_000, Math.max(1, parsed)) : 1;
}

function parseIdentityView(value: string): IdentityReviewView {
  return value === "issues" || value === "enrichment" || value === "pending" ? value : "all";
}

export default async function FieldCompletionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "viewer") redirect("/sheet");

  const params = await searchParams;
  const field = parseField(scalar(params, "field"));
  const query = scalar(params, "q").slice(0, 200);
  const page = parsePositivePage(scalar(params, "page"));
  const identityView = parseIdentityView(scalar(params, "view"));
  const classificationKind: ClassificationReviewKind | undefined = field === "domain" ? "domain" : field === "category" ? "category" : undefined;
  const selectedField = field ? FIELD_ITEMS.find((item) => item.key === field) : undefined;
  const [storedAi, identityPage, parenthetical, aliases, definitionRows, classificationCandidates, categories, domains] = await Promise.all([
    loadAiConfig(),
    field === "identity"
      ? listIdentityReviewCandidatePage(IDENTITY_REVIEW_PAGE_SIZE, query, user.id, (page - 1) * IDENTITY_REVIEW_PAGE_SIZE)
      : Promise.resolve({ candidates: [], hasNextPage: false }),
    field === "parenthetical" ? listParentheticalCandidates() : Promise.resolve({ items: [], total: 0 }),
    field === "alias" ? getAliasOverview() : Promise.resolve({ items: [], total: 0, unasked: 0 }),
    field === "definition" ? listDefinitionReviewCandidates(DEFINITION_REVIEW_PAGE_SIZE + 1, user.id, (page - 1) * DEFINITION_REVIEW_PAGE_SIZE) : Promise.resolve([]),
    classificationKind ? listClassificationReviewCandidates(classificationKind, CLASSIFICATION_REVIEW_PAGE_SIZE + 1, query, (page - 1) * CLASSIFICATION_REVIEW_PAGE_SIZE) : Promise.resolve([]),
    classificationKind ? listBusinessCategories() : Promise.resolve([]),
    classificationKind ? listDomains() : Promise.resolve([]),
  ]);
  const ai = publicAiConfig(storedAi);
  const aiAvailable = Boolean(ai.enabled && ai.secretsReadable);
  const definitionHasNextPage = definitionRows.length > DEFINITION_REVIEW_PAGE_SIZE;
  const definitionCandidates = definitionRows.slice(0, DEFINITION_REVIEW_PAGE_SIZE);
  const classificationHasNextPage = classificationCandidates.length > CLASSIFICATION_REVIEW_PAGE_SIZE;
  const visibleClassificationPage = classificationCandidates.slice(0, CLASSIFICATION_REVIEW_PAGE_SIZE);
  const visibleClassificationCandidates = classificationKind
    ? await filterClassificationReviewCandidates(visibleClassificationPage, classificationKind, user.id)
    : visibleClassificationPage;

  return (
    <AppShell user={user} title="항목별 보완" current="field-completion" roomy>
      <nav aria-label="항목별 보완 작업" className="mb-6 flex min-w-0 overflow-x-auto overflow-y-hidden border-b border-line">
        <Link href="/contribute/fields" aria-current={!field ? "page" : undefined} className={tabClass(!field)}>
          개요
        </Link>
        {FIELD_ITEMS.map((item) => (
          <Link key={item.key} href={item.href} aria-current={field === item.key ? "page" : undefined} className={tabClass(field === item.key)}>
            {item.label}
          </Link>
        ))}
      </nav>

      {field && selectedField ? (
        <section aria-labelledby="field-work-heading">
          <div className="mb-4 flex items-center gap-2">
            <h2 id="field-work-heading" className="text-lg font-semibold text-ink">{selectedField.label} 보완</h2>
            <HelpTip text={selectedField.help} />
          </div>

          {field === "identity" ? (
            <IdentityReviewPanel
              key={`${identityView}:${query}:${page}`}
              initialCandidates={identityPage.candidates}
              query={query}
              view={identityView}
              page={page}
              hasNextPage={identityPage.hasNextPage}
              aiAvailable={aiAvailable}
            />
          ) : field === "parenthetical" ? (
            <ParentheticalReviewPanel
              key={parenthetical.items.map((item) => `${item.id}:${item.revision}`).join()}
              initialCandidates={parenthetical.items}
              total={parenthetical.total}
            />
          ) : field === "alias" ? (
            <AliasSuggestionPanel key={aliases.items.map((item) => `${item.key}:${item.revision}`).join()} initial={aliases} aiAvailable={aiAvailable} />
          ) : field === "definition" ? (
            <>
              <DefinitionReviewPanel key={page} initialCandidates={definitionCandidates} aiAvailable={aiAvailable} />
              {(page > 1 || definitionHasNextPage) && <nav aria-label="한줄 정의 페이지" className="mt-4 flex items-center justify-center gap-3 text-xs">
                {page > 1 && <Link href={`/contribute/fields?field=definition&page=${page - 1}`} className="btn-quiet btn-sm">이전 페이지</Link>}
                <span>{page}페이지</span>
                {definitionHasNextPage && <Link href={`/contribute/fields?field=definition&page=${page + 1}`} className="btn-quiet btn-sm">다음 페이지</Link>}
              </nav>}
            </>
          ) : (
            <ClassificationReviewPanel
              key={`${field}:${query}:${page}`}
              kind={classificationKind!}
              initialCandidates={visibleClassificationCandidates}
              query={query}
              aiAvailable={aiAvailable}
              domainOptions={domains.map((domain) => ({ value: domain.label, label: domain.label, secondaryLabel: domain.labelEn ?? undefined }))}
              categoryOptions={categories.map((category) => ({ value: category.key, label: category.labelKo, secondaryLabel: category.labelEn ?? undefined }))}
              basePath="/contribute/fields"
            />
          )}
          {(classificationKind && (page > 1 || classificationHasNextPage)) && <nav aria-label="분류 보완 페이지" className="mt-4 flex items-center justify-center gap-3 text-xs">
            {page > 1 && <Link href={`/contribute/fields?field=${field}&page=${page - 1}${query ? `&q=${encodeURIComponent(query)}` : ""}`} className="btn-quiet btn-sm">이전 페이지</Link>}
            <span>{page}페이지</span>
            {classificationHasNextPage && <Link href={`/contribute/fields?field=${field}&page=${page + 1}${query ? `&q=${encodeURIComponent(query)}` : ""}`} className="btn-quiet btn-sm">다음 페이지</Link>}
          </nav>}
        </section>
      ) : (
        <FieldOverview gaps={await loadGaps()} />
      )}
    </AppShell>
  );
}

async function loadGaps(): Promise<Partial<Record<FieldKey, number>>> {
  const [fields, parenthetical, aliases] = await Promise.all([countFieldGaps(), listParentheticalCandidates(0), getAliasOverview(0)]);
  return { ...fields, parenthetical: parenthetical.total, alias: aliases.total + aliases.unasked };
}

function tabClass(active: boolean): string {
  return `relative -mb-px shrink-0 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${active ? "border-brand text-brand" : "border-transparent text-ink-3 hover:text-ink"}`;
}

function FieldOverview({ gaps }: { gaps: Partial<Record<FieldKey, number>> }) {
  return (
    <section aria-labelledby="field-overview-title">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 id="field-overview-title" className="text-2xl font-semibold tracking-tight text-ink text-balance">항목별 보완</h1>
            <HelpTip text="표기 정비와 비어 있는 한줄 정의·도메인·업무 분류를 골라 보완합니다. 세부 기준과 AI 추천은 각 작업 화면의 ?에서 확인합니다." />
          </div>
          <p className="mt-2 text-sm text-ink-2">필요한 필드만 골라 보완합니다.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/contribute" className="btn-quiet btn-sm">함께 정리</Link>
          <Link href="/contribute?tab=queue" className="btn-quiet btn-sm">AI 작업</Link>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {FIELD_ITEMS.map((item, index) => {
          const gap = gaps[item.key];
          return (
          <Link key={item.key} href={item.href} className="card group flex items-center justify-between gap-3 p-4 transition hover:border-brand/40 hover:bg-panel-2/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <p className="shrink-0 text-xs font-semibold tracking-[0.14em] text-brand">0{index + 1}</p>
                <h3 className="truncate text-base font-semibold text-ink">{item.label}</h3>
              </div>
              <p className="mt-1 pl-7 text-xs text-ink-2">{item.summary}</p>
              {gap !== undefined && <p className={`mt-2 pl-7 text-xs font-medium tabular-nums ${gap > 0 ? "text-warn" : "text-ink-3"}`}>{gap > 0 ? `${gap.toLocaleString("ko-KR")}개 남음` : "모두 채움"}</p>}
            </div>
            <span className="btn-quiet btn-sm shrink-0 group-hover:text-brand">{gap ? "시작" : "열기"} <span aria-hidden>→</span></span>
          </Link>
          );
        })}
      </div>
    </section>
  );
}
