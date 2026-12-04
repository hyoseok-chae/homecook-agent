import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { loadTossPayments } from '@tosspayments/tosspayments-sdk';
import './App.css';

const API_BASE = 'http://localhost:8000';
const TOSS_CLIENT_KEY = 'test_ck_D5GePWvyJnrK0W0k6q8gLzN97Eoq';

const SEASONING_OPTIONS = ['진간장', '고춧가루', '다진마늘', '식용유', '설탕', '고추장', '된장', '참기름'];
const KITCHEN_OPTIONS = ['1구 인덕션', '2구 이상 가스레인지', '프라이팬', '냄비', '전자레인지', '에어프라이어'];
const ALLERGY_OPTIONS = ['새우/갑각류', '계란', '우유/유제품', '땅콩/견과류', '오이', '고수', '버섯', '돼지고기'];

const MOOD_PRESETS = [
  { label: '🌧️ 비 오고 피곤할 때', text: '비 오고 피곤해서 15분 만에 설거지 적게 나오는 따뜻한 집밥 추천해줘' },
  { label: '🔥 스트레스 받아 매운맛 땡길 때', text: '오늘 스트레스 많이 받아서 화끈하고 매콤한 1~2인분 집밥 먹고 싶어' },
  { label: '💸 지갑 얇은 월말 초절약', text: '식비를 최대한 아끼고 싶은데 집에 있는 양념으로 싸고 든든하게 만들 수 있는 메뉴 추천해줘' },
  { label: '🏃 퇴근 후 10분 초스피드', text: '퇴근하고 너무 배고파서 10분 안에 프라이팬 하나로 끝나는 초간단 요리 알려줘' },
];

