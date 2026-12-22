import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { createDb, ssoConfig } from "@glossary/db";
import {
  discoverSso,
  discoveryUrl,
  loadSsoConfig,
  publicSsoConfig,
  readDiscovery,
  saveSsoConfig,
  SSO_CONFIG_ID,
  validateSsoConfig,
  resolveSsoMode,
  resolveLoginSsoMode,
  resolvePasswordLoginEnabled,
  type SsoConfig,
} from "../src/lib/auth/sso/config.js";

const db = createDb(process.env.DATABASE_URL!);

// sso_config는 행이 하나뿐인 테이블이라(체크 제약) 이 파일은 그 한 행을 고쳤다가
// 되돌린다. vitest.config.ts가 파일 병렬 실행을 꺼 둬서 다른 파일과 겹치지 않는다.
let original: SsoConfig;

beforeAll(async () => {
  original = await loadSsoConfig();
});

afterAll(async () => {
  await db.update(ssoConfig).set(original).where(eq(ssoConfig.id, SSO_CONFIG_ID));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const READY = {
  mode: "oidc" as const,
  enabled: true,
  protocol: "oidc" as const,
  issuer: "https://idp.example.com",
  jwksUri: "https://idp.example.com/jwks",
  authorizationEndpoint: "https://idp.example.com/authorize",
  tokenEndpoint: "https://idp.example.com/token",
  clientId: "glossary",
  clientSecret: "s3cr3t",
};

test("꺼져 있으면 아무것도 요구하지 않는다", () => {
  expect(validateSsoConfig({ ...original, mode: "disabled", enabled: false })).toEqual([]);
});

// 빈 설정으로 enabled만 켜면 로그인 화면에 버튼이 생기고, 누른 사람은 IdP 대신
// 에러로 튕긴다 — 그 실패는 운영자가 아니라 사용자에게 먼저 보인다.
test("켤 때 빠진 값은 이름을 붙여 돌려준다", () => {
  const problems = validateSsoConfig({ ...original, mode: "oidc", enabled: true });

  expect(problems.length).toBeGreaterThan(0);
  expect(problems.join(" ")).toContain("클라이언트 ID");
  expect(validateSsoConfig({ ...original, ...READY })).toEqual([]);
});

// 그룹을 읽지 못하면 관리자 그룹은 영원히 아무에게도 걸리지 않는다 — 에러 없이 조용히.
test("그룹 claim 없이 관리자 그룹만 지정하면 막는다", () => {
  const problems = validateSsoConfig({ ...original, ...READY, groupClaims: [], adminGroups: ["ops"] });

  expect(problems.join(" ")).toContain("그룹 claim");
  expect(
    validateSsoConfig({ ...original, ...READY, groupClaims: [], editorGroups: ["editors"] }).join(" "),
  ).toContain("편집 그룹");
});

test("바깥으로 나가는 설정에는 시크릿이 없고 있는지 여부만 있다", () => {
  const view = publicSsoConfig({ ...original, clientSecret: "s3cr3t" });

  expect(view).not.toHaveProperty("clientSecret");
  expect(view.hasClientSecret).toBe(true);
  expect(typeof view.passwordLoginEnabled).toBe("boolean");
  expect(publicSsoConfig({ ...original, clientSecret: "" }).hasClientSecret).toBe(false);
});

test("DB에 로그인 정책이 없을 때만 기존 PASSWORD_LOGIN_ENABLED를 초기값으로 쓴다", () => {
  expect(resolvePasswordLoginEnabled({ passwordLoginEnabled: null }, { PASSWORD_LOGIN_ENABLED: "false" })).toBe(false);
  expect(resolvePasswordLoginEnabled({ passwordLoginEnabled: null }, {})).toBe(true);
  expect(resolvePasswordLoginEnabled({ passwordLoginEnabled: true }, { PASSWORD_LOGIN_ENABLED: "false" })).toBe(true);
  expect(resolvePasswordLoginEnabled({ passwordLoginEnabled: false }, { PASSWORD_LOGIN_ENABLED: "true" })).toBe(false);
});

test("명시 모드가 없을 때는 기존 DB 값이나 예전 proxy 모드만 추론한다", () => {
  expect(resolveSsoMode({ mode: null, enabled: true, protocol: "oidc" }, {})).toBe("oidc");
  expect(resolveSsoMode({ mode: null, enabled: false, protocol: "oauth2" }, {})).toBe("disabled");
  expect(resolveSsoMode(
    { mode: null, enabled: true, protocol: "oidc" },
    { OAUTH2_PROXY_ENABLED: "true" },
  )).toBe("oidc");
  expect(resolveSsoMode(
    { mode: null, enabled: true, protocol: "oidc" },
    { AUTH_MODE: "oauth2-proxy" },
  )).toBe("oauth2-proxy");
  expect(resolveSsoMode(
    { mode: "disabled", enabled: true, protocol: "oidc" },
    { OAUTH2_PROXY_ENABLED: "true" },
  )).toBe("disabled");
});

test("새 proxy capability는 빈 설치의 최초 관리자 로그인에서만 초기 모드가 된다", () => {
  const empty = { mode: null, enabled: false, protocol: "oidc" as const };
  expect(resolveLoginSsoMode(empty, true, { OAUTH2_PROXY_ENABLED: "true" })).toBe("oauth2-proxy");
  expect(resolveLoginSsoMode(empty, false, { OAUTH2_PROXY_ENABLED: "true" })).toBe("disabled");
});

test("oauth2-proxy 모드는 배포 capability가 없으면 저장 검증을 통과하지 않는다", () => {
  vi.stubEnv("AUTH_MODE", "local");
  vi.stubEnv("SSO_TRUST_PROXY_HEADERS", "false");
  vi.stubEnv("OAUTH2_PROXY_ENABLED", "false");
  expect(validateSsoConfig({ ...original, mode: "oauth2-proxy", enabled: false }).join(" ")).toContain(
    "OAUTH2_PROXY_ENABLED=true",
  );
  vi.stubEnv("OAUTH2_PROXY_ENABLED", "true");
  expect(validateSsoConfig({ ...original, mode: "oauth2-proxy", enabled: false })).toEqual([]);
});

test("설정을 저장하면 그대로 읽힌다", async () => {
  const result = await saveSsoConfig({ ...READY, nameClaims: ["displayName", "name"] }, null);

  expect(result.ok).toBe(true);
  const saved = await loadSsoConfig();
  expect(saved.nameClaims).toEqual(["displayName", "name"]);
  expect(saved.enabled).toBe(true);
});

// 설정 화면은 시크릿을 되받지 못해 언제나 빈 칸으로 열린다. 그 빈 칸을 저장으로
// 반영하면 버튼 문구 하나 고칠 때마다 SSO가 조용히 꺼진다.
test("빈 문자열 시크릿은 저장된 값을 지우지 않는다", async () => {
  await saveSsoConfig(READY, null);

  const result = await saveSsoConfig({ clientSecret: "", buttonLabel: "사내 계정" }, null);

  expect(result.ok).toBe(true);
  const saved = await loadSsoConfig();
  expect(saved.clientSecret).toBe("s3cr3t");
  expect(saved.buttonLabel).toBe("사내 계정");
});

test("시크릿을 지우려면 null을 보내야 하고, 켜져 있으면 거절된다", async () => {
  await saveSsoConfig(READY, null);

  const result = await saveSsoConfig({ clientSecret: null }, null);

  expect(result.ok).toBe(false);
  expect(result.ok === false && result.problems.join(" ")).toContain("클라이언트 시크릿");
  // 거절된 저장은 아무것도 바꾸지 않는다.
  expect((await loadSsoConfig()).clientSecret).toBe("s3cr3t");
});

test("발견 문서에서 필요한 것만 꺼내고, 엔드포인트가 없으면 null이다", () => {
  const doc = {
    issuer: "https://idp.example.com",
    authorization_endpoint: "https://idp.example.com/authorize",
    token_endpoint: "https://idp.example.com/token",
    userinfo_endpoint: "https://idp.example.com/userinfo",
    claims_supported: ["sub", "email", 42, "preferred_username"],
    jwks_uri: "https://idp.example.com/jwks",
  };

  expect(readDiscovery(doc)).toEqual({
    issuer: "https://idp.example.com",
    authorizationEndpoint: "https://idp.example.com/authorize",
    tokenEndpoint: "https://idp.example.com/token",
    userinfoEndpoint: "https://idp.example.com/userinfo",
    jwksUri: "https://idp.example.com/jwks",
    scopesSupported: [],
    claimsSupported: ["sub", "email", "preferred_username"],
  });
  expect(readDiscovery({ issuer: "https://idp.example.com" })).toBeNull();
  expect(readDiscovery(null)).toBeNull();
});

// issuer 끝의 /를 그대로 두면 //.well-known이 되어 404를 주는 IdP가 있다.
test("발견 URL은 issuer 끝의 슬래시를 먹는다", () => {
  expect(discoveryUrl("https://idp.example.com/realms/co/")).toBe(
    "https://idp.example.com/realms/co/.well-known/openid-configuration",
  );
  expect(discoveryUrl("https://idp.example.com/", "oauth2")).toBe(
    "https://idp.example.com/.well-known/oauth-authorization-server",
  );
});

test("발견 요청이 실패하면 null이다", async () => {
  vi.stubGlobal("fetch", async () => new Response("nope", { status: 404 }));

  expect(await discoverSso("https://idp.example.com", "oidc")).toBeNull();
});

test("OAuth 2.0은 userinfo가 필수지만 Issuer와 JWKS는 요구하지 않는다", () => {
  const oauth = { ...original, ...READY, mode: "oauth2" as const, protocol: "oauth2" as const, issuer: "", jwksUri: "", userinfoEndpoint: "" };
  expect(validateSsoConfig(oauth).join(" ")).toContain("사용자 정보");
  expect(validateSsoConfig({ ...oauth, userinfoEndpoint: "https://idp.example.com/me" })).toEqual([]);
});

test("토큰 엔드포인트의 서버를 바꾸면 저장된 시크릿을 그 서버로 보내지 않게 다시 입력받는다", async () => {
  expect(await saveSsoConfig({ ...READY }, null)).toMatchObject({ ok: true });
  const { clientSecret: _secret, ...withoutSecret } = READY;
  const moved = await saveSsoConfig({ ...withoutSecret, tokenEndpoint: "https://other.example.net/token" }, null);
  expect(moved).toMatchObject({ ok: false });
  expect(JSON.stringify(moved)).toContain("시크릿을 다시 입력");
  expect((await loadSsoConfig()).tokenEndpoint).toBe(READY.tokenEndpoint);
  expect(await saveSsoConfig({ ...withoutSecret, tokenEndpoint: "https://idp.example.com/oauth/token" }, null)).toMatchObject({ ok: true });
});
