// backend/utils/queryPreprocessor.js
import { normalizeIngredientName } from './ingredientNormalizer.js';

/**
 * 사용자 자연어 입력(moodInput) 전처리 파이프라인
 * 1) 부정어 패턴("~빼줘", "~말고", "~제외", "~못 먹어")을 감지하여 제외 식재료 추출
 * 2) 추출된 식재료명을 표준명(Canonical Name)으로 정규화
 * 3) 벡터 검색(RAG)에 방해되는 부정 구문과 불필요한 추임새를 제거한 순수 검색 쿼리 생성
 */
export function preprocessUserQuery(rawInput, existingDisliked = []) {
  if (!rawInput || typeof rawInput !== 'string') {
    return {
      cleanedQuery: '',
      extractedDisliked: [],
      mergedDisliked: [...existingDisliked],
    };
  }

  let cleaned = rawInput.trim();
  const extractedSet = new Set();

  // backend/utils/queryPreprocessor.js 의 negationRegex 부분을 아래로 교체!
  const negationRegex =
    /([가-힣]{1,10}?)(?:은|는|이|가|을|를|도)?\s*(?:빼줘|빼고|빼주세요|제외하고|제외해줘|제외|말고|싫어|싫어요|안\s*먹어|못\s*먹어|없이)/g;
  
  let match;
  while ((match = negationRegex.exec(cleaned)) !== null) {
    const rawIngredient = match[1];
    // '거', '것', '메뉴', '요리' 같은 대명사는 식재료가 아니므로 제외
    if (!['거', '것', '메뉴', '요리', '음식', '재료'].includes(rawIngredient)) {
      const normalized = normalizeIngredientName(rawIngredient);
      if (normalized) {
        extractedSet.add(normalized);
      }
    }
  }

  // 2. 원문에서 부정 구문 제거 (임베딩 벡터가 부정어에 오염되는 현상 방지)
  cleaned = cleaned.replace(negationRegex, ' ');

  // 3. 검색에 불필요한 감탄사/불용어 정리
  cleaned = cleaned
    .replace(/(아|어|음|그냥|좀|진짜|너무|완전|추천해줘|추천해주세요|알려줘|뭐\s*없나|먹고\s*싶어)/g, ' ')
    .replace(/[^\w가-힣\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const extractedDisliked = Array.from(extractedSet);

  // 기존 온보딩에서 설정한 알레르기/비선호 재료 + 방금 채팅에서 추출한 제외 재료 병합 (중복 제거)
  const mergedDisliked = Array.from(
    new Set([...existingDisliked, ...extractedDisliked])
  );

  return {
    cleanedQuery: cleaned || rawInput.trim(),
    extractedDisliked,
    mergedDisliked,
  };
}