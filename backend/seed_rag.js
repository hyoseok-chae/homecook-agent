import dotenv from 'dotenv';
import pg from 'pg';
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';
import { TaskType } from '@google/generative-ai';

dotenv.config();

const { Pool } = pg;
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT) || 5432,
});

// LangChain Google Generative AI 임베딩 모델 초기화
const embeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: 'gemini-embedding-001',
  taskType: TaskType.RETRIEVAL_DOCUMENT,
});

// 1~2인 가구 검증된 표준 레시피 지식베이스 샘플 데이터
const SAMPLE_RECIPES = [
  {
    recipe_name: '초간단 10분 대파 계란 덮밥',
    category: '덮밥/원팬',
    cooking_time_min: 10,
    difficulty: '초급',
    is_one_pan: true,
    ingredients_text: '대파, 계란, 진간장, 식용유, 밥',
    full_content: '비 오거나 퇴근 후 피곤할 때 프라이팬 하나로 10분 만에 설거지 최소화하여 만드는 초절약 자취 덮밥. 대파 기름을 내고 계란과 진간장으로 불맛을 낸 따뜻한 한 그릇 요리.',
  },
  {
    recipe_name: '얼큰한 15분 두부 돼지고기 김치찌개',
    category: '국/찌개',
    cooking_time_min: 15,
    difficulty: '초급',
    is_one_pan: true,
    ingredients_text: '배추김치, 돼지고기 앞다리살, 두부, 대파, 다진마늘, 고춧가루',
    full_content: '비 오는 날이나 쌀쌀할 때, 스트레스 풀리는 얼큰하고 따뜻한 국물 요리. 냄비 하나에 김치와 앞다리살을 볶아 15분 만에 완성하는 1~2인 정량 김치찌개.',
  },
  {
    recipe_name: '매콤달콤 12분 원팬 제육볶음',
    category: '볶음/원팬',
    cooking_time_min: 12,
    difficulty: '초급',
    is_one_pan: true,
    ingredients_text: '돼지고기 앞다리살, 양파, 대파, 청양고추, 고추장, 진간장, 다진마늘, 설탕',
    full_content: '스트레스 많이 받아 화끈하고 매운맛이 땡길 때 추천. 프라이팬 하나로 12분 만에 볶아내는 밥도둑 제육볶음. 남은 양파와 대파 처리에 최적.',
  },
  {
    recipe_name: '초절약 8분 간장 계란 두부조림',
    category: '반찬/원팬',
    cooking_time_min: 8,
    difficulty: '초급',
    is_one_pan: true,
    ingredients_text: '두부, 대파, 청양고추, 진간장, 고춧가루, 다진마늘, 식용유',
    full_content: '지갑이 얇은 월말에 두부 한 모와 기본 양념만으로 8분 만에 완성하는 초절약 단백질 반찬. 냉장고에 남은 두부와 대파 소진에 가장 좋은 레시피.',
  },
  {
    recipe_name: '속 편한 10분 몽글몽글 계란탕',
    category: '국/탕',
    cooking_time_min: 10,
    difficulty: '초급',
    is_one_pan: true,
    ingredients_text: '계란, 대파, 양파, 다진마늘, 진간장',
    full_content: '우울하거나 속이 허할 때 따뜻하게 위로가 되는 초간단 국물 요리. 계란과 대파만으로 10분 만에 부드럽게 끓여내는 1인분 맞춤 탕.',
  },
  {
    recipe_name: '15분 스팸 없는 김치 두부 볶음밥',
    category: '볶음밥/원팬',
    cooking_time_min: 15,
    difficulty: '초급',
    is_one_pan: true,
    ingredients_text: '배추김치, 두부, 대파, 계란, 식용유, 진간장',
    full_content: '냉장고에 남은 배추김치와 두부를 으깨 넣어 고소하고 든든하게 볶아내는 원팬 볶음밥. 설거지가 프라이팬 하나뿐이라 자취생에게 인기.',
  },
  {
    recipe_name: '칼칼한 15분 순두부(연두부) 돼지고기 찌개',
    category: '국/찌개',
    cooking_time_min: 15,
    difficulty: '중급',
    is_one_pan: true,
    ingredients_text: '두부, 돼지고기 앞다리살, 계란, 대파, 청양고추, 고춧가루, 진간장, 다진마늘',
    full_content: '비 오는 날이나 매콤한 국물이 필요할 때 고추기름을 내어 끓이는 얼큰한 찌개. 계란을 톡 터뜨려 넣으면 식당 퀄리티 완성.',
  },
  {
    recipe_name: '10분 초스피드 양파 계란 덮밥 (에그동)',
    category: '덮밥/원팬',
    cooking_time_min: 10,
    difficulty: '초급',
    is_one_pan: true,
    ingredients_text: '양파, 계란, 대파, 진간장, 설탕',
    full_content: '달큰하게 익힌 양파와 부드러운 반숙 계란이 어우러져 피곤한 날 부담 없이 먹기 좋은 일본식 가정식 덮밥. 재료비 3천원대 초절약 메뉴.',
  }
];

async function seedRecipes() {
  console.log('🚀 LangChain 임베딩 및 pgvector 레시피 적재 시작...');
  try {
    // 기존 데이터 초기화 (중복 방지)
    await pool.query('TRUNCATE TABLE recipe_knowledge RESTART IDENTITY;');

    for (const item of SAMPLE_RECIPES) {
      // 검색 정확도를 높이기 위해 요리명, 카테고리, 재료, 설명을 결합하여 임베딩
      const textToEmbed = `[요리명] ${item.recipe_name} | [특징] ${item.full_content} | [재료] ${item.ingredients_text}`;
      const vector = await embeddings.embedQuery(textToEmbed);
      const vectorString = `[${vector.join(',')}]`;

      await pool.query(
        `INSERT INTO recipe_knowledge 
         (recipe_name, category, cooking_time_min, difficulty, is_one_pan, ingredients_text, full_content, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector)`,
        [
          item.recipe_name,
          item.category,
          item.cooking_time_min,
          item.difficulty,
          item.is_one_pan,
          item.ingredients_text,
          item.full_content,
          vectorString,
        ]
      );
      console.log(`✅ 임베딩 저장 완료: ${item.recipe_name}`);
    }

    console.log('🎉 모든 레시피가 pgvector 지식베이스에 성공적으로 저장되었습니다!');
  } catch (err) {
    console.error('❌ 시드 적재 오류:', err);
  } finally {
    await pool.end();
  }
}

seedRecipes();