export default function App() {
  // 통합 단계(Page) 상태:
  // 'settings' (주방·알레르기 설정)
  // 'input'    (1페이지: AI 메뉴 추천 조건 입력)
  // 'select'   (2페이지: AI 추천 후보 3가지 중 1가지 선택)
  // 'cart'     (3페이지: 스마트 장바구니 & 결제)
  // 'cook'     (4페이지: 핸즈프리 동영상 조리 모드)
  // 'creator'  (크리에이터 피드)
  const [currentPage, setCurrentPage] = useState('input');

  // 주방 · 양념 · 알레르기 설정
  const [ownedSeasonings, setOwnedSeasonings] = useState(() => {
    const saved = localStorage.getItem('zipbab_seasonings');
    return saved ? JSON.parse(saved) : ['진간장', '고춧가루', '다진마늘', '식용유'];
  });
  const [kitchenTools, setKitchenTools] = useState(() => {
    const saved = localStorage.getItem('zipbab_tools');
    return saved ? JSON.parse(saved) : ['1구 인덕션', '프라이팬', '냄비'];
  });
  const [dislikedIngredients, setDislikedIngredients] = useState(() => {
    const saved = localStorage.getItem('zipbab_disliked');
    return saved ? JSON.parse(saved) : [];
  });
  const [customDislikeText, setCustomDislikeText] = useState('');

  useEffect(() => {
    localStorage.setItem('zipbab_seasonings', JSON.stringify(ownedSeasonings));
  }, [ownedSeasonings]);

  useEffect(() => {
    localStorage.setItem('zipbab_tools', JSON.stringify(kitchenTools));
  }, [kitchenTools]);

  useEffect(() => {
    localStorage.setItem('zipbab_disliked', JSON.stringify(dislikedIngredients));
  }, [dislikedIngredients]);

  const handleAddCustomDislike = () => {
    const trimmed = customDislikeText.trim();
    if (trimmed && !dislikedIngredients.includes(trimmed)) {
      setDislikedIngredients([...dislikedIngredients, trimmed]);
      setCustomDislikeText('');
    }
  };

  // AI 추천 & 남은 재료
  const [moodInput, setMoodInput] = useState(MOOD_PRESETS[0].text);
  const [skillLevel, setSkillLevel] = useState('초급');
  const [remainingText, setRemainingText] = useState('');
  const [dbRemainingList, setDbRemainingList] = useState([]);
  const [selectedRemainingIds, setSelectedRemainingIds] = useState([]);
  const [loading, setLoading] = useState(false);

  const [empathyMessage, setEmpathyMessage] = useState('');
  const [agentLogs, setAgentLogs] = useState([]);
  const [candidateRecipes, setCandidateRecipes] = useState([]);
  const [recipeData, setRecipeData] = useState(null);
  const [selectedItemIds, setSelectedItemIds] = useState([]);

  // 크리에이터 피드
  const [creatorRecipes, setCreatorRecipes] = useState([]);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [newCreatorForm, setNewCreatorForm] = useState({
    creatorName: '',
    recipeName: '',
    tag: '15분 초간단 / 원팬',
    summary: '',
    cookingTime: '15분',
    difficulty: '초급',
    youtubeUrl: '',
    ingredientsText: '두부, 대파, 계란',
    stepsText: '재료를 먹기 좋은 크기로 손질합니다.\n팬에 기름을 두르고 중불에서 5분간 볶아 완성합니다.',
  });

  // 핸즈프리 조리 모드
  const [currentCookStep, setCurrentCookStep] = useState(0);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceLog, setVoiceLog] = useState('음성 명령 대기 중 ("다음", "이전", "타이머 시작")');
  const timerRef = useRef(null);

  // 실시간 요리 Q&A RAG 챗봇
  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaMessages, setQaMessages] = useState([
    {
      role: 'assistant',
      text: '요리하다 막히는 부분이 있으면 편하게 물어보세요! (예: 간장 대체, 불 세기, 짠맛 잡기)',
    },
  ]);

  const handleAskCookQa = async (customQuestion) => {
    const q = (customQuestion ?? qaInput).trim();
    if (!q || qaLoading) return;

    const updatedHistory = [...qaMessages, { role: 'user', text: q }];
    setQaMessages(updatedHistory);
    if (!customQuestion) setQaInput('');
    setQaLoading(true);

    try {
      const currentStepObj = recipeData?.steps?.[currentCookStep];
      const res = await axios.post(`${API_BASE}/api/cook-qa`, {
        question: q,
        recipeName: recipeData?.recipeName || '',
        currentStepInstruction: currentStepObj
          ? `STEP ${currentStepObj.step}: ${currentStepObj.instruction}`
          : '',
        ingredients: (recipeData?.cartItems || []).map((i) => i.name),
        kitchenTools,
        chatHistory: updatedHistory,
      });

      if (res.data.success) {
        setQaMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: res.data.data.answer,
            matchedTopic: res.data.data.matchedTopic,
          },
        ]);
      }
    } catch (err) {
      setQaMessages((prev) => [
        ...prev,
        { role: 'assistant', text: '답변을 불러오지 못했습니다. 백엔드 서버를 확인해주세요.' },
      ]);
    } finally {
      setQaLoading(false);
    }
  };

  const fetchRemainingIngredients = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/remaining`);
      if (res.data.success) setDbRemainingList(res.data.data);
    } catch (err) {
      console.error('남은 재료 조회 오류:', err);
    }
  };

  const fetchCreatorRecipes = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/creator-recipes`);
      if (res.data.success) setCreatorRecipes(res.data.data);
    } catch (err) {
      console.error('크리에이터 피드 조회 오류:', err);
    }
  };

  useEffect(() => {
    fetchRemainingIngredients();
    fetchCreatorRecipes();
  }, []);

  const toggleList = (list, setList, value) => {
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  };

  const handleAddRemaining = async () => {
    const items = remainingText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ name, remainingTip: '직접 등록한 냉장고 재료' }));
    if (items.length === 0) return;
    try {
      await axios.post(`${API_BASE}/api/remaining`, { items });
      setRemainingText('');
      fetchRemainingIngredients();
    } catch (err) {
      alert('남은 재료 등록 실패');
    }
  };

  const handleDeleteRemaining = async (id) => {
    try {
      await axios.delete(`${API_BASE}/api/remaining/${id}`);
      fetchRemainingIngredients();
    } catch (err) {
      console.error(err);
    }
  };

  // [1페이지 -> 2페이지 이동] AI 추천 요청 후 메뉴 선택 페이지로 전환
  const handleGetRecommendation = async () => {
    if (!moodInput.trim()) return alert('오늘의 기분이나 상황을 입력해주세요!');
    setLoading(true);
    setCandidateRecipes([]);
    try {
      const remainingNames = dbRemainingList
      .filter((item) => selectedRemainingIds.includes(item.id))
      .map((item) => item.ingredient_name);

      const res = await axios.post(`${API_BASE}/api/recommend`, {
        moodInput,
        skillLevel,
        kitchenTools,
        ownedSeasonings,
        remainingIngredients: remainingNames,
        dislikedIngredients,
      });

      if (res.data.success) {
        const list = res.data.data.recipes || [];
        setEmpathyMessage(res.data.data.empathyMessage);
        setAgentLogs(res.data.data.agentLogs || []);
        setCandidateRecipes(list);
        setCurrentPage('select'); // 👉 2페이지(메뉴 1가지 선택)로 자동 전환!
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      console.error(err);
      alert('AI 추천 요청 실패: 백엔드 서버 실행 상태와 API 키를 확인해주세요.');
    } finally {
      setLoading(false);
    }
  };

  // [2페이지 -> 3페이지 이동] 마음에 드는 메뉴 1가지 선택 시 스마트 장바구니 페이지로 전환
  const handleSelectCandidate = (recipe) => {
    const autoExcluded = [];
    const filteredCart = [];

    (recipe.cartItems || []).forEach((item) => {
      if (ownedSeasonings.includes(item.name)) {
        autoExcluded.push(item.name);
      } else {
        filteredCart.push(item);
      }
    });

    const combinedExcluded = Array.from(
      new Set([...(recipe.excludedSeasonings || []), ...autoExcluded])
    );

    const normalizedRecipe = {
      ...recipe,
      cartItems: filteredCart,
      excludedSeasonings: combinedExcluded,
    };

    setRecipeData(normalizedRecipe);
    setSelectedItemIds(filteredCart.map((item) => item.id));
    setCurrentCookStep(0);
    setQaMessages([
      {
        role: 'assistant',
        text: `'${normalizedRecipe.recipeName}' 조리 중 궁금한 점(재료 대체, 불 조절, 간 맞추기)을 바로 물어보세요!`,
      },
    ]);
    if (normalizedRecipe.steps && normalizedRecipe.steps.length > 0) {
      setTimerSeconds(normalizedRecipe.steps[0].timerSeconds || 180);
    }

    setCurrentPage('cart'); // 👉 3페이지(스마트 장바구니 & 결제)로 자동 전환!
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateCreatorRecipe = async (e) => {
    e.preventDefault();
    if (!newCreatorForm.recipeName.trim()) return alert('요리 이름을 입력해주세요.');
    try {
      await axios.post(`${API_BASE}/api/creator-recipes`, newCreatorForm);
      alert('크리에이터 레시피가 피드에 등록되었습니다!');
      setShowUploadForm(false);
      setNewCreatorForm({
        creatorName: '',
        recipeName: '',
        tag: '15분 초간단 / 원팬',
        summary: '',
        cookingTime: '15분',
        difficulty: '초급',
        youtubeUrl: '',
        ingredientsText: '',
        stepsText: '',
      });
      fetchCreatorRecipes();
    } catch (err) {
      alert('레시피 등록 실패: 백엔드 서버를 확인해주세요.');
    }
  };

  const handleLikeCreatorRecipe = async (e, id) => {
    e.stopPropagation();
    try {
      await axios.post(`${API_BASE}/api/creator-recipes/${id}/like`);
      fetchCreatorRecipes();
    } catch (err) {
      console.error(err);
    }
  };

  const selectedCartItems = recipeData
    ? recipeData.cartItems.filter((item) => selectedItemIds.includes(item.id))
    : [];
  const totalCartPrice = selectedCartItems.reduce((sum, item) => sum + item.price, 0);
  const deliveryComparePrice = 18000;
  const savedMoney = Math.max(0, deliveryComparePrice - totalCartPrice);

  const savePurchasedToRemaining = async () => {
    if (selectedCartItems.length === 0) return;
    await axios.post(`${API_BASE}/api/remaining`, {
      items: selectedCartItems.map((item) => ({
        name: item.name,
        unitLabel: item.unitLabel,
        remainingTip: item.remainingTip,
      })),
    });
    await fetchRemainingIngredients();
  };

  const handleTossPayment = async () => {
    if (totalCartPrice === 0) return alert('결제할 식재료를 1개 이상 선택해주세요.');
    try {
      await savePurchasedToRemaining();
      const tossPayments = await loadTossPayments(TOSS_CLIENT_KEY);
      const payment = tossPayments.payment({ customerKey: 'ZIPBAB_USER_01' });

      await payment.requestPayment({
        method: 'CARD',
        amount: { currency: 'KRW', value: totalCartPrice },
        orderId: `ZIPBAB_${Date.now()}`,
        orderName: `${recipeData.recipeName} 재료 외 ${Math.max(0, selectedCartItems.length - 1)}건`,
        successUrl: `${window.location.origin}/?paid=true`,
        failUrl: `${window.location.origin}/?paid=false`,
      });
    } catch (error) {
      console.log('결제창 닫힘:', error);
    }
  };

  // [3페이지 -> 4페이지 이동] 결제 완료 후 핸즈프리 조리 모드 페이지로 전환
  const handleQuickDemoOrder = async () => {
    if (selectedCartItems.length > 0) {
      await savePurchasedToRemaining();
      alert('주문 완료! 구매한 식재료의 잔여분이 냉장고(남은 재료 DB)에 자동 등록되었습니다.');
    } else {
      alert('집에 있는 재료만으로 바로 요리를 시작합니다! (식비 0원 절약 🎉)');
    }
    setCurrentPage('cook'); // 👉 4페이지(핸즈프리 동영상 조리 모드)로 자동 전환!
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // [4페이지] 요리 완료 시 레시피 재료 + 선택한 냉장고 재료 모두 수량 자동 차감
  const handleCompleteCooking = async () => {
    try {
      // 1. 장바구니에 담긴 재료
      const cartUsed = (recipeData?.cartItems || []).map((item) => ({
        name: item.name,
        requiredAmount: item.requiredAmount,
      }));

      // 2. 1단계에서 냉장고에서 직접 클릭해 선택한 재료 (예: 두부)
      const fridgeUsed = dbRemainingList
        .filter((item) => selectedRemainingIds.includes(item.id))
        .map((item) => ({
          name: item.ingredient_name,
          requiredAmount: '0.5', // 기본 절반(0.5 단위) 차감
        }));

      // 중복 제거 후 병합
      const mergedMap = new Map();
      [...fridgeUsed, ...cartUsed].forEach((u) => mergedMap.set(u.name, u));
      const usedItems = Array.from(mergedMap.values());

      if (usedItems.length > 0) {
        await axios.post(`${API_BASE}/api/remaining/consume`, { usedItems });
        setSelectedRemainingIds([]); // 선택 초기화
        await fetchRemainingIngredients();
      }
      alert('요리 완료! 사용한 재료만큼 냉장고 남은 수량이 자동으로 차감되었습니다.');
      setCurrentPage('input');
    } catch (err) {
      setCurrentPage('input');
    }
  };

  useEffect(() => {
    if (isTimerRunning && timerSeconds > 0) {
      timerRef.current = setInterval(() => {
        setTimerSeconds((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    } else {
      clearInterval(timerRef.current);
      if (timerSeconds === 0) setIsTimerRunning(false);
    }
    return () => clearInterval(timerRef.current);
  }, [isTimerRunning, timerSeconds]);

  const startVoiceCommand = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      return alert('크롬(Chrome) 브라우저에서 음성 인식을 지원합니다.');
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'ko-KR';
    recognition.interimResults = false;

    recognition.onstart = () => {
      setIsListening(true);
      setVoiceLog('듣고 있어요... ("다음", "이전", "타이머 시작", "타이머 정지")');
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setVoiceLog(`인식된 명령: "${transcript}"`);

      if (transcript.includes('다음')) {
        setCurrentCookStep((prev) => {
          const next = Math.min((recipeData?.steps?.length || 1) - 1, prev + 1);
          setTimerSeconds(recipeData?.steps?.[next]?.timerSeconds || 180);
          setIsTimerRunning(false);
          return next;
        });
      } else if (transcript.includes('이전')) {
        setCurrentCookStep((prev) => {
          const prevIdx = Math.max(0, prev - 1);
          setTimerSeconds(recipeData?.steps?.[prevIdx]?.timerSeconds || 180);
          setIsTimerRunning(false);
          return prevIdx;
        });
      } else if (transcript.includes('타이머') && (transcript.includes('시작') || transcript.includes('켜'))) {
        setIsTimerRunning(true);
      } else if (transcript.includes('정지') || transcript.includes('멈춰')) {
        setIsTimerRunning(false);
      }
    };

    recognition.onerror = () => {
      setIsListening(false);
      setVoiceLog('음성 인식 실패. 다시 버튼을 눌러 말씀해주세요.');
    };

    recognition.onend = () => setIsListening(false);
    recognition.start();
  };

  const formatTime = (sec) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

return (
    <div
      className="app-container"
      style={{
        maxWidth: '1160px',
        margin: '24px auto',
        borderRadius: '24px',
        paddingBottom: '40px',
      }}
    >
      {/* 공통 상단 헤더 */}
      <header
        className="header"
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          padding: '24px 36px',
        }}
      >
        <div className="header-titles" style={{ textAlign: 'left' }}>
          <h1 style={{ cursor: 'pointer' }} onClick={() => setCurrentPage('input')}>
            🍳 집밥 Agent
          </h1>
          <p>1~2인 가구를 위한 기분 맞춤형 AI 요리 & 소분 장보기</p>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            className={`preset-chip ${currentPage === 'creator' ? 'selected' : ''}`}
            onClick={() => setCurrentPage(currentPage === 'creator' ? 'input' : 'creator')}
          >
            🎬 크리에이터 피드
          </button>
          <button
            className={`preset-chip ${currentPage === 'settings' ? 'selected' : ''}`}
            onClick={() => setCurrentPage(currentPage === 'settings' ? 'input' : 'settings')}
          >
            ⚙️ 주방·알레르기 ({ownedSeasonings.length}종)
          </button>
        </div>
      </header>

      {/* 상단 4단계 순차 진행 표시줄 (Stepper Bar) */}
      {currentPage !== 'settings' && currentPage !== 'creator' && (
        <nav className="step-nav" style={{ padding: '12px 36px' }}>
          <button
            className={`step-btn ${currentPage === 'input' ? 'active' : ''}`}
            onClick={() => setCurrentPage('input')}
          >
            1. AI 메뉴 추천
          </button>
          <button
            className={`step-btn ${currentPage === 'select' ? 'active' : ''}`}
            disabled={candidateRecipes.length === 0}
            style={{ opacity: candidateRecipes.length === 0 ? 0.45 : 1 }}
            onClick={() => candidateRecipes.length > 0 && setCurrentPage('select')}
          >
            2. 메뉴 선택 ({candidateRecipes.length})
          </button>
          <button
            className={`step-btn ${currentPage === 'cart' ? 'active' : ''}`}
            disabled={!recipeData}
            style={{ opacity: !recipeData ? 0.45 : 1 }}
            onClick={() => recipeData && setCurrentPage('cart')}
          >
            3. 장바구니 & 결제
          </button>
          <button
            className={`step-btn ${currentPage === 'cook' ? 'active' : ''}`}
            disabled={!recipeData}
            style={{ opacity: !recipeData ? 0.45 : 1 }}
            onClick={() => recipeData && setCurrentPage('cook')}
          >
            4. 핸즈프리 조리
          </button>
        </nav>
      )}

      {/* ==================== [0페이지] 주방 · 양념 · 알레르기 설정 (PC 3열 그리드) ==================== */}
      {currentPage === 'settings' && (
        <div className="section" style={{ padding: '28px 36px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '20px',
              marginBottom: '20px',
            }}
          >
            <div className="card" style={{ marginBottom: 0 }}>
              <h2 className="section-title">🏠 우리 집 기본 양념 체크</h2>
              <p className="section-desc">보유 중인 양념을 선택하면 장바구니에서 자동 제외됩니다.</p>
              <div className="chip-group" style={{ marginBottom: 0 }}>
                {SEASONING_OPTIONS.map((item) => (
                  <button
                    key={item}
                    className={`chip ${ownedSeasonings.includes(item) ? 'selected' : ''}`}
                    onClick={() => toggleList(ownedSeasonings, setOwnedSeasonings, item)}
                  >
                    {ownedSeasonings.includes(item) ? '✓ ' : '+ '}
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="card" style={{ marginBottom: 0 }}>
              <h2 className="section-title">🍳 주방 조리 환경</h2>
              <p className="section-desc">보유한 화구와 조리도구에 맞춰 현실적인 레시피를 추천합니다.</p>
              <div className="chip-group" style={{ marginBottom: 0 }}>
                {KITCHEN_OPTIONS.map((tool) => (
                  <button
                    key={tool}
                    className={`chip ${kitchenTools.includes(tool) ? 'selected' : ''}`}
                    onClick={() => toggleList(kitchenTools, setKitchenTools, tool)}
                  >
                    {kitchenTools.includes(tool) ? '✓ ' : '+ '}
                    {tool}
                  </button>
                ))}
              </div>
            </div>

            <div className="card" style={{ marginBottom: 0 }}>
              <h2 className="section-title">🚫 알레르기 및 비선호 재료</h2>
              <p className="section-desc">피해야 할 재료를 등록하면 추천과 장바구니에서 원천 제외합니다.</p>
              <div className="chip-group" style={{ marginBottom: '12px' }}>
                {ALLERGY_OPTIONS.map((item) => (
                  <button
                    key={item}
                    className={`chip ${dislikedIngredients.includes(item) ? 'selected' : ''}`}
                    style={
                      dislikedIngredients.includes(item)
                        ? { background: '#fdf0ed', borderColor: '#f3c6bc', color: '#b83227' }
                        : {}
                    }
                    onClick={() => toggleList(dislikedIngredients, setDislikedIngredients, item)}
                  >
                    {dislikedIngredients.includes(item) ? '✕ ' : '+ '}
                    {item}
                  </button>
                ))}
                {dislikedIngredients
                  .filter((item) => !ALLERGY_OPTIONS.includes(item))
                  .map((custom) => (
                    <button
                      key={custom}
                      className="chip selected"
                      style={{ background: '#fdf0ed', borderColor: '#f3c6bc', color: '#b83227' }}
                      onClick={() => toggleList(dislikedIngredients, setDislikedIngredients, custom)}
                    >
                      ✕ {custom}
                    </button>
                  ))}
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  className="input-box"
                  style={{ marginBottom: 0 }}
                  value={customDislikeText}
                  onChange={(e) => setCustomDislikeText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddCustomDislike()}
                  placeholder="기타 못 먹는 재료 직접 입력 (예: 당근, 굴)"
                />
                <button
                  className="chip"
                  style={{ whiteSpace: 'nowrap', borderRadius: '12px', fontWeight: '700' }}
                  onClick={handleAddCustomDislike}
                >
                  추가
                </button>
              </div>
            </div>
          </div>

          <button className="primary-btn" onClick={() => setCurrentPage('input')}>
            설정 저장하고 AI 메뉴 추천으로 돌아가기 →
          </button>
        </div>
      )}

{/* ==================== [1페이지] AI 메뉴 추천 입력 화면 (PC 2열 레이아웃) ==================== */}
      {currentPage === 'input' && (
        <div className="section" style={{ padding: '28px 36px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
              gap: '24px',
              alignItems: 'start',
            }}
          >
            {/* 왼쪽 열: 기분 및 상황 입력 */}
            <div className="card" style={{ marginBottom: 0 }}>
              <h2 className="section-title">💬 오늘 어떤 집밥이 끌리시나요?</h2>
              <p className="section-desc">상황 버튼을 누르거나 기분·조리 조건을 직접 적어주세요.</p>

              <div className="chip-group" style={{ marginBottom: '14px' }}>
                {MOOD_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    className="preset-chip"
                    onClick={() => setMoodInput(preset.text)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={4}
                className="input-box"
                value={moodInput}
                onChange={(e) => setMoodInput(e.target.value)}
                placeholder="예: 오늘 스트레스 받아서 매콤하고 15분 만에 끝나는 요리 먹고 싶어"
              />

              <button className="primary-btn" onClick={handleGetRecommendation} disabled={loading}>
                {loading ? 'AI가 맞춤 요리 3가지를 고르고 있습니다...' : '✨ AI 맞춤 요리 3가지 추천받기 →'}
              </button>
            </div>

            {/* 오른쪽 열: 통합된 냉장고 보관/추가 카드 + 요리 난이도 선택 카드 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* 1. 냉장고 재료 통합 관리 카드 (조회 + 선택 + 추가) */}
              <div className="card" style={{ background: '#eef9f3', borderColor: '#b6e3cb', marginBottom: 0 }}>
                <strong style={{ fontSize: '15px', color: '#157347', display: 'block' }}>
                  🥬 냉장고에 보관 중인 재료
                </strong>
                <span style={{ fontSize: '12.5px', color: '#2b7a52' }}>
                  오늘 요리에 쓸 재료만 클릭해서 선택하거나, 새 자투리 재료를 추가하세요.
                </span>

                {/* 보관 중인 재료 칩 목록 */}
                {dbRemainingList.length > 0 ? (
                  <>
                    <div className="chip-group" style={{ marginTop: '12px', marginBottom: '8px' }}>
                      {dbRemainingList.map((item) => {
                        const isSelected = selectedRemainingIds.includes(item.id);
                        const qty = Number(item.quantity ?? 1);
                        const unit = item.unit || '개';
                        const qtyLabel =
                          qty === 0.5 && unit === '모'
                            ? '반모 남음'
                            : qty === 0.5 && unit === '대'
                            ? '반대 남음'
                            : `${qty}${unit} 남음`;

                        return (
                          <span
                            key={item.id}
                            className={`chip ${isSelected ? 'selected' : ''}`}
                            title={item.remaining_tip}
                            onClick={() => toggleList(selectedRemainingIds, setSelectedRemainingIds, item.id)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                          >
                            <span>
                              {isSelected ? '✓ ' : '+ '}
                              {item.ingredient_name} · <strong>{qtyLabel}</strong> (D-{item.shelf_life_days})
                            </span>
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedRemainingIds((prev) => prev.filter((id) => id !== item.id));
                                handleDeleteRemaining(item.id);
                              }}
                              title="냉장고 목록에서 삭제"
                              style={{
                                fontSize: '11px',
                                opacity: 0.65,
                                padding: '0 2px',
                                fontWeight: '800',
                              }}
                            >
                              ✕
                            </span>
                          </span>
                        );
                      })}
                    </div>
                    <p style={{ fontSize: '11.5px', color: '#2b7a52', marginBottom: '12px' }}>
                      * 재료를 클릭하면 주황색으로 선택되어 우선 반영되고, 오른쪽 ✕를 누르면 목록에서 삭제됩니다.
                    </p>
                  </>
                ) : (
                  <p style={{ fontSize: '12.5px', color: '#2b7a52', margin: '10px 0 12px' }}>
                    현재 등록된 냉장고 자투리 재료가 없습니다. 아래 입력창에 두부, 대파 등을 추가해 보세요!
                  </p>
                )}

                {/* 구분선 및 자투리 재료 추가 입력창 통합 */}
                <div
                  style={{
                    borderTop: '1px dashed #9fd4b8',
                    paddingTop: '12px',
                    marginTop: '4px',
                  }}
                >
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="input-box"
                      style={{
                        marginBottom: 0,
                        padding: '10px 12px',
                        background: '#ffffff',
                        borderColor: '#9fd4b8',
                      }}
                      value={remainingText}
                      onChange={(e) => setRemainingText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddRemaining()}
                      placeholder="자투리 재료 추가 (예: 두부, 대파)"
                    />
                    <button
                      className="chip selected"
                      style={{ whiteSpace: 'nowrap', borderRadius: '12px' }}
                      onClick={handleAddRemaining}
                    >
                      저장
                    </button>
                  </div>
                </div>
              </div>

              {/* 2. 요리 난이도 선택 카드 (하단에 독립 유지) */}
              <div className="card" style={{ marginBottom: 0 }}>
                <h3 className="section-title" style={{ fontSize: '15px' }}>
                  👨‍🍳 요리 난이도 선택
                </h3>
                <div className="chip-group" style={{ marginBottom: 0 }}>
                  {['초급', '중급', '고급'].map((lv) => (
                    <button
                      key={lv}
                      className={`chip ${skillLevel === lv ? 'selected' : ''}`}
                      onClick={() => setSkillLevel(lv)}
                    >
                      {lv}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== [2페이지] 마음에 드는 메뉴 1가지 선택 화면 (PC 3열 카드 그리드) ==================== */}
      {currentPage === 'select' && (
        <div className="section" style={{ padding: '28px 36px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <button
              className="chip"
              style={{ fontWeight: '700', borderRadius: '12px' }}
              onClick={() => setCurrentPage('input')}
            >
              ← 1단계: 기분·조건 다시 입력
            </button>
            <span style={{ fontSize: '13px', color: '#5c534d', fontWeight: '600' }}>2 / 4 단계</span>
          </div>

          <div className="empathy-banner">💛 {empathyMessage}</div>

          {agentLogs.length > 0 && (
            <div
              style={{
                background: agentLogs.some((l) => l.includes('Node 3')) ? '#fff8eb' : '#f0f7ff',
                border: `1px solid ${agentLogs.some((l) => l.includes('Node 3')) ? '#fbd38d' : '#bee3f8'}`,
                borderRadius: '14px',
                padding: '12px 16px',
                marginBottom: '18px',
                fontSize: '12.5px',
                color: '#231f1d',
              }}
            >
              <strong style={{ display: 'block', marginBottom: '4px', color: '#2b6cb0' }}>
                {agentLogs.some((l) => l.includes('Node 3'))
                  ? '🔄 LangGraph AI 에이전트: 제약조건 위반 감지 및 맞춤 대체 재료 자동 교정 완료'
                  : '🛡️ LangGraph AI 에이전트: pgvector RAG 검색 및 알레르기·주방환경 무결성 검증 통과'}
              </strong>
              {agentLogs.map((log, i) => (
                <div key={i} style={{ color: '#4a5568', lineHeight: '1.45' }}>
                  • {log}
                </div>
              ))}
            </div>
          )}

          <h2 className="section-title" style={{ fontSize: '18px', marginBottom: '14px' }}>
            👇 마음에 드는 메뉴 1가지를 선택하세요 (클릭 시 장바구니로 이동)
          </h2>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
              gap: '18px',
            }}
          >
            {candidateRecipes.map((item, index) => (
              <div
                key={index}
                className="candidate-card"
                style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
                onClick={() => handleSelectCandidate(item)}
              >
                <div>
                  <span className="candidate-tag">{item.tag || `추천 후보 ${index + 1}`}</span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <h4 style={{ fontSize: '17px', fontWeight: '800', color: '#231f1d' }}>
                      {item.recipeName}
                    </h4>
                    <strong style={{ color: '#e65c2e', fontSize: '15px', whiteSpace: 'nowrap' }}>
                      약 {item.totalPrice.toLocaleString()}원 →
                    </strong>
                  </div>
                  <p style={{ fontSize: '13px', color: '#5c534d', margin: '8px 0 12px' }}>
                    {item.summary}
                  </p>
                </div>

                <div className="badge-row">
                  <span className="badge">⏱ {item.cookingTime}</span>
                  <span className="badge">난이도: {item.difficulty}</span>
                  <span className="badge">구매 필요 {item.cartItems.length}종</span>
                  {item.compatibilityScore !== null && item.compatibilityScore !== undefined && (
                    <span
                      className="badge"
                      style={{ background: '#ebf8ff', color: '#2b6cb0', fontWeight: '700' }}
                    >
                      🧠 PyTorch 궁합도: {item.compatibilityScore}%
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== [3페이지] 스마트 장바구니 & 결제 화면 (PC 2열 레이아웃) ==================== */}
      {currentPage === 'cart' && recipeData && (
        <div className="section" style={{ padding: '28px 36px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <button
              className="chip"
              style={{ fontWeight: '700', borderRadius: '12px' }}
              onClick={() => setCurrentPage(candidateRecipes.length > 0 ? 'select' : 'creator')}
            >
              ← 2단계: 다른 메뉴 고르기
            </button>
            <span style={{ fontSize: '13px', color: '#5c534d', fontWeight: '600' }}>3 / 4 단계</span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
              gap: '24px',
              alignItems: 'start',
            }}
          >
            {/* 왼쪽 열: 메뉴 정보 + 보유 양념 제외 + 소분 신선 재료 목록 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h2 className="section-title">🍲 {recipeData.recipeName}</h2>
                  {recipeData.creatorName && (
                    <span className="candidate-tag" style={{ marginBottom: 0 }}>
                      by {recipeData.creatorName}
                    </span>
                  )}
                </div>
                <div className="badge-row">
                  <span className="badge">⏱ {recipeData.cookingTime}</span>
                  <span className="badge">난이도: {recipeData.difficulty}</span>
                  <span className="badge">{recipeData.servings || 1}인분 기준</span>
                  {recipeData.compatibilityScore !== null && recipeData.compatibilityScore !== undefined && (
                    <span
                      className="badge"
                      style={{ background: '#ebf8ff', color: '#2b6cb0', fontWeight: '700' }}
                    >
                      🧠 PyTorch 궁합도: {recipeData.compatibilityScore}%
                    </span>
                  )}
                </div>
              </div>

              <div className="excluded-box" style={{ marginBottom: 0 }}>
                <strong>✅ 보유 기본 양념/재료 자동 제외됨:</strong>{' '}
                {recipeData.excludedSeasonings && recipeData.excludedSeasonings.length > 0
                  ? recipeData.excludedSeasonings.join(', ')
                  : '제외된 양념 없음'}
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <h3 className="section-title" style={{ fontSize: '16px', marginBottom: '10px' }}>
                  🛒 필요한 1~2인 소분 신선 재료
                </h3>

                {recipeData.cartItems.length === 0 ? (
                  <div
                    style={{
                      background: '#edf6f0',
                      border: '1px solid #c5e1cf',
                      borderRadius: '12px',
                      padding: '14px',
                      fontSize: '13px',
                      color: '#235d3a',
                      lineHeight: '1.5',
                    }}
                  >
                    🎉 <strong>추가로 구매할 식재료가 없습니다!</strong>
                    <br />
                    집에 보유한 양념과 냉장고 재료만으로 바로 만들 수 있는 초절약 메뉴입니다.
                  </div>
                ) : (
                  recipeData.cartItems.map((item) => (
                    <div key={item.id} className="cart-item">
                      <div style={{ flex: 1, paddingRight: '10px' }}>
                        <label style={{ fontSize: '15px', cursor: 'pointer', color: '#231f1d' }}>
                          <input
                            type="checkbox"
                            checked={selectedItemIds.includes(item.id)}
                            onChange={() => toggleList(selectedItemIds, setSelectedItemIds, item.id)}
                          />{' '}
                          <strong>{item.name}</strong> ({item.unitLabel})
                        </label>
                        <p style={{ fontSize: '12px', color: '#5c534d', marginTop: '4px' }}>
                          필요량: {item.requiredAmount}
                        </p>
                        <p style={{ fontSize: '12px', color: '#e65c2e', marginTop: '3px' }}>
                          💡 {item.remainingTip}
                        </p>
                        <div className="cart-links">
                          <a href={item.coupangUrl} target="_blank" rel="noreferrer" style={{ color: '#0073e9' }}>
                            [쿠팡 로켓배송 ↗]
                          </a>
                          <a href={item.kurlyUrl} target="_blank" rel="noreferrer" style={{ color: '#5f0080' }}>
                            [마켓컬리 ↗]
                          </a>
                        </div>
                      </div>
                      <strong style={{ fontSize: '15px', color: '#231f1d' }}>
                        {item.price.toLocaleString()}원
                      </strong>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* 오른쪽 열: 결제 영수증 요약 및 조리 시작 액션 */}
            <div className="card" style={{ marginBottom: 0 }}>
              <h3 className="section-title" style={{ fontSize: '17px', marginBottom: '14px' }}>
                🧾 예상 결제 및 절약 영수증
              </h3>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '12px 0',
                  borderBottom: '1px dashed #d8cfc3',
                  fontSize: '14px',
                  color: '#5c534d',
                }}
              >
                <span>평균 배달 음식 주문 금액</span>
                <span style={{ textDecoration: 'line-through' }}>18,000원</span>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: '14px',
                  fontSize: '19px',
                  fontWeight: '800',
                  color: '#231f1d',
                }}
              >
                <span>예상 장바구니 합계</span>
                <span style={{ color: '#e65c2e' }}>{totalCartPrice.toLocaleString()}원</span>
              </div>

              {savedMoney > 0 && (
                <div className="saving-banner">
                  🎉 배달 음식 대비 약 {savedMoney.toLocaleString()}원 절약!
                </div>
              )}

              {totalCartPrice > 0 && (
                <button className="toss-btn" onClick={handleTossPayment}>
                  💳 {totalCartPrice.toLocaleString()}원 토스페이먼츠 테스트 결제
                </button>
              )}

              <button
                className="primary-btn"
                style={{ marginTop: '12px', background: '#231f1d', boxShadow: 'none' }}
                onClick={handleQuickDemoOrder}
              >
                {totalCartPrice > 0
                  ? '👨‍🍳 주문 완료 & 남은 재료 DB 저장 후 조리 시작 →'
                  : '👨‍🍳 보유 재료만으로 바로 조리 시작 →'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== [4페이지] 핸즈프리 동영상 조리 모드 (PC 2열 레이아웃) ==================== */}
      {currentPage === 'cook' && recipeData && (
        <div className="section" style={{ padding: '28px 36px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <button
              className="chip"
              style={{ fontWeight: '700', borderRadius: '12px' }}
              onClick={() => setCurrentPage('cart')}
            >
              ← 3단계: 장바구니로 돌아가기
            </button>
            <span style={{ fontSize: '13px', color: '#5c534d', fontWeight: '600' }}>4 / 4 단계 (조리 모드)</span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))',
              gap: '24px',
              alignItems: 'start',
            }}
          >
            {/* 왼쪽 열: 유튜브 동영상 + 단계별 레시피 카드 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card" style={{ marginBottom: 0 }}>
                <h2 className="section-title">🎥 {recipeData.recipeName} 조리 가이드</h2>

                {recipeData.youtubeVideo ? (
                  <div style={{ margin: '12px 0 0', borderRadius: '14px', overflow: 'hidden' }}>
                    <iframe
                      width="100%"
                      height="310"
                      src={`https://www.youtube.com/embed/${recipeData.youtubeVideo.videoId}`}
                      title={recipeData.youtubeVideo.title}
                      frameBorder="0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                    <div style={{ textAlign: 'right', marginTop: '6px' }}>
                      <a
                        href={`https://www.youtube.com/watch?v=${recipeData.youtubeVideo.videoId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontSize: '12px', color: '#8e837b', textDecoration: 'underline' }}
                      >
                        영상이 재생되지 않으면 YouTube에서 직접 보기 ↗
                      </a>
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: '8px' }}>
                    <p style={{ fontSize: '13px', color: '#5c534d', margin: 0 }}>
                      유튜브 영상이 검색되지 않아 단계별 텍스트·음성 가이드를 제공합니다.
                    </p>
                    <a
                      href={`https://www.youtube.com/results?search_query=${encodeURIComponent(recipeData.recipeName + ' 레시피')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-block',
                        marginTop: '10px',
                        padding: '8px 14px',
                        background: '#ff0000',
                        color: '#ffffff',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: '700',
                        textDecoration: 'none',
                      }}
                    >
                      ▶ 유튜브에서 '{recipeData.recipeName}' 영상 직접 보기
                    </a>
                  </div>
                )}
              </div>

              <div>
                {recipeData.steps?.map((s, idx) => (
                  <div
                    key={s.step}
                    className={`step-card ${currentCookStep === idx ? 'active-step' : ''}`}
                    onClick={() => {
                      setCurrentCookStep(idx);
                      setTimerSeconds(s.timerSeconds || 180);
                      setIsTimerRunning(false);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <strong style={{ color: currentCookStep === idx ? '#e65c2e' : '#231f1d' }}>
                        STEP {s.step}
                      </strong>
                      <span style={{ fontSize: '12px', color: '#8e837b' }}>권장 {s.timerSeconds}초</span>
                    </div>
                    <p style={{ fontSize: '14px', lineHeight: '1.55', color: '#231f1d' }}>{s.instruction}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* 오른쪽 열: 핸즈프리 음성 제어 + 타이머 + 실시간 요리 Q&A RAG 챗봇 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="voice-bar" style={{ marginBottom: 0 }}>
                <div style={{ fontSize: '12px', paddingRight: '8px' }}>
                  <strong>🎙 핸즈프리 음성 제어</strong>
                  <p style={{ opacity: 0.85, marginTop: '3px' }}>{voiceLog}</p>
                </div>
                <button className="mic-btn" onClick={startVoiceCommand}>
                  {isListening ? '듣는 중...' : '말하기'}
                </button>
              </div>

              <div
                className="card"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 0 }}
              >
                <div>
                  <span style={{ fontSize: '12px', color: '#5c534d' }}>현재 단계 타이머</span>
                  <div style={{ fontSize: '30px', fontWeight: '800', color: '#e65c2e' }}>
                    {formatTime(timerSeconds)}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button className="chip selected" onClick={() => setIsTimerRunning(!isTimerRunning)}>
                    {isTimerRunning ? '일시정지' : '타이머 시작'}
                  </button>
                  <button
                    className="chip"
                    onClick={() => {
                      setIsTimerRunning(false);
                      setTimerSeconds(recipeData.steps?.[currentCookStep]?.timerSeconds || 180);
                    }}
                  >
                    초기화
                  </button>
                </div>
              </div>

              {/* 실시간 요리 Q&A RAG 챗봇 */}
              <div className="card" style={{ borderColor: '#bee3f8', background: '#f8fbff', marginBottom: 0 }}>
                <h3 className="section-title" style={{ fontSize: '15px', marginBottom: '4px', color: '#2b6cb0' }}>
                  💬 실시간 요리 Q&A 도우미 (RAG)
                </h3>
                <p className="section-desc" style={{ marginBottom: '10px' }}>
                  현재 조리 단계와 요리 팁 DB를 참고해 즉답해 드립니다.
                </p>

                <div className="chip-group" style={{ marginBottom: '10px' }}>
                  {[
                    '진간장 대신 국간장 써도 돼?',
                    '인덕션 불 세기 몇 단으로 해?',
                    '간이 좀 짠데 어떻게 잡아?',
                  ].map((sampleQ) => (
                    <button
                      key={sampleQ}
                      className="preset-chip"
                      onClick={() => handleAskCookQa(sampleQ)}
                      disabled={qaLoading}
                    >
                      {sampleQ}
                    </button>
                  ))}
                </div>

                <div
                  style={{
                    maxHeight: '220px',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    marginBottom: '10px',
                    padding: '4px 2px',
                  }}
                >
                  {qaMessages.map((msg, idx) => (
                    <div
                      key={idx}
                      style={{
                        alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                        background: msg.role === 'user' ? '#e65c2e' : '#ffffff',
                        color: msg.role === 'user' ? '#ffffff' : '#231f1d',
                        border: msg.role === 'user' ? 'none' : '1px solid #e8e1d7',
                        borderRadius: '12px',
                        padding: '8px 12px',
                        fontSize: '13px',
                        lineHeight: '1.45',
                        maxWidth: '88%',
                      }}
                    >
                      {msg.matchedTopic && (
                        <div style={{ fontSize: '11px', color: '#2b6cb0', fontWeight: '700', marginBottom: '2px' }}>
                          📚 참고 팁: {msg.matchedTopic}
                        </div>
                      )}
                      {msg.text}
                    </div>
                  ))}
                  {qaLoading && (
                    <div style={{ fontSize: '12px', color: '#5c534d' }}>답변을 찾고 있습니다...</div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    className="input-box"
                    style={{ marginBottom: 0, padding: '10px 12px' }}
                    value={qaInput}
                    onChange={(e) => setQaInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAskCookQa()}
                    placeholder="예: 김치가 너무 신데 어떻게 해?"
                  />
                  <button
                    className="chip selected"
                    style={{ whiteSpace: 'nowrap', borderRadius: '12px' }}
                    onClick={() => handleAskCookQa()}
                    disabled={qaLoading}
                  >
                    질문
                  </button>
                </div>
              </div>

              <button
                className="primary-btn"
                style={{ background: '#235d3a', boxShadow: 'none' }}
                onClick={handleCompleteCooking}
              >
                🎉 요리 완료! 새 메뉴 추천받으러 가기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== [크리에이터 피드 페이지] ==================== */}
      {currentPage === 'creator' && (
        <div className="section" style={{ padding: '28px 36px' }}>
          <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="candidate-tag">Phase 2 플랫폼 확장</span>
              <h2 className="section-title">🎬 크리에이터 1~2인 집밥 피드</h2>
              <p className="section-desc" style={{ marginBottom: 0 }}>
                레시피를 선택하면 보유 양념을 제외한 장바구니 페이지(3단계)로 즉시 이동합니다.
              </p>
            </div>
            <button
              className="chip selected"
              style={{ whiteSpace: 'nowrap', borderRadius: '12px' }}
              onClick={() => setShowUploadForm(!showUploadForm)}
            >
              {showUploadForm ? '닫기 ✕' : '+ 레시피 올리기'}
            </button>
          </div>

          {showUploadForm && (
            <form className="card" onSubmit={handleCreateCreatorRecipe} style={{ borderColor: '#e65c2e' }}>
              <h3 className="section-title" style={{ fontSize: '16px', marginBottom: '12px' }}>
                ✍️ 새 크리에이터 레시피 등록
              </h3>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
                <input
                  type="text"
                  className="input-box"
                  style={{ marginBottom: 0 }}
                  placeholder="크리에이터 닉네임"
                  value={newCreatorForm.creatorName}
                  onChange={(e) => setNewCreatorForm({ ...newCreatorForm, creatorName: e.target.value })}
                />
                <input
                  type="text"
                  className="input-box"
                  style={{ marginBottom: 0 }}
                  placeholder="조리시간 (예: 15분)"
                  value={newCreatorForm.cookingTime}
                  onChange={(e) => setNewCreatorForm({ ...newCreatorForm, cookingTime: e.target.value })}
                />
              </div>

              <input
                type="text"
                className="input-box"
                placeholder="요리 제목"
                value={newCreatorForm.recipeName}
                onChange={(e) => setNewCreatorForm({ ...newCreatorForm, recipeName: e.target.value })}
              />

              <input
                type="text"
                className="input-box"
                placeholder="한 줄 소개"
                value={newCreatorForm.summary}
                onChange={(e) => setNewCreatorForm({ ...newCreatorForm, summary: e.target.value })}
              />

              <input
                type="text"
                className="input-box"
                placeholder="유튜브 영상 URL"
                value={newCreatorForm.youtubeUrl}
                onChange={(e) => setNewCreatorForm({ ...newCreatorForm, youtubeUrl: e.target.value })}
              />

              <input
                type="text"
                className="input-box"
                placeholder="필요 재료 쉼표로 구분 (예: 두부, 대파, 진간장)"
                value={newCreatorForm.ingredientsText}
                onChange={(e) => setNewCreatorForm({ ...newCreatorForm, ingredientsText: e.target.value })}
              />

              <textarea
                rows={3}
                className="input-box"
                placeholder="조리 순서를 줄바꿈으로 구분해 적어주세요."
                value={newCreatorForm.stepsText}
                onChange={(e) => setNewCreatorForm({ ...newCreatorForm, stepsText: e.target.value })}
              />

              <button type="submit" className="primary-btn">
                🚀 피드에 레시피 게시하기
              </button>
            </form>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
              gap: '18px',
            }}
          >
            {creatorRecipes.map((item) => (
              <div
                key={item.id}
                className="candidate-card"
                style={{ marginBottom: 0 }}
                onClick={() => handleSelectCandidate(item)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span className="candidate-tag" style={{ marginBottom: 0 }}>
                    👨‍🍳 {item.creatorName} · {item.tag}
                  </span>
                  <button
                    className="preset-chip"
                    onClick={(e) => handleLikeCreatorRecipe(e, item.id)}
                  >
                    ❤️ {item.likes}
                  </button>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ fontSize: '16px', fontWeight: '800', color: '#231f1d' }}>
                    {item.recipeName}
                  </h4>
                  <strong style={{ color: '#e65c2e', fontSize: '15px' }}>
                    재료비 약 {item.totalPrice.toLocaleString()}원 →
                  </strong>
                </div>

                <p style={{ fontSize: '13px', color: '#5c534d', margin: '6px 0 10px' }}>
                  {item.summary}
                </p>

                <div className="badge-row">
                  <span className="badge">⏱ {item.cookingTime}</span>
                  <span className="badge">난이도: {item.difficulty}</span>
                  <span className="badge" style={{ background: '#edf6f0', color: '#235d3a' }}>
                    💰 크리에이터 예상 제휴 리워드 +{item.estimatedAffiliateReward.toLocaleString()}원
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}