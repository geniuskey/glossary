#!/usr/bin/env bash
#
# 로컬 Docker에 쌓인 옛 버전의 glossary 이미지를 지운다. 버전마다 앱·마이그레이터·워커
# 태그가 3개씩 생기는데 아무도 지우지 않아 계속 쌓였다. Docker Hub의 태그는 건드리지 않는다.
#
# 사용법:
#   scripts/prune-images.sh             # 최신 2개 버전만 남긴다
#   KEEP=3 scripts/prune-images.sh      # 최신 3개 버전을 남긴다
#   DRY_RUN=1 scripts/prune-images.sh   # 지울 태그만 보여 준다
#
# x.y.z, x.y.z-migrator, x.y.z-worker 태그만 대상이다. latest 계열과 그 밖의 태그,
# 컨테이너(멈춘 것 포함)가 쓰는 태그는 남긴다.

set -euo pipefail

IMAGE="${IMAGE:-euiyun/glossary}"
KEEP="${KEEP:-2}"
DRY_RUN="${DRY_RUN:-}"
[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || { echo "KEEP은 1 이상의 정수여야 한다: $KEEP" >&2; exit 2; }

tags="$(docker image ls --format '{{.Tag}}' "$IMAGE")"
used="$(docker ps -a --format '{{.Image}}')"

# 만든 날짜가 아니라 버전 숫자로 정렬한다. 문자열로 정렬하면 0.3.10이 0.3.9보다 옛것이 된다.
old_versions="$(printf '%s\n' "$tags" \
  | sed -nE 's/^([0-9]+\.[0-9]+\.[0-9]+)(-migrator|-worker)?$/\1/p' \
  | sort -u | sort -t. -k1,1nr -k2,2nr -k3,3nr | tail -n +"$((KEEP + 1))")"

[ -n "$old_versions" ] || { echo "지울 옛 이미지가 없다."; exit 0; }

for version in $old_versions; do
  for tag in "$version" "$version-migrator" "$version-worker"; do
    grep -qxF -- "$tag" <<<"$tags" || continue
    ref="${IMAGE}:${tag}"
    if grep -qxF -- "$ref" <<<"$used"; then
      echo "남김(컨테이너가 사용 중): $ref"
    elif [ -n "$DRY_RUN" ]; then
      echo "지울 대상: $ref"
    elif docker image rm "$ref" >/dev/null; then
      echo "지움: $ref"
    else
      echo "남김(삭제 실패): $ref" >&2
    fi
  done
done
