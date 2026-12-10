import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { loadTossPayments } from '@tosspayments/tosspayments-sdk';
import './App.css';

// 백엔드 API 서버 주소 및 토스페이먼츠 테스트 클라이언트 키
const API_BASE = 'http://localhost:8000';
const TOSS_CLIENT_KEY = 'test_ck_D5GePWvyJnrK0W0k6q8gLzN97Eoq';

// 주방 · 알레르기 설정용 기본 선택지 목록
const SEASONING_OPTIONS = ['진간장', '고춧가루', '다진마늘', '식용유', '설탕', '고추장', '된장', '참기름'];
const KITCHEN_OPTIONS = ['1구 인덕션', '2구 이상 가스레인지', '프라이팬', '냄비', '전자레인지', '에어프라이어'];
const ALLERGY_OPTIONS = ['새우/갑각류', '계란', '우유/유제품', '땅콩/견과류', '오이', '고수', '버섯', '돼지고기'];

// 1단계에서 바로 눌러 쓸 수 있는 상황·기분별 추천 문구 프리셋
const MOOD_PRESETS = [
  { label: '🌧️ 비 오고 피곤할 때', text: '비 오고 피곤해서 15분 만에 설거지 적게 나오는 따뜻한 집밥 추천해줘' },
  { label: '🔥 스트레스 받아 매운맛 땡길 때', text: '오늘 스트레스 많이 받아서 화끈하고 매콤한 1~2인분 집밥 먹고 싶어' },
  { label: '💸 지갑 얇은 월말 초절약', text: '식비를 최대한 아끼고 싶은데 집에 있는 양념으로 싸고 든든하게 만들 수 있는 메뉴 추천해줘' },
  { label: '🏃 퇴근 후 10분 초스피드', text: '퇴근하고 너무 배고파서 10분 안에 프라이팬 하나로 끝나는 초간단 요리 알려줘' },
];

// 요리 이름에 맞는 대표 음식 사진 URL 반환 (외부 이미지 로드 실패 시 기본 음식 사진으로 폴백)
const DEFAULT_FOOD_IMG =
  'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=600&q=80';

const getRecipeImage = (recipeName = '', youtubeVideo = null) => {
  if (youtubeVideo?.videoId) {
    return `https://i.ytimg.com/vi/${youtubeVideo.videoId}/hqdefault.jpg`;
  }
  const name = recipeName.toLowerCase();
  if (name.includes('볶음밥') || name.includes('덮밥') || name.includes('비빔')) {
    return 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=600&q=80';
  }
  if (name.includes('제육') || name.includes('돼지') || name.includes('고기') || name.includes('불고기')) {
    return 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80';
  }
  if (name.includes('찌개') || name.includes('국') || name.includes('탕') || name.includes('순두부')) {
    return 'https://images.unsplash.com/photo-1547592166-23ac45744acd?auto=format&fit=crop&w=600&q=80';
  }
  if (name.includes('두부') || name.includes('조림')) {
    return 'https://images.unsplash.com/photo-1546069901-d5bfd2cbfb1f?auto=format&fit=crop&w=600&q=80';
  }
  if (name.includes('면') || name.includes('파스타') || name.includes('국수') || name.includes('라면')) {
    return 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=600&q=80';
  }
  return DEFAULT_FOOD_IMG;
};

// 식재료 이름에 맞는 아이콘/이미지 반환
const getIngredientEmoji = (name = '') => {
  if (name.includes('돼지') || name.includes('고기') || name.includes('삼겹') || name.includes('앞다리')) return '🥩';
  if (name.includes('소고기') || name.includes('차돌')) return '🍖';
  if (name.includes('닭')) return '🍗';
  if (name.includes('양파')) return '🧅';
  if (name.includes('대파') || name.includes('파')) return '🌱';
  if (name.includes('고추') || name.includes('청양')) return '🌶️';
  if (name.includes('두부')) return '🧈';
  if (name.includes('계란') || name.includes('달걀')) return '🥚';
  if (name.includes('김치')) return '🥬';
  if (name.includes('버섯')) return '🍄';
  if (name.includes('마늘')) return '🧄';
  if (name.includes('당근')) return '🥕';
  if (name.includes('감자')) return '🥔';
  if (name.includes('새우') || name.includes('오징어')) return '🦐';
  return '🥗';
};

