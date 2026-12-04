import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import pg from 'pg';
import axios from 'axios';
import { GoogleGenerativeAI, TaskType } from '@google/generative-ai';
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';
import { recipeAgentGraph } from './recipeAgent.js';
import { findCatalogIngredient, normalizeIngredientName } from './utils/ingredientNormalizer.js';
import { preprocessUserQuery } from './utils/queryPreprocessor.js';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// 1. PostgreSQL 연결 설정
const { Pool } = pg;
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT) || 5432,
});

// 2. Gemini AI 및 LangChain 임베딩 초기화
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const ragEmbeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: 'gemini-embedding-001',
  taskType: TaskType.RETRIEVAL_QUERY,
});

// [API 1] DB 식재료 목록 조회
app.get('/api/ingredients', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM ingredients ORDER BY id ASC');
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('DB 조회 오류:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// [API 2] 기분·환경·남은 재료 기반 AI 요리 후보 3가지 추천 + 스마트 장바구니 + 유튜브 영상
app.post('/api/recommend', async (req, res) => {
const {
    moodInput,
    skillLevel = '초급',
    kitchenTools = ['1구 인덕션', '프라이팬', '냄비'],
    ownedSeasonings = ['진간장', '고춧가루', '다진마늘', '식용유'],
    remainingIngredients = [],
    dislikedIngredients = [] // 추가된 알레르기 및 비선호 재료
  } = req.body;

  try {
    const dbResult = await pool.query('SELECT * FROM ingredients');
    const catalog = dbResult.rows;
    const catalogNames = catalog.map((item) => item.name).join(', ');
    
    // [전처리 2단계] 사용자 자연어 입력 정제 및 부정어("~빼줘") 자동 분리
    const { cleanedQuery, extractedDisliked, mergedDisliked } = preprocessUserQuery(
      moodInput,
      dislikedIngredients
    );

    if (extractedDisliked.length > 0) {
      console.log(`🧹 [질의 전처리] 제외 재료 자동 추출:`, extractedDisliked);
    }
    console.log(`🧹 [질의 전처리] 원문: "${moodInput}" → 정제 쿼리: "${cleanedQuery}"`);

    // [RAG 1단계: Retrieve] 사용자 기분 + 남은 재료를 벡터로 변환하여 pgvector 하이브리드 검색
    const searchQuery = `${cleanedQuery} ${
      remainingIngredients.length > 0 ? '남은 재료: ' + remainingIngredients.join(', ') : ''
    }`;
    const queryVector = await ragEmbeddings.embedQuery(searchQuery);
    const queryVectorStr = `[${queryVector.join(',')}]`;

    // 알레르기/비선호 재료가 포함된 레시피는 SQL WHERE 조건으로 1차 필터링 (Hybrid Search)
    let filterSql = '';
    const queryParams = [queryVectorStr];
    if (mergedDisliked.length > 0) {
      const conditions = mergedDisliked.map((item, idx) => {
        queryParams.push(`%${item}%`);
        return `ingredients_text NOT ILIKE $${idx + 2}`;
      });
      filterSql = `WHERE ${conditions.join(' AND ')}`;
    }

    const ragSearchRes = await pool.query(
      `SELECT recipe_name, category, cooking_time_min, difficulty, is_one_pan, ingredients_text, full_content,
              1 - (embedding <=> $1::vector) AS similarity
       FROM recipe_knowledge
       ${filterSql}
       ORDER BY embedding <=> $1::vector
       LIMIT 4`,
      queryParams
    );

    const retrievedRecipes = ragSearchRes.rows;
    console.log(
      '🔍 [RAG 검색 결과 Top 4]:',
      retrievedRecipes.map((r) => `${r.recipe_name} (유사도: ${Number(r.similarity).toFixed(3)})`)
    );

    const retrievedContext =
      retrievedRecipes.length > 0
        ? retrievedRecipes
            .map(
              (r, i) =>
                `${i + 1}. ${r.recipe_name} (${r.cooking_time_min}분, 난이도:${r.difficulty}, 원팬:${
                  r.is_one_pan ? 'O' : 'X'
                })\n   - 재료: ${r.ingredients_text}\n   - 설명: ${r.full_content}`
            )
            .join('\n')
        : '검색된 지식베이스 레시피 없음';

// [LangGraph 멀티 스텝 에이전트 실행] 초안 생성 -> 제약조건 검증 -> (위반 시) 대체 치환
    const agentState = await recipeAgentGraph.invoke({
      moodInput: cleanedQuery,
      skillLevel,
      kitchenTools,
      ownedSeasonings,
      remainingIngredients,
      dislikedIngredients: mergedDisliked,
      catalogNames,
      retrievedContext,
    });

    console.log('🤖 [LangGraph 에이전트 실행 로그]:');
    (agentState.agentLogs || []).forEach((log) => console.log('  ', log));

    const parsed = agentState.draftResult;

    // 3가지 추천 요리 각각에 DB 가격·링크 및 유튜브 영상 매칭
    const enrichedRecipes = await Promise.all(
      (parsed.recipes || []).map(async (recipe) => {
        let totalPrice = 0;
        // 1. 장바구니 재료 정규화 및 DB 카탈로그 매칭
        const cartItems = (recipe.neededIngredients || []).map((item) => {
          const { normalizedName, dbMatch } = findCatalogIngredient(item.name, catalog);

          if (item.name !== normalizedName) {
            console.log(`🧹 [전처리 정규화] "${item.name}" → "${normalizedName}"`);
          }

          if (dbMatch) {
            totalPrice += dbMatch.price;
            return {
              id: dbMatch.id,
              name: dbMatch.name,
              unitLabel: dbMatch.unit_label,
              price: dbMatch.price,
              requiredAmount: item.requiredAmount,
              remainingTip: item.remainingTip,
              coupangUrl: dbMatch.coupang_search_url,
              kurlyUrl: dbMatch.kurly_search_url,
            };
          }

          totalPrice += 2500;
          return {
            id: Math.floor(Math.random() * 100000),
            name: normalizedName,
            unitLabel: '1~2인 소분',
            price: 2500,
            requiredAmount: item.requiredAmount,
            remainingTip: item.remainingTip,
            coupangUrl: `https://www.coupang.com/np/search?q=${encodeURIComponent(normalizedName)}`,
            kurlyUrl: `https://www.kurly.com/search?sword=${encodeURIComponent(normalizedName)}`,
          };
        });

        // 2. 제외된 보유 양념 목록도 동일 기준으로 정규화 (반드시 PyTorch 호출보다 먼저 선언!)
        const normalizedExcluded = (recipe.excludedSeasonings || []).map((s) =>
          normalizeIngredientName(s)
        );

        // 3. [PyTorch 딥러닝 모델 추론 연동] 8001번 FastAPI 서버에 레시피 전체 재료 궁합 점수 요청
        let compatibilityScore = null;
        try {
          const allIngredientNames = [
            ...cartItems.map((i) => i.name),
            ...normalizedExcluded,
          ];
          const pyRes = await axios.post(
            'http://127.0.0.1:8001/predict/compatibility',
            {
              ingredients: allIngredientNames,
              is_one_pan:
                (recipe.cookingTime || '').includes('10') ||
                (recipe.cookingTime || '').includes('15'),
              estimated_time_min: parseInt(recipe.cookingTime, 10) || 15,
            },
            { timeout: 2000 }
          );
          compatibilityScore = pyRes.data.compatibility_score;
        } catch (pyErr) {
          console.warn('⚠️ PyTorch 추론 서버 응답 없음 (기본 모드로 계속 진행):', pyErr.message);
        }

        // 4. 유튜브 레시피 영상 검색 (1차 상세 검색 → 실패 시 2차 핵심 요리명 폴백 검색)
        let youtubeVideo = null;
        if (process.env.YOUTUBE_API_KEY) {
          const searchCandidates = [
            recipe.youtubeSearchQuery || recipe.recipeName,
            `${recipe.recipeName} 레시피`,
          ];

          for (const query of searchCandidates) {
            try {
              const ytRes = await axios.get('https://www.googleapis.com/youtube/v3/search', {
                params: {
                  part: 'snippet',
                  q: query,
                  type: 'video',
                  videoEmbeddable: 'true',
                  maxResults: 1,
                  key: process.env.YOUTUBE_API_KEY,
                },
              });
              if (ytRes.data.items && ytRes.data.items.length > 0) {
                const video = ytRes.data.items[0];
                youtubeVideo = {
                  videoId: video.id.videoId,
                  title: video.snippet.title,
                };
                break; // 영상을 찾았으면 반복 중단!
              }
            } catch (ytErr) {
              console.error('YouTube API 오류 (할당량 초과 등):', ytErr.message);
              break; // 할당량 초과 등 API 에러 시 불필요한 재요청 중단
            }
          }
        }

        // 5. 최종 결합 결과 반환
        return {
          ...recipe,
          excludedSeasonings: normalizedExcluded,
          compatibilityScore,
          cartItems,
          totalPrice,
          youtubeVideo,
        };
      })
    );

    res.json({
      success: true,
      data: {
        empathyMessage: parsed.empathyMessage,
        recipes: enrichedRecipes,
        agentLogs: agentState.agentLogs || [],
      },
    });
  } catch (err) {
    console.error('AI 추천 오류:', err);
    res.status(500).json({ success: false, error: 'AI 레시피 생성 중 오류: ' + err.message });
  }
});

// [API 3] 냉장고에 남은 자투리 식재료 목록 조회
app.get('/api/remaining', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM remaining_ingredients ORDER BY purchased_at DESC'
    );
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('남은 재료 조회 오류:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 수량/단위 파싱 헬퍼 함수 (예: "10구 소포장" -> { qty: 10, unit: "개" }, "300g 1모" -> { qty: 1, unit: "모" })
function parseUnitAndQty(text) {
  if (!text) return { qty: 1, unit: '개' };
  const str = String(text);

  if (str.includes('반모') || str.includes('1/2모')) return { qty: 0.5, unit: '모' };
  if (str.includes('1/2대') || str.includes('반대')) return { qty: 0.5, unit: '대' };
  if (str.includes('1/2개') || str.includes('반개')) return { qty: 0.5, unit: '개' };

  const match = str.match(/(\d+(?:\.\d+)?)\s*(구|알|개|모|대|포기|장|팩|봉)/);
  if (match) {
    const qty = parseFloat(match[1]);
    const rawUnit = match[2];
    const unit = rawUnit === '구' || rawUnit === '알' ? '개' : rawUnit;
    return { qty, unit };
  }
  return { qty: 1, unit: '개' };
}

// [API 4] 결제 완료(또는 직접 입력) 식재료를 수량 포함해 냉장고 DB에 저장 (UPSERT)
app.post('/api/remaining', async (req, res) => {
  const { items } = req.body; // [{ name, unitLabel, remainingTip }]
  try {
    for (const item of items) {
      // 사용자가 "계란 30개"처럼 직접 입력한 경우 이름과 수량 분리
      const inputMatch = item.name.trim().match(/^([가-힣a-zA-Z\s]+?)\s*(\d+(?:\.\d+)?\s*(?:개|알|구|모|대|반모))?$/);
      const cleanName = inputMatch ? inputMatch[1].trim() : item.name.trim();
      if (!cleanName) continue;

      const infoRes = await pool.query(
        'SELECT shelf_life_days, unit_label FROM ingredients WHERE name = $1',
        [cleanName]
      );
      const shelfLife = infoRes.rows[0]?.shelf_life_days || 7;
      const sourceUnitText = inputMatch?.[2] || item.unitLabel || infoRes.rows[0]?.unit_label || '1개';
      const { qty, unit } = parseUnitAndQty(sourceUnitText);

      const existRes = await pool.query(
        'SELECT id, quantity FROM remaining_ingredients WHERE ingredient_name = $1',
        [cleanName]
      );

      if (existRes.rows.length > 0) {
        // 이미 냉장고에 있으면 기존 수량에 새 구매 수량을 합산!
        const newQty = Number(existRes.rows[0].quantity || 0) + qty;
        await pool.query(
          'UPDATE remaining_ingredients SET quantity = $1, unit = $2, remaining_tip = $3, shelf_life_days = $4, purchased_at = CURRENT_TIMESTAMP WHERE id = $5',
          [newQty, unit, item.remainingTip || '자투리 재료 활용 추천 가능', shelfLife, existRes.rows[0].id]
        );
      } else {
        await pool.query(
          'INSERT INTO remaining_ingredients (ingredient_name, remaining_tip, shelf_life_days, quantity, unit) VALUES ($1, $2, $3, $4, $5)',
          [cleanName, item.remainingTip || '자투리 재료 활용 추천 가능', shelfLife, qty, unit]
        );
      }
    }
    res.json({ success: true, message: '남은 재료와 수량이 냉장고에 등록되었습니다.' });
  } catch (err) {
    console.error('남은 재료 저장 오류:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// [API 4-1] 요리 완료 시 사용한 재료만큼 냉장고 수량 자동 차감
app.post('/api/remaining/consume', async (req, res) => {
  const { usedItems } = req.body; // [{ name, requiredAmount }]
  try {
    for (const item of usedItems || []) {
      const cleanName = item.name.trim();
      const existRes = await pool.query(
        'SELECT id, quantity, unit FROM remaining_ingredients WHERE ingredient_name = $1',
        [cleanName]
      );

      if (existRes.rows.length > 0) {
        const currentQty = Number(existRes.rows[0].quantity || 1);
        const { qty: usedQty } = parseUnitAndQty(item.requiredAmount);
        // 최소 0.5 단위는 차감되도록 보정 (예: g 단위 표기일 경우 0.5 단위 차감)
        const deduct = item.requiredAmount?.includes('g') ? 0.5 : usedQty;
        const remainQty = Math.max(0, Number((currentQty - deduct).toFixed(2)));

        if (remainQty <= 0) {
          // 다 썼으면 냉장고에서 자동 삭제
          await pool.query('DELETE FROM remaining_ingredients WHERE id = $1', [existRes.rows[0].id]);
        } else {
          // 남은 수량 갱신
          await pool.query('UPDATE remaining_ingredients SET quantity = $1 WHERE id = $2', [
            remainQty,
            existRes.rows[0].id,
          ]);
        }
      }
    }
    res.json({ success: true, message: '요리에 사용한 재료만큼 냉장고 재고가 차감되었습니다.' });
  } catch (err) {
    console.error('재료 차감 오류:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// [API 5] 소진 완료된 남은 재료 삭제
app.delete('/api/remaining/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM remaining_ingredients WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 유튜브 링크에서 videoId(11자리) 추출 헬퍼 함수
function extractYoutubeId(url) {
  if (!url) return null;
  const match = url.match(/(?:v=|\/embed\/|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}

// [API 6] 크리에이터 레시피 피드 목록 조회 (장바구니 가격 및 보유 양념 제외 자동 계산 포함)
app.get('/api/creator-recipes', async (req, res) => {
  try {
    const dbIngredients = await pool.query('SELECT * FROM ingredients');
    const catalog = dbIngredients.rows;

    const result = await pool.query(
      'SELECT * FROM creator_recipes ORDER BY likes DESC, created_at DESC'
    );

    const enriched = result.rows.map((row) => {
      const videoId = extractYoutubeId(row.youtube_url);
      let totalPrice = 0;

      const cartItems = (row.ingredients_json || []).map((item) => {
        const dbMatch = catalog.find((c) => c.name === item.name);
        if (dbMatch) {
          totalPrice += dbMatch.price;
          return {
            id: dbMatch.id,
            name: dbMatch.name,
            unitLabel: dbMatch.unit_label,
            price: dbMatch.price,
            isBasicSeasoning: dbMatch.is_basic_seasoning,
            requiredAmount: item.requiredAmount || '1인분 적당량',
            remainingTip: item.remainingTip || '남은 재료는 다음 날 반찬으로 활용 가능',
            coupangUrl: dbMatch.coupang_search_url,
            kurlyUrl: dbMatch.kurly_search_url,
          };
        }
        totalPrice += 2500;
        return {
          id: Math.floor(Math.random() * 100000),
          name: item.name,
          unitLabel: '1~2인 소분',
          price: 2500,
          isBasicSeasoning: false,
          requiredAmount: item.requiredAmount || '1인분 적당량',
          remainingTip: item.remainingTip || '자투리 재료 활용 가능',
          coupangUrl: `https://www.coupang.com/np/search?q=${encodeURIComponent(item.name)}`,
          kurlyUrl: `https://www.kurly.com/search?sword=${encodeURIComponent(item.name)}`,
        };
      });

      return {
        id: row.id,
        creatorName: row.creator_name,
        recipeName: row.recipe_name,
        tag: row.tag || '크리에이터 추천',
        summary: row.summary,
        cookingTime: row.cooking_time || '15분',
        difficulty: row.difficulty || '초급',
        servings: 2,
        likes: row.likes,
        estimatedAffiliateReward: Math.round(totalPrice * 0.03), // 제휴 커머스 예상 수익(3%) 표시
        cartItems,
        totalPrice,
        youtubeVideo: videoId ? { videoId, title: row.recipe_name } : null,
        steps: row.steps_json || [],
      };
    });

    res.json({ success: true, data: enriched });
  } catch (err) {
    console.error('크리에이터 피드 조회 오류:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// [API 7] 크리에이터 새 레시피 등록
app.post('/api/creator-recipes', async (req, res) => {
  const {
    creatorName,
    recipeName,
    tag,
    summary,
    cookingTime,
    difficulty,
    youtubeUrl,
    ingredientsText, // 쉼표 구분 문자열 예: "두부, 대파, 계란"
    stepsText,       // 줄바꿈 구분 조리 순서
  } = req.body;

  try {
    const ingredientsArr = ingredientsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({
        name,
        requiredAmount: '1~2인분 정량',
        remainingTip: `${name} 잔여분은 냉장 보관 후 다음 추천에 활용`,
      }));

    const stepsArr = stepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((instruction, idx) => ({
        step: idx + 1,
        instruction,
        timerSeconds: 180,
      }));

    await pool.query(
      `INSERT INTO creator_recipes 
       (creator_name, recipe_name, tag, summary, cooking_time, difficulty, youtube_url, ingredients_json, steps_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        creatorName || '집밥 크리에이터',
        recipeName,
        tag || '크리에이터 레시피',
        summary,
        cookingTime || '15분',
        difficulty || '초급',
        youtubeUrl,
        JSON.stringify(ingredientsArr),
        JSON.stringify(stepsArr),
      ]
    );

    res.json({ success: true, message: '크리에이터 레시피가 등록되었습니다!' });
  } catch (err) {
    console.error('크리에이터 레시피 등록 오류:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// [API 8] 크리에이터 레시피 좋아요(리워드 포인트) 증가
app.post('/api/creator-recipes/:id/like', async (req, res) => {
  try {
    await pool.query('UPDATE creator_recipes SET likes = likes + 1 WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// [API 9] 조리 모드 실시간 요리 Q&A RAG 챗봇 (문맥 유지 + pgvector 팁 검색)
app.post('/api/cook-qa', async (req, res) => {
  const {
    question,
    recipeName = '',
    currentStepInstruction = '',
    ingredients = [],
    kitchenTools = [],
    chatHistory = [],
  } = req.body;

  if (!question || !question.trim()) {
    return res.status(400).json({ success: false, error: '질문을 입력해주세요.' });
  }

  try {
    // 1. 사용자 질문을 임베딩하여 cooking_tips_knowledge에서 유사 요리 팁 Top 3 검색 (Retrieve)
    const qVector = await ragEmbeddings.embedQuery(`${recipeName} ${question}`);
    const qVectorStr = `[${qVector.join(',')}]`;

    const tipRes = await pool.query(
      `SELECT topic, tip_content, 1 - (embedding <=> $1::vector) AS similarity
       FROM cooking_tips_knowledge
       ORDER BY embedding <=> $1::vector
       LIMIT 3`,
      [qVectorStr]
    );

    const retrievedTips = tipRes.rows
      .map((t, i) => `${i + 1}. [${t.topic}] (유사도 ${Number(t.similarity).toFixed(2)}): ${t.tip_content}`)
      .join('\n');

    console.log(
      `💬 [요리 Q&A RAG 검색] 질문: "${question}" → Top1: ${tipRes.rows[0]?.topic} (${Number(
        tipRes.rows[0]?.similarity || 0
      ).toFixed(3)})`
    );

    // 2. 최근 대화 문맥 정리 (Contextual QA)
    const recentHistoryText = chatHistory
      .slice(-4)
      .map((m) => `${m.role === 'user' ? '사용자' : '집밥도우미'}: ${m.text}`)
      .join('\n');

    const qaModel = genAI.getGenerativeModel({
      model: 'gemini-3.5-flash-lite',
    });

    const qaPrompt = `
당신은 1~2인 가구의 실시간 조리를 돕는 친절하고 명쾌한 '집밥 AI 요리 도우미'입니다.
사용자가 지금 주방에서 요리하다가 급하게 질문했습니다. 불 앞에서 바로 읽을 수 있도록 **핵심 해결책 위주로 2~3문장 이내**로 간결하게 답해주세요.

[현재 조리 중인 문맥]
- 요리명: ${recipeName || '일반 집밥'}
- 현재 진행 중인 조리 단계: ${currentStepInstruction || '조리 진행 중'}
- 사용 중인 재료: ${ingredients.join(', ') || '정보 없음'}
- 보유 주방 도구: ${kitchenTools.join(', ') || '1구 인덕션, 프라이팬, 냄비'}

[검증된 요리 지식베이스 검색 결과 (RAG Context)]
${retrievedTips}

[이전 대화 기록]
${recentHistoryText || '없음'}

[사용자 질문]
"${question}"
`;

    const result = await qaModel.generateContent(qaPrompt);
    const answerText = result.response.text().trim();

    res.json({
      success: true,
      data: {
        answer: answerText,
        matchedTopic: tipRes.rows[0]?.topic || null,
      },
    });
  } catch (err) {
    console.error('요리 Q&A 오류:', err);
    res.status(500).json({ success: false, error: '요리 Q&A 응답 생성 실패: ' + err.message });
  }
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`🚀 [집밥 Agent] 백엔드 서버가 http://localhost:${PORT} 에서 실행 중입니다.`);
});