#!/usr/bin/env bash
#
# 컨테이너 밖 Postgres용 복구 리허설. dump를 별도 DB(glossary_restore_drill)로 실제
# 복구해 보고, 운영 DB와 테이블·마이그레이션·건수를 대조한 뒤 리허설 DB를 지운다.
# 운영 DB에는 읽기 전용 트랜잭션으로 건수만 센다.
#
# `pg_restore --list`는 아카이브 목차가 읽힌다는 것만 보장한다. 대상 서버에 확장
# (vector·pg_trgm)이 없거나 권한이 모자라 실제 복구가 실패하는 백업도 --list는 통과한다.
# 그래서 실제로 복구해 본다. (Compose 설치는 scripts/restore.sh --rehearse)
#
# 사용법:
#   DRILL_ADMIN_URL=postgres://<superuser>@localhost:5434/postgres \
#   DRILL_SOURCE_URL=postgres://glossary:...@localhost:5434/glossary \
#   scripts/restore-drill.sh <dump파일>
#
# DRILL_ADMIN_URL은 DB를 만들고 확장을 설치할 수 있는 계정이어야 한다. 앱 계정은 보통
# CREATEDB가 없고, pgvector 설치에는 슈퍼유저가 필요할 수 있다.
# DRILL_SOURCE_URL을 주면 운영 DB와 대조한다. 백업 뒤에 생긴 편집만큼은 건수가 다를
# 수 있으므로 건수 차이는 경고로만 보이고, 핵심 테이블이 비었거나 테이블 구성·
# 마이그레이션 수가 다르면 실패한다.

set -euo pipefail

DUMP="${1:-}"
[ -n "$DUMP" ] && [ -f "$DUMP" ] || { echo "사용법: scripts/restore-drill.sh <dump파일>" >&2; exit 2; }
: "${DRILL_ADMIN_URL:?DRILL_ADMIN_URL이 필요하다 (DB를 만들 수 있는 계정)}"
DRILL_SOURCE_URL="${DRILL_SOURCE_URL:-}"
# 이름을 고정한다. 이 스크립트가 DROP하는 DB는 이것 하나뿐이어야 한다.
DRILL_DB="glossary_restore_drill"
CORE_TABLES="terms term_surfaces term_revisions users"

base="${DRILL_ADMIN_URL%%\?*}"
query="${DRILL_ADMIN_URL#"$base"}"
drill_url="${base%/*}/${DRILL_DB}${query}"

admin() { PGOPTIONS="-c client_min_messages=warning" psql "$DRILL_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
drop_drill() { admin -c "DROP DATABASE IF EXISTS ${DRILL_DB} WITH (FORCE);" >/dev/null 2>&1 || true; }

workdir="$(mktemp -d)"
trap 'drop_drill; rm -rf "$workdir"' EXIT

# 테이블별 건수와 마이그레이션 수를 "이름 건수" 줄로 뽑는다. 정렬은 DB 콜레이션이 아니라
# C 로케일로 한다 — join은 자기 로케일 기준 정렬을 요구하고, launchd 아래 로케일은 셸과 다르다.
snapshot() {
  PGOPTIONS='-c default_transaction_read_only=on' psql "$1" -X -At -F' ' -v ON_ERROR_STOP=1 -c "
    select table_name,
           (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
      from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE'
    union all
    select '(migrations)', count(*)::text from drizzle.__drizzle_migrations;" | LC_ALL=C sort
}

echo "[1/4] dump 목차 검증 (pg_restore --list)"
pg_restore --list "$DUMP" >/dev/null

echo "[2/4] 리허설 DB(${DRILL_DB})를 새로 만든다 — 운영 DB는 건드리지 않는다"
admin -c "DROP DATABASE IF EXISTS ${DRILL_DB} WITH (FORCE);" -c "CREATE DATABASE ${DRILL_DB};"

echo "[3/4] 리허설 DB로 복구"
started="$(date +%s)"
pg_restore --no-owner --no-acl --exit-on-error --dbname="$drill_url" "$DUMP"
echo "      복구 $(( $(date +%s) - started ))초"

echo "[4/4] 복구 결과 대조"
snapshot "$drill_url" > "$workdir/restored"
failed=0
for table in $CORE_TABLES; do
  n="$(awk -v t="$table" '$1 == t { print $2 }' "$workdir/restored")"
  if [ -z "$n" ] || [ "$n" = "0" ]; then
    echo "실패: 복구한 DB의 ${table}가 비어 있다 (${n:-테이블 없음})." >&2
    failed=1
  fi
done

if [ -n "$DRILL_SOURCE_URL" ]; then
  snapshot "$DRILL_SOURCE_URL" > "$workdir/source"
  if ! diff <(cut -d' ' -f1 "$workdir/restored") <(cut -d' ' -f1 "$workdir/source") >/dev/null; then
    echo "실패: 복구한 DB와 운영 DB의 테이블 구성이 다르다." >&2
    diff <(cut -d' ' -f1 "$workdir/restored") <(cut -d' ' -f1 "$workdir/source") >&2 || true
    failed=1
  fi
  restored_m="$(awk '$1 == "(migrations)" { print $2 }' "$workdir/restored")"
  source_m="$(awk '$1 == "(migrations)" { print $2 }' "$workdir/source")"
  if [ "$restored_m" != "$source_m" ]; then
    echo "실패: 마이그레이션 수가 다르다 (복구 ${restored_m}, 운영 ${source_m})." >&2
    failed=1
  fi
  LC_ALL=C join "$workdir/restored" "$workdir/source" | awk '$2 != $3 { printf "      경고: %s 복구 %s / 운영 %s\n", $1, $2, $3; d++ } END { if (!d) print "      모든 테이블 건수가 운영 DB와 같다." }'
fi

awk -v core=" $CORE_TABLES (migrations) " 'index(core, " " $1 " ") { printf "      %s=%s\n", $1, $2 }' "$workdir/restored"
[ "$failed" = "0" ] || exit 1
echo "리허설 통과: ${DUMP}"
