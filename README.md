# 🍳 HomeCook Agent (집밥 Agent)
> **AI-powered home-cooked meal assistant** — 1~2인 가구를 위한 기분·잔여 식재료 기반 맞춤형 요리 추천, 스마트 장보기 및 핸즈프리 조리 지원 풀스택 AI 서비스

---

## 📌 프로젝트 개요
- **기획 배경:** 1~2인 가구의 식재료 낭비, 메뉴 결정 피로, 조리 과정의 어려움을 해결하기 위해 기획한 엔드투엔드(End-to-End) AI 에이전트 서비스입니다.
- **핵심 기술:**
  - **Hybrid RAG (PostgreSQL + pgvector):** 사용자 기분 및 냉장고 잔여 재료를 임베딩(`gemini-embedding-001`)하여 의미 기반 벡터 검색과 알레르기/비선호 재료 SQL 필터링을 결합한 레시피 검색 파이프라인 구축
  - **Self-Correction Agent (LangGraph.js):** `초안 생성(generateDraft)` → `제약조건 검증(verifyConstraints)` → 위반 시 `대체 식재료 자동 치환(selfCorrect)`으로 이어지는 3단계 상태 그래프(StateGraph) 구현
  - **Deep Learning Compatibility Model (PyTorch):** 비정형 식약처 레시피 데이터의 노이즈 정규화 및 파생 변수 추출 후, 2단 심층 신경망(`nn.Module`)을 직접 설계·학습하여 식재료 궁합 적합도 예측 모델 구현 및 FastAPI 추론 서빙 연동
  - **Contextual Cooking Q&A RAG:** 조리 모드(STEP 4)에서 현재 진행 중인 조리 단계와 요리 지식베이스(`cooking_tips_knowledge`)를 결합해 실시간 질문에 답변하는 도우미 구현

---

## 🏗️ 시스템 아키텍처
- **Frontend (`frontend/`):** React (Vite) — 온보딩(주방환경·알레르기 설정), AI 추천 및 LangGraph 검증 배지 UI, 스마트 장바구니, 핸즈프리 조리 모드 및 실시간 요리 Q&A 챗봇
- **Backend (`backend/`):** Node.js (Express, ES Module) — PostgreSQL(`pgvector`) 연동, LangGraph 에이전트 오케스트레이션, 질의 및 식재료 정규화 전처리
- **AI Pipeline (`ai_pipeline/`):** Python, PyTorch, Pandas, NumPy, FastAPI — 데이터 전처리, 신경망 학습·평가 및 실시간 궁합도 추론 API 서버

---

## ⚙️ 로컬 실행 방법
1. **환경 변수 설정:** `backend/.env` 파일에 PostgreSQL 접속 정보(`DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT`) 및 API 키(`GEMINI_API_KEY`, `YOUTUBE_API_KEY`) 설정
2. **Python AI 추론 서버 실행 (`ai_pipeline/`):**
   ```bash
   cd ai_pipeline
   uvicorn serve:app --host 0.0.0.0 --port 8001
   ```
3. **백엔드 서버 실행 (`backend/`):**
   ```bash
   cd backend
   npm install
   node server.js
   ```
4. **프론트엔드 실행 (`frontend/`):**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```