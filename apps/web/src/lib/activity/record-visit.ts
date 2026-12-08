import "server-only";

import { sql } from "drizzle-orm";
import { userDailyActivity } from "@glossary/db";
import { getDb } from "@/lib/db";
import { seoulDay, shouldRecordVisit, type VisitMark } from "./visit-throttle";

const marks = new Map<string, VisitMark>();

export async function recordVisit(userId: string): Promise<void> {
  const now = new Date();
  const day = seoulDay(now);
  if (!shouldRecordVisit(marks, userId, day, now.getTime())) return;
  try {
    await getDb()
      .insert(userDailyActivity)
      .values({ day, userId, firstSeenAt: now, lastSeenAt: now })
      .onConflictDoUpdate({
        target: [userDailyActivity.day, userDailyActivity.userId],
        set: { lastSeenAt: sql`greatest(${userDailyActivity.lastSeenAt}, excluded.last_seen_at)` },
      });
  } catch (error) {
    // 접속 기록은 통계용 부가 정보다. 여기서 던지면 로그인한 사용자의 모든 화면이
    // 500이 된다. 다음 간격에 다시 쓰도록 표시만 지운다.
    marks.delete(userId);
    console.error("[activity] failed", error instanceof Error ? { name: error.name } : { name: "UnknownError" });
  }
}
