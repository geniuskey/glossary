import { boolean, check, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./auth";
import { terms } from "./terms";

export const aiProviderEnum = pgEnum("ai_provider", ["gemini", "openai_compatible", "ollama"]);
export const aiReviewQueueStatusEnum = pgEnum("ai_review_queue_status", ["queued", "processing", "ready", "failed"]);
export const aiReviewRequestModeEnum = pgEnum("ai_review_request_mode", ["automatic", "manual"]);

/**
 * 워크스페이스 공용 AI 연결 설정. API 키와 헤더 값은 애플리케이션에서
 * AES-256-GCM으로 암호화한 문자열만 저장하며 화면/API로는 다시 내보내지 않는다.
 */
export const aiConfig = pgTable(
  "ai_config",
  {
    id: text("id").primaryKey().default("default"),
    enabled: boolean("enabled").notNull().default(false),
    autoReviewEnabled: boolean("auto_review_enabled").notNull().default(false),
    provider: aiProviderEnum("provider").notNull().default("gemini"),
    baseUrl: text("base_url").notNull().default("https://generativelanguage.googleapis.com/v1beta"),
    model: text("model").notNull().default("gemini-3.6-flash"),
    apiKeyEncrypted: text("api_key_encrypted").notNull().default(""),
    customHeadersEncrypted: text("custom_headers_encrypted").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => ({ singleRow: check("ai_config_single_row", sql`${t.id} = 'default'`) }),
);

/** 현재 용어 리비전에 대해 미리 생성한 검토 제안. 리비전이 바뀌면 자동으로 오래된 캐시가 된다. */
export const aiReviewSuggestions = pgTable(
  "ai_review_suggestions",
  {
    termId: uuid("term_id").primaryKey().references(() => terms.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    generatorVersion: integer("generator_version").notNull().default(1),
    suggestions: jsonb("suggestions").$type<unknown>().notNull().default(sql`'[]'::jsonb`),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ positiveRevision: check("ai_review_suggestions_positive_revision", sql`${t.revision} > 0`) }),
);

/** 현재 용어 리비전에 대해 미리 생성한 LLM 한줄 정의 제안. 리비전이 바뀌면 오래된 캐시가 된다. */
export const definitionReviewSuggestions = pgTable(
  "definition_review_suggestions",
  {
    termId: uuid("term_id").primaryKey().references(() => terms.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    generatorVersion: integer("generator_version").notNull().default(1),
    suggestion: text("suggestion").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    positiveRevision: check("definition_review_suggestions_positive_revision", sql`${t.revision} > 0`),
    positiveGenerator: check("definition_review_suggestions_positive_generator", sql`${t.generatorVersion} > 0`),
  }),
);

/** 현재 용어 리비전에 대해 생성한 대표명·확장명·추가 표기 정비 제안. */
export const identityReviewSuggestions = pgTable(
  "identity_review_suggestions",
  {
    termId: uuid("term_id").primaryKey().references(() => terms.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    generatorVersion: integer("generator_version").notNull().default(1),
    findings: jsonb("findings").$type<unknown>().notNull().default(sql`'[]'::jsonb`),
    suggestions: jsonb("suggestions").$type<unknown>().notNull().default(sql`'[]'::jsonb`),
    uncertainties: jsonb("uncertainties").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    sources: jsonb("sources").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ positiveRevision: check("identity_review_suggestions_positive_revision", sql`${t.revision} > 0`) }),
);

export const classificationReviewKindEnum = pgEnum("classification_review_kind", ["domain", "category"]);

export const duplicateReviewDecisionEnum = pgEnum("duplicate_review_decision", ["different", "uncertain"]);

export const aiSuggestionDispositionEnum = pgEnum("ai_suggestion_disposition", ["dismissed", "deferred", "saved"]);
export const aiSuggestionScopeEnum = pgEnum("ai_suggestion_scope", ["shared", "personal"]);

/** AI 제안의 승인 전 검토 상태. 용어 리비전·생성기 버전이 바뀌면 다시 검토한다. */
export const aiSuggestionDecisions = pgTable(
  "ai_suggestion_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    termId: uuid("term_id").notNull().references(() => terms.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    feature: text("feature").notNull(),
    suggestionId: text("suggestion_id").notNull(),
    generatorVersion: integer("generator_version").notNull().default(1),
    scope: aiSuggestionScopeEnum("scope").notNull(),
    disposition: aiSuggestionDispositionEnum("disposition").notNull(),
    reason: text("reason").notNull().default(""),
    payload: jsonb("payload").$type<unknown>().notNull().default(sql`'{}'::jsonb`),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    remindAt: timestamp("remind_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    termFeatureIdx: index("ai_suggestion_decisions_term_feature_idx").on(t.termId, t.revision, t.feature),
    userUpdatedIdx: index("ai_suggestion_decisions_user_updated_idx").on(t.userId, t.updatedAt),
    sharedUnique: uniqueIndex("ai_suggestion_decisions_shared_unique").on(t.termId, t.revision, t.feature, t.suggestionId, t.generatorVersion).where(sql`${t.scope} = 'shared'`),
    personalUnique: uniqueIndex("ai_suggestion_decisions_personal_unique").on(t.termId, t.revision, t.feature, t.suggestionId, t.generatorVersion, t.userId).where(sql`${t.scope} = 'personal'`),
    positiveRevision: check("ai_suggestion_decisions_positive_revision", sql`${t.revision} > 0`),
    positiveGenerator: check("ai_suggestion_decisions_positive_generator", sql`${t.generatorVersion} > 0`),
    scopeOwner: check("ai_suggestion_decisions_scope_owner", sql`(${t.scope} = 'shared' and ${t.userId} is null) or (${t.scope} = 'personal' and ${t.userId} is not null)`),
  }),
);

/** 사람이 같은 후보 쌍을 검토한 결과. 양쪽 리비전이 바뀌면 오래된 판단으로 취급한다. */
export const duplicateReviewDecisions = pgTable(
  "duplicate_review_decisions",
  {
    leftTermId: uuid("left_term_id").notNull().references(() => terms.id, { onDelete: "cascade" }),
    rightTermId: uuid("right_term_id").notNull().references(() => terms.id, { onDelete: "cascade" }),
    leftRevision: integer("left_revision").notNull(),
    rightRevision: integer("right_revision").notNull(),
    decision: duplicateReviewDecisionEnum("decision").notNull(),
    reason: text("reason").notNull().default(""),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    primary: primaryKey({ columns: [t.leftTermId, t.rightTermId] }),
    rightIdx: index("duplicate_review_decisions_right_idx").on(t.rightTermId),
    distinctTerms: check("duplicate_review_decisions_distinct_terms", sql`${t.leftTermId} <> ${t.rightTermId}`),
    leftRevisionPositive: check("duplicate_review_decisions_left_revision_positive", sql`${t.leftRevision} > 0`),
    rightRevisionPositive: check("duplicate_review_decisions_right_revision_positive", sql`${t.rightRevision} > 0`),
  }),
);

