#!/usr/bin/env bash
# launchd가 매일 부르는 백업 작업. 네이티브(Homebrew) Postgres로 운영하는 macOS 설치용이다.
# 설치: scripts/macos/install-backup.sh
#
# launchd는 실패한 종료 코드를 아무에게도 보여 주지 않는다. 알림이 없으면 백업이
# 몇 주째 실패해도 로그 파일을 열어 보기 전까지 모른다 — 그래서 실패는 macOS 알림으로 띄운다.
set -uo pipefail
# launchd의 PATH에는 Homebrew가 없다. 그대로 두면 pg_dump를 못 찾거나 시스템의 다른 버전을 쓴다.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
export BACKUP_DIR="${BACKUP_DIR:-$HOME/Backups/glossary}"
KEEP_DAYS="${KEEP_DAYS:-30}"

notify() { osascript -e "display notification \"$1\" with title \"Glossary 백업\"" >/dev/null 2>&1 || true; }
fail() { echo "[$(date '+%F %T')] FAILED: $1" >&2; notify "실패: $1"; exit 1; }

cd "$REPO" || fail "저장소 경로 없음: $REPO"

# 앱과 같은 루트 .env의 DATABASE_URL을 쓴다. 따로 적어 두면 DB를 옮긴 뒤 백업만 옛 DB를 뜬다.
url="$(sed -n 's/^DATABASE_URL=//p' .env 2>/dev/null | tail -n 1)"
url="${url%\"}"; url="${url#\"}"; url="${url%\'}"; url="${url#\'}"
[ -n "$url" ] || fail ".env에 DATABASE_URL이 없음"

# dump에는 비밀번호 해시와 암호화된 API 키가 들어 있다. 다른 계정이 읽지 못하게 만든다.
umask 077

echo "[$(date '+%F %T')] backup start"
BACKUP_DATABASE_URL="$url" bash scripts/backup.sh || fail "pg_dump 또는 dump 검증 실패"

# 성공한 뒤에만 지운다. 실패가 이어지는 동안 오래된 백업까지 사라지면 남는 것이 없다.
find "$BACKUP_DIR" -name 'glossary-*.dump' -mtime +"$KEEP_DAYS" -delete

# 일요일마다 방금 뜬 dump를 실제로 복구해 본다. 앞부분만 남고 잘린 dump도 목차는 읽혀
# `pg_restore --list`를 통과했다(2026-12-10 실측) — 복구해 봐야만 드러난다.
# Homebrew Postgres는 설치한 macOS 사용자가 슈퍼유저라 리허설 DB와 확장을 만들 수 있다.
if [ "$(date +%u)" = "7" ] || [ "${FORCE_DRILL:-}" = "1" ]; then
  hostport="${url#*@}"; hostport="${hostport%%/*}"
  latest="$(ls -t "$BACKUP_DIR"/glossary-*.dump | head -n 1)"
  echo "[$(date '+%F %T')] restore drill: $latest"
  DRILL_ADMIN_URL="${DRILL_ADMIN_URL:-postgres://$(id -un)@${hostport}/postgres}" \
    DRILL_SOURCE_URL="$url" bash scripts/restore-drill.sh "$latest" || fail "복구 리허설 실패"
fi
echo "[$(date '+%F %T')] backup done"
