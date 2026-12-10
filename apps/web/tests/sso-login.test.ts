import { eq, sql } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import { apiKeys, createDb, sessions, users } from "@glossary/db";
import { applySsoLogin } from "../src/lib/auth/sso/login.js";
import { hashPassword } from "../src/lib/auth/password.js";

const db = createDb(process.env.DATABASE_URL!);
const createdUserIds: string[] = [];

afterAll(async () => {
  for (const id of createdUserIds) await db.delete(users).where(eq(users.id, id));
});

function unique(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function identity(over: Partial<{ subject: string; email: string; name: string; groups: string[] }> = {}) {
  return {
    subject: over.subject ?? unique("sub"),
    email: over.email ?? `${unique("sso")}@example.com`,
    name: over.name ?? "김철수",
    groups: over.groups ?? [],
  };
}

async function login(input: Parameters<typeof applySsoLogin>[0]) {
  const result = await applySsoLogin(input);
  if (result.ok) createdUserIds.push(result.user.id);
  return result;
}

async function rowOf(id: string) {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row!;
}

test("처음 온 사람의 계정을 만들고 비밀번호는 두지 않는다", async () => {
  const id = identity();

  const result = await login({ identity: id, isAdmin: false, autoCreate: true });

  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const row = await rowOf(result.user.id);
  expect(result.created).toBe(true);
  expect(row.externalId).toBe(id.subject);
  expect(row.ssoGroups).toEqual(id.groups);
  expect(row.role).toBe("viewer");
  // 임의의 해시를 채우면 "비밀번호가 있는 것처럼 보이지만 아무도 모르는 계정"이 된다.
  expect(row.passwordHash).toBeNull();
});

test("자동 생성이 꺼져 있으면 계정을 만들지 않는다", async () => {
  const result = await login({ identity: identity(), isAdmin: false, autoCreate: false });

  expect(result).toEqual({ ok: false, reason: "no_account" });
});

// 계정을 찾는 열쇠는 이메일이 아니라 sub다. 이메일로만 찾으면 회사 이메일이 바뀐
// 사람이 새 계정으로 갈라지고, 그때부터 이력이 두 사람 것으로 쪼개진다.
test("이메일이 바뀌어도 같은 sub면 같은 계정이고 사용자가 관리하는 이름은 유지한다", async () => {
  const first = identity();
  const created = await login({ identity: first, isAdmin: false, autoCreate: true });
  expect(created.ok).toBe(true);
  if (!created.ok) return;

  const again = await login({
    identity: { ...first, email: `${unique("changed")}@example.com`, name: "김철수(변경)" },
    isAdmin: false,
    autoCreate: true,
  });

  expect(again.ok).toBe(true);
  if (!again.ok) return;
  expect(again.user.id).toBe(created.user.id);
  expect(again.created).toBe(false);
  const row = await rowOf(again.user.id);
  expect(row.name).toBe("김철수");
  expect(row.email).not.toBe(first.email);
});

// SSO를 켜기 전부터 비밀번호로 쓰던 계정을 한 번 이어 붙이는 경로다.
test("이메일이 같은 기존 계정에 sub를 붙인다", async () => {
  const email = `${unique("legacy")}@example.com`;
  const [existing] = await db
    .insert(users)
    .values({ email, name: "기존 사용자", passwordHash: await hashPassword("irrelevant"), role: "editor" })
    .returning();
  createdUserIds.push(existing!.id);

  const result = await login({ identity: identity({ email }), isAdmin: false, autoCreate: true });

  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.user.id).toBe(existing!.id);
  const row = await rowOf(existing!.id);
  expect(row.externalId).not.toBeNull();
  // 개방 가입은 이메일을 확인하지 않아, 이 비밀번호가 이메일 주인의 것이라는 근거가 없다.
  // 이어 붙인 뒤에는 SSO로만 들어온다(관리자만 예외 — 아래 테스트).
  expect(row.passwordHash).toBeNull();
});

async function credentialsOf(userId: string) {
  const [session] = await db.insert(sessions).values({ id: unique("session"), userId, expiresAt: new Date(Date.now() + 86_400_000) }).returning();
  const [key] = await db.insert(apiKeys).values({ name: "먼저 만든 키", prefix: unique("p").slice(0, 24), keyHash: "x", createdBy: userId }).returning();
  return {
    async sessionAlive() { return (await db.select().from(sessions).where(eq(sessions.id, session!.id))).length === 1; },
    async keyRevoked() { return (await db.select().from(apiKeys).where(eq(apiKeys.id, key!.id)))[0]!.revokedAt !== null; },
  };
}

