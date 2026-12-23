// AI-Lint 통합의 계약이다. M1에서는 생성기를 배선하지 않고 손으로 유지한다
// (라우트 10여 개에 비해 배선 비용이 크다는 계획서 판단을 받아들인다).
//
// R129: 손으로 유지되는 리터럴은 구조 테스트로 잠근다 — R105(예약 slug),
// R107(라우트 디렉터리)에서 이미 쓴 패턴이다. `apps/web/tests/openapi.test.ts`가
// `app/api/v1/` 밑 라우트가 전부 여기 paths에 있는지 검사하므로, 새 라우트를
// 만들고 스펙에 안 넣으면 테스트가 깨진다.
//
// Ruling: 스펙을 yaml 파일이 아니라 이 TS 모듈에 둔다 — (1) standalone 이미지는
// docs/*.yaml을 추적하지 않아 런타임에 읽을 수 없고, (2) 구조 테스트가 실제로
// 서빙되는 바로 그 객체를 읽으므로 문서와 응답이 갈라질 수 없다.
// 틀렸을 때의 비용: yaml을 기대하는 외부 도구가 있으면 GET /api/v1/openapi의
// JSON을 변환해야 한다(docs/operations.md에 명령을 적어뒀다).

import { workspaceBrandPresets } from "@glossary/db";
import { relationPaths } from "./terms/relation-openapi";

const errorEnvelope = {
  type: "object",
  required: ["error"],
  properties: {
    error: {
      type: "object",
      required: ["code", "message"],
      properties: {
        code: { type: "string" },
        message: { type: "string" },
        details: {},
      },
    },
  },
};

// 전 엔드포인트 공통 규약이라 응답마다 스키마를 반복하지 않고 참조만 건다.
const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});

const json = (description: string, schema: unknown) => ({
  description,
  content: { "application/json": { schema } },
});

const termQualityProfileSchema = {
  type: "string",
  enum: ["auto", "mapping", "context", "guidance"],
  description: "auto는 표기와 상태를 보고 기준을 선택하고, 나머지는 용어별 명시 기준입니다.",
};
const businessCategorySchema = {
  type: ["string", "null"],
  maxLength: 64,
  description: "관리자가 구성한 업무 분류의 안정적인 key. 표시 이름은 categoryLabel로 제공됩니다.",
};
const businessCategoriesSchema = {
  type: "array",
  maxItems: 12,
  items: { type: "string", maxLength: 64 },
  description: "분류 체계에 등록된 업무 분류 key 목록. 기존 단일 문자열 요청도 호환됩니다.",
};
const businessCategoryInputSchema = { oneOf: [businessCategoriesSchema, { type: ["string", "null"] }] };
const statusSchema = {
    type: "string",
    enum: ["draft", "active"],
    readOnly: true,
    description: "시스템이 용어 정리 기준 충족 여부를 자동 판정합니다. draft는 보완 필요, active는 기준 충족입니다.",
  };