/** 현재 용어 리비전에 대해 생성한 도메인·업무 분류 추천. 승인 전까지 리비전별로 재사용한다. */
export const classificationReviewSuggestions = pgTable(
  "classification_review_suggestions",
  {
    termId: uuid("term_id").notNull().references(() => terms.id, { onDelete: "cascade" }),
    kind: classificationReviewKindEnum("kind").notNull(),
    revision: integer("revision").notNull(),
    generatorVersion: integer("generator_version").notNull().default(1),
    values: text("values").array().notNull().default(sql`array[]::text[]`),
    reason: text("reason").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    primary: primaryKey({ columns: [t.termId, t.kind] }),
    positiveRevision: check("classification_review_suggestions_positive_revision", sql`${t.revision} > 0`),
    positiveGenerator: check("classification_review_suggestions_positive_generator", sql`${t.generatorVersion} > 0`),
  }),
);

/**
 * AI가 제안한 별칭·약어. 행이 있으면 그 이름으로 이미 물어본 용어다 — 제안이 없었다는 결과도 남겨야
 * 같은 용어를 되풀이해 묻지 않는다. 리비전 대신 이름에서 만든 키로 유효성을 가른다. 별칭 하나를 승인하거나
 * 본문을 고쳐 리비전이 올라가도 나머지 제안은 그대로 쓸 수 있고, 이름이 바뀌면 다시 묻는다.
 */
export const aliasSuggestions = pgTable(
  "alias_suggestions",
  {
    termId: uuid("term_id").primaryKey().references(() => terms.id, { onDelete: "cascade" }),
    nameKey: text("name_key").notNull(),
    generatorVersion: integer("generator_version").notNull().default(1),
    pending: jsonb("pending").$type<unknown>().notNull().default(sql`'[]'::jsonb`),
    // 사람이 제외한 표기의 norm_loose. 다시 물어도 같은 제안을 되살리지 않는다.
    rejected: text("rejected").array().notNull().default(sql`array[]::text[]`),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    positiveGenerator: check("alias_suggestions_positive_generator", sql`${t.generatorVersion} > 0`),
  }),
);

/** 자동·수동 AI 검토 요청의 현재 상태. 용어마다 최신 리비전 한 건만 관리한다. */
export const aiReviewQueue = pgTable(
  "ai_review_queue",
  {
    termId: uuid("term_id").primaryKey().references(() => terms.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    status: aiReviewQueueStatusEnum("status").notNull().default("queued"),
    requestMode: aiReviewRequestModeEnum("request_mode").notNull().default("automatic"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    errorMessage: text("error_message"),
  },
  (t) => ({
    statusRequestedIdx: index("ai_review_queue_status_requested_idx").on(t.status, t.requestedAt),
    positiveRevision: check("ai_review_queue_positive_revision", sql`${t.revision} > 0`),
  }),
);

/** 로그인 사용자가 용어 챗봇에서 나눈 대화. 메시지의 부가 정보(출처와 용어 초안)도 함께 보관한다. */
export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    messages: jsonb("messages").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ userUpdatedIdx: index("chat_conversations_user_updated_idx").on(t.userId, t.updatedAt) }),
);
