import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

// pgvector의 HNSW 색인은 기본 40개까지만 후보를 돌려준다. 그대로 두면 재정렬용으로 100개를
// 요청해도 40개에서 끊기고, 색인을 읽은 뒤 걸러지는 도메인·리비전 조건까지 더해지면 맞는
// 문서가 있어도 결과가 모자라거나 비어 버린다. 오류는 나지 않는다.
const HNSW_EF_SEARCH = "400";

export function searchNearest<T>(run: (db: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('hnsw.ef_search', ${HNSW_EF_SEARCH}, true)`);
    return run(tx);
  }, { accessMode: "read only" });
}
