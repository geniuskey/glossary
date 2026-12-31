# Glossary

[![CI](https://github.com/geniuskey/glossary/actions/workflows/ci.yml/badge.svg)](https://github.com/geniuskey/glossary/actions/workflows/ci.yml)
[![Docs](https://github.com/geniuskey/glossary/actions/workflows/docs.yml/badge.svg)](https://github.com/geniuskey/glossary/actions/workflows/docs.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)

특정 조직·팀·제품군이 실제로 사용하는 용어를 함께 정리하는 **셀프호스팅 용어집 관리
플랫폼**. 엑셀과 컨플루언스에 흩어진 용어를 단일 사전으로 모으고, AI-Lint 같은 도구가
표기 목록을 API로 조회하고 문서 본문을 검증한다. 발견한 미등록 후보는 사람이 검토해 다시 용어집으로 환류할 수 있다.

**문서: https://geniuskey.github.io/glossary/**

[도움말](https://geniuskey.github.io/glossary/help) ·
[지원](./SUPPORT.md) ·
[기여 안내](./CONTRIBUTING.md) ·
[보안 정책](./SECURITY.md) ·
[변경 이력](./CHANGELOG.md) ·
[GitHub Issues](https://github.com/geniuskey/glossary/issues)

## 언어 지원 범위

현재 버전은 **한국어를 모국어로 쓰면서 기술 용어는 영어와 함께 사용하는 한국 기업
환경**에 최적화되어 있다. UI는 한국어이고, 용어 데이터는 한국어·영어 이름을 나란히
관리한다. 완전한 다국어 UI나 임의 언어 선택 기능은 현재 범위가 아니다.

추후 실제 요청이 생기면 `선택한 모국어 + 영어` 구조로 확장할 수 있지만, 아직 구현된
기능으로 약속하지 않는다. Docker Hub에 사용할 한·영 제품 설명은
[DOCKERHUB.md](./DOCKERHUB.md)에 정리되어 있다.

## 무엇을 하나

1. **단일 사전** — 모든 용어를 한곳에 모으고 등록 시점에 중복을 잡는다.
   제품별 네임스페이스로 나누지 않고, 동음이의어는 `domain` 태그로 구분한다.
2. **기계 판독 가능** — OpenAPI 3.1 스펙을 서빙하고, `POST /api/v1/terms/lookup`으로
   호출자가 추출한 표기를 최대 500개씩 조회한다. 문장 내 용어 추출이나 위치별 교정은 수행하지 않는다.
3. **위키 수준의 문서성** — 마크다운·첨부 이미지·Mermaid 다이어그램·수식으로 설명하고
   수정 이력을 조회하거나 되돌린다.
4. **역할 분담과 맥락 탐색** — 용어별 담당자와 Type·업무 분류·주제를 두고, 관계도와
   Confluence용 읽기 전용 임베드 화면으로 정리 범위를 공유한다.
5. **사내 계정 로그인** — 관리 화면에서 OIDC 또는 OAuth 2.0을 고르고 엔드포인트와
   claim 매핑을 설정한다. OIDC는 JWKS 서명·Issuer·Audience·Nonce까지 검증한다.
6. **용어집 근거 챗봇** — 관련 용어와 승인된 관계를 찾아 Gemini 또는
   OpenAI-compatible API에 전달한다. 대화로 새 용어를 등록하고 기존 용어의 정의·별칭·분류
   수정안을 검토·적용할 수 있다. 관리자가 선택하면 Embedding 기반 하이브리드 검색도
   보조로 결합하며, 수정은 리비전 충돌을 검사하고 실행 결과와 이력을 함께 남긴다.
7. **RAG 검색 API** — 용어집 콘텐츠를 1536차원 Embedding으로 `pgvector`에 쌓고, 관리자 화면에서
   Embedding API와 선택형 Reranker API를 설정해 의미 검색을 제공한다.
8. **함께 정리 작업 공간** — 정리 대기 표에서 여러 용어를 고르고, AI 검토 큐·제안 검토·
   중복 정리·한줄 정의·도메인·업무 분류 정리를 이어서 처리한다.
9. **AI 운영 모니터링** — LLM·Embedding·Reranker의 성공률·P95 지연·토큰·실패와
   RAG·AI 검토 큐를 관리자 화면에서 확인한다. 원문 프롬프트와 답변은 저장하지 않는다.

핵심은 **개념(Term)과 표기(Surface)의 분리**다. 엑셀이 무너진 이유는 한 행이 개념이자
표기였기 때문이다. `Auto Exposure` / `AE` / `자동노출` / `오토익스포저`가 모두 하나의
개념을 가리키므로, 사람들이 표준 표기를 몰라도 검색으로 도달한다.

## 어떻게 가치를 얻나

- **찾는 사람**: 낯선 약어·별칭을 검색하고 정의와 도메인으로 업무 맥락을 확인한다.
- **쓰는 사람**: 문서에 넣을 대표 표기와 사용 지침을 확인하고, 비권장·금지 표기를 피한다.
- **정리하는 사람**: 기존 엑셀을 검사해 가져오고, 정리 대기 용어의 정의·분류·담당자를 보완한다.

처음에는 팀에서 반복해서 질문하는 용어부터 등록한다. 이름과 한줄 정의를 적고,
같은 뜻으로 쓰는 약어·별칭을 연결한 뒤 실제 문서에서 검색해 본다.
동료가 뜻을 찾거나 표기를 선택하는 데 도움이 되는지 확인하며 범위를 넓힌다.

여러 사람이 보완할 때는 [함께 정리 가이드](https://geniuskey.github.io/glossary/guide/contribute)의
정리 대기 표와 제안 검토 순서를 사용한다.

`기준 충족`은 설정된 작성 요건을 채운 상태이며 내용의 정확성이나 공식 승인을 뜻하지 않는다.
위키형 편집과 이력 관리를 제공하므로, 공식 표준 확정이 필요한 조직은 별도의 합의 절차를 정해야 한다.
운영 성과는 등록 수뿐 아니라 검색 실패 후 보완 여부, 사용 예시의 유용성, 실제 문서에서의 활용으로 평가한다.
AI 호출 품질과 비용을 점검할 수 있도록 관리자 화면에서 호출 성공률·지연·토큰·큐 상태를 함께 제공한다.

## 요구사항

- Node.js 22.19 이상 (undici 8 요구사항)
- pnpm: 루트 `package.json`의 `packageManager`에 지정된 버전
- Docker (Postgres 16 + `pg_trgm` + `pgvector`)

## 빠른 시작 (로컬 개발)

아래는 Bash 기준이다. Windows에서는 Git Bash 또는 WSL을 사용한다. PowerShell에서는
`cp .env.example .env` 대신 `Copy-Item .env.example .env`를 사용한다. 이미지로 설치할
운영자는 [Docker Hub 설치 안내](./DOCKERHUB.md)를 따른다. 이미지 실행에는 Node.js·pnpm이 필요 없다.

```bash
git clone https://github.com/geniuskey/glossary.git
cd glossary
corepack enable
pnpm install

cp .env.example .env
docker compose up -d

pnpm --filter @glossary/db db:migrate

pnpm --filter @glossary/web dev   # http://localhost:3000
```

로컬 비밀번호 방식은 **처음 접속하면 관리자 계정을 만드는 화면**(`/setup`)으로 안내된다.
oauth2-proxy 기반 SSO 전용 설치는 최초 부팅 전에 `.env`에 `OAUTH2_PROXY_ENABLED=true`, `INITIAL_ADMIN_EMAIL`,
`PASSWORD_LOGIN_ENABLED=false`를 지정하면 해당 회사 계정이 최초 관리자로 생성되고 홈에서
SSO 로그인을 자동 시작한다. 이후 실제 로그인 방식은 **관리자 패널 → 로그인 · SSO**에서 관리한다. 자세한 설정은
[SSO 연결](https://geniuskey.github.io/glossary/guide/sso)을 참고한다.

> [!IMPORTANT]
> 비밀번호 로그인이 켜져 있으면 첫 관리자 생성 후 `/signup`에서 누구나 `editor` 계정을
> 만들 수 있다. 사내 공개 가입을 원하지 않으면 **관리자 패널 → 로그인 · SSO**에서
> 비밀번호 로그인을 끄고 회사 계정 로그인을 설정한다.

개발용 Postgres는 호스트 **5434** 포트에 뜬다. 자세한 절차는
[시작하기](https://geniuskey.github.io/glossary/guide/getting-started)를 본다.

용어 챗봇이나 RAG 검색을 쓰려면 `.env`의 `GLOSSARY_ENCRYPTION_KEY`에 32자 이상의 고정값을 넣고,
관리자 패널의 **AI 연결** 또는 **RAG 검색**에서 공급자를 설정한다. 이 키를
바꾸거나 잃으면 DB에 암호화해 둔 API 키와 custom header를 복구할 수 없다.
API Key를 입력하면 모델 목록을 불러오며, `Connected`는 선택 모델로 실제 생성 요청까지
성공한 경우에만 표시된다. RAG API와 재색인 절차는 [RAG 검색 API](https://geniuskey.github.io/glossary/api/rag)를,
전체 설정은 [AI 활용과 챗봇](https://geniuskey.github.io/glossary/guide/ai)을 참고한다.

> [!WARNING]
> 개발 머신에서 `docker-compose.prod.yml`로 `up`하지 마라. 두 파일이 같은 볼륨 이름
> (`glossary_pgdata`)을 쓴다.

### 설치 후 10분 확인

1. `http://localhost:3000/setup`에서 첫 관리자 계정을 만든다.
2. 터미널에서 `pnpm --filter @glossary/web exec tsx scripts/seed-terms.ts all`로 예시 용어를 넣는다.
3. `/sheet`에서 한·영 표기와 별칭·도메인이 한 개념에 묶이는 방식을 확인한다.
4. 홈에서 약어나 별칭을 검색해 같은 용어 상세로 도달하는지 확인한다.
5. `/check`에 짧은 문서를 붙여 넣고 비표준 표기와 미등록 후보를 점검한다.

이 흐름이 동작하면 설치·DB·로그인·검색·검증 엔진의 기본 경로가 모두 준비된 것이다.

## 시트 공유와 Confluence 임베드

`/sheet`의 **공유하기**에서 검색어·완성도 상태·도메인·업무 분류·주제를 공유용으로
따로 정하고 표시할 열과 촘촘한 행·상세 링크·테두리를 체크하면 공유 URL과 iframe 코드를
각각 복사할 수 있다. Confluence iframe
매크로에는 다음처럼 열 정의까지 포함된 읽기 전용 주소를 넣는다.

```text
https://glossary.example.com/embed?domain=ISP&category=design&topic=노출%20제어&columns=nameEn,nameKo,domain,category,definitionMd&compact=1&links=1&border=1
```

`GLOSSARY_EMBED_ANCESTORS=https://confluence.example.com`을 설정해야 해당 Confluence 출처에서만
iframe이 열린다. 여러 출처는 쉼표로 구분한다. 임베드도 로그인 세션을 요구하므로 두 서비스는
가급적 같은 사이트 범위(예: `glossary.example.com`과 `confluence.example.com`)에서 운영한다.
공유 표는 최대 200개를 표시한다. `draft`는 보완 필요 상태이며 비공개 권한을 뜻하지 않는다.

## 저장소 구조

```
apps/web/          Next.js 16 App Router — UI + API 라우트 + zod 스키마 + OpenAPI 스펙
packages/db/       Drizzle 스키마 + 마이그레이션 + 쿼리
packages/engine/   순수 TS — 표기 정규화·문서 매칭·검증 규칙
docs/              VitePress 문서 사이트
scripts/           init-db.sql, backup.sh, restore.sh, prune-images.sh
```

의존 방향은 `web → db → engine` 한 방향이다. `engine`은 아무것도 의존하지 않는다.

> [!IMPORTANT]
> 표기 정규화 함수는 `engine`이 **유일한 소유자**다. DB에 `norm_loose`를 저장할 때 쓴
> 함수와 문서를 정규화하는 함수가 조금이라도 다르면 매칭이 **에러 없이 조용히** 실패한다.
> `packages/db/tests/normalize-parity.test.ts`가 이 일치를 상시 검증한다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `pnpm build` | 전체 빌드 (Turborepo) |
| `pnpm test` | 전체 테스트 |
| `pnpm typecheck` | 전체 타입 검사 |
| `pnpm docs:dev` | 문서 사이트 로컬 실행 |
| `pnpm docs:build` | 문서 정적 빌드 (`docs/.vitepress/dist`) |
| `pnpm --filter @glossary/db db:migrate:test` | 테스트 DB에 최신 마이그레이션 적용 |
| `pnpm --filter @glossary/web test:e2e` | 빌드된 앱의 핵심 브라우저 사용자 흐름 검사 |

`packages/db`와 `apps/web` 테스트는 실제 Postgres에 붙는다. `DATABASE_URL_TEST`가
없으면 시작 자체를 거부한다 — 테스트는 개발 DB에 붙지 않는다.

## API

전부 `/api/v1` 아래에 있고, 스펙은 `GET /api/v1/openapi`가 JSON으로 돌려준다.

```bash
curl -s -H "Authorization: Bearer glk_..." \
  -d '{"texts":["AE","이미지센서","AutoExposure"]}' \
  -H "Content-Type: application/json" \
  http://localhost:3000/api/v1/terms/lookup
```

인증은 두 갈래다 — 사람은 세션 쿠키, 도구는 `Authorization: Bearer glk_<prefix>_<secret>`.
`/api/v1` 애플리케이션 에러는 `{ error: { code, message, details? } }` 봉투를 쓴다.
API 키는 로그인 후 **설정 → API 키 관리**에서 발급하고 위 조회에는 `read` scope를 부여한다.
각 입력 표기는 1~500자이며 공백뿐인 문자열은 허용하지 않는다.

자세한 것은 [API 레퍼런스](https://geniuskey.github.io/glossary/api/)를 본다.

## Docker Hub 이미지 배포

Docker Hub에는 웹 앱, 마이그레이터, RAG 워커를 같은 저장소의 서로 다른 태그로 올린다.
설치 절차는 [Docker Hub 안내](./DOCKERHUB.md)에 있고, 아래 빌드·push는 이미지 배포자용이다.
`VERSION`은 실제로 배포할 새 버전으로 바꾼다.

이미지 배포 전 `package.json`의 `packageManager`와 Dockerfile의 pnpm 준비 버전을
맞추고 `--frozen-lockfile` 설치·이미지 빌드를 검증한다.

```bash
IMAGE=euiyun/glossary
VERSION=0.4.1

docker build --build-arg APP_VERSION="$VERSION" --target app -t "${IMAGE}:$VERSION" -t "${IMAGE}:latest" .
docker build --build-arg APP_VERSION="$VERSION" --target migrator -t "${IMAGE}:$VERSION-migrator" -t "${IMAGE}:latest-migrator" .
docker build --build-arg APP_VERSION="$VERSION" --target worker -t "${IMAGE}:$VERSION-worker" -t "${IMAGE}:latest-worker" .

docker push "${IMAGE}:$VERSION"
docker push "${IMAGE}:$VERSION-migrator"
docker push "${IMAGE}:$VERSION-worker"
docker push "${IMAGE}:latest"
docker push "${IMAGE}:latest-migrator"
docker push "${IMAGE}:latest-worker"

# 로컬에 쌓인 옛 버전 이미지를 지운다 (최신 2개 버전 유지)
scripts/prune-images.sh
```

`${IMAGE}`의 중괄호를 빼지 않는다. zsh는 `$IMAGE:latest`의 `:l`을 소문자 변환으로 읽어
`euiyun/glossaryatest`라는 이미지를 만든다.

사내 서버에서는 소스 빌드 없이 `docker-compose.hub.yml`을 사용한다. 운영에서는
`latest`보다 앱·마이그레이터·RAG 워커를 모두 같은 버전으로 고정하는 편이 안전하다.

```bash
docker pull euiyun/glossary:0.4.1
docker pull euiyun/glossary:0.4.1-migrator
docker pull euiyun/glossary:0.4.1-worker
```

```bash
cp .env.dockerhub.example .env
# 이미지 이름, 동일한 버전 태그, POSTGRES_PASSWORD를 수정한다.
# 비공개 Docker Hub 저장소라면 docker login을 먼저 실행한다.
docker compose --env-file .env -f docker-compose.hub.yml pull
docker compose --env-file .env -f docker-compose.hub.yml up -d
```

## 소스에서 직접 배포

사내망 온프레미스 Docker Compose다. 용어와 첨부 이미지는 DB dump로 백업한다.
서버 복원에는 Compose 파일·환경 설정과 `GLOSSARY_ENCRYPTION_KEY`도 별도로 보관해야 한다.

```bash
cp .env.example .env   # POSTGRES_PASSWORD를 실제 값으로
# GLOSSARY_ALLOWED_ORIGINS도 실제 공개 HTTPS origin으로 바꾼다.
docker compose -f docker-compose.prod.yml up -d --build
```

기동, 백업, 복구, TLS와 CSRF의 현재 상태는
[운영 안내서](https://geniuskey.github.io/glossary/operations)에 있다.

인터넷이 막힌 사내 서버는 외부 서버에 쌓인 용어·위키를 번들 파일로 계속 받아 올 수 있다.
보내는 쪽이 전체 또는 변경분 번들을 내보내고 받는 쪽이 가져오면 추가·수정·삭제가 한 번에
반영된다(관리자 > 백업 · 동기화, 또는 `scripts/sync.ts`). 절차와 규칙은
[서버 간 동기화](https://geniuskey.github.io/glossary/operations#서버-간-동기화-오프라인)에 있다.

## 진행 상황

- **M1 사전 코어** — 구현됨. DB 스키마, 정규화, 인증·API Key, 용어 CRUD, 검색,
  중복 경고, 엑셀 임포트(dry-run), 프로덕션 Docker, 백업·복구, 오프라인 서버 간 동기화.
- **M2 검증 엔진 — 구현됨**: `packages/engine`의 문서 검증 코어, `/validate`, `/validate/batch`, `/lexicon`, `/check`와 후보 등록·무시 흐름이 구현됨. CI 연동은 남아 있다.
- **M3 위키 완성도** — CodeMirror Markdown 편집·GFM 미리보기, 이미지 붙여넣기·WebP 첨부,
  Mermaid·수식 렌더링, 리비전 조회/revert는 구현됨. diff 화면, 위키 링크·역참조, 병합 UI는 남음.

[로드맵](https://geniuskey.github.io/glossary/guide/roadmap)에 자세한 범위가 있다.

## 기여와 지원

버그, 문서 수정과 기능 제안을 환영한다. 큰 변경은 구현 전에 이슈에서 사용 흐름과
영향을 먼저 논의한다. 개발 환경, 검사와 Pull Request 기준은
[CONTRIBUTING.md](./CONTRIBUTING.md)를 따른다.

- 사용·설치·운영 질문: [프로젝트 문서](https://geniuskey.github.io/glossary/)
- 제품 오류: [버그 신고](https://github.com/geniuskey/glossary/issues/new?template=bug_report.yml)
- 기능 제안: [기능 제안](https://github.com/geniuskey/glossary/issues/new?template=feature_request.yml)
- 보안 취약점: 공개 이슈 대신 [비공개 신고 절차](./SECURITY.md)

## 라이선스

Glossary의 소스 코드와 문서는 [Apache License 2.0](./LICENSE)에 따라 배포됩니다.
Copyright 2026 Euiyun Kim. 저작권 및 귀속 고지는 [NOTICE](./NOTICE)를 확인하세요.
프로젝트 제작자 소개는 [euiyun.com](https://euiyun.com)에서 볼 수 있습니다.
