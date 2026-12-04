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

const embeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: 'gemini-embedding-001',
  taskType: TaskType.RETRIEVAL_DOCUMENT,
});

const COOKING_TIPS = [
  {
    topic: '간장 대체',
    question_example: '진간장 대신 국간장이나 양조간장 써도 되나요?',
    tip_content: '진간장 대신 양조간장은 1:1 비율로 그대로 대체 가능합니다. 국간장은 염도가 훨씬 높으므로 진간장 분량의 절반(50%)만 넣고 부족한 간은 소금이나 물로 맞추세요.',
  },
  {
    topic: '신김치 응급처치',
    question_example: '김치가 너무 셔서 신맛이 강할 때 어떻게 잡나요?',
    tip_content: '신김치의 강한 신맛은 설탕 0.5~1큰술(또는 올리고당)을 넣으면 산미가 중화되어 감칠맛이 살아납니다. 볶을 때 들기름이나 식용유를 넉넉히 두르는 것도 효과적입니다.',
  },
  {
    topic: '짠맛 중화',
    question_example: '찌개나 볶음 요리가 너무 짤 때 해결법이 뭔가요?',
    tip_content: '국물 요리는 물을 반 컵 붓고 두부나 양파, 감자처럼 수분이 많고 단맛을 내는 재료를 추가해 3분 더 끓이세요. 볶음 요리는 양배추·양파를 추가하거나 식초 몇 방울을 떨어뜨리면 짠맛이 완화됩니다.',
  },
  {
    topic: '다진마늘 대체',
    question_example: '다진마늘이 떨어졌는데 무엇으로 대체할 수 있나요?',
    tip_content: '다진마늘 1큰술은 통마늘 3~4쪽을 칼등으로 으깨 다져 쓰거나, 마늘가루 0.5작은술로 대체할 수 있습니다. 마늘이 전혀 없다면 대파 흰 부분을 넉넉히 볶아 향미를 보완하세요.',
  },
  {
    topic: '고기 핏물 및 잡내 제거',
    question_example: '돼지고기 핏물 빼기와 누린내 잡는 법 알려주세요.',
    tip_content: '1~2인 소분 볶음·찌개용 돼지고기는 키친타월로 겉면의 핏물만 꾹꾹 눌러 닦아내도 충분합니다. 볶을 때 다진마늘, 대파, 후추 또는 맛술(소주) 1큰술을 함께 넣으면 잡내가 깔끔히 사라집니다.',
  },
  {
    topic: '인덕션 불 조절 기준',
    question_example: '1구 인덕션에서 약불, 중불, 강불은 몇 단인가요?',
    tip_content: '보통 1~9단 기준 인덕션에서 약불은 2~3단(파기름 내기, 조림), 중불은 5~6단(재료 볶기, 끓이기), 강불은 8~9단(물 끓이기)입니다. 인덕션은 열전도가 빠르므로 팬 예열은 중불에서 30초면 충분합니다.',
  },
  {
    topic: '두부 부서짐 방지',
    question_example: '조림이나 찌개할 때 두부가 자꾸 부서지는데 어떻게 하나요?',
    tip_content: '두부를 썬 뒤 소금을 살짝 뿌려 5분간 수분을 빼거나 키친타월로 물기를 닦아내면 단단해집니다. 찌개에는 가장 마지막 단계에 넣고 숟가락으로 살살 밀어 넣듯 저어야 부서지지 않습니다.',
  },
  {
    topic: '설탕·올리고당 대체',
    question_example: '설탕 대신 올리고당이나 꿀, 물엿을 써도 되나요?',
    tip_content: '설탕 1큰술은 올리고당·물엿 1.5큰술, 꿀 1큰술로 대체할 수 있습니다. 단, 올리고당이나 꿀은 열에 오래 가열하면 단맛이 날아가고 탈 수 있으므로 조리 후반부에 넣는 것이 좋습니다.',
  },
];

async function seedCookQa() {
  console.log('🚀 요리 Q&A 지식베이스 임베딩 적재 시작...');
  try {
    await pool.query('TRUNCATE TABLE cooking_tips_knowledge RESTART IDENTITY;');

    for (const item of COOKING_TIPS) {
      const textToEmbed = `[주제] ${item.topic} | [질문] ${item.question_example} | [해결책] ${item.tip_content}`;
      const vector = await embeddings.embedQuery(textToEmbed);
      const vectorString = `[${vector.join(',')}]`;

      await pool.query(
        `INSERT INTO cooking_tips_knowledge (topic, question_example, tip_content, embedding)
         VALUES ($1, $2, $3, $4::vector)`,
        [item.topic, item.question_example, item.tip_content, vectorString]
      );
      console.log(`✅ 요리 팁 저장 완료: ${item.topic}`);
    }
    console.log('🎉 요리 Q&A 지식베이스 구축 완료!');
  } catch (err) {
    console.error('❌ 적재 오류:', err);
  } finally {
    await pool.end();
  }
}

seedCookQa();