// 1단계 AI 맞춤 추천창 상단 썸네일 스트립 데이터
const QUICK_VISUAL_THUMBS = [
  {
    title: '달걀 덮밥',
    img: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=400&q=80',
    prompt: '퇴근 후 10분 만에 프라이팬 하나로 만드는 달걀 간장 덮밥 스타일 추천해줘',
  },
  {
    title: '매콤 제육볶음',
    img: 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=400&q=80',
    prompt: '스트레스 풀리는 매콤달콤한 1인분 제육볶음 스타일 집밥 추천해줘',
  },
  {
    title: '김치 두부조림',
    img: 'https://images.unsplash.com/photo-1546069901-d5bfd2cbfb1f?auto=format&fit=crop&w=400&q=80',
    prompt: '두부와 김치를 활용한 가성비 좋은 칼칼한 반찬 겸 한끼 요리 추천해줘',
  },
  {
    title: '얼큰 순두부찌개',
    img: 'https://images.unsplash.com/photo-1547592166-23ac45744acd?auto=format&fit=crop&w=400&q=80',
    prompt: '비 오는 날 따뜻하게 먹기 좋은 15분 얼큰 찌개 요리 추천해줘',
  },
  {
    title: '원팬 볶음면',
    img: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=400&q=80',
    prompt: '설거지 적게 나오는 10분 초간단 원팬 볶음면 요리 추천해줘',
  },
];

