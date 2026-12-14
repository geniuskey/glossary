import { sql } from "drizzle-orm";
import type { Db } from "@glossary/db";

// 트랜잭션이 잡은 잠금에서 다른 연결이 대기할 때까지 기다린다.
// 타이머만으로 커밋 순서를 가정하면 느린 CI에서 경합을 놓칠 수 있다.
export async function waitForBlockedQuery(tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const rows = await tx.execute(sql`
      select 1 from pg_locks
      where not granted and pg_backend_pid() = any(pg_blocking_pids(pid)) limit 1
    `);
    if (rows.length) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("다른 연결의 잠금 대기를 확인하지 못했습니다.");
}
