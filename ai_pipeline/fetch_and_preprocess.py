import os
import re
import json
import random
import requests
import pandas as pd

# ==========================================
# 1. 본인의 공공데이터포털 인증키 입력
# ==========================================
API_KEY = "853fbf848ed9400ea878"
START_IDX = 1
END_IDX = 500  # 한 번에 가져올 레시피 개수 (최대 1000까지 가능)

# ==========================================
# 2. 식재료 텍스트 정규화 전처리 함수
# ==========================================
SYNONYM_MAP = {
    "달걀": "계란",
    "계란노른자": "계란",
    "계란흰자": "계란",
    "양조간장": "진간장",
    "간장": "진간장",
    "국간장": "진간장",
    "돼지고기(앞다리살)": "돼지고기 앞다리살",
    "돼지고기": "돼지고기 앞다리살",
    "앞다리살": "돼지고기 앞다리살",
    "실파": "대파",
    "쪽파": "대파",
    "파": "대파",
    "청고추": "청양고추",
    "홍고추": "청양고추",
    "식물성기름": "식용유",
    "카놀라유": "식용유",
    "포도씨유": "식용유",
    "올리브유": "식용유",
    "다진 마늘": "다진마늘",
    "마늘": "다진마늘",
    "김치": "배추김치",
    "묵은지": "배추김치",
}

MODIFIERS = ["다진", "송송 썬", "채 썬", "어슷 썬", "찌개용", "부침용", "볶음용", "삶은", "데친", "불린"]

def normalize_ingredient(raw_text: str) -> str:
    text = raw_text.strip()
    # 괄호 및 내부 설명 제거 예: "돼지고기(앞다리살)" -> "돼지고기"
    text = re.sub(r"\([^)]*\)", "", text)
    # 숫자 및 계량 단위 제거 예: "200g", "1/2대", "1.5큰술", "약간"
    text = re.sub(r"[\d./]+\s*(g|kg|ml|l|큰술|작은술|스푼|티스푼|컵|대|모|개|알|마리|포기|장|쪽|줌|꼬집)?", "", text, flags=re.IGNORECASE)
    text = re.sub(r"(약간|적당량|조금|소량)", "", text)
    # 조리 상태 수식어 제거
    for mod in MODIFIERS:
        text = text.replace(mod, "")
    text = re.sub(r"[^\w가-힣\s]", "", text).strip()
    # 동의어 사전 매핑
    return SYNONYM_MAP.get(text, text)

def parse_ingredients_list(parts_dtls: str) -> list:
    if not parts_dtls:
        return []
    # 줄바꿈, 쉼표, 콜론(:) 기준으로 1차 분리
    tokens = re.split(r"[\n,:·•]", parts_dtls)
    cleaned = []
    for tok in tokens:
        norm = normalize_ingredient(tok)
        # 너무 짧거나 제목성 텍스트("재료", "양념장" 등) 제외
        if 1 <= len(norm) <= 12 and norm not in ["재료", "주재료", "부재료", "양념", "양념장", "소스", "육수", "고명"]:
            if norm not in cleaned:
                cleaned.append(norm)
    return cleaned

# ==========================================
# 3. 식약처 Open API 데이터 수집 (Extract)
# ==========================================
def fetch_mfds_recipes():
    url = f"http://openapi.foodsafetykorea.go.kr/api/{API_KEY}/COOKRCP01/json/{START_IDX}/{END_IDX}"
    print(f"📡 식약처 레시피 API 요청 중... ({START_IDX}~{END_IDX}번)")
    res = requests.get(url, timeout=15)
    res.raise_for_status()
    data = res.json()

    if "COOKRCP01" not in data or "row" not in data["COOKRCP01"]:
        raise RuntimeError(f"API 응답 오류: {data}")

    rows = data["COOKRCP01"]["row"]
    print(f"✅ 총 {len(rows)}건의 실제 레시피 수신 완료!")
    return rows