// 남의 회사 이메일로 먼저 가입해 둔 사람이, 진짜 주인이 SSO로 처음 들어와 관리자 그룹 역할로
// 올라간 계정을 자기 비밀번호·세션·API 키로 이어 쓰던 탈취 경로(2026-12 리뷰).
test("먼저 가입해 둔 계정에 SSO를 이으면 그 계정의 비밀번호·세션·API 키를 모두 끊는다", async () => {
  const email = `${unique("squat")}@example.com`;
  const [squatter] = await db.insert(users)
    .values({ email, name: "먼저 가입한 사람", passwordHash: await hashPassword("attacker-password"), role: "viewer" })
    .returning();
  createdUserIds.push(squatter!.id);
  const before = await credentialsOf(squatter!.id);

  const result = await login({ identity: identity({ email }), isAdmin: true, autoCreate: true });

  expect(result.ok && result.user).toMatchObject({ id: squatter!.id, role: "admin" });
  expect((await rowOf(squatter!.id)).passwordHash).toBeNull();
  expect(await before.sessionAlive()).toBe(false);
  expect(await before.keyRevoked()).toBe(true);
});

test("연결 전부터 관리자였던 계정은 비밀번호·세션을 남긴다 — SSO가 고장 났을 때 들어올 길이다", async () => {
  const email = `${unique("setup-admin")}@example.com`;
  const [admin] = await db.insert(users)
    .values({ email, name: "설치 관리자", passwordHash: await hashPassword("admin-password"), role: "admin" })
    .returning();
  createdUserIds.push(admin!.id);
  const before = await credentialsOf(admin!.id);

  const result = await login({ identity: identity({ email }), isAdmin: true, autoCreate: true });

  expect(result.ok).toBe(true);
  expect((await rowOf(admin!.id)).passwordHash).not.toBeNull();
  expect(await before.sessionAlive()).toBe(true);
  expect(await before.keyRevoked()).toBe(false);
});

test("로그인한 채 자기 계정에 SSO를 잇는 재동기화는 비밀번호·세션을 남긴다", async () => {
  const email = `${unique("self-link")}@example.com`;
  const [member] = await db.insert(users)
    .values({ email, name: "직접 잇는 사람", passwordHash: await hashPassword("own-password"), role: "editor" })
    .returning();
  createdUserIds.push(member!.id);
  const before = await credentialsOf(member!.id);

  const result = await login({ identity: identity({ email }), isAdmin: false, autoCreate: false, refreshProfile: true, expectedUserId: member!.id });

  expect(result.ok).toBe(true);
  expect((await rowOf(member!.id)).passwordHash).not.toBeNull();
  expect(await before.sessionAlive()).toBe(true);
});

test("이메일 연결을 허용하지 않으면 같은 이메일의 기존 계정에 sub를 붙이지 않는다", async () => {
  const email = `${unique("unverified-link")}@example.com`;
  const [existing] = await db.insert(users).values({ email, name: "기존 사용자", role: "admin" }).returning();
  createdUserIds.push(existing!.id);

  const result = await login({ identity: identity({ email }), isAdmin: false, autoCreate: true, allowEmailLink: false });

  expect(result).toEqual({ ok: false, reason: "unverified_email" });
  expect((await rowOf(existing!.id)).externalId).toBeNull();
});

// IdP에서 계정을 지웠다 다시 만든 사람은 이메일이 같고 sub가 다르다. 덮어쓰면
// 그 사람이 남의 이력을 이어받는다 — 사람이 개입하도록 막는다.
test("이미 다른 sub에 묶인 이메일은 거절한다", async () => {
  const email = `${unique("bound")}@example.com`;
  const first = await login({ identity: identity({ email }), isAdmin: false, autoCreate: true });
  expect(first.ok).toBe(true);

  const result = await login({ identity: identity({ email }), isAdmin: false, autoCreate: true });

  expect(result).toEqual({ ok: false, reason: "email_conflict" });
});

