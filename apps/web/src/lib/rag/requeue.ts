import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { RagDatabase } from "./config";

// SELECT가 (문서 id, 현재 리비전)을 반환한다. 행마다 파라미터를 만들지 않고
// 한 문장으로 등록하며, 그 사이 새 리비전이 큐에 들어왔으면 덮어쓰지 않는다.
export async function requeueDocuments(db: RagDatabase, key: AnyPgColumn, source: SQL): Promise<number> {
  const id = sql.identifier(key.name);
  // now()는 마이크로초까지 담지만 드라이버는 밀리초 Date로 읽는다. 워커는 읽은 값과 같은
  // requested_at만 완료 처리하므로, 잘라 두지 않으면 색인을 끝내고도 'processing'에 멈춘다.
  const requestedAt = sql`date_trunc('milliseconds', now())`;
  const result = await db.execute(sql`
    insert into ${key.table} as queue (${id}, revision, requested_at)
    select source.id, source.revision, ${requestedAt} from (${source}) as source(id, revision)
    on conflict (${id}) do update set
      revision = excluded.revision, status = 'queued', requested_at = excluded.requested_at,
      started_at = null, finished_at = null, error_message = null
    where queue.revision <= excluded.revision
  `);
  return result.count;
}
