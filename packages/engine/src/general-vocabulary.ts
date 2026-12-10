// 반도체 전문 용어집의 미등록 후보에서 뺄 일반어. 문서·업무·웹·일상 어휘만 담는다.
// 반도체에서 개념어로 쓰이는 낱말(via, gate, die, mask, target, source, contact, current,
// stage, phase, edge, lead, device, power, element …)은 일부러 넣지 않는다 — 여기 들어가면
// AI 정제 단계로 넘어가지도 못하고 조용히 사라진다. 애매하면 넣지 말고 AI에 맡긴다.

const words = (value: string): string[] => value.trim().split(/\s+/);

export const GENERAL_ENGLISH_WORDS: ReadonlySet<string> = new Set(words(`
  about above after again against all also although am among any because been before being below
  between both but can could did do does doing done down during each either else etc ever every few
  further had has have having he her here hers him his how however i if into its just last least less
  like many may me might more most much must my neither never new next no nor not now off often old
  once one only other our out over own per same she should since so some still such than their them
  then there these they those though through thus too under until up upon us very we well what when
  where whether which while who whom whose why will within without would yes yet you your vs eg ie ok
  okay please thanks thank hello hi dear regards best

  zero two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty hundred
  thousand million billion trillion second third half double triple multiple several single

  time times date dates day days week weeks weekly month months monthly year years yearly annual
  quarter quarterly today tomorrow yesterday morning afternoon evening night hour hours minute
  minutes deadline schedule calendar recent recently later early late soon daily
  january february march april may june july august september october november december
  jan feb mar apr jun jul aug sep sept oct nov dec
  monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun

  document documents doc docs glossary dictionary term terms word words definition definitions
  meaning example examples sample samples note notes memo report reports summary overview
  introduction intro appendix chapter section page pages table tables figure fig chart charts list
  lists item items title titles subject content contents text comment comments draft final version
  versions revision update updates updated change changes edit edits review reviews approval approve
  request requests response reply question questions answer answers issue issues problem problems
  solution solutions task tasks todo plan plans planning goal goals result results status progress
  agenda meeting meetings call calls discussion presentation slide slides deck workshop seminar
  conference event events training guide guideline guidelines manual policy policies rule rules
  template form forms file files folder folders attachment attachments link links email emails mail
  message messages chat team teams member members user users customer customers client clients
  partner partners vendor vendors supplier suppliers company companies business businesses office
  department division group groups organization management manager managers director head owner
  staff employee employees engineer engineers analyst president officer chief executive senior
  junior assistant associate professor intern project projects product products service services
  market markets marketing sales price prices cost costs budget revenue profit investment strategy
  trend trends industry news blog blogs post posts article articles press release announcement
  website site web online homepage home menu search login logout account profile settings setting
  share download upload subscribe click view read help
  use used using make made get check checks confirm add remove delete create apply include provide
  support need needs want see show look find start end open close run work works working
  good bad better high higher highest low lower lowest big small large fast faster slow full real
  world true false main major minor key important general basic simple easy hard common normal
  typical overall total average maximum minimum max min top bottom left right inside outside
  internal external available possible different similar various specific special previous latest
  newest future past present global local free quick ready safe effective efficient advanced novel
  innovative leading modern smart mobile digital analog
  thing things way ways part parts point points case cases type types kind kinds level levels area
  areas size number numbers amount value values quality performance function functions feature
  features option options method methods approach technique techniques technology technologies tech
  system systems data information info application applications app apps platform platforms tool
  tools software hardware program programs code model models design designs development research
  innovation ecosystem environment infrastructure network internet computer phone smartphone
  people person life country city state region family history concept idea ideas reason purpose
  background context scope detail details step steps order basis risk risks opportunity challenge
  challenges benefit benefits advantage impact effect factor factors resource resources
  house speed
`));

// 하이픈 복합어로만 쓰이는 일반 수식어. 낱말 하나씩은 일반어 목록에 없어도 묶이면 일반어다.
export const GENERAL_ENGLISH_COMPOUNDS: ReadonlySet<string> = new Set(words(`
  real-world in-house up-to-date state-of-the-art cutting-edge world-first world-class
  industry-leading best-in-class all-in-one built-in on-site off-site pre-order line-up follow-up
  set-up check-in log-in sign-in sign-up opt-in opt-out e-mail co-founder co-ceo vice-president
  year-on-year year-over-year month-on-month quarter-on-quarter long-term short-term mid-term
  next-generation next-gen first-ever well-known so-called non-profit full-time part-time
  decision-making time-to-market customer-driven fast-growing fast-moving labor-saving
  high-quality low-cost cost-effective easy-to-use user-friendly ready-to-use
`));

const NUMBER_PART = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|hundred|thousand|million|billion|multi|single|double|triple)$/;
const TIME_UNIT_PART = /^(?:second|minute|hour|day|week|month|quarter|year|decade|time|page|step|person|member)s?$/;

// 직함·통화·국가·문서 형식·업무 약어. 반도체 약어와 겹치지 않는 것만 둔다.
export const GENERAL_ACRONYMS: ReadonlySet<string> = new Set(words(`
  CEO CTO CFO COO CMO CIO CSO CPO CHRO VP SVP EVP GM HR PR IR QA QC PM PMO PO MD BD TF
  USD KRW JPY EUR CNY RMB TWD GBP
  US USA UK EU KR JP CN TW DE FR ROK PRC APAC EMEA
  AM PM KST UTC GMT PST PDT EST JST CST FY YOY QOQ MOM YTD QTD MTD EOD EOW EOM ETA TBD TBA TBC
  ASAP FYI FAQ NA ETC VS PS RE FW FWD CC BCC OK NG TODO FIXME NOTE INFO WIP
  PDF URL PPT PPTX XLS XLSX DOC DOCX CSV TXT JPG JPEG PNG GIF ZIP HTML HTTP HTTPS WWW
  INC LTD CO CORP LLC PLC JV MOU NDA KPI OKR ROI B2B B2C SNS
  AI IT PC TV SW HW
  BUSINESS NEWS BLOG EMAIL
`));

