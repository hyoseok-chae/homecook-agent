// backend/utils/ingredientNormalizer.js

/**
 * 1. 동의어 / 유사어 매핑 사전 (Canonical Dictionary)
 * 비정형 표기(Key)를 DB ingredients 테이블의 표준 재료명(Value)으로 통일합니다.
 */
const SYNONYM_MAP = {
  // 계란/달걀 계열
  달걀: '계란',
  계란노른자: '계란',
  달걀노른자: '계란',
  유정란: '계란',
  특란: '계란',

  // 간장 계열
  간장: '진간장',
  양조간장: '진간장',
  국간장: '진간장',
  맛간장: '진간장',

  // 파/양파/마늘/고추 계열
  쪽파: '대파',
  실파: '대파',
  파: '대파',
  적양파: '양파',
  자색양파: '양파',
  마늘: '다진마늘',
  통마늘: '다진마늘',
  간마늘: '다진마늘',
  홍고추: '청양고추',
  풋고추: '청양고추',
  청고추: '청양고추',

  // 육류/두부/김치 계열
  돼지고기: '돼지고기 앞다리살',
  앞다리살: '돼지고기 앞다리살',
  삼겹살: '돼지고기 앞다리살',
  목살: '돼지고기 앞다리살',
  다짐육: '돼지고기 앞다리살',
  순두부: '두부',
  연두부: '두부',
  부침두부: '두부',
  찌개두부: '두부',
  김치: '배추김치',
  신김치: '배추김치',
  묵은지: '배추김치',

  // 오일/기본양념 계열
  카놀라유: '식용유',
  포도씨유: '식용유',
  해바라기씨유: '식용유',
  올리브유: '식용유',
  고운고춧가루: '고춧가루',
  굵은고춧가루: '고춧가루',
};

/**
 * 2. 제거할 조리 상태 및 용도 수식어 목록 (Stopwords)
 */
const MODIFIERS = [
  '송송 썬',
  '어슷 썬',
  '채 썬',
  '잘게 썬',
  '큼직하게 썬',
  '깍둑 썬',
  '다진',
  '채썬',
  '썬',
  '으깬',
  '데친',
  '삶은',
  '볶은',
  '구운',
  '찌개용',
  '부침용',
  '볶음용',
  '국거리용',
  '생',
  '신선한',
  '소분',
  '손질',
];

/**
 * 3. 단일 식재료명 정규화 파이프라인 함수
 * 처리 순서: 괄호 제거 -> 계량/단위 제거 -> 수식어 제거 -> 공백 정리 -> 동의어 사전 매핑
 */
export function normalizeIngredientName(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';

  let cleaned = rawName.trim();

  // (1) 괄호 및 괄호 안 부가 설명 제거: "돼지고기(앞다리살)" -> "돼지고기" 또는 괄호 내용 보존 판단
  // 괄호 안에 '앞다리살' 같은 핵심 부위가 있으면 괄호 기호만 벗겨 공백으로 연결
  cleaned = cleaned.replace(/\(([^)]+)\)/g, ' $1 ');

  // (2) 숫자 + 계량 단위 제거 (예: 200g, 1.5큰술, 1/2모, 2알, 300ml, 약간, 적당량)
  cleaned = cleaned.replace(
    /[\d./]+\s*(g|kg|ml|l|cc|큰술|작은술|스푼|티스푼|컵|종이컵|개|알|대|모|포기|장|쪽|봉|팩|마리|줌|꼬집|방울)?/gi,
    ''
  );
  cleaned = cleaned.replace(/(약간|적당량|조금|소량|듬뿍)/g, '');

  // (3) 조리 상태 및 용도 수식어 제거
  for (const mod of MODIFIERS) {
    const modRegex = new RegExp(`^${mod}\\s+|\\s+${mod}\\s+|\\s+${mod}$`, 'g');
    cleaned = cleaned.replace(modRegex, ' ');
  }

  // (4) 특수문자 및 다중 공백 정리
  cleaned = cleaned.replace(/[^\w가-힣\s]/g, ' ').replace(/\s+/g, ' ').trim();

  // (5) 동의어 사전 조회 (공백 제거 버전과 원본 버전 모두 검사)
  const noSpaceKey = cleaned.replace(/\s+/g, '');
  if (SYNONYM_MAP[cleaned]) return SYNONYM_MAP[cleaned];
  if (SYNONYM_MAP[noSpaceKey]) return SYNONYM_MAP[noSpaceKey];

  return cleaned;
}

/**
 * 4. DB 카탈로그 매칭 헬퍼 함수
 * 정규화된 이름으로 1차 정확 일치 탐색 -> 실패 시 부분 포함(Substring) 2차 탐색
 */
export function findCatalogIngredient(rawName, catalog) {
  const normalized = normalizeIngredientName(rawName);
  if (!normalized) return { normalizedName: rawName, dbMatch: null };

  // 1차: 표준명 100% 일치
  let dbMatch = catalog.find((c) => c.name === normalized);

  // 2차: DB 카탈로그 이름과 부분 포함 관계 확인 (예: "돼지고기 앞다리" -> "돼지고기 앞다리살")
  if (!dbMatch) {
    dbMatch = catalog.find(
      (c) => c.name.includes(normalized) || normalized.includes(c.name)
    );
  }

  return {
    normalizedName: dbMatch ? dbMatch.name : normalized,
    dbMatch: dbMatch || null,
  };
}