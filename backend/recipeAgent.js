import { StateGraph, Annotation, START, END } from '@langchain/langgraph';
import { GoogleGenerativeAI } from '@google/generative-ai';
import dotenv from 'dotenv';

dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// 1. LangGraph 상태(State) 스키마 정의
const RecipeAgentState = Annotation.Root({
  moodInput: Annotation({ reducer: (_, y) => y }),
  skillLevel: Annotation({ reducer: (_, y) => y }),
  kitchenTools: Annotation({ reducer: (_, y) => y }),
  ownedSeasonings: Annotation({ reducer: (_, y) => y }),
  remainingIngredients: Annotation({ reducer: (_, y) => y }),
  dislikedIngredients: Annotation({ reducer: (_, y) => y }),
  catalogNames: Annotation({ reducer: (_, y) => y }),
  retrievedContext: Annotation({ reducer: (_, y) => y }),
  draftResult: Annotation({ reducer: (_, y) => y }),
  violations: Annotation({ reducer: (_, y) => y }),
  agentLogs: Annotation({
    reducer: (x, y) => [...(x || []), ...(Array.isArray(y) ? y : [y])],
    default: () => [],
  }),
});

// JSON 전용 Gemini 모델 헬퍼
function getJsonModel(temperature = 0.4) {
  return genAI.getGenerativeModel({
    model: 'gemini-3.5-flash-lite',
    generationConfig: {
      responseMimeType: 'application/json',
      temperature,
    },
  });
}

// [노드 1] 초안 생성 노드 (RAG 컨텍스트 + 사용자 상태 반영)
async function generateDraftNode(state) {
  const model = getJsonModel(0.4);

  const prompt = `
당신은 1~2인 가구 맞춤형 요리 지원 AI '집밥 Agent'입니다.
아래 사용자 정보와 RAG 검색 결과를 바탕으로 가장 어울리는 집밥 요리 후보 **3가지**를 추천하고, 각 요리별 스마트 장바구니와 조리 단계를 구성하세요.

[사용자 요청 및 상태]
- 기분/상황 입력: "${state.moodInput}"
- 요리 실력: ${state.skillLevel}
- 주방 환경(보유 도구): ${state.kitchenTools.join(', ')}
- 집에 이미 보유한 기본 양념: ${state.ownedSeasonings.join(', ')}
- 냉장고에 남은 자투리 재료: ${state.remainingIngredients.length > 0 ? state.remainingIngredients.join(', ') : '없음'}
- 절대 제외해야 할 알레르기/비선호 재료: ${state.dislikedIngredients.length > 0 ? state.dislikedIngredients.join(', ') : '없음'}

[우리 DB에 등록된 식재료 목록]
${state.catalogNames}

[검증된 레시피 지식베이스 검색 결과 (RAG Context)]
${state.retrievedContext}

[규칙]
1. '절대 제외해야 할 알레르기/비선호 재료'는 추천 후보 3가지에서 원천 배제하세요.
2. 보유하지 않은 조리도구(예: 에어프라이어, 오븐이 없는데 해당 기기 사용)는 절대 쓰지 마세요.
3. 서로 다른 매력을 가진 집밥 요리 후보 3가지를 'recipes' 배열에 담아주세요.
4. 반드시 우리 DB에 등록된 식재료 목록에 있는 이름을 우선 사용하여 재료를 구성하세요.
5. '집에 이미 보유한 기본 양념'이나 '남은 자투리 재료'에 포함된 항목은 'excludedSeasonings' 배열로 빼고, 새로 구매할 재료만 'neededIngredients'에 넣으세요.

아래 JSON 형식으로만 응답하세요:
{
  "empathyMessage": "사용자의 기분에 공감하고 3가지 메뉴를 제안하는 따뜻한 한마디 (2문장 이내)",
  "recipes": [
    {
      "recipeName": "요리 이름 1",
      "tag": "추천 포인트 태그 (예: 10분 초스피드 / 원팬 요리)",
      "summary": "이 요리를 추천하는 이유 1줄 요약",
      "cookingTime": "15분",
      "difficulty": "${state.skillLevel}",
      "servings": 2,
      "youtubeSearchQuery": "초보 15분 돼지고기 김치찌개 황금레시피",
      "neededIngredients": [
        {
          "name": "DB에 있는 정확한 재료명",
          "requiredAmount": "200g (약 1컵)",
          "remainingTip": "조리 후 남은 양으로 내일 해먹을 수 있는 연계 메뉴 팁"
        }
      ],
      "excludedSeasonings": ["진간장", "고춧가루"],
      "steps": [
        { "step": 1, "instruction": "조리 단계 설명", "timerSeconds": 180 }
      ]
    }
  ]
}
`;

  const response = await model.generateContent(prompt);
  const parsed = JSON.parse(response.response.text());

  return {
    draftResult: parsed,
    agentLogs: ['[Node 1: generateDraft] RAG 컨텍스트 기반 레시피 초안 3종 생성 완료'],
  };
}

