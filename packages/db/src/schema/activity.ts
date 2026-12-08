import { date, index, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";

/**
 * 사용자별 일일 접속 기록(서울 기준 날짜). 세션 테이블은 만료되면 지워지고 접속 시각도
 * 남기지 않아 "그날 누가 들어왔는가"를 나중에 복원할 수 없다. 요청마다 행을 쌓지 않고
 * 사용자·날짜당 한 행만 갱신한다 — 일별 접속자 수와 접속일 수만 필요하다.
 */
export const userDailyActivity = pgTable(
  "user_daily_activity",
  {
    day: date("day").notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.day, t.userId] }),
    userDayIdx: index("user_daily_activity_user_day_idx").on(t.userId, t.day),
  }),
);