# ==========================================
# 4. 전처리 및 PyTorch 학습 데이터셋 생성 (Transform & Load)
# ==========================================
def build_datasets(rows):
    os.makedirs("data", exist_ok=True)
    cleaned_records = []
    vocab_counter = {}

    for r in rows:
        name = r.get("RCP_NM", "").strip()
        way = r.get("RCP_WAY2", "").strip()
        parts = r.get("RCP_PARTS_DTLS", "")
        ing_list = parse_ingredients_list(parts)

        # 재료가 2개 미만인 데이터는 학습에서 제외
        if len(ing_list) < 2:
            continue

        # 조리 단계 수로 예상 조리시간 및 원팬 여부 추정
        manuals = [r.get(f"MANUAL{i:02d}", "").strip() for i in range(1, 21) if r.get(f"MANUAL{i:02d}", "").strip()]
        est_time = min(max(len(manuals) * 3, 10), 45)
        is_one_pan = 1 if way in ["볶기", "끓이기", "굽기"] and len(manuals) <= 5 else 0

        cleaned_records.append({
            "recipe_name": name,
            "cooking_way": way,
            "is_one_pan": is_one_pan,
            "estimated_time_min": est_time,
            "ingredients": "|".join(ing_list),
        })

        for ing in ing_list:
            vocab_counter[ing] = vocab_counter.get(ing, 0) + 1

    # 2번 이상 등장한 신뢰도 높은 식재료만으로 어휘 사전(Vocab) 구축
    valid_ings = sorted([k for k, v in vocab_counter.items() if v >= 2])
    vocab = {ing: idx for idx, ing in enumerate(valid_ings)}

    with open("data/ingredient_vocab.json", "w", encoding="utf-8") as f:
        json.dump(vocab, f, ensure_ascii=False, indent=2)

    df_clean = pd.DataFrame(cleaned_records)
    df_clean.to_csv("data/cleaned_recipes.csv", index=False, encoding="utf-8-sig")

    # 긍정(1) / 부정(0) 학습 샘플 생성 (1:1 비율 균형화로 클래스 불균형 해소)
    training_rows = []
    all_vocab_list = list(vocab.keys())
    random.seed(42)

    for rec in cleaned_records:
        pos_ings = [i for i in rec["ingredients"].split("|") if i in vocab]
        if len(pos_ings) < 2:
            continue

        # 1) 긍정 샘플 3건 생성 (전체 조합 1건 + 핵심 부분 조합 2건)
        training_rows.append({
            "ingredients": "|".join(sorted(pos_ings)),
            "is_one_pan": rec["is_one_pan"],
            "estimated_time_min": rec["estimated_time_min"],
            "label": 1.0,
        })
        for _ in range(2):
            sub_k = random.randint(2, max(2, len(pos_ings) - 1))
            sub_ings = sorted(random.sample(pos_ings, min(sub_k, len(pos_ings))))
            training_rows.append({
                "ingredients": "|".join(sub_ings),
                "is_one_pan": rec["is_one_pan"],
                "estimated_time_min": rec["estimated_time_min"],
                "label": 1.0,
            })

        # 2) 부정 샘플 3건 생성 (1:1 비율 유지)
        for _ in range(3):
            neg_ings = pos_ings.copy()
            replace_count = max(1, len(neg_ings) // 2)
            for idx in random.sample(range(len(neg_ings)), replace_count):
                neg_ings[idx] = random.choice(all_vocab_list)
            neg_unique = sorted(list(set(neg_ings)))
            if len(neg_unique) >= 2 and not set(neg_unique).issubset(set(pos_ings)):
                training_rows.append({
                    "ingredients": "|".join(neg_unique),
                    "is_one_pan": rec["is_one_pan"],
                    "estimated_time_min": rec["estimated_time_min"],
                    "label": 0.0,
                })

    df_train = pd.DataFrame(training_rows)
    df_train.to_csv("data/pytorch_training_dataset.csv", index=False, encoding="utf-8-sig")

    print(f"🧹 정제 완료 레시피: {len(df_clean)}건")
    print(f"📖 확장된 식재료 사전(Vocab) 크기: {len(vocab)}개")
    print(f"📊 생성된 PyTorch 학습 데이터셋: {len(df_train)}건 (기존 75건 → 대폭 확장!)")

if __name__ == "__main__":
    raw_rows = fetch_mfds_recipes()
    build_datasets(raw_rows)