// 정의문(`~이란`)에서 뽑는 한국어 후보 중 일반어.
export const GENERAL_KOREAN_WORDS: ReadonlySet<string> = new Set(words(`
  문서 용어 용어집 사전 단어 낱말 표기 정의 개념 의미 뜻 내용 목적 이유 방법 방식 과정 절차 단계 결과
  문제 해결 원인 기술 시스템 데이터 정보 자료 보고서 보고 회의 회의록 업무 작업 프로젝트 계획 일정
  목표 전략 사업 회사 조직 부서 사람 고객 사용자 제품 서비스 기능 성능 품질 비용 가격 시장 산업
  관리 운영 개발 연구 설계 분석 검토 평가 테스트 사용 활용 적용 변경 수정 추가 삭제 확인 점검 요청
  문의 질문 답변 의견 참고 예시 사례 경우 상태 상황 환경 조건 기준 규칙 정책 표준 원리 구조 구성
  역할 특징 장점 단점 효과 영향 차이 관계 범위 수준 종류 유형 부분 전체 이것 그것 저것 무엇 여기
  거기 오늘 내일 어제 시간 날짜 기간 버전 페이지 파일 폴더 링크 메일 메시지 공지 안내 가이드 매뉴얼
  교육 발표 요약 개요 소개 부록 혁신 미래 경쟁력 생산성 효율 효율성 안전 보안 인공지능 고객사
  협력사 담당자 팀장 부장 과장 대리 사원 임원 대표 회의실 메일함 일반 기본 중요 주요 핵심
`));

// `커다란`, `기다란`처럼 `~란`으로 끝나는 형용사 관형형은 정의문이 아니다.
const KOREAN_ADJECTIVE_STEMS: ReadonlySet<string> = new Set(words(`커다 기다 가느다 동그 둥그 조그 널따 짤따 기다랗`));

function isTitleCase(text: string): boolean {
  return /^[A-Z][a-z]+$/.test(text);
}

/**
 * 영문 후보 하나가 일반어인가. 대문자 약어는 약어 목록과 4자 이상 일반 낱말만 본다 —
 * `GATE`, `DIE`처럼 짧은 대문자는 반도체 약어일 수 있어 일반어 목록으로 지우지 않는다.
 */
export function isGeneralEnglish(text: string): boolean {
  const lower = text.toLowerCase();
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|kr|jp|cn|tw|edu|gov|info|biz)$/i.test(text)) return true;
  if (/^[A-Z][A-Z0-9]*$/.test(text)) {
    return GENERAL_ACRONYMS.has(text) || (text.length >= 4 && GENERAL_ENGLISH_WORDS.has(lower));
  }
  if (text === lower || isTitleCase(text)) {
    if (GENERAL_ENGLISH_WORDS.has(lower) || GENERAL_ACRONYMS.has(text.toUpperCase()) && isTitleCase(text) && text.length <= 4) return true;
  }
  if (/^[A-Za-z]+(?:-[A-Za-z]+)+$/.test(text) && (text === lower || text.split("-").every(isTitleCase))) {
    if (GENERAL_ENGLISH_COMPOUNDS.has(lower)) return true;
    const parts = lower.split("-");
    if (parts.length === 2 && NUMBER_PART.test(parts[0]!) && TIME_UNIT_PART.test(parts[1]!)) return true;
    return parts.every((part) => GENERAL_ENGLISH_WORDS.has(part));
  }
  return false;
}

// 제목·메뉴·문장 첫머리에서 대문자로 시작했을 뿐인 구절(`The Sony`, `From Perception`,
// `Recent Comments`)이 영문 명칭 패턴에 걸린다. 첫 낱말이 이런 말이면 명칭이 아니다.
const TITLE_LEADING_WORDS: ReadonlySet<string> = new Set(words(`
  the a an from to for of in on at by with and or but why where how what when who which whose this
  that these those our your my his her their its new next most all more recent previous older late
  key read see click subscribe join meet welcome about is are be can will may our
`));

/** 구절 앞에 붙은 일반 낱말(`The`, `From` …)의 길이. 공백까지 포함한 문자 수를 돌려준다. */
export function leadingTitleWords(text: string): number {
  let offset = 0;
  for (const match of text.matchAll(/(\S+)(\s+|$)/g)) {
    if (!TITLE_LEADING_WORDS.has(match[1]!.toLowerCase())) break;
    offset = match.index! + match[0].length;
  }
  return offset;
}

/** 대문자로 시작하는 여러 낱말 구절이 일반 구절인가. 낱말이 전부 일반어거나 앞말뿐이면 명칭이 아니다. */
export function isGeneralTitlePhrase(text: string): boolean {
  const parts = text.split(/\s+/);
  if (TITLE_LEADING_WORDS.has(parts[0]!.toLowerCase())) return true;
  return parts.every((part) => GENERAL_ENGLISH_WORDS.has(part.toLowerCase()));
}

export function isGeneralKorean(text: string): boolean {
  return GENERAL_KOREAN_WORDS.has(text) || KOREAN_ADJECTIVE_STEMS.has(text);
}