const statusInputSchema = { type: "string", enum: ["draft", "active"], description: "호환용 입력이며 저장 상태는 서버가 자동 판정합니다." };
const statusFilterSchema = { type: "string", enum: ["draft", "active"] };

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "Glossary 용어집 API",
    version: "1.0.0",
    description:
      "센서 제품군 용어집. 사내망 온프레미스 배포이며 평문 HTTP로 동작할 수 있다 " +
      "(docs/operations.md 참조). 모든 에러 응답은 { error: { code, message, details? } } 형태다.",
    license: {
      name: "Apache License 2.0",
      identifier: "Apache-2.0",
    },
  },
  servers: [{ url: "/api/v1" }],
  // 인증 수단은 둘이다. 화면은 세션 쿠키를, AI-Lint 같은 외부 도구는 API 키를 쓴다.
  security: [{ sessionCookie: [] }, { apiKey: [] }],
  components: {
    securitySchemes: {
      sessionCookie: { type: "apiKey", in: "cookie", name: "glossary_session" },
      apiKey: {
        type: "http",
        scheme: "bearer",
        description: "Authorization: Bearer glk_<prefix>_<secret>",
      },
    },
    schemas: {
      Error: errorEnvelope,
      TermCreateInput: {
        type: "object",
        properties: {
          qualityProfile: termQualityProfileSchema,
          nameEn: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          nameKo: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          fullNameEn: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          fullNameKo: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          definitionMd: { type: "string", maxLength: 100000 },
          bodyMd: { type: "string", maxLength: 100000 },
          domain: { type: "array", maxItems: 50, items: { type: "string", minLength: 1, maxLength: 100 } },
          category: businessCategoryInputSchema,
          topic: { type: ["string", "null"], description: "이전 클라이언트 호환용 단일 태그" },
          tags: { type: "array", maxItems: 20, items: { type: "string", maxLength: 100 } },
          ownerId: { type: ["string", "null"], format: "uuid" },
          status: statusInputSchema,
          surfaces: { type: "array", maxItems: 100, items: { type: "object", required: ["text", "kind"], properties: {
            text: { type: "string", minLength: 1, maxLength: 500 },
            lang: { type: "string", enum: ["en", "ko", "ja", "zh", "neutral"], description: "한자만 있는 표기의 zh/ja 구분에만 쓰입니다. 그 밖에는 서버가 text에서 다시 판정합니다." },
            kind: { type: "string", enum: ["canonical", "abbreviation", "full_name", "alias", "discouraged", "forbidden"] },
            caseSensitive: { type: "boolean" },
          } } },
        },
        anyOf: [
          { required: ["nameEn"], properties: { nameEn: { type: "string", minLength: 1 } } },
          { required: ["nameKo"], properties: { nameKo: { type: "string", minLength: 1 } } },
        ],
        description: "nameEn 또는 nameKo 중 하나는 null이 아닌 문자열이어야 합니다. 표기 충돌은 파생 표기까지 검증합니다.",
      },
      TermSummary: {
        type: "object",
        required: ["id", "slug", "qualityProfile", "nameEn", "nameKo", "domain", "categories", "category", "categoryLabel", "categoryLabels", "topic", "tags", "ownerId", "ownerName", "status"],
        properties: {
          id: { type: "string", format: "uuid" },
          slug: { type: "string" },
          qualityProfile: termQualityProfileSchema,
          nameEn: { type: ["string", "null"] },
          nameKo: { type: ["string", "null"] },
          domain: { type: "array", items: { type: "string" } },
          categories: businessCategoriesSchema,
          category: businessCategorySchema,
          categoryLabel: { type: ["string", "null"] },
          categoryLabels: { type: "array", items: { type: "string" } },
          topic: { type: ["string", "null"], description: "이전 클라이언트 호환용 첫 태그" },
          tags: { type: "array", items: { type: "string" }, description: "용어에 붙인 재사용 가능한 태그" },
          ownerId: { type: ["string", "null"], format: "uuid" },
          ownerName: { type: ["string", "null"], description: "SSO 그룹/조직이 적용된 담당자 라벨" },
          status: statusSchema,
        },
      },
      Surface: {
        type: "object",
        required: ["id", "text", "lang", "kind", "caseSensitive"],
        properties: {
          id: { type: "string", format: "uuid" },
          text: { type: "string" },
          lang: { type: "string", enum: ["en", "ko", "ja", "zh", "neutral"] },
          kind: {
            type: "string",
            enum: ["canonical", "abbreviation", "full_name", "alias", "discouraged", "forbidden"],
          },
          caseSensitive: { type: "boolean" },
        },
      },
      TermWire: {
        type: "object",
        required: ["id", "slug", "qualityProfile", "nameEn", "nameKo", "fullNameEn", "fullNameKo", "domain", "categories", "category", "topic", "tags", "ownerId", "status", "definitionMd", "bodyMd", "updatedAt"],
        properties: {
          id: { type: "string", format: "uuid" }, slug: { type: "string" }, qualityProfile: termQualityProfileSchema,
          nameEn: { type: ["string", "null"] }, nameKo: { type: ["string", "null"] },
          fullNameEn: { type: ["string", "null"] }, fullNameKo: { type: ["string", "null"] },
          domain: { type: "array", items: { type: "string" } }, categories: businessCategoriesSchema,
          category: businessCategorySchema, topic: { type: ["string", "null"] },
          tags: { type: "array", items: { type: "string" } }, ownerId: { type: ["string", "null"], format: "uuid" },
          status: statusSchema, definitionMd: { type: ["string", "null"] }, bodyMd: { type: ["string", "null"] },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      TermWrite: {
        type: "object",
        required: ["term", "surfaces", "warnings", "revision"],
        properties: {
          term: { $ref: "#/components/schemas/TermWire" },
          revision: { type: "integer", minimum: 1, description: "저장 뒤의 현재 리비전. 바뀐 내용이 없는 수정은 리비전을 남기지 않아 요청의 expectedRevision과 같다." },
          surfaces: { type: "array", items: { $ref: "#/components/schemas/Surface" } },
          warnings: { type: "array", items: { type: "object", required: ["surfaceText", "conflictingSlug"], properties: {
            surfaceText: { type: "string" }, conflictingSlug: { type: "string" },
          } } },
        },
      },
      Notification: {
        type: "object",
        required: ["id", "kind", "createdAt", "read", "actorName", "excerpt", "term", "href"],
        properties: {
          id: { type: "string", format: "uuid" },
          kind: { type: "string", enum: ["comment_mention", "comment_reply"] },
          createdAt: { type: "string", format: "date-time" },
          read: { type: "boolean" },
          actorName: { type: ["string", "null"] },
          excerpt: { type: "string" },
          term: { type: "object", required: ["slug", "name"], properties: { slug: { type: "string" }, name: { type: "string" } } },
          href: { type: "string", description: "댓글로 바로 가는 화면 경로" },
        },
      },
      TermComment: {
        type: "object",
        required: ["id", "parentId", "authorId", "authorName", "body", "mentionedUserIds", "createdAt", "updatedAt", "edited", "deleted"],
        properties: {
          id: { type: "string", format: "uuid" },
          parentId: { type: ["string", "null"], format: "uuid" },
          authorId: { type: ["string", "null"], format: "uuid" },
          authorName: { type: ["string", "null"] },
          body: { type: "string", description: "멘션은 `@[이름](user:<uuid>)`" },
          mentionedUserIds: { type: "array", items: { type: "string", format: "uuid" } },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
          edited: { type: "boolean" },
          deleted: { type: "boolean" },
        },
      },
      TermDetail: {
        allOf: [
          { $ref: "#/components/schemas/TermSummary" },
          {
            type: "object",
            required: ["fullNameEn", "fullNameKo", "definitionMd", "bodyMd", "updatedAt", "surfaces", "homonyms"],
            properties: {
              fullNameEn: { type: ["string", "null"] },
              fullNameKo: { type: ["string", "null"] },
              definitionMd: { type: ["string", "null"] },
              bodyMd: { type: ["string", "null"] },
              // R62: 라우트가 명시적으로 ISO 문자열로 직렬화한다. Date가 아니다.
              updatedAt: { type: "string", format: "date-time" },
              surfaces: { type: "array", items: { $ref: "#/components/schemas/Surface" } },
              homonyms: { type: "array", items: { $ref: "#/components/schemas/TermSummary" } },
            },
          },
        ],
      },
      TermPatchInput: {
        type: "object",
        properties: {
          qualityProfile: termQualityProfileSchema,
          nameEn: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          nameKo: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          fullNameEn: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          fullNameKo: { type: ["string", "null"], minLength: 1, maxLength: 500 },
          domain: { type: "array", maxItems: 50, items: { type: "string", minLength: 1, maxLength: 100 } },
          category: businessCategoryInputSchema,
          topic: { type: ["string", "null"], maxLength: 100 },
          tags: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 100 } },
          ownerId: { type: ["string", "null"], format: "uuid" },
          status: statusInputSchema,
          definitionMd: { type: "string", maxLength: 100000 },
          bodyMd: { type: "string", maxLength: 100000 },
          surfaces: { type: "array", maxItems: 100, items: { type: "object", required: ["text", "kind"], properties: {
            text: { type: "string", minLength: 1, maxLength: 500 }, lang: { type: "string", enum: ["en", "ko", "ja", "zh", "neutral"] },
            kind: { type: "string", enum: ["canonical", "abbreviation", "full_name", "alias", "discouraged", "forbidden"] },
            caseSensitive: { type: "boolean" },
          } } },
          slug: { type: "string", description: "서버가 소문자·하이픈 형식으로 정규화합니다.", maxLength: 160 },
          expectedRevision: { type: "integer", minimum: 1 },
        },
      },
      WikiTermLink: {
        type: "object",
        required: ["id", "slug", "title", "domain"],
        properties: {
          id: { type: "string", format: "uuid" },
          slug: { type: "string" },
          title: { type: "string" },
          domain: { type: "array", items: { type: "string" } },
        },
      },
      WikiPage: {
        type: "object",
        required: ["id", "slug", "title", "summary", "domain", "tags", "revision", "status", "terms", "createdAt", "updatedAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          slug: { type: "string" },
          title: { type: "string" },
          summary: { type: ["string", "null"] }, sourceUrl: { type: ["string", "null"], format: "uri", maxLength: 2000 },
          content: { type: "string" },
          domain: { type: "array", items: { type: "string" } },
          tags: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
          revision: { type: "integer", minimum: 1 },
          status: { type: "string", enum: ["draft", "published", "archived"] },
          terms: { type: "array", items: { $ref: "#/components/schemas/WikiTermLink" } },
          createdBy: { type: ["string", "null"], format: "uuid" },
          updatedBy: { type: ["string", "null"], format: "uuid" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      LexiconEntry: {
        type: "object",
        required: ["termId", "slug", "text", "kind", "replacement"],
        properties: {
          termId: { type: "string", format: "uuid" },
          slug: { type: "string" },
          text: { type: "string" },
          kind: { type: "string", enum: ["canonical", "abbreviation", "full_name", "alias", "discouraged", "forbidden"] },
          replacement: {
            type: ["object", "null"],
            properties: { text: { type: "string" }, slug: { type: "string" } },
          },
          caseSensitive: { type: "boolean", description: "true면 대소문자까지 같아야 매칭한다." },
        },
      },
      ValidationFinding: {
        type: "object",
        required: ["rule", "severity", "span", "matchedText", "message"],
        properties: {
          rule: { type: "string", enum: ["forbidden", "non_standard", "ambiguous", "unregistered"] },
          severity: { type: "string", enum: ["error", "warning", "info"] },
          span: {
            type: "object",
            required: ["start", "end", "line", "col", "endLine", "endCol"],
            properties: {
              start: { type: "integer", minimum: 0 }, end: { type: "integer", minimum: 0 },
              line: { type: "integer", minimum: 1 }, col: { type: "integer", minimum: 1 },
              endLine: { type: "integer", minimum: 1 }, endCol: { type: "integer", minimum: 1 },
            },
          },
          matchedText: { type: "string" },
          termId: { type: "string", format: "uuid" },
          slug: { type: "string" },
          surfaceKind: { type: "string" },
          message: { type: "string" },
          suggestions: { type: "array", items: { type: "object" } },
          candidates: { type: "array", items: { $ref: "#/components/schemas/LexiconEntry" } },
        },
      },
      ValidationHighlight: {
        type: "object",
        required: ["kind", "matchedText", "span"],
        properties: {
          kind: { type: "string", enum: ["registered", "unregistered"] },
          matchedText: { type: "string" },
          span: {
            type: "object",
            required: ["start", "end"],
            properties: { start: { type: "integer", minimum: 0 }, end: { type: "integer", minimum: 0 } },
          },
          termId: { type: "string", format: "uuid" },
          slug: { type: "string" },
          surfaceKind: { type: "string" },
        },
      },
      UnregisteredCandidate: {
        type: "object",
        required: ["id", "text", "status", "occurrenceCount", "firstSeenAt", "lastSeenAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          text: { type: "string" },
          status: { type: "string", enum: ["open", "dismissed", "promoted"] },
          occurrenceCount: { type: "integer", minimum: 1 },
          sampleContext: { type: ["string", "null"] },
          source: { type: ["string", "null"], description: "검증 요청자가 전달한 문서 이름·출처·CI 경로" },
          firstSeenAt: { type: "string", format: "date-time" },
          lastSeenAt: { type: "string", format: "date-time" },
          lexiconVersion: { type: ["string", "null"] },
          promotedTermId: { type: ["string", "null"], format: "uuid" },
          reviewedAt: { type: ["string", "null"], format: "date-time" },
          decisionNote: { type: ["string", "null"] },
        },
      },
    },
  },
  paths: {
    ...relationPaths,
    "/notifications": {
      get: {
        summary: "내 알림 (최신 20개)과 안 읽은 개수",
        description: "댓글 멘션(comment_mention)과 내 댓글에 달린 답글(comment_reply). 한 댓글에서 한 사람에게는 하나만 가며 멘션이 우선이다. 지워진 댓글의 알림은 나오지 않는다.",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ items, unreadCount }", {
            type: "object",
            required: ["items", "unreadCount"],
            properties: { items: { type: "array", items: { $ref: "#/components/schemas/Notification" } }, unreadCount: { type: "integer" } },
          }),
          "401": errorResponse("unauthorized"),
        },
      },
    },
    "/notifications/read": {
      post: {
        summary: "알림 읽음 처리. ids를 빼면 전부 읽음",
        security: [{ sessionCookie: [] }],
        requestBody: { required: false, content: { "application/json": { schema: {
          type: "object",
          additionalProperties: false,
          properties: { ids: { type: "array", maxItems: 200, items: { type: "string", format: "uuid" } } },
        } } } },
        responses: {
          "200": json("{ updated }", { type: "object", required: ["updated"], properties: { updated: { type: "integer" } } }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
        },
      },
    },
    "/account": {
      patch: {
        summary: "현재 사용자의 표시 이름 변경",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["name"],
          additionalProperties: false,
          properties: { name: { type: "string", minLength: 1, maxLength: 100 } },
        } } } },
        responses: {
          "200": json("변경된 사용자", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
        },
      },
      delete: {
        summary: "현재 사용자 계정 탈퇴",
        description: "계정과 개인 대화 기록을 삭제하고 계정에서 발급한 API 키를 제거합니다. 용어와 수정 이력은 보존되며 작성자 연결은 제거됩니다.",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["confirmEmail"],
          additionalProperties: false,
          properties: {
            confirmEmail: { type: "string", format: "email", maxLength: 254 },
            password: { type: "string", minLength: 1, maxLength: 1024, description: "비밀번호 로그인 계정은 필수" },
          },
        } } } },
        responses: {
          "200": json("탈퇴 완료", { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } } }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/account/sso-refresh": {
      post: {
        summary: "현재 사용자의 SSO 이름·이메일·그룹 다시 가져오기",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("즉시 갱신된 사용자 또는 SSO 재인증 시작 주소", {
            type: "object",
            required: ["refreshed"],
            properties: {
              refreshed: { type: "boolean" },
              user: { type: "object" },
              redirectTo: { type: "string" },
            },
          }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "409": errorResponse("operation_conflict"),
        },
      },
    },
    "/openapi": {
      get: {
        summary: "이 스펙 자체를 JSON으로 돌려준다",
        security: [],
        responses: { "200": json("OpenAPI 3.1 문서", { type: "object" }) },
      },
    },
    "/health": {
      get: {
        summary: "DB 연결 포함 상태 확인",
        security: [],
        responses: {
          "200": json("정상", { type: "object", properties: { status: { type: "string" } } }),
          "503": errorResponse("DB에 연결할 수 없다"),
        },
      },
    },
    "/setup": {
      // 최초 설정 창구다. users 테이블이 비어 있을 때만 관리자 계정을 만든다.
      // 설정이 끝난 뒤에는 403(forbidden)이다. 인증이 필요 없다(security: []).
      post: {
        summary: "최초 관리자 계정 생성 (users가 비어 있을 때만)",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string", minLength: 8 },
                  name: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": json("glossary_session 쿠키를 Set-Cookie로 내려준다", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "403": errorResponse("forbidden — 이미 초기 설정이 끝났다"),
        },
      },
    },
    "/auth/login": {
      post: {
        summary: "세션 쿠키 발급",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": json("glossary_session 쿠키를 Set-Cookie로 내려준다", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized — 계정 없음과 비밀번호 불일치를 구분하지 않는다"),
        },
      },
    },
    "/auth/register": {
      // R131: 개방 가입. security: []는 "인증 없이 부른다"는 뜻이다 — 계정을
      // 만드는 창구라 세션도 API 키도 없다.
      post: {
        summary: "계정 만들기 (누구나)",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string", minLength: 8 },
                  name: { type: "string", description: "비우면 이메일이 표시 이름이 된다" },
                },
              },
            },
          },
        },
        responses: {
          "200": json("계정을 만들고 glossary_session 쿠키를 Set-Cookie로 내려준다", { type: "object" }),
          "400": errorResponse("validation_failed — 이메일 형식 또는 8자 미만 비밀번호"),
          "403": errorResponse("forbidden — 계정이 하나도 없다. /setup으로 관리자를 먼저 만든다"),
          "409": errorResponse("email_taken — 이미 가입된 이메일(대소문자 무시)"),
        },
      },
    },
    "/auth/logout": {
      // 상태를 바꾸므로 POST다. GET으로 만들면 출처 검증과 SameSite=Lax 쿠키를
      // 사용하는 CSRF 방어가 무너진다.
      post: {
        summary: "세션 폐기",
        responses: { "200": json("쿠키를 만료시킨다", { type: "object" }) },
      },
    },
    "/admin/users": {
      get: {
        summary: "관리자용 사용자 목록",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("사용자와 활성 세션 수", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      post: {
        summary: "에이전트 계정 생성과 API 키 발급",
        description:
          "비밀번호 로그인 없이 API 키로만 쓰는 편집자 계정을 만든다. 용어를 관리할 수 있도록 read/write/validate scope를 받는다. 평문 키는 생성 응답에서만 확인할 수 있다.",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name"],
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 100, description: "관리자 패널에서 구분할 에이전트 이름" },
                },
                additionalProperties: false,
              },
            },
          },
        },
        responses: {
          "201": json("생성된 계정과 한 번만 표시되는 평문 API 키", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "사용자 역할 일괄 변경",
        description:
          "선택한 사용자들의 역할을 한 트랜잭션으로 바꾼다. 본인 강등, 에이전트의 관리자 지정, 관리자가 0명이 되는 변경이 하나라도 섞이면 아무도 바뀌지 않는다.",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids", "role"],
                properties: {
                  ids: { type: "array", minItems: 1, maxItems: 500, items: { type: "string", format: "uuid" } },
                  role: { type: "string", enum: ["admin", "editor", "viewer"] },
                },
                additionalProperties: false,
              },
            },
          },
        },
        responses: {
          "200": json("실제로 역할이 바뀐 사용자 id 목록(changed)", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found — 선택한 사용자 중 없는 계정이 있다"),
          "409": errorResponse("operation_conflict — 본인 강등·에이전트 관리자 지정·마지막 관리자"),
        },
      },
    },
    "/admin/exports/terms": {
      get: {
        summary: "전체 용어집 읽기 전용 스냅샷 다운로드",
        description:
          "관리자 세션으로만 현재 서버의 용어·표기·분류·관계를 JSON 스냅샷으로 내려받는다. " +
          "이 형식은 일반 POST /import에서 거부되며 자동 복원하지 않는다.",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("다운로드 가능한 읽기 전용 용어집 스냅샷", {
            type: "object",
            required: ["format", "version", "readOnly", "exportedAt", "counts", "data"],
            properties: {
              format: { type: "string", const: "geniuskey.glossary.snapshot" },
              version: { type: "integer", const: 1 },
              readOnly: { type: "boolean", const: true },
              exportedAt: { type: "string", format: "date-time" },
              counts: { type: "object" },
              data: { type: "object" },
            },
          }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/exports/wiki": {
      get: {
        summary: "전체 위키 읽기 전용 스냅샷 다운로드",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("위키·용어 링크·첨부가 포함된 읽기 전용 스냅샷", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/sync": {
      get: {
        summary: "서버 간 동기화 상태 조회",
        description:
          "이 서버의 동기화 식별자, 최근 내보낸 번들, 가져온 출처 서버별 마지막 적용 결과를 돌려준다.",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ instanceId, label, exports[], sources[] }", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      delete: {
        summary: "출처 서버와의 동기화 연결 해제",
        description: "추적 기록만 지운다. 이미 들어온 용어·위키는 남고 이후로는 이 서버의 데이터로 취급한다.",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "source", in: "query", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          "204": { description: "연결 해제됨" },
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/admin/sync/export": {
      get: {
        summary: "동기화 번들 내보내기",
        description:
          "용어·표기·분류·승인된 관계·위키·첨부 이미지를 gzip JSON 번들로 내려받는다. " +
          "incremental은 기준 번들(base, 생략 시 직전 내보내기) 이후 달라진 항목만 싣지만 manifest는 항상 전체다.",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "mode", in: "query", schema: { type: "string", enum: ["full", "incremental"], default: "full" } },
          { name: "base", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "label", in: "query", schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "application/gzip 동기화 번들", content: { "application/gzip": { schema: { type: "string", format: "binary" } } } },
          "400": errorResponse("validation_failed — 기준 번들 없음 등"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/sync/import": {
      post: {
        summary: "동기화 번들 가져오기",
        description:
          "요청 본문에 번들 파일을 그대로 싣는다. 기본은 dryRun=true(적용하지 않고 결과만 계산). " +
          "localEdits=keep이면 마지막 동기화 이후 이 서버에서 고친 항목을 덮지 않는다.",
        security: [{ sessionCookie: [] }],
        parameters: [
          { name: "dryRun", in: "query", schema: { type: "boolean", default: true } },
          { name: "localEdits", in: "query", schema: { type: "string", enum: ["source", "keep"], default: "source" } },
        ],
        requestBody: {
          required: true,
          content: { "application/gzip": { schema: { type: "string", format: "binary" } } },
        },
        responses: {
          "200": json("{ report } — 항목별 생성·수정·삭제 수와 충돌·누락 목록", { type: "object" }),
          "400": errorResponse("validation_failed — 번들 형식 오류"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
          "409": errorResponse("operation_conflict — 자기 번들 또는 이미 더 최신 번들이 적용됨"),
          "413": errorResponse("payload_too_large"),
        },
      },
    },
    "/admin/home-content": {
      get: {
        summary: "홈 첫 화면 소개 문구 조회",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ settings: { eyebrow, title, description } }", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "홈 첫 화면 소개 문구 수정",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["eyebrow", "title", "description"],
                additionalProperties: false,
                properties: {
                  eyebrow: { type: "string", minLength: 1, maxLength: 48 },
                  title: { type: "string", minLength: 1, maxLength: 120 },
                  description: { type: "string", minLength: 1, maxLength: 280 },
                },
              },
            },
          },
        },
        responses: {
          "200": json("저장된 홈 문구", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/home-mode": {
      get: {
        summary: "홈 첫 화면 입력 방식 조회",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ mode: search | chat }", { type: "object", properties: { mode: { type: "string", enum: ["search", "chat"] } } }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "홈 첫 화면 입력 방식 수정",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["mode"],
                additionalProperties: false,
                properties: { mode: { type: "string", enum: ["search", "chat"] } },
              },
            },
          },
        },
        responses: {
          "200": json("저장된 홈 입력 방식", { type: "object", properties: { mode: { type: "string", enum: ["search", "chat"] } } }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/brand": {
      get: {
        summary: "워크스페이스 대표 색 조회",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json(`{ preset: ${workspaceBrandPresets.join(" | ")} }`, { type: "object", properties: { preset: { type: "string", enum: [...workspaceBrandPresets] } } }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "워크스페이스 대표 색 수정",
        description: "설치 전체의 브랜드 색 프리셋을 바꿉니다. 모든 사용자에게 같은 색이 적용됩니다.",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["preset"],
                additionalProperties: false,
                properties: { preset: { type: "string", enum: [...workspaceBrandPresets] } },
              },
            },
          },
        },
        responses: {
          "200": json("저장된 대표 색", { type: "object", properties: { preset: { type: "string", enum: [...workspaceBrandPresets] } } }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/menu-settings": {
      get: {
        summary: "사이드바 메뉴 표시 설정 조회",
        description: "워크스페이스 전체에 적용되는 메뉴 표시 여부를 조회한다. 용어집 시트 메뉴는 항상 활성화된다.",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ settings: { ...menu visibility flags } }", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "사이드바 메뉴 표시 설정 수정",
        description: "워크스페이스 전체의 부가 메뉴 표시 여부를 수정한다. 용어집 시트 메뉴는 끌 수 없다.",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: [
                  "contribute",
                  "leaderboard",
                  "check",
                  "field-completion",
                  "sheet",
                  "classifications",
                  "graph",
                  "chat",
                  "meetings",
                  "wiki",
                  "api",
                  "import",
                  "statistics",
                ],
                additionalProperties: false,
                properties: {
                  contribute: { type: "boolean" },
                  leaderboard: { type: "boolean" },
                  check: { type: "boolean" },
                  "field-completion": { type: "boolean" },
                  sheet: { type: "boolean", const: true },
                  classifications: { type: "boolean" },
                  graph: { type: "boolean" },
                  chat: { type: "boolean" },
                  meetings: { type: "boolean" },
                  wiki: { type: "boolean" },
                  api: { type: "boolean" },
                  import: { type: "boolean" },
                  statistics: { type: "boolean" },
                  homeMode: { type: "string", enum: ["search", "chat"] },
                  brandPreset: { type: "string", enum: [...workspaceBrandPresets] },
                },
              },
            },
          },
        },
        responses: {
          "200": json("저장된 메뉴 표시 설정", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/term-quality": {
      get: {
        summary: "용어 작성 수준 조회",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ settings: { definitionMinChars, bodyMinChars } }", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      post: {
        summary: "저장하지 않고 콘텐츠 완성도 최소 길이 변경 영향을 미리 계산",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: {
            type: "object",
            required: ["definitionMinChars", "bodyMinChars"],
            additionalProperties: false,
            properties: {
              definitionMinChars: { type: "integer", minimum: 0, maximum: 10000 },
              bodyMinChars: { type: "integer", minimum: 0, maximum: 10000 },
            },
          } } },
        },
        responses: {
          "200": json("프로필별 충족 현황 미리보기", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "용어 작성 수준 수정",
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["definitionMinChars", "bodyMinChars"],
                additionalProperties: false,
                properties: {
                  definitionMinChars: { type: "integer", minimum: 0, maximum: 10000 },
                  bodyMinChars: { type: "integer", minimum: 0, maximum: 10000 },
                },
              },
            },
          },
        },
        responses: {
          "200": json("저장된 용어 작성 수준", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/term-definitions": {
      get: {
        summary: "본문은 있고 한줄 정의가 없는 용어의 LLM 검토 대기열 조회",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ items, total }", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      post: {
        summary: "용어 본문을 근거로 한줄 정의 제안을 생성하고 리비전별로 캐시",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId"],
          additionalProperties: false,
          properties: { termId: { type: "string", format: "uuid" }, force: { type: "boolean", default: false } },
        } } } },
        responses: {
          "200": json("{ suggestion }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "409": errorResponse("ai_not_enabled 또는 operation_conflict"),
          "422": errorResponse("본문 근거 부족"),
          "502": errorResponse("ai_provider_error"),
        },
      },
      patch: {
        summary: "관리자가 검토한 한줄 정의 한 건 승인",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "definitionMd", "expectedRevision"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            definitionMd: { type: "string", minLength: 1, maxLength: 1000 },
            expectedRevision: { type: "integer", minimum: 1 },
          },
        } } } },
        responses: {
          "200": json("승인 결과", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "409": errorResponse("revision_conflict 또는 operation_conflict"),
        },
      },
    },
    "/admin/ai-config": {
      get: {
        summary: "관리자용 AI 연결 설정 조회 (비밀값은 마스킹)",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("API 키 존재 여부와 custom header 이름만 포함한 설정", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "Gemini, OpenAI-compatible 또는 Ollama 연결 설정 저장",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["enabled", "autoReviewEnabled", "provider", "baseUrl", "model", "customHeaders"],
          additionalProperties: false,
          properties: {
            enabled: { type: "boolean" },
            autoReviewEnabled: { type: "boolean", description: "정리 대기 용어의 수정 제안을 백그라운드에서 미리 생성" },
            provider: { type: "string", enum: ["gemini", "openai_compatible", "ollama"] },
            baseUrl: { type: "string", format: "uri", maxLength: 2000 },
            model: { type: "string", minLength: 1, maxLength: 200 },
            apiKey: { type: ["string", "null"], description: "생략·빈 문자열이면 기존 값 유지, null이면 삭제" },
            customHeaders: { type: "array", maxItems: 20, items: { type: "object", required: ["name", "value"], properties: { name: { type: "string" }, value: { type: "string" } } } },
          },
        } } } },
        responses: {
          "200": json("저장된 마스킹 설정", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/ai-config/test": {
      post: {
        summary: "저장된 AI 설정으로 연결 시험",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("연결됨", { type: "object", properties: { ok: { type: "boolean" } } }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
          "502": errorResponse("ai_provider_error"),
        },
      },
    },
    "/admin/ai-config/models": {
      post: {
        summary: "저장된 값과 관리자 입력을 이용해 선택 가능한 AI 모델 조회",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["provider", "baseUrl", "customHeaders"],
          additionalProperties: false,
          properties: {
            provider: { type: "string", enum: ["gemini", "openai_compatible", "ollama"] },
            baseUrl: { type: "string", format: "uri", maxLength: 2000 },
            apiKey: { type: ["string", "null"], description: "생략·빈 문자열이면 저장된 키 사용" },
            customHeaders: { type: "array", maxItems: 20, items: { type: "object", required: ["name", "value"], properties: { name: { type: "string" }, value: { type: "string" }, configured: { type: "boolean" } } } },
          },
        } } } },
        responses: {
          "200": json("선택 가능한 모델 ID와 표시 이름", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
          "502": errorResponse("ai_provider_error"),
        },
      },
    },
    "/admin/ai-observability": {
      get: {
        summary: "최근 AI 호출·실패·지연·토큰과 RAG/검토 큐 상태 조회",
        description: "프롬프트·응답 원문과 비밀값은 저장하거나 반환하지 않고 운영 집계만 제공한다.",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "hours", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 720, default: 24 } }],
        responses: {
          "200": json("AI 운영 집계와 큐 상태", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/rag-config": {
      get: {
        summary: "관리자용 RAG·Embedding·Reranker 설정과 색인 상태 조회",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("비밀값을 제외한 RAG 설정과 현재 색인 통계", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
      patch: {
        summary: "Embedding/Reranker API와 RAG 청크 설정 저장",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["enabled", "embeddingProvider", "embeddingBaseUrl", "embeddingModel", "embeddingCustomHeaders", "rerankerEnabled", "rerankerProvider", "rerankerBaseUrl", "rerankerModel", "rerankerCustomHeaders", "chunkSize", "chunkOverlap", "topK"],
          additionalProperties: false,
          properties: {
            enabled: { type: "boolean" },
            chatEnabled: { type: "boolean", description: "챗봇이 Embedding 기반 하이브리드 검색을 보조로 사용할지 여부" },
            embeddingProvider: { type: "string", enum: ["openai_compatible", "gemini"] },
            embeddingBaseUrl: { type: "string", format: "uri", maxLength: 2000 },
            embeddingModel: { type: "string", minLength: 1, maxLength: 200 },
            embeddingApiKey: { type: ["string", "null"], description: "생략·빈 문자열이면 기존 값 유지, null이면 삭제" },
            embeddingCustomHeaders: { type: "array", maxItems: 20, items: { type: "object", required: ["name", "value"], properties: { name: { type: "string" }, value: { type: "string" }, configured: { type: "boolean" } } } },
            rerankerEnabled: { type: "boolean" },
            rerankerProvider: { type: "string", enum: ["cohere_compatible", "openai_compatible"] },
            rerankerBaseUrl: { type: "string", format: "uri", maxLength: 2000 },
            rerankerModel: { type: "string", minLength: 1, maxLength: 200 },
            rerankerApiKey: { type: ["string", "null"], description: "생략·빈 문자열이면 기존 값 유지, null이면 삭제" },
            rerankerCustomHeaders: { type: "array", maxItems: 20, items: { type: "object", required: ["name", "value"], properties: { name: { type: "string" }, value: { type: "string" }, configured: { type: "boolean" } } } },
            chunkSize: { type: "integer", minimum: 400, maximum: 8000 },
            chunkOverlap: { type: "integer", minimum: 0, maximum: 2000 },
            topK: { type: "integer", minimum: 1, maximum: 50 },
          },
        } } } },
        responses: {
          "200": json("저장된 설정과 재색인 대기 수", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
        },
      },
    },
    "/admin/rag-config/models": {
      post: {
        summary: "OpenAI-compatible RAG 서버의 Embedding/Reranker 모델 목록 조회",
        description: "공용 /v1/models 목록에서 Embedding은 ID에 embed, Reranker는 ID에 reranker가 포함된 모델만 반환한다. 설정은 저장하지 않는다.",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["endpoint", "baseUrl", "customHeaders"],
          additionalProperties: false,
          properties: {
            endpoint: { type: "string", enum: ["embedding", "reranker"] },
            provider: { type: "string", enum: ["openai_compatible"], description: "생략 가능하며 현재 OpenAI-compatible만 지원" },
            baseUrl: { type: "string", format: "uri", maxLength: 2000 },
            apiKey: { type: ["string", "null"], description: "생략·빈 문자열이면 저장된 값 유지, null이면 저장된 키를 사용하지 않음" },
            customHeaders: { type: "array", maxItems: 20, items: { type: "object", required: ["name", "value"], properties: { name: { type: "string" }, value: { type: "string" }, configured: { type: "boolean" } } } },
          },
        } } } },
        responses: {
          "200": json("필터링된 모델 목록", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
          "502": errorResponse("rag_provider_error"),
          "503": errorResponse("rag_not_ready"),
        },
      },
    },
    "/admin/rag-config/reindex": {
      post: {
        summary: "전체 용어집을 RAG 색인 대기열에 넣는다",
        security: [{ sessionCookie: [] }],
        responses: {
          "202": json("대기열에 들어간 용어 수", { type: "object", properties: { ok: { type: "boolean" }, queued: { type: "integer" } } }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
          "503": errorResponse("rag_not_ready"),
        },
      },
    },
    "/admin/rag-config/test": {
      post: {
        summary: "저장된 Embedding/Reranker 설정으로 연결 시험",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("연결됨", { type: "object", properties: { ok: { type: "boolean" }, embedding: { type: "boolean" }, reranker: { type: "boolean" } } }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능"),
          "502": errorResponse("rag_provider_error"),
          "503": errorResponse("rag_not_ready"),
        },
      },
    },
    "/admin/categories": {
      get: {
        summary: "업무 분류 목록과 사용 건수 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "200": json("{ categories }", { type: "object" }),
          "401": errorResponse("unauthorized"),
        },
      },
      post: {
        summary: "업무 분류 추가",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["labelKo"], additionalProperties: false, properties: { labelKo: { type: "string", minLength: 1, maxLength: 60, description: "기본 표시 이름" }, labelEn: { type: ["string", "null"], maxLength: 60, description: "선택 영문 이름" } } } } } },
        responses: {
          "201": json("{ category }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "409": errorResponse("operation_conflict — 같은 이름이 이미 있음"),
        },
      },
      patch: {
        summary: "업무 분류 표시 순서 변경",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["keys"], additionalProperties: false, properties: { keys: { type: "array", items: { type: "string" } } } } } } },
        responses: {
          "200": json("{ ok: true }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "409": errorResponse("operation_conflict — 목록이 변경됨"),
        },
      },
    },
    "/admin/categories/{key}": {
      parameters: [{ name: "key", in: "path", required: true, schema: { type: "string", maxLength: 64 } }],
      patch: {
        summary: "업무 분류 표시 이름 변경",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["labelKo"], additionalProperties: false, properties: { labelKo: { type: "string", minLength: 1, maxLength: 60, description: "기본 표시 이름" }, labelEn: { type: ["string", "null"], maxLength: 60, description: "선택 영문 이름" } } } } } },
        responses: {
          "200": json("{ ok: true }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "404": errorResponse("not_found"),
          "409": errorResponse("operation_conflict"),
        },
      },
      delete: {
        summary: "업무 분류 삭제 (사용 중인 분류는 관리자만 가능)",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "204": { description: "삭제됨" },
          "404": errorResponse("not_found"),
          "403": errorResponse("forbidden — 사용 중인 분류는 관리자만 삭제 가능"),
        },
      },
    },
    "/admin/domains": {
      get: {
        summary: "도메인 목록과 사용 건수 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "200": json("{ domains }", { type: "object" }),
          "401": errorResponse("unauthorized"),
        },
      },
      post: {
        summary: "도메인 추가",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["label"], additionalProperties: false, properties: { label: { type: "string", minLength: 1, maxLength: 100 }, labelEn: { type: ["string", "null"], maxLength: 100 } } } } } },
        responses: {
          "201": json("{ domain }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "409": errorResponse("operation_conflict — 같은 이름이 이미 있음"),
        },
      },
      patch: {
        summary: "도메인 표시 순서 변경",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["keys"], additionalProperties: false, properties: { keys: { type: "array", items: { type: "string" } } } } } } },
        responses: {
          "200": json("{ ok: true }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "409": errorResponse("operation_conflict — 목록이 변경됨"),
        },
      },
    },
    "/admin/domains/{key}": {
      parameters: [{ name: "key", in: "path", required: true, schema: { type: "string", maxLength: 64 } }],
      patch: {
        summary: "도메인 이름 또는 고유 팔레트 색상 변경",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", minProperties: 1, additionalProperties: false, properties: { label: { type: "string", minLength: 1, maxLength: 100 }, labelEn: { type: ["string", "null"], maxLength: 100 }, color: { type: "string", pattern: "^p(?:[0-6][0-9]|7[01])$", description: "72색 도메인 팔레트 키. 다른 도메인과 중복될 수 없습니다." } } } } } },
        responses: {
          "200": json("{ ok: true }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "404": errorResponse("not_found"),
          "409": errorResponse("operation_conflict"),
        },
      },
      delete: {
        summary: "도메인 삭제 (사용 중인 도메인은 관리자만 가능)",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "204": { description: "삭제됨" },
          "404": errorResponse("not_found"),
          "403": errorResponse("forbidden — 사용 중인 도메인은 관리자만 삭제 가능"),
        },
      },
    },
    "/admin/users/{id}": {
      patch: {
        summary: "사용자 역할 변경",
        description: "API 전용 에이전트는 관리자로 승격할 수 없으며 마지막 사람 관리자도 보호한다.",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["role"],
                properties: { role: { type: "string", enum: ["admin", "editor", "viewer"] } },
                additionalProperties: false,
              },
            },
          },
        },
        responses: {
          "200": json("변경됨", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
          "409": errorResponse("operation_conflict — 자기 역할 변경 차단"),
        },
      },
    },
    "/admin/users/{id}/keys": {
      post: {
        summary: "에이전트 API 키 교체",
        description: "기존 키를 모두 폐기하고 새 키를 한 번만 반환한다. 뷰어 에이전트는 read/validate scope만 받는다.",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          "201": json("{ revoked, key: { id, name, prefix, scopes, token } }", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능, 에이전트 계정만 관리 가능"),
          "404": errorResponse("not_found"),
        },
      },
      delete: {
        summary: "에이전트의 모든 API 키 폐기",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          "200": json("{ revoked, key: null } — 반복 폐기도 성공", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만 사용 가능, 에이전트 계정만 관리 가능"),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/admin/users/{id}/sessions": {
      delete: {
        summary: "사용자의 모든 로그인 세션 종료",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          "200": json("종료한 세션 수", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
          "409": errorResponse("operation_conflict — 자기 세션 종료 차단"),
        },
      },
    },
    "/keys": {
      get: {
        summary: "API 키 목록 (비밀값은 돌려주지 않는다)",
        responses: { "200": json("키 목록", { type: "array", items: { type: "object" } }) },
      },
      post: {
        summary: "API 키 발급 — 평문 비밀값은 이 응답에서만 볼 수 있다",
        responses: {
          "201": json("glk_<prefix>_<secret>", { type: "object" }),
          "400": errorResponse("validation_failed"),
        },
      },
    },
    "/keys/{id}": {
      delete: {
        summary: "API 키 폐기",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "204": { description: "폐기됨" }, "404": errorResponse("not_found") },
      },
    },
    // R132: SSO 설정 창구. 관리자 세션만 쓸 수 있고 저장된 클라이언트 시크릿은
    // 어떤 응답에도 담기지 않는다(hasClientSecret 불리언만 내려간다).
    "/sso": {
      get: {
        summary: "SSO 설정 조회 — 시크릿 대신 hasClientSecret, IdP에 등록할 redirectUri 포함",
        responses: {
          "200": json("{ sso, redirectUri }", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만"),
        },
      },
      put: {
        summary: "SSO 설정 저장 — clientSecret은 빈 문자열이면 유지, null이면 삭제",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  mode: { type: "string", enum: ["disabled", "oidc", "oauth2", "oauth2-proxy"] },
                  enabled: { type: "boolean" },
                  passwordLoginEnabled: { type: "boolean" },
                  protocol: { type: "string", enum: ["oidc", "oauth2"] },
                  buttonLabel: { type: "string" },
                  issuer: { type: "string" },
                  jwksUri: { type: "string" },
                  authorizationEndpoint: { type: "string" },
                  tokenEndpoint: { type: "string" },
                  userinfoEndpoint: { type: "string" },
                  clientId: { type: "string" },
                  clientSecret: { type: ["string", "null"] },
                  scopes: { type: "array", items: { type: "string" } },
                  tokenAuthMethod: { type: "string", enum: ["client_secret_post", "client_secret_basic"] },
                  baseUrl: { type: "string" },
                  // 회사마다 이름이 달라서(name / displayName / preferred_username)
                  // 후보를 순서대로 받는다 — 값이 있는 첫 후보를 쓴다.
                  subjectClaims: { type: "array", items: { type: "string" } },
                  emailClaims: { type: "array", items: { type: "string" } },
                  nameClaims: { type: "array", items: { type: "string" } },
                  groupClaims: { type: "array", items: { type: "string" } },
                  allowedGroups: { type: "array", items: { type: "string" } },
                  adminGroups: { type: "array", items: { type: "string" } },
                  editorGroups: { type: "array", items: { type: "string" } },
                  autoCreate: { type: "boolean" },
                },
              },
            },
          },
        },
        responses: {
          "200": json("{ sso, redirectUri }", { type: "object" }),
          "400": errorResponse("validation_failed — 켜기에 필요한 값이 비었으면 details.problems"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만"),
        },
      },
    },
    "/sso/discover": {
      post: {
        summary: "OIDC/OAuth 2.0 발견 문서를 읽어 엔드포인트와 JWKS URI를 채운다",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["issuer"],
                properties: {
                  issuer: { type: "string" },
                  protocol: { type: "string", enum: ["oidc", "oauth2"], default: "oidc" },
                },
              },
            },
          },
        },
        responses: {
          "200": json("{ discovery }", { type: "object" }),
          "400": errorResponse("validation_failed — 발견 문서를 읽지 못함"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만"),
        },
      },
    },
    "/sso/proxy-check": {
      get: {
        summary: "관리자 요청에 실제 도착한 OAuth2-proxy 헤더와 신뢰 상태 확인",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": json("{ proxyHeaders: { authMode, trusted, detected, headerNames, identity } }", {
            type: "object",
          }),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 관리자만"),
        },
      },
    },
    "/contributions/review-queue": {
      get: {
        summary: "AI 작업의 상태와 용어 목록 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [
          { name: "status", in: "query", required: false, schema: { type: "string", enum: ["all", "attention", "active", "ready", "failed"], default: "all" } },
          { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        ],
        responses: {
          "200": json("AI 작업 건수와 필터링된 항목", { type: "object" }),
          "401": errorResponse("unauthorized"),
        },
      },
      post: {
        summary: "AI 작업을 요청하거나 대기 작업을 재개",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          oneOf: [
            {
              type: "object",
              required: ["action"],
              additionalProperties: false,
              properties: {
                action: { type: "string", enum: ["resume"] },
              },
            },
            {
              type: "object",
              required: ["termId", "revision"],
              additionalProperties: false,
              properties: {
                termId: { type: "string", format: "uuid" },
                revision: { type: "integer", minimum: 1 },
              },
            },
            {
              type: "object",
              required: ["items"],
              additionalProperties: false,
              properties: {
                items: {
                  type: "array",
                  minItems: 1,
                  maxItems: 60,
                  items: {
                    type: "object",
                    required: ["termId", "revision"],
                    additionalProperties: false,
                    properties: {
                      termId: { type: "string", format: "uuid" },
                      revision: { type: "integer", minimum: 1 },
                    },
                  },
                },
              },
            },
          ],
        } } } },
        responses: {
          "202": json("검토 큐 등록됨", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("term_not_found"),
          "409": errorResponse("operation_conflict 또는 revision_conflict"),
          "503": errorResponse("ai_not_enabled"),
        },
      },
    },
    "/contributions/term-definitions": {
      get: {
        summary: "본문은 있고 한줄 정의가 없는 용어의 LLM 검토 대기열 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "200": json("{ items, total }", { type: "object" }),
          "401": errorResponse("unauthorized"),
        },
      },
      post: {
        summary: "용어 본문을 근거로 한줄 정의 제안을 생성하고 리비전별로 캐시",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId"],
          additionalProperties: false,
          properties: { termId: { type: "string", format: "uuid" }, force: { type: "boolean", default: false } },
        } } } },
        responses: {
          "200": json("{ suggestion }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "409": errorResponse("ai_not_enabled 또는 operation_conflict"),
          "422": errorResponse("본문 근거 부족"),
          "502": errorResponse("ai_provider_error"),
        },
      },
      patch: {
        summary: "한줄 정의 한 건 승인",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "definitionMd", "expectedRevision"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            definitionMd: { type: "string", minLength: 1, maxLength: 1000 },
            expectedRevision: { type: "integer", minimum: 1 },
          },
        } } } },
        responses: {
          "200": json("승인 결과", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("term_not_found"),
          "409": errorResponse("revision_conflict 또는 operation_conflict"),
        },
      },
    },
    "/contributions/classifications": {
      post: {
        summary: "비어 있는 도메인 또는 업무 분류의 AI 추천 생성",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "kind", "expectedRevision"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            kind: { type: "string", enum: ["domain", "category"] },
            expectedRevision: { type: "integer", minimum: 1 },
            force: { type: "boolean", default: false, description: "승인 전 저장된 동일 리비전 추천을 무시하고 다시 생성" },
          },
        } } } },
        responses: {
          "200": json("{ suggestion } 또는 근거가 부족하면 suggestion=null", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("term_not_found"),
          "409": errorResponse("revision_conflict 또는 operation_conflict"),
          "503": errorResponse("ai_not_enabled"),
        },
      },
    },
    "/contributions/identity-review": {
      post: {
        summary: "대표명·확장명·추가 표기의 AI 정비 제안 생성",
        description: "현재 용어의 대표 영문·국문, 영문·국문 확장명, 별칭·약어·표기 종류를 용어집 근거와 비교합니다. 약어와 영문 확장명의 머리글자 대응은 규칙으로 판정하지 않으며, nameKo는 공식 국문 표기가 있을 때만, fullNameKo는 국문 대표명이 약어일 때만 제안합니다. 제안은 저장하지 않으며 사람의 승인 전까지 현재 값을 보존합니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "expectedRevision"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            expectedRevision: { type: "integer", minimum: 1 },
            force: { type: "boolean", default: false, description: "승인 전 저장된 동일 리비전 제안을 무시하고 다시 생성" },
          },
        } } } },
        responses: {
          "200": json("{ review }: 표기 정비 findings, suggestions, uncertainties", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("term_not_found"),
          "409": errorResponse("revision_conflict"),
          "502": errorResponse("ai_provider_error"),
          "503": errorResponse("ai_not_enabled"),
        },
      },
      patch: {
        summary: "AI 표기 정비 제안 승인",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "revision", "suggestionId"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            revision: { type: "integer", minimum: 1 },
            suggestionId: { type: "string", minLength: 1, maxLength: 300 },
            value: { description: "사람이 수정한 문자열 또는 추가 표기 객체(선택)" },
          },
        } } } },
        responses: {
          "200": json("{ ok, revision, review, candidate }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "409": errorResponse("revision_conflict 또는 operation_conflict"),
        },
      },
      delete: {
        summary: "AI 표기 정비 제안 거절",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "revision", "suggestionId"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            revision: { type: "integer", minimum: 1 },
            suggestionId: { type: "string", minLength: 1, maxLength: 300 },
          },
        } } } },
        responses: {
          "204": { description: "제안이 거절됨" },
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "409": errorResponse("operation_conflict"),
        },
      },
    },
    "/contributions/alias-suggestions": {
      post: {
        summary: "별칭이 없는 다음 용어 묶음에 AI 별칭 제안 받기",
        description: "아직 묻지 않은 용어를 10개까지 골라 묻고 결과를 저장합니다. unasked가 0이 될 때까지 되풀이해 호출합니다. 제안은 승인 전까지 용어에 반영되지 않습니다. 진행 중인 요청이 있으면 그 결과를 함께 받습니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "200": json("{ asked, unasked, items }: 물어본 용어 수, 남은 용어 수, 새 제안", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "502": errorResponse("ai_provider_error"),
          "503": errorResponse("ai_not_enabled"),
        },
      },
      patch: {
        summary: "AI 별칭 제안 일괄 승인",
        description: "용어마다 따로 저장하므로 일부가 실패해도 200이며, 결과는 항목별 ok로 확인합니다. 한 용어의 별칭은 한 항목에 모읍니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["items"],
          additionalProperties: false,
          properties: { items: { type: "array", minItems: 1, maxItems: 100, items: {
            type: "object",
            required: ["termId", "expectedRevision", "aliases"],
            additionalProperties: false,
            properties: {
              termId: { type: "string", format: "uuid" },
              expectedRevision: { type: "integer", minimum: 1 },
              aliases: { type: "array", minItems: 1, maxItems: 10, items: {
                type: "object",
                required: ["proposal", "text", "kind"],
                additionalProperties: false,
                properties: {
                  proposal: { type: "string", minLength: 1, maxLength: 500, description: "제안받은 원래 표기" },
                  text: { type: "string", minLength: 1, maxLength: 500, description: "저장할 표기" },
                  kind: { type: "string", enum: ["alias", "abbreviation"] },
                },
              } },
            },
          } } },
        } } } },
        responses: {
          "200": json("{ results }: 항목별 termId, ok와 revision 또는 error(code, message)", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
        },
      },
      delete: {
        summary: "AI 별칭 제안 제외",
        description: "용어 값과 리비전은 바뀌지 않으며, 제외한 표기는 같은 용어에 다시 제안하지 않습니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["items"],
          additionalProperties: false,
          properties: { items: { type: "array", minItems: 1, maxItems: 100, items: {
            type: "object",
            required: ["termId", "texts"],
            additionalProperties: false,
            properties: { termId: { type: "string", format: "uuid" }, texts: { type: "array", minItems: 1, maxItems: 10, items: { type: "string", minLength: 1, maxLength: 500 } } },
          } } },
        } } } },
        responses: {
          "204": { description: "제외됨" },
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
        },
      },
    },
    "/contributions/parenthetical-names": {
      patch: {
        summary: "괄호가 든 대표 표기를 이름과 별칭으로 일괄 분리",
        description: "`개구수(NA)` 같은 nameEn·nameKo에서 괄호를 떼고 요청한 표기를 별칭이나 약어로 추가합니다. 새 이름은 서버가 현재 값에서 계산합니다. 용어마다 따로 저장하므로 일부가 실패해도 200이며, 결과는 항목별 ok로 확인합니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["items"],
          additionalProperties: false,
          properties: { items: { type: "array", minItems: 1, maxItems: 100, description: "termId는 중복될 수 없습니다.", items: {
            type: "object",
            required: ["termId", "expectedRevision", "aliases"],
            additionalProperties: false,
            properties: {
              termId: { type: "string", format: "uuid" },
              expectedRevision: { type: "integer", minimum: 1 },
              aliases: { type: "array", maxItems: 4, description: "추가할 표기. 비우면 이름만 정리합니다.", items: {
                type: "object",
                required: ["text", "kind"],
                additionalProperties: false,
                properties: { text: { type: "string", minLength: 1, maxLength: 500 }, kind: { type: "string", enum: ["alias", "abbreviation"] } },
              } },
            },
          } } },
        } } } },
        responses: {
          "200": json("{ results }: 항목별 termId, ok와 revision 또는 error(code, message)", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
        },
      },
      delete: {
        summary: "괄호를 이름의 일부로 유지",
        description: "용어 값과 리비전은 바꾸지 않고 정리 목록에서만 뺍니다. 이름이 바뀌기 전까지 유지됩니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "expectedRevision"],
          additionalProperties: false,
          properties: { termId: { type: "string", format: "uuid" }, expectedRevision: { type: "integer", minimum: 1 } },
        } } } },
        responses: {
          "204": { description: "괄호 유지로 기록됨" },
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("term_not_found"),
          "409": errorResponse("revision_conflict"),
        },
      },
    },
    "/contributions/suggestion-dispositions": {
      post: {
        summary: "AI 제안의 공용 숨김·보류 또는 개인 저장 상태 기록",
        description: "dismissed와 deferred는 현재 생성기 버전의 공용 판단으로 저장하고, saved는 로그인한 사용자만 개인 작업으로 저장합니다. 용어 리비전이 바뀌면 상태는 적용되지 않습니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "revision", "feature", "suggestionId", "generatorVersion", "disposition"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            revision: { type: "integer", minimum: 1 },
            feature: { type: "string", enum: ["agent", "identity", "definition", "classification", "duplicate"] },
            suggestionId: { type: "string", minLength: 1, maxLength: 300 },
            generatorVersion: { type: "integer", minimum: 1 },
            disposition: { type: "string", enum: ["dismissed", "deferred", "saved"] },
            reason: { type: "string", maxLength: 500 },
            payload: { type: "object", additionalProperties: true },
          },
        } } } },
        responses: {
          "200": json("{ ok, decision }: 저장된 상태의 id, disposition, scope", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("term_not_found"),
          "409": errorResponse("revision_conflict 또는 operation_conflict"),
        },
      },
      delete: {
        summary: "내 작업에서 AI 제안 제거",
        description: "개인 저장(saved) 상태만 해당 사용자 본인이 제거할 수 있습니다. 제거하면 원래 AI 작업 목록에서 다시 검토할 수 있습니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["decisionId"],
          additionalProperties: false,
          properties: { decisionId: { type: "string", format: "uuid" } },
        } } } },
        responses: {
          "204": { description: "내 작업에서 제거됨" },
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "409": errorResponse("operation_conflict"),
        },
      },
    },
    "/contributions/duplicates": {
      get: {
        summary: "중복 후보 쌍 및 검토 상태 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", minimum: 1 }, description: "페이지당 30개" },
          { name: "status", in: "query", schema: { type: "string", enum: ["pending", "uncertain", "different", "all"], default: "pending" }, description: "검토 상태 필터" },
        ],
        responses: { "200": json("{ items, page, counts }: 후보 쌍은 left/right와 signals, decision, 양쪽 revision을 포함", { type: "object" }), "401": errorResponse("unauthorized") },
      },
      post: {
        summary: "기존 용어 또는 가져오기 행의 동일 개념 AI 검토",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", oneOf: [
          { required: ["termId"], properties: { termId: { type: "string", format: "uuid" }, candidateId: { type: "string", format: "uuid", description: "특정 후보 쌍만 비교" } } },
          { required: ["source"], properties: { source: { type: "object", required: ["id"], description: "id, nameEn, nameKo, fullNameEn, fullNameKo, definitionMd, bodyMd, domain" }, candidates: { type: "array", maxItems: 30, items: { type: "object" } } } },
        ] } } } },
        responses: { "200": json("{ source, revision, candidates }: 각 후보는 verdict(same/different/uncertain), reason, revision을 포함", { type: "object" }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "404": errorResponse("term_not_found"), "409": errorResponse("AI 검토 실패"), "413": errorResponse("payload_too_large") },
      },
      patch: {
        summary: "두 용어 병합 또는 후보 쌍 결정 저장",
        description: "병합은 표기·분류·설명을 보존하고 원본은 이력과 함께 보관합니다. 분리·보류 결정은 양쪽 리비전과 함께 저장하며 리비전이 바뀌면 다시 검토합니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", oneOf: [
          { additionalProperties: false, required: ["sourceId", "targetId", "sourceRevision", "targetRevision"], properties: {
            sourceId: { type: "string", format: "uuid" }, targetId: { type: "string", format: "uuid" }, sourceRevision: { type: "integer", minimum: 1 }, targetRevision: { type: "integer", minimum: 1 },
          } },
          { additionalProperties: false, required: ["action", "leftId", "rightId", "leftRevision", "rightRevision", "decision"], properties: {
            action: { type: "string", enum: ["decide"] }, leftId: { type: "string", format: "uuid" }, rightId: { type: "string", format: "uuid" }, leftRevision: { type: "integer", minimum: 1 }, rightRevision: { type: "integer", minimum: 1 }, decision: { type: "string", enum: ["different", "uncertain"] }, reason: { type: "string", maxLength: 1000 },
          } },
        ] } } } },
        responses: { "200": json("병합 결과 또는 { decision }", { type: "object" }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "409": errorResponse("operation_conflict") },
      },
    },
    "/contributions/suggestions": {
      get: {
        summary: "현재 용어 리비전에 미리 생성된 AI 검토 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [
          { name: "termId", in: "query", required: true, schema: { type: "string", format: "uuid" } },
          { name: "revision", in: "query", required: true, schema: { type: "integer", minimum: 1 } },
        ],
        responses: {
          "200": json("준비된 제안", { type: "object" }),
          "202": json("아직 생성 중", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("term_not_found"),
          "409": errorResponse("revision_conflict"),
        },
      },
      patch: {
        summary: "AI가 제안한 용어 관계 승인 또는 거절",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "revision", "suggestionId", "decision"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            revision: { type: "integer", minimum: 1 },
            suggestionId: { type: "string", minLength: 1, maxLength: 200 },
            decision: { type: "string", enum: ["approved", "rejected"] },
          },
        } } } },
        responses: {
          "204": { description: "관계 제안 처리됨" },
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "409": errorResponse("operation_conflict"),
        },
      },
      delete: {
        summary: "자동 생성된 제안 거절",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["termId", "revision", "suggestionId"],
          additionalProperties: false,
          properties: {
            termId: { type: "string", format: "uuid" },
            revision: { type: "integer", minimum: 1 },
            suggestionId: { type: "string", minLength: 1, maxLength: 200 },
          },
        } } } },
        responses: {
          "204": { description: "거절됨" },
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "409": errorResponse("operation_conflict"),
        },
      },
    },
    "/chat": {
      get: {
        summary: "내 챗봇 대화 세션 목록과 선택한 대화 조회",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "session", in: "query", schema: { type: "string", format: "uuid" } }],
        responses: {
          "200": json("최근 대화 세션과 선택한 대화 메시지", { type: "object" }),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("not_found"),
        },
      },
      post: {
        summary: "용어집 근거 질문과 용어 생성·수정안 작성",
        description: "질문·등록·수정·회의록 분석 의도를 구분합니다. 근거 답변에는 주장별 인용과 구절·리비전 스냅샷인 grounded를 반환하며, 회의록 분석에는 사용자 원문 M·용어집 G·위키 W 근거를 연결한 meeting을 반환합니다. 질문에는 찾은 근거를 검토해 부족한 부분을 다시 찾는 조사 단계를 거치며, 같은 도메인 안에서 최대 8회 검색합니다. `Accept: text/event-stream`이면 진행 중인 단계를 `step` 이벤트로, 최종 응답을 `complete` 이벤트로 보냅니다. 스트림을 끊으면 남은 단계를 건너뛰고 499 `request_cancelled`로 끝납니다. 등록은 초안, 수정은 적용 전 edit 제안을 반환합니다. 로그인 세션 응답에는 저장된 messages도 포함되며, API Key(read) 호출은 대화 내용을 저장하지 않습니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["question"],
          additionalProperties: false,
          properties: {
            question: { type: "string", minLength: 1, maxLength: 20000 },
            sessionId: { type: "string", format: "uuid", description: "로그인 사용자가 이어갈 대화 세션" },
            domain: { type: ["string", "null"], minLength: 1, maxLength: 100, description: "검색할 도메인 label. 생략하거나 null이면 전체 도메인" },
            history: { type: "array", maxItems: 8, items: { type: "object", required: ["role", "content"], properties: {
              role: { type: "string", enum: ["user", "assistant"] },
              content: { type: "string", minLength: 1, maxLength: 4000 },
            } } },
            teachingDraft: {
              type: ["object", "null"],
              description: "직전 응답의 teaching.draft. 모르는 용어를 이어서 설명할 때 그대로 보냅니다.",
              properties: {
                nameEn: { type: ["string", "null"] },
                nameKo: { type: ["string", "null"] },
                fullNameEn: { type: ["string", "null"] },
                fullNameKo: { type: ["string", "null"] },
                definitionMd: { type: ["string", "null"] },
                bodyMd: { type: ["string", "null"] },
                domain: { type: "array", items: { type: "string" } },
                category: { type: "array", items: { type: "string" } },
                surfaces: { type: "array", items: { type: "object" } },
                skipped: { type: "object" },
              },
            },
          },
        } } } },
        responses: {
          "200": json("근거 답변 또는 teaching/teachingBatch/edit/meeting 결과. edit는 로그인 세션에서만 적용 가능", {
            type: "object", properties: {
              answer: { type: "string" },
              trace: { type: "array", description: "답을 만들며 거친 단계(요청 파악·검색·근거 검토·답변 작성). 서버가 기록하며 대화에 저장된다.", items: { type: "object", required: ["id", "kind", "label", "status"], properties: {
                id: { type: "integer", minimum: 1 }, kind: { type: "string", enum: ["task", "plan", "search", "answer"] }, label: { type: "string" }, detail: { type: "string" },
                status: { type: "string", enum: ["running", "done", "failed"] }, resultCount: { type: "integer", minimum: 0 }, offsetMs: { type: "integer", minimum: 0 }, durationMs: { type: "integer", minimum: 0 },
              } } },
              meeting: { type: "object", description: "회의 요약·결정·액션·리스크·인사이트와 M/G 근거. 서버가 근거 ID를 검증한다." },
              grounded: { type: "object", required: ["claims", "insights", "uncertainties", "evidence", "searchedQueries", "domain"], properties: {
                claims: { type: "array", items: { type: "object", required: ["text", "evidenceIds"], properties: {
                  text: { type: "string" }, evidenceIds: { type: "array", minItems: 1, items: { type: "string" } },
                } } },
                insights: { type: "array", maxItems: 8, items: { type: "object", required: ["title", "text", "evidenceIds", "confidence", "discussionQuestion"], properties: {
                  title: { type: "string" }, text: { type: "string" }, evidenceIds: { type: "array", minItems: 1, items: { type: "string" } },
                  confidence: { type: "string", enum: ["high", "medium", "low"] }, discussionQuestion: { type: ["string", "null"] },
                } } },
                uncertainties: { type: "array", items: { type: "string" } },
                searchedQueries: { type: "array", maxItems: 8, items: { type: "string" } },
                domain: { type: ["string", "null"] },
                ontology: { type: "array", description: "승인 관계와 공개 위키 연결로 검색된 직접·간접 경로", items: { type: "object", required: ["id", "source", "predicateKey", "target", "depth", "confidence"], properties: {
                  id: { type: "string" },
                  source: { type: "object", required: ["kind", "id", "title"], properties: { kind: { type: "string", enum: ["term", "wiki_page"] }, id: { type: "string", format: "uuid" }, title: { type: "string" } } },
                  predicateKey: { type: "string" }, predicateLabel: { type: "string" },
                  target: { type: "object", required: ["kind", "id", "title"], properties: { kind: { type: "string", enum: ["term", "wiki_page"] }, id: { type: "string", format: "uuid" }, title: { type: "string" } } },
                  depth: { type: "integer", minimum: 1, maximum: 2 }, confidence: { type: "integer", minimum: 0, maximum: 100 }, evidence: { type: ["string", "null"] },
                } } },
                evidence: { type: "array", items: { type: "object", required: ["id", "slug", "title", "revision", "updatedAt", "field", "excerpt"], properties: {
                  id: { type: "string" }, termId: { type: "string", format: "uuid" }, slug: { type: "string" }, title: { type: "string" },
                  revision: { type: "integer", minimum: 0 }, updatedAt: { type: "string", format: "date-time" },
                  field: { type: "string", enum: ["metadata", "definition", "body", "relationship", "meeting", "wiki"] },
                  source: { type: "string", enum: ["glossary", "meeting", "wiki"] }, meetingDocumentId: { type: "string", format: "uuid" }, meetingDate: { type: ["string", "null"], format: "date-time" },
                  wikiPageId: { type: "string", format: "uuid" }, wikiSlug: { type: "string" },
                  excerpt: { type: "string" }, start: { type: "integer", minimum: 0, description: "원문의 UTF-16 오프셋" }, relatedTerm: { type: "object" },
                } } },
              } },
            },
          }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "429": errorResponse("rate_limited"),
          "499": errorResponse("request_cancelled"),
          "502": errorResponse("ai_provider_error"),
          "503": errorResponse("ai_not_enabled"),
        },
      },
      patch: {
        summary: "용어 초안 작업이 반영된 대화 메시지 저장",
        description: "서버에 저장된 edit 수정안·실행 상태, grounded/meeting 답변·구절·출처와 trace 작업 단계는 변경할 수 없습니다. 기존 메시지가 누락되면 409를 반환합니다.",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["sessionId", "messages"],
          additionalProperties: false,
          properties: {
            sessionId: { type: "string", format: "uuid" },
            messages: { type: "array", maxItems: 500, items: { type: "object" } },
          },
        } } } },
        responses: {
          "200": json("저장 완료", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("not_found"),
        },
      },
      delete: {
        summary: "내 챗봇 대화 세션 삭제",
        security: [{ sessionCookie: [] }],
        parameters: [{ name: "session", in: "query", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          "204": { description: "삭제됨" },
          "401": errorResponse("unauthorized"),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/chat/actions": {
      post: {
        summary: "내 대화에 저장된 용어 수정안 적용 또는 취소",
        description: "클라이언트는 변경 내용을 보내지 않고 서버의 수정안 ID만 지정합니다. 적용은 리비전 검사 후 용어·이력·완료 기록을 함께 저장합니다. 이미 처리된 요청은 저장된 결과를 반환하며 중복 실행하지 않습니다.",
        security: [{ sessionCookie: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", additionalProperties: false, required: ["sessionId", "actionId", "action"],
          properties: {
            sessionId: { type: "string", format: "uuid" }, actionId: { type: "string", format: "uuid" },
            action: { type: "string", enum: ["apply", "cancel"] },
          },
        } } } },
        responses: {
          "200": json("처리된 edit 수정안. appliedRevision은 적용된 리비전 번호", { type: "object" }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden"), "404": errorResponse("not_found 또는 term_not_found"),
          "409": errorResponse("revision_conflict"),
        },
      },
    },
    "/discovery": {
      get: {
        summary: "용어 그래프의 빈틈 신호 (AI 미사용)",
        description: "승인된 관계·공개 위키 연결·임베딩 이웃으로 계산한 결정적 신호를 반환합니다. latent_link는 공통 이웃·위키 동시 언급·의미 유사도가 있는데 관계가 없는 용어 쌍, bridge는 여러 도메인을 잇는 용어, silo는 관계가 거의 없는 도메인 쌍, implied는 추이 관계(is_a, part_of 등)가 함의하지만 기록되지 않은 관계, knowledge_debt는 많이 기대지만 정의가 얕은 용어입니다. score는 같은 kind 안에서만 비교하고, novelty(0~1)는 사람이 이미 함께 다룬 흔적이 적을수록 높습니다. 외부 에이전트가 직접 추론할 재료로 씁니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [
          { name: "domain", in: "query", schema: { type: "string", maxLength: 100 }, description: "도메인 key 또는 label. 생략하면 전체" },
          { name: "kind", in: "query", schema: { type: "string", enum: ["latent_link", "bridge", "silo", "implied", "knowledge_debt"] } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 }, description: "kind별 최대 신호 수" },
          { name: "similarity", in: "query", schema: { type: "string", enum: ["true", "false"], default: "true" }, description: "임베딩 이웃을 포함할지. RAG 색인이 없으면 무시됩니다." },
        ],
        responses: {
          "200": json("구조 신호와 그래프 통계. 각 signal에 terms·via 용어 요약이 붙습니다.", { type: "object" }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"),
        },
      },
      post: {
        summary: "용어집 기반 새 도전 가설 발굴",
        description: "구조 신호를 근거로 AI가 서로 다른 개념을 결합한 도전 가설을 만들고, 별도 비평 단계에서 근거성·새로움·실현성·영향을 채점합니다. 근거 id(T=용어, S=신호)가 없는 가설과 용어를 둘 미만 인용한 가설은 버리고, 인용 용어끼리 이미 관계·위키로 이어져 있으면 alreadyConnected로 표시해 순위를 낮춥니다. 10분에 6회로 제한됩니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: false, content: { "application/json": { schema: {
          type: "object", additionalProperties: false,
          properties: {
            focus: { type: ["string", "null"], minLength: 1, maxLength: 500, description: "탐색 주제. 관련 용어 주변의 신호로 좁힙니다." },
            domain: { type: ["string", "null"], maxLength: 100 },
            maxIdeas: { type: "integer", minimum: 1, maximum: 8, default: 5 },
          },
        } } } },
        responses: {
          "200": json("ideas(가설·추론 단계·첫 실험·비평), 인용된 terms·signals, 그래프 stats, 마크다운 answer", { type: "object" }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"),
          "429": errorResponse("rate_limited"), "502": errorResponse("ai_provider_error"), "503": errorResponse("ai_not_enabled"),
        },
      },
    },
    "/discovery/relations": {
      post: {
        summary: "발굴 신호에서 관계 제안 만들기",
        description: "추이 관계가 함의하는 A→C(implied)와 근거가 강한 숨은 연결(공통 이웃 3개 이상·공개 위키 동시 언급 3건 이상·의미 유사도 0.8 이상, related_to)을 관계 제안으로 바꿉니다. 기본은 dryRun=true 미리보기입니다. dryRun=false면 proposed 상태로 저장하며 승인은 기존 관계 검토 흐름을 따릅니다. 상태와 무관하게 이미 관계 행이 있는 쌍(거절 포함)은 다시 제안하지 않습니다. 로그인 세션 또는 write API 키로 호출합니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: false, content: { "application/json": { schema: {
          type: "object", additionalProperties: false,
          properties: {
            domain: { type: ["string", "null"], maxLength: 100 },
            kinds: { type: "array", items: { type: "string", enum: ["implied", "latent_link"] }, minItems: 1, maxItems: 2 },
            limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
            dryRun: { type: "boolean", default: true },
          },
        } } } },
        responses: {
          "200": json("제안 목록. dryRun=false면 항목별 outcome(proposed·stale·duplicate·not_found)과 relationId", { type: "object" }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"), "429": errorResponse("rate_limited"),
        },
      },
    },
    "/discovery/relations/curate": {
      post: {
        summary: "개념 용어의 관계를 AI로 정리",
        description: "정의가 있는 개념 용어(제품 모델명 제외)마다 임베딩 이웃의 정의를 비교해, 정의가 뒷받침하는 관계(is_a·part_of·used_in·prerequisite_of·replaces·related_to)만 근거 문장과 함께 제안합니다. termSlugs를 주면 그 용어만, 없으면 개념 용어를 결정적 순서로 offset부터 limit개 처리하고 nextOffset을 돌려줍니다. 요청당 최대 10개(용어마다 모델 호출 1회). 기본은 dryRun=true 미리보기이며 저장해도 proposed입니다. RAG 임베딩 색인이 필요합니다. 한 시간에 30회.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: false, content: { "application/json": { schema: {
          type: "object", additionalProperties: false,
          properties: {
            termSlugs: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 10 },
            domain: { type: ["string", "null"], maxLength: 100 },
            offset: { type: "integer", minimum: 0, default: 0 },
            limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
            maxPerTerm: { type: "integer", minimum: 1, maximum: 5, default: 3 },
            dryRun: { type: "boolean", default: true },
          },
        } } } },
        responses: {
          "200": json("용어별 relations(source·target·relationType·confidence·evidence·outcome), total, nextOffset", { type: "object" }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"),
          "429": errorResponse("rate_limited"), "503": errorResponse("ai_not_enabled"),
        },
      },
    },
    "/rag/search": {
      post: {
        summary: "용어집 벡터 검색",
        description: "현재 용어 리비전의 pgvector 청크를 Embedding API로 검색하고, 설정된 경우 Cohere-compatible Reranker로 재정렬한다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["query"],
          additionalProperties: false,
          properties: {
            query: { type: "string", minLength: 1, maxLength: 20000 },
            topK: { type: "integer", minimum: 1, maximum: 50 },
            domain: { type: ["string", "null"], maxLength: 200 },
            rerank: { type: "boolean", description: "생략하면 관리자 설정을 따른다." },
          },
        } } } },
        responses: {
          "200": json("검색 청크와 용어 메타데이터", { type: "object", properties: { query: { type: "string" }, total: { type: "integer" }, items: { type: "array", items: { type: "object" } } } }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "429": errorResponse("rate_limited"),
          "502": errorResponse("rag_provider_error"),
          "503": errorResponse("rag_not_ready"),
        },
      },
    },
    "/rag/meetings/search": {
      post: {
        summary: "기존 회의 자료 벡터 검색",
        description: "현재 활성 회의록 revision의 pgvector 청크를 Embedding API로 검색하고, 설정된 경우 Reranker로 재정렬한다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["query"],
          additionalProperties: false,
          properties: {
            query: { type: "string", minLength: 1, maxLength: 20000 },
            topK: { type: "integer", minimum: 1, maximum: 50 },
            domain: { type: ["string", "null"], maxLength: 200 },
            team: { type: ["string", "null"], maxLength: 200 },
            from: { type: ["string", "null"], format: "date-time" },
            to: { type: ["string", "null"], format: "date-time" },
            rerank: { type: "boolean", description: "생략하면 관리자 설정을 따른다." },
          },
        } } } },
        responses: {
          "200": json("회의록 청크 검색 결과", { type: "object", properties: { query: { type: "string" }, total: { type: "integer" }, items: { type: "array", items: { type: "object" } } } }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "429": errorResponse("rate_limited"),
          "502": errorResponse("rag_provider_error"),
          "503": errorResponse("rag_not_ready"),
        },
      },
    },
    "/rag/wiki/search": {
      post: {
        summary: "공개 위키 벡터 검색",
        description: "현재 published 위키 문서 revision의 pgvector 청크를 Embedding API로 검색하고, 설정된 경우 Reranker로 재정렬한다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["query"],
          additionalProperties: false,
          properties: {
            query: { type: "string", minLength: 1, maxLength: 20000 },
            topK: { type: "integer", minimum: 1, maximum: 50 },
            domain: { type: ["string", "null"], maxLength: 200 },
            rerank: { type: "boolean", description: "생략하면 관리자 설정을 따른다." },
          },
        } } } },
        responses: {
          "200": json("위키 문서 청크와 메타데이터", { type: "object", properties: { query: { type: "string" }, total: { type: "integer" }, items: { type: "array", items: { type: "object" } } } }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "429": errorResponse("rate_limited"),
          "502": errorResponse("rag_provider_error"),
          "503": errorResponse("rag_not_ready"),
        },
      },
    },
    "/wiki": {
      get: {
        summary: "위키 문서 목록·검색",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [
          { name: "q", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "status", in: "query", schema: { type: "string", enum: ["draft", "published", "archived"] } },
          { name: "domain", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "tag", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "termId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } },
        ],
        responses: { "200": json("위키 문서 목록", { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/WikiPage" } }, total: { type: "integer" }, page: { type: "integer" }, pageSize: { type: "integer" } } }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized") },
      },
      post: {
        summary: "위키 문서 생성 및 RAG 색인 예약",
        description: "위키 문서는 초안 또는 공개 상태로 저장할 수 있으며, published 문서만 RAG 색인 대상이 된다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", required: ["title", "content"], additionalProperties: false,
          properties: {
            slug: { type: "string", minLength: 1, maxLength: 120 },
            title: { type: "string", minLength: 1, maxLength: 240 },
            summary: { type: ["string", "null"], maxLength: 600 },
            sourceUrl: { type: ["string", "null"], format: "uri", maxLength: 2000 },
            content: { type: "string", minLength: 1, maxLength: 200000 },
            domain: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
            tags: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
            termSlugs: { type: "array", maxItems: 20, items: { type: "string", maxLength: 160 } },
            status: { type: "string", enum: ["draft", "published", "archived"] },
          },
        } } } },
        responses: { "201": json("생성된 위키 문서", { type: "object", properties: { page: { allOf: [{ $ref: "#/components/schemas/WikiPage" }, { type: "object", required: ["content"] }] }, indexed: { type: "boolean" } } }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"), "409": errorResponse("slug_conflict") },
      },
    },
    "/wiki/{slug}": {
      parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
      get: {
        summary: "위키 문서 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: { "200": json("위키 문서 원문과 연결 용어", { type: "object", properties: { page: { allOf: [{ $ref: "#/components/schemas/WikiPage" }, { type: "object", required: ["content"] }] } } }), "401": errorResponse("unauthorized"), "404": errorResponse("not_found") },
      },
      patch: {
        summary: "위키 문서 수정 및 RAG 색인 예약",
        description: "편집자와 API 키는 초안만 수정할 수 있습니다. 공개·보관된 문서의 수정과 상태 변경은 관리자 세션만 가능하며, 아니면 403입니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", additionalProperties: false,
          properties: {
            slug: { type: "string", minLength: 1, maxLength: 120 }, title: { type: "string", minLength: 1, maxLength: 240 },
            summary: { type: ["string", "null"], maxLength: 600 }, sourceUrl: { type: ["string", "null"], format: "uri", maxLength: 2000 }, content: { type: "string", minLength: 1, maxLength: 200000 },
            domain: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
            tags: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
            termSlugs: { type: "array", maxItems: 20, items: { type: "string", maxLength: 160 } }, status: { type: "string", enum: ["draft", "published", "archived"] },
            expectedRevision: { type: "integer", minimum: 1, description: "편집을 시작한 리비전. 그 뒤 다른 저장이 있었으면 409 revision_conflict" },
          },
        } } } },
        responses: { "200": json("수정된 위키 문서", { type: "object" }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"), "404": errorResponse("not_found"), "409": errorResponse("revision_conflict 또는 slug_conflict") },
      },
    },
    "/meetings": {
      get: {
        summary: "기존 회의 자료 목록",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [
          { name: "q", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "status", in: "query", schema: { type: "string", enum: ["active", "archived"] } },
          { name: "domain", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "team", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } },
        ],
        responses: { "200": json("회의록 메타데이터 목록", { type: "object" }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized") },
      },
      post: {
        summary: "기존 연동 호환용 회의 자료 저장 및 RAG 색인 예약",
        description: "원문은 revision 1로 저장되고 Embedding 색인 대기열에 들어간다. 자동 저장하지 않으며 명시적 write 권한이 필요하다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", required: ["title", "content"], additionalProperties: false,
          properties: {
            title: { type: "string", minLength: 1, maxLength: 240 },
            meetingDate: { type: ["string", "null"], format: "date-time" },
            source: { type: "string", maxLength: 200 }, team: { type: "string", maxLength: 200 },
            domain: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
            content: { type: "string", minLength: 1, maxLength: 200000 },
          },
        } } } },
        responses: { "201": json("저장된 기존 회의 자료", { type: "object" }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden") },
      },
    },
    "/meetings/{id}": {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
      get: {
        summary: "기존 회의 자료 원문 조회",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: { "200": json("회의록 원문과 메타데이터", { type: "object" }), "401": errorResponse("unauthorized"), "404": errorResponse("not_found") },
      },
      patch: {
        summary: "기존 회의 자료 수정 또는 보관",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", additionalProperties: false,
          properties: {
            title: { type: "string", minLength: 1, maxLength: 240 }, meetingDate: { type: ["string", "null"], format: "date-time" },
            source: { type: "string", maxLength: 200 }, team: { type: "string", maxLength: 200 },
            domain: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
            content: { type: "string", minLength: 1, maxLength: 200000 }, status: { type: "string", enum: ["active", "archived"] },
          },
        } } } },
        responses: { "200": json("수정된 회의록", { type: "object" }), "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"), "404": errorResponse("not_found") },
      },
    },
    "/lexicon": {
      get: {
        summary: "검증용 공개 용어 사전 스냅샷",
        description: "ETag가 유지되는 동안 304를 반환합니다. 초안과 병합된 용어는 제외합니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "200": json("용어 표기 스냅샷", {
            type: "object",
            required: ["lexiconVersion", "entries", "total"],
            properties: {
              lexiconVersion: { type: "string" },
              entries: { type: "array", items: { $ref: "#/components/schemas/LexiconEntry" } },
              total: { type: "integer" },
            },
          }),
          "304": { description: "If-None-Match와 동일한 사전 버전" },
          "401": errorResponse("unauthorized"),
        },
      },
    },
    "/validate": {
      post: {
        summary: "문서 본문의 용어 사용을 검증",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", required: ["content"], additionalProperties: false,
          properties: {
            content: { type: "string", maxLength: 1000000 },
            format: { type: "string", enum: ["markdown", "plain"], default: "markdown" },
            path: { type: "string", maxLength: 500 },
            options: {
              type: "object", additionalProperties: false,
              properties: {
                minSeverity: { type: "string", enum: ["error", "warning", "info"], default: "info" },
                extractUnregistered: { type: "boolean", default: true, description: "한국어 문장 속 영문 표기, 특징적인 영문 명칭, 명시적으로 정의된 한글 표현에서 미등록 후보 추출" },
                collectCandidates: { type: "boolean", default: false, description: "미등록 후보를 검토 목록에 누적. AI 연결이 켜져 있으면 응답 뒤에 AI가 일반어를 걸러 낸 후보만 누적" },
                ignoredCandidates: { type: "array", items: { type: "string", maxLength: 120 }, maxItems: 1000, description: "후보에서 뺄 표기. 후보 관리에서 무시한 표기는 넣지 않아도 항상 빠진다" },
              },
            },
          },
        } } } },
        responses: {
          "200": json("문서 검증 결과", { type: "object", properties: {
            lexiconVersion: { type: "string" }, path: { type: ["string", "null"] }, stats: { type: "object" },
            findings: { type: "array", items: { $ref: "#/components/schemas/ValidationFinding" } },
            highlights: { type: "array", items: { $ref: "#/components/schemas/ValidationHighlight" }, description: "본문의 등록·미등록 표기 위치. 최대 5,000개." },
            highlightsTruncated: { type: "boolean", description: "강조 표기가 5,000개를 초과해 일부 생략되었는지 여부" },
          } }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"),
        },
      },
    },
    "/validate/refine": {
      post: {
        summary: "미등록 후보를 AI로 정제",
        description: "본문을 규칙으로 다시 검사해 미등록 후보를 뽑고(1차), AI가 반도체 전문 용어와 일반어를 가른다(2차). AI 연결이 꺼져 있거나 응답이 없으면 실패하지 않고 mode=rules로 규칙 결과를 그대로 돌려준다. 사용자·키별로 10분에 40회까지 AI를 부르고, 넘으면 mode=rules다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", required: ["content"], additionalProperties: false,
          properties: {
            content: { type: "string", maxLength: 1000000 },
            format: { type: "string", enum: ["markdown", "plain"], default: "markdown" },
            path: { type: "string", maxLength: 500 },
            options: {
              type: "object", additionalProperties: false,
              properties: {
                collectCandidates: { type: "boolean", default: false, description: "AI가 일반어로 판정한 후보를 뺀 나머지를 검토 목록에 누적" },
                ignoredCandidates: { type: "array", items: { type: "string", maxLength: 120 }, maxItems: 1000 },
              },
            },
          },
        } } } },
        responses: {
          "200": json("후보 정제 결과", { type: "object", properties: {
            lexiconVersion: { type: "string" },
            mode: { type: "string", enum: ["ai", "rules"], description: "ai: AI가 후보를 판정함, rules: 규칙 결과만 사용함" },
            notice: { type: ["string", "null"], description: "규칙 결과로 돌아간 이유나 일부만 판정한 사정" },
            stats: { type: "object", properties: { candidates: { type: "integer" }, kept: { type: "integer" }, dropped: { type: "integer" } } },
            items: { type: "array", items: { type: "object", properties: {
              text: { type: "string" }, surfaces: { type: "array", items: { type: "string" }, description: "본문에 나온 표기 변형" },
              count: { type: "integer" }, keep: { type: "boolean" }, reason: { type: ["string", "null"], description: "AI 판정 이유. 판정하지 않았으면 null" },
            } } },
          } }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"),
        },
      },
    },
    "/validate/batch": {
      post: {
        summary: "여러 문서를 한 번에 검증",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", required: ["documents"], additionalProperties: false,
          properties: {
            documents: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", required: ["content"], properties: {
              content: { type: "string", maxLength: 1000000 }, format: { type: "string", enum: ["markdown", "plain"] }, path: { type: "string", maxLength: 500 },
            } } },
            options: {
              type: "object", additionalProperties: false,
              properties: {
                minSeverity: { type: "string", enum: ["error", "warning", "info"], default: "info" },
                extractUnregistered: { type: "boolean", default: true, description: "한국어 문장 속 영문 표기, 특징적인 영문 명칭, 명시적으로 정의된 한글 표현에서 미등록 후보 추출" },
                collectCandidates: { type: "boolean", default: false, description: "미등록 후보를 검토 목록에 누적. AI 연결이 켜져 있으면 응답 뒤에 AI가 일반어를 걸러 낸 후보만 누적" },
                ignoredCandidates: { type: "array", items: { type: "string", maxLength: 120 }, maxItems: 1000, description: "후보에서 뺄 표기. 후보 관리에서 무시한 표기는 넣지 않아도 항상 빠진다" },
              },
            },
          },
        } } } },
        responses: {
          "200": json("일괄 문서 검증 결과", { type: "object", properties: {
            lexiconVersion: { type: "string" }, results: { type: "array", items: { type: "object" } },
          } }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"),
        },
      },
    },
    "/candidates": {
      get: {
        summary: "문서 검증에서 발견한 미등록 후보 목록",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [
          { name: "q", in: "query", schema: { type: "string", maxLength: 120 } },
          { name: "status", in: "query", schema: { type: "string", enum: ["open", "dismissed", "promoted"] } },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
        ],
        responses: {
          "200": json("미등록 후보 목록", { type: "object", properties: {
            items: { type: "array", items: { $ref: "#/components/schemas/UnregisteredCandidate" } },
            total: { type: "integer" }, page: { type: "integer" }, pageSize: { type: "integer" },
          } }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"),
        },
      },
    },
    "/candidates/review": {
      post: {
        summary: "열린 후보 중 일반어 찾기",
        description: "열린 미등록 후보를 지금의 규칙으로 다시 거르고, 남은 후보는 AI가 반도체 전문 용어인지 판정한다. 무시할 후보를 제안만 하고 상태는 바꾸지 않는다. 무시는 /candidates/{id}/dismiss로 한다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        responses: {
          "200": json("일반어 정리 제안", { type: "object", properties: {
            mode: { type: "string", enum: ["ai", "rules"] },
            notice: { type: ["string", "null"] },
            reviewed: { type: "integer", description: "검토한 열린 후보 수(최대 500)" },
            proposals: { type: "array", items: { type: "object", properties: {
              id: { type: "string", format: "uuid" }, text: { type: "string" }, occurrenceCount: { type: "integer" },
              reason: { type: "string" }, by: { type: "string", enum: ["rules", "ai"] },
            } } },
          } }),
          "401": errorResponse("unauthorized"), "403": errorResponse("forbidden"),
        },
      },
    },
    "/candidates/{id}/dismiss": {
      post: {
        summary: "미등록 후보를 무시 처리",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: { content: { "application/json": { schema: {
          type: "object", additionalProperties: false, properties: { note: { type: "string", maxLength: 500 } },
        } } } },
        responses: {
          "200": json("처리된 후보", { $ref: "#/components/schemas/UnregisteredCandidate" }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "404": errorResponse("not_found"), "409": errorResponse("operation_conflict"),
        },
      },
    },
    "/candidates/{id}/promote": {
      post: {
        summary: "미등록 후보를 용어로 등록",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", description: "용어 생성 API와 같은 입력" } } } },
        responses: {
          "201": json("등록된 용어와 후보", { type: "object" }),
          "400": errorResponse("validation_failed"), "401": errorResponse("unauthorized"), "404": errorResponse("not_found"), "409": errorResponse("operation_conflict"),
        },
      },
    },
    "/terms": {
      get: {
        summary: "용어 목록·검색",
        parameters: [
          { name: "q", in: "query", schema: { type: "string", maxLength: 500 } },
          { name: "domain", in: "query", schema: { type: "string", maxLength: 100 } },
          { name: "category", in: "query", schema: businessCategorySchema },
          { name: "tag", in: "query", schema: { type: "string" }, description: "해당 태그가 붙은 용어를 조회합니다." },
          { name: "topic", in: "query", schema: { type: "string" }, deprecated: true, description: "기존 링크 호환용 태그 필터입니다." },
          { name: "status", in: "query", schema: statusFilterSchema },
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: { "200": json("목록", { type: "object", required: ["items", "total", "page", "pageSize"], properties: {
          items: { type: "array", items: { $ref: "#/components/schemas/TermSummary" } },
          total: { type: "integer", minimum: 0 }, page: { type: "integer", minimum: 1 },
          pageSize: { type: "integer", minimum: 1, maximum: 100 },
        } }), "400": errorResponse("validation_failed") },
      },
      post: {
        summary: "용어 등록",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/TermCreateInput" },
            },
          },
        },
        responses: {
          // 대표 영문·국문 표기 중복은 400으로 막는다. 추가 표기 중복은 기존처럼
          // 생성 결과의 warnings로 돌려 동음이의어 검토 경로를 남긴다.
          "201": json("{ term, surfaces, warnings }", { $ref: "#/components/schemas/TermWrite" }),
          "400": errorResponse("validation_failed"),
        },
      },
    },
    "/terms/catalog": {
      get: {
        summary: "읽기 키로 전체 용어와 표기를 내려받기",
        parameters: [{ name: "If-None-Match", in: "header", schema: { type: "string" } }],
        responses: {
          "200": { ...json("전체 카탈로그", { type: "object", required: ["catalogVersion", "items"], properties: {
            catalogVersion: { type: "string" },
            items: { type: "array", items: { allOf: [
              { $ref: "#/components/schemas/TermWire" },
              { type: "object", required: ["revision", "surfaces"], properties: {
                revision: { type: "integer", minimum: 0 },
                surfaces: { type: "array", items: { $ref: "#/components/schemas/Surface" } },
              } },
            ] } },
          } }), headers: { ETag: { schema: { type: "string" } }, "X-Catalog-Version": { schema: { type: "string" } } } },
          "304": { description: "카탈로그 버전이 변경되지 않음" },
          "401": errorResponse("unauthorized"),
        },
      },
    },
    "/terms/batch": {
      post: {
        summary: "JSON 용어 일괄 검토·등록·수정",
        parameters: [{ name: "Idempotency-Key", in: "header", schema: { type: "string", maxLength: 200 }, description: "dryRun=false일 때 필수. 같은 키와 행 key의 성공 결과를 재사용합니다." }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object", required: ["items"], additionalProperties: false, properties: {
            dryRun: { type: "boolean", default: true },
            items: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", required: ["key", "operation", "term"], additionalProperties: false, properties: {
              key: { type: "string", minLength: 1, maxLength: 100 },
              operation: { type: "string", enum: ["create", "update"] },
              idOrSlug: { type: "string" }, expectedRevision: { type: "integer", minimum: 1 },
              term: { anyOf: [
                { $ref: "#/components/schemas/TermCreateInput" },
                { $ref: "#/components/schemas/TermPatchInput" },
              ], description: "operation=create면 TermCreateInput, update면 TermPatchInput을 사용합니다." },
            } } },
          },
        } } } },
        responses: {
          "200": json("행별 판정·저장 결과", { type: "object", required: ["dryRun", "results"], properties: {
            dryRun: { type: "boolean" }, results: { type: "array", items: { type: "object", required: ["key", "outcome"], properties: {
              key: { type: "string" }, outcome: { type: "string", enum: ["would_create", "would_update", "created", "updated", "invalid", "not_found", "revision_conflict", "slug_conflict"] },
              replayed: { type: "boolean" }, term: { $ref: "#/components/schemas/TermWire" }, surfaces: { type: "array", items: { $ref: "#/components/schemas/Surface" } },
              revision: { type: "integer", minimum: 1 }, currentRevision: { type: "integer", minimum: 0 },
              message: { type: "string" }, field: { type: "string" },
              conflictingRowKey: { type: "string", description: "dryRun에서 같은 요청의 앞선 create 행과 대표 표기가 겹칠 때 그 행 key. 거부하지 않고 알리기만 합니다." },
              unknown: { type: "array", items: { type: "string" } },
              warnings: { $ref: "#/components/schemas/TermWrite/properties/warnings" },
            } } },
          } }),
          "400": errorResponse("validation_failed"), "409": errorResponse("operation_conflict"),
          "413": errorResponse("payload_too_large"),
        },
      },
    },
    "/terms/{idOrSlug}": {
      parameters: [{ name: "idOrSlug", in: "path", required: true, schema: { type: "string" } }],
      get: {
        summary: "용어 상세",
        responses: {
          "200": json("상세", { type: "object", required: ["term"], properties: {
            term: { $ref: "#/components/schemas/TermDetail" },
          } }),
          "404": errorResponse("not_found"),
        },
      },
      patch: {
        summary: "용어 수정 (낙관적 잠금)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/TermPatchInput" },
            },
          },
        },
        responses: {
          "200": json("{ term, surfaces, warnings }", { $ref: "#/components/schemas/TermWrite" }),
          "400": errorResponse("validation_failed"),
          "404": errorResponse("not_found"),
          "409": errorResponse("revision_conflict 또는 slug_conflict"),
        },
      },
      delete: {
        summary: "용어 삭제 (admin 전용)",
        responses: {
          "204": { description: "삭제됨" },
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/terms/{idOrSlug}/ai-review": {
      post: {
        summary: "저장 전 용어 초안을 AI로 검토",
        parameters: [{ name: "idOrSlug", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["term"],
                additionalProperties: false,
                properties: {
                  term: { type: "object" },
                  instruction: { type: "string", maxLength: 1000 },
                },
              },
            },
          },
        },
        responses: {
          "200": json("AI 검토 결과", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
          "404": errorResponse("term_not_found"),
          "502": errorResponse("ai_provider_error"),
          "503": errorResponse("ai_not_enabled"),
        },
      },
    },
    "/terms/{idOrSlug}/revisions": {
      get: {
        summary: "수정 이력 (최신순)",
        parameters: [{ name: "idOrSlug", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": json("리비전 목록", { type: "array", items: { type: "object" } }),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/terms/{idOrSlug}/comments": {
      get: {
        summary: "용어 댓글 목록 (작성순, 평평한 목록)",
        description:
          "답글은 parentId로 부모를 가리킨다. 삭제된 댓글은 deleted=true, body=\"\"로 자리만 남는다. " +
          "본문의 멘션은 `@[이름](user:<uuid>)` 형식이다.",
        parameters: [{ name: "idOrSlug", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": json("{ comments }", { type: "object", required: ["comments"], properties: { comments: { type: "array", items: { $ref: "#/components/schemas/TermComment" } } } }),
          "404": errorResponse("term_not_found"),
        },
      },
      post: {
        summary: "댓글 또는 답글 작성 (로그인한 사용자만, API 키 불가)",
        parameters: [{ name: "idOrSlug", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["body"],
                additionalProperties: false,
                properties: {
                  body: { type: "string", minLength: 1, maxLength: 4000 },
                  parentId: { type: ["string", "null"], format: "uuid", description: "답글을 달 댓글 id" },
                },
              },
            },
          },
        },
        responses: {
          "201": json("{ comment }", { type: "object", properties: { comment: { $ref: "#/components/schemas/TermComment" } } }),
          "400": errorResponse("validation_failed"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
          "429": errorResponse("rate_limited"),
        },
      },
    },
    "/terms/{idOrSlug}/comments/{commentId}": {
      patch: {
        summary: "본인 댓글 수정",
        parameters: [
          { name: "idOrSlug", in: "path", required: true, schema: { type: "string" } },
          { name: "commentId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
        ],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["body"], additionalProperties: false, properties: { body: { type: "string", minLength: 1, maxLength: 4000 } } } } },
        },
        responses: {
          "200": json("{ comment }", { type: "object", properties: { comment: { $ref: "#/components/schemas/TermComment" } } }),
          "400": errorResponse("validation_failed"),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
        },
      },
      delete: {
        summary: "댓글 삭제 (본인 또는 관리자). 답글 맥락을 위해 자리는 남는다.",
        parameters: [
          { name: "idOrSlug", in: "path", required: true, schema: { type: "string" } },
          { name: "commentId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
        ],
        responses: {
          "200": json("{ comment }", { type: "object", properties: { comment: { $ref: "#/components/schemas/TermComment" } } }),
          "403": errorResponse("forbidden"),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/terms/{idOrSlug}/revisions/{number}/revert": {
      post: {
        summary: "지정한 리비전의 내용으로 되돌린다",
        description:
          "이력을 지우지 않는다 — 대상 리비전의 스냅샷을 현재 상태에 덮어쓰는 새 리비전을 남긴다. " +
          "expectedRevision을 보내면 PATCH와 같은 낙관적 동시성 제어를 받는다.",
        parameters: [
          { name: "idOrSlug", in: "path", required: true, schema: { type: "string" } },
          { name: "number", in: "path", required: true, schema: { type: "integer" } },
        ],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { expectedRevision: { type: "integer", minimum: 1 } },
              },
            },
          },
        },
        responses: {
          "200": json("{ term, surfaces, warnings }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "404": errorResponse("not_found"),
          "409": errorResponse("revision_conflict"),
        },
      },
    },
    "/import": {
      post: {
        summary: "엑셀(xlsx) 용어집을 dry-run으로 검사하거나 실제로 반영한다",
        description:
          "dryRun 필드를 보내지 않으면 dry-run이 기본이다 — 실수로 반영되지 않게 한 것이다. " +
          "실제 반영은 dryRun=false를 명시해야 한다. 본문은 10MB까지 받는다.",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: {
                  file: { type: "string", format: "binary" },
                  dryRun: {
                    type: "string",
                    enum: ["true", "false"],
                    description: "생략하면 dry-run이다. 실제 반영은 \"false\"를 명시해야 한다.",
                  },
                  force: {
                    type: "string",
                    description:
                      "충돌·중복으로 걸린 행 중 그래도 등록할 행 번호를 쉼표로 나열한다(동음이의어 강제 등록).",
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": json("dry-run이면 { dryRun: true, report }, 반영이면 { dryRun: false, created, skipped, ... }", {
            type: "object",
          }),
          "400": errorResponse("validation_failed — multipart가 아니거나, file이 없거나, 행 수 상한 초과"),
          "401": errorResponse("unauthorized"),
          "413": errorResponse("payload_too_large — 10MB 초과"),
        },
      },
    },
    "/import/review": {
      post: {
        summary: "영문·한글 용어집의 표기 분리를 검토하고 승인된 행을 가져온다",
        description: "영문·한글 두 열은 필수이며 도메인, 한줄 정의, 본문은 선택합니다. 최대 5000행, 파일·텍스트·검토 데이터 각각 10MB입니다. apply=true일 때만 저장하며 원본으로 재검사하여 변경된 승인과 미검토 행이 있으면 저장하지 않습니다.",
        requestBody: {
          required: true,
          content: { "multipart/form-data": { schema: {
            type: "object",
            required: ["review"],
            anyOf: [{ required: ["file"] }, { required: ["text"] }],
            properties: {
              file: { type: "string", format: "binary", description: "xlsx 파일. text와 함께 보내면 파일을 사용합니다." },
              text: { type: "string", description: "엑셀에서 복사한 탭 구분 표" },
              hasHeaders: { type: "string", enum: ["true", "false"], description: "헤더 없는 텍스트의 열 순서는 영문, 한글, 선택한 도메인·한줄 정의·본문 순입니다." },
              review: { type: "string", description: "JSON 문자열: columns는 domain/definitionMd/bodyMd 배열(기본 []), options는 comma/semicolon/newline 불리언, decisions는 rowNumber/en 배열/ko 배열/skip/선택적 approval을 가진 행 배열입니다. approval에는 미리보기의 fingerprint를 전달합니다. mergeIntoRow는 파일 내 대표 행 번호, mergeIntoTerm은 기존 대표 용어의 {id, revision}입니다. 동시에 지정하거나 병합 체인을 만들 수 없으며 선택 후 재검사·승인이 필요합니다." },
              apply: { type: "string", enum: ["true", "false"], default: "false" },
            },
          } } },
        },
        responses: {
          "200": json("미리보기는 { report }, 미검토는 { report, needsReview: true }, 저장은 { report, completed, failures, created }. 일부 저장 후 실패할 수 있으므로 재시도 시 completed 행은 제외해야 합니다.", { type: "object" }),
          "400": errorResponse("validation_failed — 입력 형식 또는 검토 데이터 오류"),
          "401": errorResponse("unauthorized"),
          "403": errorResponse("forbidden — 쓰기 권한 필요"),
          "413": errorResponse("payload_too_large"),
        },
      },
    },
    "/terms/paste-check": {
      post: {
        summary: "시트 붙여넣기 전체 사전 검사",
        description: "기존 행 수정과 새 행 생성을 실제 저장하기 전에 검증하고 발견한 오류를 모두 반환합니다.",
        security: [{ sessionCookie: [] }, { apiKey: [] }],
        requestBody: { required: true, content: { "application/json": { schema: {
          type: "object",
          required: ["updates", "creates"],
          additionalProperties: false,
          properties: {
            updates: { type: "array", maxItems: 200, items: { type: "object" } },
            creates: { type: "array", maxItems: 200, items: { type: "object" } },
          },
        } } } },
        responses: {
          "200": json("{ ok, errors[] }", { type: "object" }),
          "400": errorResponse("validation_failed"),
          "401": errorResponse("unauthorized"),
        },
      },
    },
    "/attachments": {
      post: {
        summary: "본문 이미지 업로드 및 WebP 변환",
        description: "PNG/JPEG/WebP 원본을 받아 긴 변 2560px 이하의 WebP로 변환하고 내용 해시 URL을 반환한다.",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: { file: { type: "string", format: "binary" } },
              },
            },
          },
        },
        responses: {
          "200": json("이미 존재하는 동일 이미지", { type: "object" }),
          "201": json("{ sha256, url, mime, byteSize, width, height, originalFilename }", { type: "object" }),
          "400": errorResponse("validation_failed — 지원하지 않거나 손상된 이미지"),
          "401": errorResponse("unauthorized"),
          "413": errorResponse("payload_too_large — 원본 10MB 또는 변환 결과 2MB 초과"),
        },
      },
    },
    "/attachments/{sha256}": {
      get: {
        summary: "내용 해시로 첨부 이미지 조회",
        parameters: [{ name: "sha256", in: "path", required: true, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } }],
        responses: {
          "200": { description: "WebP 이미지", content: { "image/webp": { schema: { type: "string", format: "binary" } } } },
          "304": { description: "ETag가 일치함" },
          "401": errorResponse("unauthorized"),
          "404": errorResponse("not_found"),
        },
      },
    },
    "/terms/suggest": {
      get: {
        summary: "검색창 자동완성 — 앞부분이 맞거나 비슷한 표기 (최대 8개)",
        parameters: [{ name: "q", in: "query", required: true, schema: { type: "string" } }],
        responses: {
          // 각 항목의 prefix=true는 "입력이 이 표기의 앞부분"(자동완성),
          // false는 "비슷하기만 함"(오타 교정 후보)이다.
          "200": json("{ items: [{ slug, matchedText, matchedKind, exact, prefix, ... }] }", { type: "object" }),
          "400": errorResponse("validation_failed — q가 없거나 비어 있다"),
          "401": errorResponse("unauthorized"),
        },
      },
    },
    "/terms/lookup": {
      post: {
        summary: "문서에 쓰인 표기들이 등록된 용어인지 한 번에 확인한다 (AI-Lint 통합 지점)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["texts"],
                properties: { texts: { type: "array", items: { type: "string" } } },
              },
            },
          },
        },
        responses: {
          "200": json("표기별 매칭 결과와 유사 후보", { type: "object" }),
          "400": errorResponse("validation_failed"),
        },
      },
    },
  },
};