// 그룹 claim이 한 번 비어서 오는 것만으로 관리자가 편집자로 떨어지면, 그 순간
// 아무도 계정을 되돌릴 수 없다(관리자 전용 화면에서 잠긴다).
test("역할은 올라가기만 하고 내려가지 않는다", async () => {
  const id = identity();
  const created = await login({ identity: id, isAdmin: false, autoCreate: true });
  expect(created.ok).toBe(true);
  if (!created.ok) return;

  const promoted = await login({ identity: id, isAdmin: true, autoCreate: true });
  expect(promoted.ok && promoted.user.role).toBe("admin");

  const demoted = await login({ identity: id, isAdmin: false, autoCreate: true });
  expect(demoted.ok && demoted.user.role).toBe("admin");
});

test("로그인할 때마다 SSO 그룹/조직을 최신 claim으로 동기화한다", async () => {
  const id = identity({ groups: ["Platform 조직"] });
  const created = await login({ identity: id, isAdmin: false, autoCreate: true });
  expect(created.ok).toBe(true);
  if (!created.ok) return;

  await login({
    identity: { ...id, groups: ["Search 조직", "Glossary Editors"] },
    isAdmin: false,
    autoCreate: true,
  });

  expect((await rowOf(created.user.id)).ssoGroups).toEqual(["Search 조직", "Glossary Editors"]);
});

// 이메일을 따라가려다 users_email_lower_unique를 위반하면 로그인 전체가 500이 된다.
// 역할·그룹은 갱신하되 이메일과 사용자가 관리하는 이름은 두는 편이 낫다.
test("바뀐 이메일을 다른 계정이 이미 쓰고 있으면 이메일만 그대로 둔다", async () => {
  const taken = `${unique("taken")}@example.com`;
  const other = await login({ identity: identity({ email: taken }), isAdmin: false, autoCreate: true });
  expect(other.ok).toBe(true);

  const mine = identity();
  const created = await login({ identity: mine, isAdmin: false, autoCreate: true });
  expect(created.ok).toBe(true);
  if (!created.ok) return;

  const result = await login({
    identity: { ...mine, email: taken, name: "이름은 바뀐다" },
    isAdmin: false,
    autoCreate: true,
  });

  expect(result.ok).toBe(true);
  const row = await rowOf(created.user.id);
  expect(row.email).toBe(mine.email);
  expect(row.name).toBe(mine.name);
  const [dupes] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(sql`lower(${users.email}) = ${taken}`);
  expect(dupes!.n).toBe(1);
});

test("과거에 저장된 깨진 SSO 이름은 다음 로그인에서 복구한다", async () => {
  const id = identity({ name: Buffer.from("김의윤", "utf8").toString("latin1") });
  const created = await login({ identity: id, isAdmin: false, autoCreate: true });
  expect(created.ok).toBe(true);
  if (!created.ok) return;

  await login({ identity: { ...id, name: "김의윤" }, isAdmin: false, autoCreate: true });
  expect((await rowOf(created.user.id)).name).toBe("김의윤");
});

test("사용자가 요청한 재동기화는 정상 형태의 기존 이름도 SSO 값으로 덮어쓴다", async () => {
  const id = identity({ name: "회사 이름" });
  const created = await login({ identity: id, isAdmin: false, autoCreate: true });
  expect(created.ok).toBe(true);
  if (!created.ok) return;
  await db.update(users).set({ name: "직접 바꾼 이름" }).where(eq(users.id, created.user.id));

  const refreshed = await login({
    identity: id,
    isAdmin: false,
    autoCreate: false,
    refreshProfile: true,
    expectedUserId: created.user.id,
  });

  expect(refreshed.ok).toBe(true);
  expect((await rowOf(created.user.id)).name).toBe("회사 이름");
});

test("재동기화 중 다른 SSO 계정을 선택하면 어느 계정도 덮어쓰지 않는다", async () => {
  const mine = identity({ name: "내 회사 이름" });
  const other = identity({ name: "다른 회사 이름" });
  const mineCreated = await login({ identity: mine, isAdmin: false, autoCreate: true });
  const otherCreated = await login({ identity: other, isAdmin: false, autoCreate: true });
  expect(mineCreated.ok && otherCreated.ok).toBe(true);
  if (!mineCreated.ok || !otherCreated.ok) return;

  const result = await login({
    identity: { ...other, name: "덮어쓰면 안 되는 이름" },
    isAdmin: false,
    autoCreate: false,
    refreshProfile: true,
    expectedUserId: mineCreated.user.id,
  });

  expect(result).toEqual({ ok: false, reason: "identity_mismatch" });
  expect((await rowOf(otherCreated.user.id)).name).toBe("다른 회사 이름");
});
