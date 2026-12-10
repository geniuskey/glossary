import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { apiKeys, sessions, ssoWithdrawals, users } from "@glossary/db";
import { ssoSubjectHash } from "@/lib/auth/account-policy";
import { getDb } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/current-user";
import type { SsoIdentity } from "./claims";
import { looksLikeMojibake } from "./encoding";

export type SsoLoginResult =
  | { ok: true; user: CurrentUser; created: boolean }
  | { ok: false; reason: "no_account" | "email_conflict" | "identity_mismatch" | "unverified_email" };

/**
 * R132: IdP가 확인해 준 사람을 이 앱의 계정에 붙인다.
 *
 * 계정을 찾는 열쇠는 **이메일이 아니라 sub**다. 사람은 이름도 이메일도 바꾸지만
 * sub는 그대로라서, sub로 먼저 찾아야 이메일이 바뀐 사람이 새 계정으로 갈라지지 않는다.
 * 이메일 조회는 "SSO를 켜기 전에 비밀번호로 쓰던 계정"을 한 번 이어 붙이기 위한
 * 경로다(그 뒤로는 external_id로 찾는다).
 */
export async function applySsoLogin(input: {
  identity: SsoIdentity;
  isAdmin: boolean;
  /** 편집 그룹에 속한 사람. 새 계정은 viewer 대신 editor로 시작하고, 기존 viewer는 editor로 올린다. */
  isEditor?: boolean;
  autoCreate: boolean;
  /** 사용자가 명시적으로 요청한 재동기화에서는 로컬에서 바꾼 표시 이름도 IdP 값으로 되돌린다. */
  refreshProfile?: boolean;
  /** 재동기화 도중 다른 회사 계정을 선택해 현재 세션과 다른 계정을 덮어쓰는 일을 막는다. */
  expectedUserId?: string;
  /** Proxy headers authenticate every request; they do not express consent to rejoin. */
  automatic?: boolean;
  /**
   * 이메일만으로 기존 계정에 sub를 붙여도 되는가. 사용자가 IdP에서 자기 이메일을 고칠 수
   * 있으면(Keycloak 기본값 등) 관리자 이메일로 바꾼 사람이 그 계정을 넘겨받는다 — IdP가
   * 이메일을 확인해 줬을 때만 켠다. 프록시 헤더는 앞단이 이미 신뢰 경계라 기본값은 true다.
   */
  allowEmailLink?: boolean;
}): Promise<SsoLoginResult> {
  const {
    identity,
    isAdmin,
    isEditor = false,
    autoCreate,
    refreshProfile = false,
    expectedUserId,
    automatic = false,
    allowEmailLink = true,
  } = input;
  const db = getDb();

  return db.transaction(async (tx) => {
    // Serialize creation, withdrawal, and role changes, including non-admin proxy requests.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('glossary_admin_roles'))`);
    const subjectHash = ssoSubjectHash(identity.subject);
    const [withdrawn] = await tx.select().from(ssoWithdrawals).where(eq(ssoWithdrawals.subjectHash, subjectHash)).limit(1);
    if (automatic && withdrawn) return { ok: false as const, reason: "no_account" as const };

    const [bySubject] = await tx.select().from(users).where(eq(users.externalId, identity.subject)).limit(1);
    if (bySubject) {
      if (expectedUserId && bySubject.id !== expectedUserId) {
        return { ok: false as const, reason: "identity_mismatch" as const };
      }
      const patch = await syncPatch(tx, bySubject, identity, isAdmin, isEditor, refreshProfile);
      const user = await applyPatch(tx, bySubject, patch);
      await tx.delete(ssoWithdrawals).where(eq(ssoWithdrawals.subjectHash, subjectHash));
      return { ok: true as const, user, created: false };
    }

    const [byEmail] = await tx
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${identity.email}`)
      .limit(1);
    if (byEmail) {
      if (expectedUserId && byEmail.id !== expectedUserId) {
        return { ok: false as const, reason: "identity_mismatch" as const };
      }
      // 여기서 새 계정 생성으로 넘어가면 users_email_lower_unique 위반으로 500이 된다. 거절로 끝낸다.
      if (!allowEmailLink) return { ok: false as const, reason: "unverified_email" as const };
      // 이미 다른 sub에 묶인 계정이다. 덮어쓰면 IdP에서 계정 하나를 지웠다 다시 만든
      // 사람이 남의 이력을 이어받는 일이 생기므로, 사람이 개입하도록 막는다.
      if (byEmail.externalId && byEmail.externalId !== identity.subject) {
        return { ok: false as const, reason: "email_conflict" as const };
      }
      const patch = await syncPatch(tx, byEmail, identity, isAdmin, isEditor, refreshProfile);
      // 개방 가입은 이메일을 확인하지 않는다. 남의 회사 이메일로 먼저 가입해 둔 사람의 비밀번호·
      // 세션·API 키가 여기서 그대로 이어지면, 진짜 주인이 SSO로 처음 들어오는 순간 IdP 그룹으로
      // 올라간 역할을 그 사람이 쓴다(2026-12 리뷰). IdP가 확인한 것은 이메일의 주인이지 이 비밀번호의
      // 주인이 아니므로 버린다. 예외 둘: 연결 전부터 관리자였던 계정은 개방 가입으로 생길 수 없고
      // (설치·seed-admin·관리자 승격) SSO가 고장 났을 때 들어올 유일한 길이다. 로그인한 채
      // 재동기화(expectedUserId)하는 사람은 비밀번호와 IdP를 둘 다 증명했고, 세션을 지우면
      // 그 요청 중에 로그아웃된다.
      const distrustCredentials = byEmail.role !== "admin" && !expectedUserId;
      if (distrustCredentials) {
        await tx.delete(sessions).where(eq(sessions.userId, byEmail.id));
        await tx.update(apiKeys).set({ revokedAt: new Date() })
          .where(and(eq(apiKeys.createdBy, byEmail.id), isNull(apiKeys.revokedAt)));
      }
      const user = await applyPatch(tx, byEmail, {
        ...patch,
        externalId: identity.subject,
        ...(distrustCredentials ? { passwordHash: null } : {}),
      });
      await tx.delete(ssoWithdrawals).where(eq(ssoWithdrawals.subjectHash, subjectHash));
      return {
        ok: true as const,
        user,
        created: false,
      };
    }

    if (expectedUserId) return { ok: false as const, reason: "identity_mismatch" as const };
    if (!autoCreate) return { ok: false as const, reason: "no_account" as const };

    // 비밀번호는 없다(null). 이 계정은 SSO로만 들어온다 — 임의의 해시를 채워 넣으면
    // "비밀번호가 있는 것처럼 보이지만 아무도 모르는 계정"이 되어 재설정 흐름이 헷갈린다.
    const [created] = await tx
      .insert(users)
      .values({
        email: identity.email,
        name: identity.name,
        passwordHash: null,
        externalId: identity.subject,
        ssoGroups: identity.groups,
        role: isAdmin ? "admin" : isEditor ? "editor" : "viewer",
      })
      .returning({ id: users.id, email: users.email, name: users.name, role: users.role });
    if (!created) throw new Error("SSO 계정 생성에 실패했습니다.");
    await tx.delete(ssoWithdrawals).where(eq(ssoWithdrawals.subjectHash, subjectHash));
    return { ok: true as const, user: created, created: true };
  });
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type UserRow = typeof users.$inferSelect;

/**
 * 그룹·이메일은 로그인할 때마다 IdP 값을 따라가고 역할은 올리기만 한다.
 * 표시 이름은 최초 생성 뒤 사용자가 직접 관리한다. 다만 과거 mojibake 이름은
 * 정상 SSO 이름으로 한 번 복구한다.
 */
async function syncPatch(
  tx: Tx,
  existing: UserRow,
  identity: SsoIdentity,
  isAdmin: boolean,
  isEditor: boolean,
  refreshProfile: boolean,
): Promise<Partial<UserRow>> {
  const patch: Partial<UserRow> = {};
  if (
    identity.name
    && identity.name !== existing.name
    && (refreshProfile || looksLikeMojibake(existing.name))
  ) patch.name = identity.name;
  if (!sameGroups(identity.groups, existing.ssoGroups)) patch.ssoGroups = identity.groups;
  if (isAdmin && existing.role !== "admin") patch.role = "admin";
  // 올리기만 한다 — admin을 editor로 내리면 관리자 그룹을 빼먹은 설정 하나로 운영자가 잠긴다.
  else if (isEditor && existing.role === "viewer") patch.role = "editor";

  if (existing.email.toLowerCase() !== identity.email) {
    // 이메일이 바뀐 사람을 따라가되, 그 주소를 이미 다른 계정이 쓰고 있으면 그대로 둔다
    // (users_email_lower_unique 위반으로 로그인 전체가 500이 되는 것보다 낫다).
    const [taken] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(sql`lower(${users.email}) = ${identity.email}`, ne(users.id, existing.id)))
      .limit(1);
    if (!taken) patch.email = identity.email;
  }
  return patch;
}

function sameGroups(current: readonly string[], saved: readonly string[] | null): boolean {
  return saved !== null && current.length === saved.length && current.every((group, index) => group === saved[index]);
}

async function applyPatch(tx: Tx, existing: UserRow, patch: Partial<UserRow>): Promise<CurrentUser> {
  if (Object.keys(patch).length === 0) {
    return { id: existing.id, email: existing.email, name: existing.name, role: existing.role };
  }
  const [updated] = await tx
    .update(users)
    .set(patch)
    .where(eq(users.id, existing.id))
    .returning({ id: users.id, email: users.email, name: users.name, role: users.role });
  if (!updated) throw new Error("SSO 계정 갱신에 실패했습니다.");
  return updated;
}
