import type { wikiPages } from "@glossary/db";

/** wiki_page_revisions.snapshot 모양. 동기화 CLI도 쓰므로 server-only인 store 밖에 둔다. */
export function wikiPageSnapshot(page: typeof wikiPages.$inferSelect, termIds: string[]) {
  return {
    page: {
      id: page.id,
      slug: page.slug,
      title: page.title,
      summary: page.summary,
      sourceUrl: page.sourceUrl,
      content: page.content,
      contentHash: page.contentHash,
      domain: page.domain,
      tags: page.tags,
      revision: page.revision,
      status: page.status,
    },
    termIds,
  };
}
