import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { users } from "@glossary/db";
import { AppShell } from "@/components/app-shell";
import { DensityToggle } from "@/components/density-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ssoErrorMessage } from "@/lib/auth/sso/errors";
import { getDb } from "@/lib/db";
import { ProfileForm } from "./profile-form";
import { AccountDeletionForm } from "./account-deletion-form";

export const metadata = { title: "설정" };

const ROLE_LABEL = { admin: "관리자", editor: "편집자", viewer: "뷰어" } as const;

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [account] = await getDb()
    .select({ externalId: users.externalId, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);
  const rawRefreshStatus = (await searchParams).ssoRefresh;
  const refreshStatus = Array.isArray(rawRefreshStatus) ? rawRefreshStatus[0] : rawRefreshStatus;
  const initialSsoMessage = refreshStatus === "success"
    ? { ok: true, text: "로그인 계정 정보를 다시 가져왔습니다." }
    : refreshStatus
      ? { ok: false, text: ssoErrorMessage(refreshStatus) ?? "로그인 계정 정보를 가져오지 못했습니다." }
      : undefined;

  const displayName = user.name || user.email;

  return (
    <AppShell user={user} title="설정" current="settings">
      <header className="mb-8 border-b border-line pb-5">
        <p className="text-xs font-semibold text-brand">내 환경</p>
        <p className="mt-2 text-xl font-semibold tracking-tight text-balance lg:hidden">설정</p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-5" aria-labelledby="account-heading">
          <div className="flex items-start gap-3">
            <span
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-sm font-semibold text-brand-on"
              aria-hidden="true"
            >
              {displayName.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <h2 id="account-heading" className="font-semibold text-ink text-balance">내 계정</h2>
              <p className="mt-1 truncate text-sm text-ink-2">{displayName}</p>
              <p className="mt-0.5 break-all text-xs text-ink-3">{user.email}</p>
            </div>
            <span className="chip ml-auto shrink-0">{ROLE_LABEL[user.role]}</span>
          </div>
          <ProfileForm
            initialName={user.name}
            canRefreshSso={Boolean(account?.externalId)}
            initialSsoMessage={initialSsoMessage}
          />
          <p className="mt-2 text-xs leading-5 text-ink-3">이메일은 로그인 계정에서 관리되며, 표시 이름은 수정 이력에도 사용됩니다.</p>
        </section>

        <section className="card flex flex-col p-5" aria-labelledby="appearance-heading">
          <h2 id="appearance-heading" className="font-semibold text-ink text-balance">화면</h2>
          <p className="mt-1 text-sm leading-6 text-ink-2">
            시스템 설정을 따르거나 밝은 화면과 어두운 화면을 직접 선택할 수 있습니다. 촘촘하게 하면 여백을 줄여 한 화면에 더 많이 보여 줍니다.
          </p>
          <div className="mt-auto flex items-center justify-between border-t border-line pt-4">
            <span className="text-xs font-medium text-ink-3">색상 테마</span>
            <ThemeToggle alwaysShowLabel />
          </div>
          <div className="flex items-center justify-between pt-3">
            <span className="text-xs font-medium text-ink-3">정보 밀도</span>
            <DensityToggle />
          </div>
        </section>
      </div>

      {user.role === "admin" && (
        <section className="card mt-4 flex flex-col gap-4 p-5 sm:flex-row sm:items-center" aria-labelledby="workspace-heading">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-brand">관리자 전용</p>
            <h2 id="workspace-heading" className="mt-1 font-semibold text-ink text-balance">관리자 패널</h2>
            <p className="mt-1 text-sm leading-6 text-ink-2">
              사용자 역할과 로그인 세션을 관리하고 Google 로그인 또는 회사 SSO 설정으로 이동합니다.
            </p>
          </div>
          <Link href="/admin" className="btn-ghost shrink-0 self-start sm:self-auto">
            관리자 패널 열기 <span aria-hidden="true">→</span>
          </Link>
        </section>
      )}

      <section id="api-keys" className="card mt-4 flex scroll-mt-6 flex-col gap-4 p-5 sm:flex-row sm:items-center" aria-labelledby="api-keys-heading">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-brand">개발자 설정</p>
          <h2 id="api-keys-heading" className="mt-1 font-semibold text-ink text-balance">API 키</h2>
          <p className="mt-1 text-sm leading-6 text-ink-2">
            외부 도구에 사용할 키를 발급하고 관리합니다.
          </p>
        </div>
        <Link href="/settings/api-keys" className="btn-ghost shrink-0 self-start sm:self-auto">
          API 키 관리 열기 <span aria-hidden="true">→</span>
        </Link>
      </section>

      <AccountDeletionForm email={user.email} requiresPassword={Boolean(account?.passwordHash)} />
    </AppShell>
  );
}