// [노드 2] 제약조건 자동 검증 노드 (알레르기 · 주방도구 · 조리시간 검사)
async function verifyConstraintsNode(state) {
  const violations = [];
  const recipes = state.draftResult?.recipes || [];

  // 알레르기/비선호 키워드 확장 (예: '새우/갑각류' -> ['새우', '갑각류', '게', '꽃게'])
  const bannedKeywords = state.dislikedIngredients.flatMap((item) =>
    item.split('/').map((s) => s.trim()).filter(Boolean)
  );

  const hasAirfryer = state.kitchenTools.includes('에어프라이어');
  const hasMicrowave = state.kitchenTools.includes('전자레인지');
  const wantsQuick = /10분|15분|초스피드|간단/.test(state.moodInput);

  recipes.forEach((recipe, idx) => {
    const label = `후보${idx + 1}(${recipe.recipeName})`;
    const fullText = [
      recipe.recipeName,
      recipe.summary,
      ...(recipe.neededIngredients || []).map((i) => i.name),
      ...(recipe.steps || []).map((s) => s.instruction),
    ].join(' ');

    // 1. 알레르기/비선호 재료 혼입 검사
    for (const banned of bannedKeywords) {
      if (banned && fullText.includes(banned)) {
        violations.push(`${label}: 금지 재료 '${banned}' 포함됨`);
      }
    }

    // 2. 미보유 주방기기 사용 여부 검사
    if (!hasAirfryer && fullText.includes('에어프라이어')) {
      violations.push(`${label}: 미보유 기기 '에어프라이어' 사용 포함`);
    }
    if (!hasMicrowave && fullText.includes('전자레인지')) {
      violations.push(`${label}: 미보유 기기 '전자레인지' 사용 포함`);
    }
    if (fullText.includes('오븐')) {
      violations.push(`${label}: 자취방 미보유 기기 '오븐' 사용 포함`);
    }

    // 3. 단시간 조리 요청 시 25분 초과 여부 검사
    const minutesMatch = String(recipe.cookingTime || '').match(/(\d+)/);
    if (wantsQuick && minutesMatch && Number(minutesMatch[1]) > 25) {
      violations.push(`${label}: 단시간 요청 대비 조리시간(${recipe.cookingTime}) 초과`);
    }
  });

  if (violations.length === 0) {
    return {
      violations: [],
      agentLogs: ['[Node 2: verifyConstraints] 검증 통과 ✅ (알레르기·주방환경·조리시간 위반 0건)'],
    };
  }

  return {
    violations,
    agentLogs: [
      `[Node 2: verifyConstraints] ⚠️ 제약조건 위반 ${violations.length}건 감지 → 자기 수정(Self-Correction) 분기 실행`,
      ...violations.map((v) => `   - ${v}`),
    ],
  };
}

// [노드 3] 자기 수정 및 대체 재료 자동 치환 노드 (Self-Correction)
async function selfCorrectNode(state) {
  const model = getJsonModel(0.2);

  const correctionPrompt = `
당신은 1~2인 가구 요리 레시피의 안전성과 현실성을 교정하는 'Self-Correction AI'입니다.
아래 초안 JSON에서 다음 제약조건 위반이 감지되었습니다:

[감지된 위반 사항]
${state.violations.map((v) => `- ${v}`).join('\n')}

[사용자 절대 준수 조건]
- 절대 제외 재료(알레르기/비선호): ${state.dislikedIngredients.join(', ') || '없음'}
- 보유 주방 도구만 사용 가능: ${state.kitchenTools.join(', ')}
- DB 등록 식재료 목록: ${state.catalogNames}

[수정 지시]
1. 위반 사항이 발생한 메뉴는 **금지 재료를 안전한 대체 식재료(예: 돼지고기→두부/계란, 오븐→프라이팬 원팬 조리 등)로 치환**하거나, 조건을 완벽히 만족하는 대체 메뉴로 수정하세요.
2. 대체 치환이 일어난 경우, 해당 레시피의 'summary' 끝에 "(※ 맞춤 대체 적용)" 표시를 덧붙여 사용자가 알 수 있게 하세요.
3. 기존 JSON 구조를 100% 동일하게 유지하여 반환하세요.

[수정할 초안 JSON]
${JSON.stringify(state.draftResult)}
`;

  const response = await model.generateContent(correctionPrompt);
  const corrected = JSON.parse(response.response.text());

  return {
    draftResult: corrected,
    violations: [],
    agentLogs: ['[Node 3: selfCorrect] 대체 식재료 치환 및 주방환경 맞춤 레시피 자동 교정 완료 🔄'],
  };
}

// 조건부 엣지 라우터: 위반 사항이 있으면 selfCorrect로, 없으면 END로 이동
function routeAfterVerification(state) {
  if (state.violations && state.violations.length > 0) {
    return 'selfCorrect';
  }
  return END;
}

// 2. LangGraph 워크플로우 그래프 조립 및 컴파일
const workflow = new StateGraph(RecipeAgentState)
  .addNode('generateDraft', generateDraftNode)
  .addNode('verifyConstraints', verifyConstraintsNode)
  .addNode('selfCorrect', selfCorrectNode)
  .addEdge(START, 'generateDraft')
  .addEdge('generateDraft', 'verifyConstraints')
  .addConditionalEdges('verifyConstraints', routeAfterVerification, {
    selfCorrect: 'selfCorrect',
    [END]: END,
  })
  .addEdge('selfCorrect', END);

export const recipeAgentGraph = workflow.compile();