export default function App() {
  // 현재 활성 페이지 상태:
  // 'settings'(주방·알레르기 설정) | 'input'(1. AI 메뉴 추천) | 'select'(2. 메뉴 선택)
  // 'cart'(3. 장바구니 & 결제) | 'cook'(4. 핸즈프리 조리) | 'creator'(크리에이터 피드)
  const [currentPage, setCurrentPage] = useState('input');

  // [설정 상태] 브라우저 localStorage에 자동 저장되는 주방·양념·제외 재료 정보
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

  // 사용자가 직접 입력한 못 먹는/알레르기 재료를 목록에 추가
  const handleAddCustomDislike = () => {
    const trimmed = customDislikeText.trim();
    if (trimmed && !dislikedIngredients.includes(trimmed)) {
      setDislikedIngredients([...dislikedIngredients, trimmed]);
      setCustomDislikeText('');
    }
  };

  // [추천 및 냉장고 재료 상태]
  const [moodInput, setMoodInput] = useState(MOOD_PRESETS[0].text);
  const [skillLevel, setSkillLevel] = useState('초급');
  const [remainingText, setRemainingText] = useState('');
  const [dbRemainingList, setDbRemainingList] = useState([]);
  const [selectedRemainingIds, setSelectedRemainingIds] = useState([]);
  const [loading, setLoading] = useState(false);

  // [AI 추천 결과 및 선택된 레시피·장바구니 상태]
  const [empathyMessage, setEmpathyMessage] = useState('');
  const [agentLogs, setAgentLogs] = useState([]);
  const [candidateRecipes, setCandidateRecipes] = useState([]);
  const [recipeData, setRecipeData] = useState(null);
  const [selectedItemIds, setSelectedItemIds] = useState([]);

  // [크리에이터 피드 상태]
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

  // [4단계 핸즈프리 조리 모드 상태]
  const [currentCookStep, setCurrentCookStep] = useState(0);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceLog, setVoiceLog] = useState('음성 명령 대기 중 ("다음", "이전", "타이머 시작")');
  const timerRef = useRef(null);

  // [4단계 실시간 요리 Q&A RAG 챗봇 상태]
  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaMessages, setQaMessages] = useState([
    {
      role: 'assistant',
      text: '요리하다 막히는 부분이 있으면 편하게 물어보세요! (예: 간장 대체, 불 세기, 짠맛 잡기)',
    },
  ]);

  // 현재 레시피·단계·주방도구 정보를 함께 담아 요리 Q&A 답변 요청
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

  // DB에서 냉장고 남은 재료 목록 조회
  const fetchRemainingIngredients = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/remaining`);
      if (res.data.success) setDbRemainingList(res.data.data);
    } catch (err) {
      console.error('남은 재료 조회 오류:', err);
    }
  };

  // DB에서 크리에이터 레시피 피드 조회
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

  // 배열 상태(선택 칩, 체크박스 등) 토글 헬퍼
  const toggleList = (list, setList, value) => {
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  };

  // 쉼표로 구분된 자투리 재료를 냉장고 DB에 등록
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

  // 냉장고 DB에서 선택한 재료 삭제
  const handleDeleteRemaining = async (id) => {
    try {
      await axios.delete(`${API_BASE}/api/remaining/${id}`);
      fetchRemainingIngredients();
    } catch (err) {
      console.error(err);
    }
  };

  // [1페이지 -> 2페이지] AI 맞춤 요리 3가지 추천 요청 후 메뉴 선택 화면으로 이동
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
        setCurrentPage('select');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      console.error(err);
      alert('AI 추천 요청 실패: 백엔드 서버 실행 상태와 API 키를 확인해주세요.');
    } finally {
      setLoading(false);
    }
  };

  // [2페이지 -> 3페이지] 후보 1개 선택 시 보유 양념 제외 처리 후 장바구니로 이동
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

    setCurrentPage('cart');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // 새 크리에이터 레시피 등록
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

  // 크리에이터 레시피 좋아요 증가
  const handleLikeCreatorRecipe = async (e, id) => {
    e.stopPropagation();
    try {
      await axios.post(`${API_BASE}/api/creator-recipes/${id}/like`);
      fetchCreatorRecipes();
    } catch (err) {
      console.error(err);
    }
  };

  // 장바구니 선택 항목 합계 및 배달 음식(18,000원 기준) 대비 절약 금액 계산
  const selectedCartItems = recipeData
    ? recipeData.cartItems.filter((item) => selectedItemIds.includes(item.id))
    : [];
  const totalCartPrice = selectedCartItems.reduce((sum, item) => sum + item.price, 0);
  const deliveryComparePrice = 18000;
  const savedMoney = Math.max(0, deliveryComparePrice - totalCartPrice);

  // 선택한 장바구니 식재료를 냉장고(남은 재료 DB)에 저장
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

  // 토스페이먼츠 테스트 결제 요청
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

  // [3페이지 -> 4페이지] 주문/조리 시작 처리 후 핸즈프리 조리 모드로 전환
  const handleQuickDemoOrder = async () => {
    if (selectedCartItems.length > 0) {
      await savePurchasedToRemaining();
      alert('주문 완료! 구매한 식재료의 잔여분이 냉장고(남은 재료 DB)에 자동 등록되었습니다.');
    } else {
      alert('집에 있는 재료만으로 바로 요리를 시작합니다! (식비 0원 절약 🎉)');
    }
    setCurrentPage('cook');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // [4페이지] 요리 완료 시 사용한 재료만큼 냉장고 잔여 수량 차감 후 1페이지로 복귀
  const handleCompleteCooking = async () => {
    try {
      const cartUsed = (recipeData?.cartItems || []).map((item) => ({
        name: item.name,
        requiredAmount: item.requiredAmount,
      }));

      const fridgeUsed = dbRemainingList
        .filter((item) => selectedRemainingIds.includes(item.id))
        .map((item) => ({
          name: item.ingredient_name,
          requiredAmount: '0.5',
        }));

      const mergedMap = new Map();
      [...fridgeUsed, ...cartUsed].forEach((u) => mergedMap.set(u.name, u));
      const usedItems = Array.from(mergedMap.values());

      if (usedItems.length > 0) {
        await axios.post(`${API_BASE}/api/remaining/consume`, { usedItems });
        setSelectedRemainingIds([]);
        await fetchRemainingIngredients();
      }
      alert('요리 완료! 사용한 재료만큼 냉장고 남은 수량이 자동으로 차감되었습니다.');
      setCurrentPage('input');
    } catch (err) {
      setCurrentPage('input');
    }
  };

  // 1초 간격 카운트다운 타이머 동작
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

  // 브라우저 음성 인식(Web Speech API)으로 조리 단계·타이머 제어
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

  // 초(sec) 단위를 MM:SS 문자열로 변환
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

      {/* ==================== [설정 페이지] 주방 · 양념 · 알레르기 설정 ==================== */}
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

      {/* ==================== [1페이지] AI 메뉴 추천 입력 화면 ==================== */}
      {currentPage === 'input' && (
        <div className="section" style={{ padding: '24px 32px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
              gap: '22px',
              alignItems: 'start',
            }}
          >
            {/* 왼쪽 열: AI 맞춤 추천창 (사진 없이 프리셋 칩 + 입력창 + 추천 버튼) */}
            <div className="card" style={{ marginBottom: 0 }}>
              <h2 className="section-title">🤖 AI 맞춤 추천창</h2>
              <p className="section-desc">
                상황 버튼을 누르거나 오늘의 기분·조리 조건을 직접 적어주세요.
              </p>

              <div className="chip-group" style={{ marginBottom: '12px' }}>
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

            {/* 오른쪽 열: 냉장고 보관/추가 통합 카드 + 요리 난이도 선택 카드 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div className="card" style={{ background: '#eef9f3', borderColor: '#b6e3cb', marginBottom: 0 }}>
                <strong style={{ fontSize: '15px', color: '#157347', display: 'block' }}>
                  🥬 냉장고에 보관 중인 재료
                </strong>
                <span style={{ fontSize: '12.5px', color: '#2b7a52' }}>
                  오늘 요리에 쓸 재료만 클릭해서 선택하거나, 새 자투리 재료를 추가하세요.
                </span>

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
                      • 재료를 클릭하면 선택되어 추천에 우선 반영되고, 오른쪽 ✕를 누르면 목록에서 삭제됩니다.
                    </p>
                  </>
                ) : (
                  <p style={{ fontSize: '12.5px', color: '#2b7a52', margin: '10px 0 12px' }}>
                    현재 등록된 냉장고 자투리 재료가 없습니다. 아래 입력창에 두부, 대파 등을 추가해 보세요!
                  </p>
                )}

                <div style={{ borderTop: '1px dashed #9fd4b8', paddingTop: '12px', marginTop: '4px' }}>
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

      {/* ==================== [2페이지] 메뉴 선택 화면 (음식 이미지 카드 3열) ==================== */}
      {currentPage === 'select' && (
        <div className="section" style={{ padding: '24px 32px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <button
              className="chip"
              style={{ fontWeight: '700', borderRadius: '12px' }}
              onClick={() => setCurrentPage('input')}
            >
              ← 1단계: 기분·조건 다시 입력
            </button>
            <span style={{ fontSize: '13px', color: 'var(--text-sub)', fontWeight: '700' }}>2 / 4 단계</span>
          </div>

          <div className="empathy-banner">💛 {empathyMessage}</div>

          {agentLogs.length > 0 && (
            <details
              style={{
                background: agentLogs.some((l) => l.includes('Node 3')) ? '#fff8eb' : '#f0f7ff',
                border: `1px solid ${agentLogs.some((l) => l.includes('Node 3')) ? '#fbd38d' : '#bee3f8'}`,
                borderRadius: '14px',
                padding: '10px 16px',
                marginBottom: '14px',
                fontSize: '12.5px',
                color: '#231f1d',
              }}
            >
              <summary style={{ cursor: 'pointer', fontWeight: '700', color: '#2b6cb0' }}>
                {agentLogs.some((l) => l.includes('Node 3'))
                  ? '🔄 알레르기·주방환경 맞춤 대체 재료가 자동 적용되었습니다 (상세 보기)'
                  : '🛡️ 알레르기·주방환경 안전 검증 완료 (AI 검증 로그 보기)'}
              </summary>
              <div style={{ marginTop: '8px' }}>
                {agentLogs.map((log, i) => (
                  <div key={i} style={{ color: '#4a5568', lineHeight: '1.45' }}>
                    • {log}
                  </div>
                ))}
              </div>
            </details>
          )}

          <h2 className="section-title" style={{ fontSize: '18px', marginBottom: '12px' }}>
            🍽️ 메뉴 선택 화면 (원하는 요리를 선택하세요)
          </h2>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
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
                  {/* 시안 AFTER: 음식 실사 이미지 영역 */}
                  <div className="recipe-card-img-wrap">
                    <img
                      src={getRecipeImage(item.recipeName, item.youtubeVideo)}
                      alt={item.recipeName}
                      onError={(e) => {
                        e.currentTarget.src = DEFAULT_FOOD_IMG;
                      }}
                    />
                  </div>

                  <span className="candidate-tag">{item.tag || `추천 후보 ${index + 1}`}</span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <h4 style={{ fontSize: '17px', fontWeight: '800', color: 'var(--text-main)' }}>
                      {item.recipeName}
                    </h4>
                    <strong style={{ color: 'var(--brand-orange)', fontSize: '16px', whiteSpace: 'nowrap' }}>
                      {item.totalPrice.toLocaleString()}원
                    </strong>
                  </div>
                  <p style={{ fontSize: '13px', color: 'var(--text-sub)', margin: '8px 0 12px' }}>
                    {item.summary}
                  </p>
                </div>

                <div>
                  <div className="badge-row">
                    <span className="badge">⏱ {item.cookingTime}</span>
                    <span className="badge">난이도: {item.difficulty}</span>
                    <span className="badge">구매 {item.cartItems.length}종</span>
                    {item.compatibilityScore !== null && item.compatibilityScore !== undefined && (
                      <span
                        className="badge"
                        style={{ background: '#ebf8ff', color: '#2b6cb0', fontWeight: '700' }}
                      >
                        🧠 궁합도 {item.compatibilityScore}%
                      </span>
                    )}
                  </div>
                  <button type="button" className="recipe-card-cta">
                    선택하기 →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== [3페이지] 소분 장보기 & 결제 화면 (식재료 카드 그리드 + 영수증) ==================== */}
      {currentPage === 'cart' && recipeData && (
        <div className="section" style={{ padding: '24px 32px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <button
              className="chip"
              style={{ fontWeight: '700', borderRadius: '12px' }}
              onClick={() => setCurrentPage(candidateRecipes.length > 0 ? 'select' : 'creator')}
            >
              ← 2단계: 다른 메뉴 고르기
            </button>
            <span style={{ fontSize: '13px', color: 'var(--text-sub)', fontWeight: '700' }}>3 / 4 단계</span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1.35fr 0.85fr',
              gap: '22px',
              alignItems: 'start',
            }}
          >
            {/* 왼쪽 열: 선택 요리 요약 + 소분 식재료 시각화 카드 그리드 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card" style={{ marginBottom: 0, display: 'flex', gap: '16px', alignItems: 'center' }}>
                <img
                  src={getRecipeImage(recipeData.recipeName, recipeData.youtubeVideo)}
                  alt={recipeData.recipeName}
                  onError={(e) => {
                    e.currentTarget.src = DEFAULT_FOOD_IMG;
                  }}
                  style={{ width: '84px', height: '84px', borderRadius: '14px', objectFit: 'cover', flexShrink: 0 }}
                />
                <div style={{ flex: 1 }}>
                  <h2 className="section-title">🍲 {recipeData.recipeName}</h2>
                  <div className="badge-row" style={{ marginTop: '6px' }}>
                    <span className="badge">⏱ {recipeData.cookingTime}</span>
                    <span className="badge">난이도: {recipeData.difficulty}</span>
                    <span className="badge">{recipeData.servings || 1}인분 기준</span>
                  </div>
                </div>
              </div>

              <div className="excluded-box" style={{ marginBottom: 0 }}>
                <strong>✅ 보유 기본 양념/재료 자동 제외됨:</strong>{' '}
                {recipeData.excludedSeasonings && recipeData.excludedSeasonings.length > 0
                  ? recipeData.excludedSeasonings.join(', ')
                  : '제외된 양념 없음'}
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <h3 className="section-title" style={{ fontSize: '16px', marginBottom: '12px' }}>
                  🛒 장보기 & 결제 화면 (필요한 1~2인 소분 식재료)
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
                    }}
                  >
                    🎉 <strong>추가로 구매할 식재료가 없습니다!</strong> 보유 양념과 냉장고 재료만으로 바로 조리할 수 있습니다.
                  </div>
                ) : (
                  <div className="ingredient-card-grid">
                    {recipeData.cartItems.map((item) => {
                      const isChecked = selectedItemIds.includes(item.id);
                      return (
                        <div
                          key={item.id}
                          className={`ingredient-visual-card ${isChecked ? 'checked' : ''}`}
                        >
                          <div>
                            <div className="ingredient-thumb-circle">
                              {getIngredientEmoji(item.name)}
                            </div>
                            <strong style={{ fontSize: '14px', display: 'block', color: 'var(--text-main)' }}>
                              {item.name}
                            </strong>
                            <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', display: 'block', margin: '2px 0 6px' }}>
                              {item.unitLabel} · 필요 {item.requiredAmount}
                            </span>
                            <strong style={{ fontSize: '14px', color: 'var(--brand-orange)', display: 'block', marginBottom: '8px' }}>
                              {item.price.toLocaleString()}원
                            </strong>
                          </div>

                          <div>
                            <label
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                fontSize: '12px',
                                fontWeight: '700',
                                color: isChecked ? 'var(--brand-green-dark)' : 'var(--text-sub)',
                                cursor: 'pointer',
                                marginBottom: '6px',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleList(selectedItemIds, setSelectedItemIds, item.id)}
                              />
                              소분 구매하기
                            </label>
                            <div className="cart-links" style={{ justifyContent: 'center', fontSize: '11px' }}>
                              <a href={item.coupangUrl} target="_blank" rel="noreferrer" style={{ color: '#0073e9' }}>
                                쿠팡 ↗
                              </a>
                              <a href={item.kurlyUrl} target="_blank" rel="noreferrer" style={{ color: '#5f0080' }}>
                                컬리 ↗
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* 오른쪽 열: 장바구니 금액 영수증 요약 */}
            <div className="card" style={{ marginBottom: 0 }}>
              <h3 className="section-title" style={{ fontSize: '17px', marginBottom: '14px' }}>
                🧾 장바구니 요약 영수증
              </h3>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '10px 0',
                  borderBottom: '1px dashed var(--border-strong)',
                  fontSize: '13.5px',
                  color: 'var(--text-sub)',
                }}
              >
                <span>평균 배달 음식 주문 금액</span>
                <span style={{ textDecoration: 'line-through' }}>18,000원</span>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '10px 0',
                  borderBottom: '1px dashed var(--border-strong)',
                  fontSize: '13.5px',
                  color: 'var(--text-sub)',
                }}
              >
                <span>선택한 소분 식재료 ({selectedCartItems.length}종)</span>
                <span>{totalCartPrice.toLocaleString()}원</span>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: '14px',
                  fontSize: '19px',
                  fontWeight: '800',
                  color: 'var(--text-main)',
                }}
              >
                <span>예상 총액</span>
                <span style={{ color: 'var(--brand-orange)' }}>{totalCartPrice.toLocaleString()}원</span>
              </div>

              {savedMoney > 0 && (
                <div className="saving-banner">
                  🎉 배달 음식 대비 약 {savedMoney.toLocaleString()}원 절약!
                </div>
              )}

              {totalCartPrice > 0 && (
                <button className="toss-btn" style={{ marginTop: '14px' }} onClick={handleTossPayment}>
                  💳 {totalCartPrice.toLocaleString()}원 토스페이먼츠 결제
                </button>
              )}

              <button
                className="primary-btn"
                style={{ marginTop: '10px' }}
                onClick={handleQuickDemoOrder}
              >
                {totalCartPrice > 0
                  ? '👨‍🍳 주문 완료 & 조리 시작 →'
                  : '👨‍🍳 보유 재료만으로 바로 조리 시작 →'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== [4페이지] 조리 가이드 화면 (가로 스텝 카드 + 음성 파형 + 미니 영상) ==================== */}
      {currentPage === 'cook' && recipeData && (
        <div className="section" style={{ padding: '24px 32px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <button
              className="chip"
              style={{ fontWeight: '700', borderRadius: '12px' }}
              onClick={() => setCurrentPage('cart')}
            >
              ← 3단계: 장바구니로 돌아가기
            </button>
            <span style={{ fontSize: '13px', color: 'var(--text-sub)', fontWeight: '700' }}>4 / 4 단계 (조리 가이드)</span>
          </div>

          {/* 상단 가로형 STEP 1 · STEP 2 · STEP 3 카드 */}
          <div className="card" style={{ marginBottom: 0 }}>
            <h2 className="section-title" style={{ marginBottom: '12px' }}>
              🔥 {recipeData.recipeName} — 단계별 조리 가이드
            </h2>
            <div className="cook-steps-horizontal">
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
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <strong style={{ color: currentCookStep === idx ? 'var(--brand-orange)' : 'var(--brand-green-dark)' }}>
                        STEP {s.step}
                      </strong>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>권장 {s.timerSeconds}초</span>
                    </div>
                    <p style={{ fontSize: '13.5px', lineHeight: '1.5', color: 'var(--text-main)' }}>{s.instruction}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 하단 2열: 왼쪽(타이머 + 음성 파형 + 영상) / 오른쪽(실시간 요리 Q&A RAG 챗봇) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
              gap: '20px',
              alignItems: 'start',
            }}
          >
            {/* 왼쪽 열: 타이머 & 음성 제어 바 + 유튜브 미니 가이드 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div
                className="card"
                style={{
                  marginBottom: 0,
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                <div>
                  <span style={{ fontSize: '12px', color: 'var(--text-sub)', display: 'block' }}>
                    현재 단계 타이머 (STEP {currentCookStep + 1})
                  </span>
                  <div style={{ fontSize: '32px', fontWeight: '800', color: 'var(--brand-orange)' }}>
                    {formatTime(timerSeconds)}
                  </div>
                </div>

                {/* 음성 파형 비주얼 */}
                <div className="voice-wave-bars" aria-hidden="true">
                  <span style={{ height: '10px' }} />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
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

              <div className="voice-bar" style={{ marginBottom: 0 }}>
                <div style={{ fontSize: '12px', paddingRight: '8px' }}>
                  <strong>🎙 핸즈프리 음성 제어</strong>
                  <p style={{ opacity: 0.85, marginTop: '3px' }}>{voiceLog}</p>
                </div>
                <button className="mic-btn" onClick={startVoiceCommand}>
                  {isListening ? '듣는 중...' : '말하기'}
                </button>
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <h3 className="section-title" style={{ fontSize: '15px', marginBottom: '8px' }}>
                  🎥 참고 조리 영상
                </h3>
                {recipeData.youtubeVideo ? (
                  <div style={{ borderRadius: '12px', overflow: 'hidden' }}>
                    <iframe
                      width="100%"
                      height="240"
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
                        style={{ fontSize: '12px', color: 'var(--text-muted)', textDecoration: 'underline' }}
                      >
                        영상이 재생되지 않으면 YouTube에서 직접 보기 ↗
                      </a>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p style={{ fontSize: '13px', color: 'var(--text-sub)', margin: '0 0 10px' }}>
                      유튜브 영상이 검색되지 않아 단계별 텍스트·음성 가이드를 제공합니다.
                    </p>
                    <a
                      href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${recipeData.recipeName} 레시피`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-block',
                        padding: '8px 14px',
                        background: '#ff0000',
                        color: '#ffffff',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: '700',
                        textDecoration: 'none',
                      }}
                    >
                      ▶ 유튜브에서 &apos;{recipeData.recipeName}&apos; 영상 직접 보기
                    </a>
                  </div>
                )}
              </div>
            </div>

            {/* 오른쪽 열: 실시간 요리 Q&A RAG 챗봇 + 요리 완료 버튼 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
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
                        background: msg.role === 'user' ? 'var(--brand-orange)' : '#ffffff',
                        color: msg.role === 'user' ? '#ffffff' : 'var(--text-main)',
                        border: msg.role === 'user' ? 'none' : '1px solid var(--border-light)',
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
                    <div style={{ fontSize: '12px', color: 'var(--text-sub)' }}>답변을 찾고 있습니다...</div>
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

              <button className="primary-btn" onClick={handleCompleteCooking}>
                🎉 요리 완료! 냉장고 잔여 수량 차감 후 처음으로 →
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