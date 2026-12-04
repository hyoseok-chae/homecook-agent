import os
import re
import json
import random
import pandas as pd
import numpy as np

# ==========================================
# 1. 식재료 동의어 사전 & 수식어 정의 (Node.js와 100% 동일 기준 유지)
# ==========================================
SYNONYM_MAP = {
    "달걀": "계란", "계란노른자": "계란", "달걀노른자": "계란", "유정란": "계란", "특란": "계란",
    "간장": "진간장", "양조간장": "진간장", "국간장": "진간장", "맛간장": "진간장",
    "쪽파": "대파", "실파": "대파", "파": "대파",
    "적양파": "양파", "자색양파": "양파",
    "마늘": "다진마늘", "통마늘": "다진마늘", "간마늘": "다진마늘",
    "홍고추": "청양고추", "풋고추": "청양고추", "청고추": "청양고추",
    "돼지고기": "돼지고기 앞다리살", "앞다리살": "돼지고기 앞다리살", "삼겹살": "돼지고기 앞다리살",
    "목살": "돼지고기 앞다리살", "다짐육": "돼지고기 앞다리살",
    "순두부": "두부", "연두부": "두부", "부침두부": "두부", "찌개두부": "두부",
    "김치": "배추김치", "신김치": "배추김치", "묵은지": "배추김치",
    "카놀라유": "식용유", "포도씨유": "식용유", "올리브유": "식용유",
    "고운고춧가루": "고춧가루", "굵은고춧가루": "고춧가루",
}

MODIFIERS = [
    "송송 썬", "어슷 썬", "채 썬", "잘게 썬", "큼직하게 썬", "깍둑 썬",
    "다진", "채썬", "썬", "으깬", "데친", "삶은", "볶은", "구운",
    "찌개용", "부침용", "볶음용", "국거리용", "생", "신선한", "소분", "손질"
]

# ==========================================
# 2. 비정형 식재료 문자열 정제 및 파싱 함수
# ==========================================
def normalize_ingredient(raw_text: str) -> str:
    if not isinstance(raw_text, str) or not raw_text.strip():
        return ""
    
    cleaned = raw_text.strip()
    # (1) 괄호 기호 제거 후 내부 텍스트 보존: "돼지고기(앞다리살)" -> "돼지고기 앞다리살"
    cleaned = re.sub(r"\(([^)]+)\)", r" \1 ", cleaned)
    # (2) 숫자 + 계량 단위 제거 (예: 200g, 1.5큰술, 1/4포기, 2알)
    cleaned = re.sub(
        r"[\d./]+\s*(g|kg|ml|l|cc|큰술|작은술|스푼|티스푼|컵|종이컵|개|알|대|모|포기|장|쪽|봉|팩|마리|줌|꼬집|방울)?",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"(약간|적당량|조금|소량|듬뿍)", "", cleaned)
    
    # (3) 조리 상태 수식어 제거
    for mod in MODIFIERS:
        cleaned = re.sub(rf"(^|\s){re.escape(mod)}(\s|$)", " ", cleaned)
        
    # (4) 특수문자 및 다중 공백 정리
    cleaned = re.sub(r"[^\w가-힣\s]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    
    # (5) 동의어 사전 매핑
    no_space = cleaned.replace(" ", "")
    if cleaned in SYNONYM_MAP:
        return SYNONYM_MAP[cleaned]
    if no_space in SYNONYM_MAP:
        return SYNONYM_MAP[no_space]
    
    return cleaned

def parse_parts_details(parts_str: str) -> list:
    """식약처 원시 재료 문자열(쉼표/줄바꿈 구분)을 표준 식재료 리스트로 변환"""
    tokens = re.split(r"[,\n·•]", parts_str)
    result = []
    for tok in tokens:
        # 콜론(:) 앞의 섹션 제목 제거 (예: "주재료 : 돼지고기 200g" -> "돼지고기 200g")
        if ":" in tok:
            tok = tok.split(":", 1)[1]
        norm = normalize_ingredient(tok)
        if norm and len(norm) >= 1 and norm not in result:
            result.append(norm)
    return result

# ==========================================
# 3. 피처 엔지니어링 (조리시간, 난이도, 원팬 여부 추출)
# ==========================================
def extract_recipe_features(row: pd.Series) -> pd.Series:
    manuals = [str(row[col]) for col in row.index if col.startswith("MANUAL") and pd.notna(row[col]) and str(row[col]).strip()]
    full_manual_text = " ".join(manuals)
    
    step_count = len(manuals)
    text_length = len(full_manual_text)
    
    # 조리 단계 수와 텍스트 길이 기반 예상 조리시간(분) 추정 휴리스틱
    estimated_time = max(5, min(45, step_count * 3 + int(text_length / 80)))
    
    # 난이도 자동 분류
    if step_count <= 3 and estimated_time <= 12:
        difficulty = "초급"
    elif step_count <= 5 and estimated_time <= 20:
        difficulty = "중급"
    else:
        difficulty = "고급"
        
    # 원팬 요리 여부 판별 (오븐/찜기 없이 프라이팬 또는 냄비 단일 조리)
    has_complex_tool = any(k in full_manual_text for k in ["오븐", "찜기", "튀김기", "믹서기"])
    is_one_pan = 1 if (not has_complex_tool and step_count <= 5) else 0
    
    return pd.Series({
        "step_count": step_count,
        "estimated_time_min": estimated_time,
        "difficulty": difficulty,
        "is_one_pan": is_one_pan,
        "full_manual_text": full_manual_text
    })

# ==========================================
# 4. 원시 데이터 샘플 (식약처 조리식품 레시피 DB 포맷)
# ==========================================
RAW_MFDS_DATA = [
    {
        "RCP_SEQ": "1001", "RCP_NM": "초간단 대파 계란 덮밥", "RCP_PAT2": "밥",
        "RCP_PARTS_DTLS": "주재료 : 달걀 2알, 송송 썬 대파 1/2대, 양조간장 1.5큰술, 카놀라유 1큰술, 밥 1공기",
        "MANUAL01": "1. 프라이팬에 카놀라유를 두르고 송송 썬 대파를 약불에서 볶아 파기름을 낸다.",
        "MANUAL02": "2. 달걀 2알을 풀어 팬에 붓고 몽글몽글하게 스크램블한다.",
        "MANUAL03": "3. 팬 가장자리에 양조간장을 둘러 불향을 입힌 뒤 따뜻한 밥 위에 올려 완성한다."
    },
    {
        "RCP_SEQ": "1002", "RCP_NM": "얼큰 두부 돼지고기 김치찌개", "RCP_PAT2": "국&찌개",
        "RCP_PARTS_DTLS": "주재료 : 배추김치 1/4포기(150g), 돼지고기(앞다리살) 150g, 찌개용 두부 1/2모, 어슷 썬 대파 1/2대, 다진 마늘 1큰술, 고운고춧가루 1큰술",
        "MANUAL01": "1. 냄비에 돼지고기 앞다리살과 신김치를 넣고 중불에서 달달 볶는다.",
        "MANUAL02": "2. 물 300ml와 다진마늘, 고춧가루를 넣고 8분간 팔팔 끓인다.",
        "MANUAL03": "3. 깍둑 썬 두부와 대파를 넣고 2분 더 끓여 마무리한다."
    },
    {
        "RCP_SEQ": "1003", "RCP_NM": "매콤 원팬 제육볶음", "RCP_PAT2": "반찬",
        "RCP_PARTS_DTLS": "주재료 : 삼겹살 200g, 채 썬 양파 1/2개, 대파 1/2대, 청양고추 1개, 고추장 1.5큰술, 진간장 1큰술, 통마늘 3쪽, 설탕 1작은술",
        "MANUAL01": "1. 프라이팬에 삼겹살을 먼저 볶아 기름을 낸다.",
        "MANUAL02": "2. 양파, 대파, 청양고추와 양념장(고추장, 진간장, 다진마늘, 설탕)을 넣고 센불에 빠르게 볶는다."
    },
    {
        "RCP_SEQ": "1004", "RCP_NM": "간장 계란 두부조림", "RCP_PAT2": "반찬",
        "RCP_PARTS_DTLS": "주재료 : 부침두부 1모(300g), 쪽파 2대, 홍고추 1개, 진간장 2큰술, 고춧가루 0.5큰술, 간마늘 0.5큰술, 식용유 1큰술",
        "MANUAL01": "1. 프라이팬에 식용유를 두르고 두부를 앞뒤로 노릇하게 굽는다.",
        "MANUAL02": "2. 진간장, 고춧가루, 다진마늘, 물 약간을 섞은 양념장을 붓고 자작하게 조린다.",
        "MANUAL03": "3. 송송 썬 파와 고추를 올려 1분간 더 졸인다."
    },
    {
        "RCP_SEQ": "1005", "RCP_NM": "몽글몽글 양파 계란탕", "RCP_PAT2": "국&찌개",
        "RCP_PARTS_DTLS": "주재료 : 특란 2알, 적양파 1/4개, 실파 1대, 국간장 1큰술, 다진마늘 0.5작은술",
        "MANUAL01": "1. 냄비에 물 400ml와 채 썬 양파, 다진마늘을 넣고 끓인다.",
        "MANUAL02": "2. 국간장으로 간을 맞춘 뒤 풀어둔 달걀을 빙 둘러 붓는다.",
        "MANUAL03": "3. 계란이 몽글하게 떠오르면 파를 넣고 불을 끈다."
    },
    {
        "RCP_SEQ": "1006", "RCP_NM": "김치 두부 원팬 볶음밥", "RCP_PAT2": "밥",
        "RCP_PARTS_DTLS": "주재료 : 신김치 100g, 순두부 1/2팩, 대파 1/2대, 달걀 1알, 포도씨유 1큰술, 진간장 0.5큰술, 밥 1공기",
        "MANUAL01": "1. 프라이팬에 포도씨유와 대파를 볶아 향을 낸다.",
        "MANUAL02": "2. 잘게 썬 김치와 수분을 뺀 두부를 으깨 넣으며 볶는다.",
        "MANUAL03": "3. 밥과 진간장을 넣고 볶은 뒤 계란 프라이를 얹는다."
    },
    {
        "RCP_SEQ": "1007", "RCP_NM": "얼큰 순두부 돼지고기 찌개", "RCP_PAT2": "국&찌개",
        "RCP_PARTS_DTLS": "주재료 : 연두부 1팩, 다짐육 100g, 유정란 1알, 대파 1/2대, 청고추 1개, 굵은고춧가루 1.5큰술, 맛간장 1큰술, 마늘 1큰술",
        "MANUAL01": "1. 냄비에 식용유와 고춧가루, 다짐육, 다진마늘을 약불에 볶아 고추기름을 낸다.",
        "MANUAL02": "2. 물 250ml와 맛간장을 넣고 끓이다가 순두부를 큼직하게 떠 넣는다.",
        "MANUAL03": "3. 대파, 고추와 계란 1알을 깨뜨려 넣고 2분간 끓인다."
    },
    {
        "RCP_SEQ": "1008", "RCP_NM": "초스피드 양파 계란 덮밥", "RCP_PAT2": "밥",
        "RCP_PARTS_DTLS": "주재료 : 양파 1/2개, 달걀 2알, 대파 약간, 진간장 1.5큰술, 설탕 1작은술, 밥 1공기",
        "MANUAL01": "1. 프라이팬에 물 50ml, 진간장, 설탕을 넣고 채 썬 양파를 투명해질 때까지 끓인다.",
        "MANUAL02": "2. 풀어놓은 달걀을 부어 반숙 상태로 익힌 뒤 밥 위에 얹는다."
    },
    {
        "RCP_SEQ": "1009", "RCP_NM": "고소한 대파 두부 계란볶음", "RCP_PAT2": "반찬",
        "RCP_PARTS_DTLS": "주재료 : 두부 1/2모, 계란 2알, 대파 1대, 진간장 1큰술, 식용유 1큰술",
        "MANUAL01": "1. 프라이팬에 으깬 두부와 대파를 볶아 수분을 날린다.",
        "MANUAL02": "2. 계란과 진간장을 넣고 고슬고슬하게 볶아낸다."
    },
    {
        "RCP_SEQ": "1010", "RCP_NM": "매콤 청양고추 돼지고기 덮밥", "RCP_PAT2": "밥",
        "RCP_PARTS_DTLS": "주재료 : 목살 180g, 청양고추 2개, 양파 1/2개, 대파 1/2대, 진간장 1.5큰술, 다진마늘 1큰술, 설탕 0.5큰술, 밥 1공기",
        "MANUAL01": "1. 프라이팬에 목살과 다진마늘을 볶는다.",
        "MANUAL02": "2. 양파, 청양고추, 대파와 간장·설탕 양념을 넣고 졸이듯 볶아 밥 위에 올린다."
    }
]

# ==========================================
# 5. 전체 ETL 및 PyTorch 데이터셋 생성 실행
# ==========================================
def run_etl_pipeline():
    print("🚀 [1단계] 식약처 원시 레시피 데이터 로드 중...")
    df_raw = pd.DataFrame(RAW_MFDS_DATA)
    print(f"   - 원본 레시피 건수: {len(df_raw)}건")

    print("\n🧹 [2단계] 비정형 재료 파싱 및 표준화 정규화 수행 중...")
    df_raw["cleaned_ingredients"] = df_raw["RCP_PARTS_DTLS"].apply(parse_parts_details)
    df_raw["ingredient_count"] = df_raw["cleaned_ingredients"].apply(len)

    print("⚙️ [3단계] 피처 엔지니어링 (조리시간, 난이도, 원팬 여부 추출) 수행 중...")
    features_df = df_raw.apply(extract_recipe_features, axis=1)
    df_clean = pd.concat([df_raw[["RCP_SEQ", "RCP_NM", "RCP_PAT2", "cleaned_ingredients", "ingredient_count"]], features_df], axis=1)

    # 출력 폴더 생성
    os.makedirs("data", exist_ok=True)

    # 정제된 레시피 메타데이터 저장
    df_export = df_clean.copy()
    df_export["ingredients_str"] = df_export["cleaned_ingredients"].apply(lambda x: ", ".join(x))
    df_export.drop(columns=["cleaned_ingredients"]).to_csv("data/cleaned_recipes.csv", index=False, encoding="utf-8-sig")
    print("   ✅ 저장 완료: ai_pipeline/data/cleaned_recipes.csv")

    print("\n🔢 [4단계] PyTorch 신경망 학습용 식재료 단어 사전(Vocab) 및 학습 데이터셋 생성 중...")
    # 전체 등장 식재료 어휘 사전 구축
    all_ingredients = sorted({ing for ing_list in df_clean["cleaned_ingredients"] for ing in ing_list})
    vocab = {ing: idx for idx, ing in enumerate(all_ingredients)}

    with open("data/ingredient_vocab.json", "w", encoding="utf-8") as f:
        json.dump(vocab, f, ensure_ascii=False, indent=2)
    print(f"   ✅ 식재료 어휘 사전(Vocab) 구축 완료: 총 {len(vocab)}개 표준 식재료")

    # 긍정 샘플(Positive: 실제 레시피의 재료 조합 -> label=1) & 부정 샘플(Negative: 엉뚱한 조합 -> label=0) 생성
    random.seed(42)
    training_rows = []

    for _, row in df_clean.iterrows():
        ings = row["cleaned_ingredients"]
        if len(ings) < 2:
            continue

        # 실제 레시피에서 2개 이상의 재료 조합을 긍정 샘플(궁합 좋음 = 1)로 추출
        for _ in range(4):
            sample_k = random.randint(2, min(4, len(ings)))
            pos_combo = sorted(random.sample(ings, sample_k))
            training_rows.append({
                "ingredients": "|".join(pos_combo),
                "num_ingredients": len(pos_combo),
                "is_one_pan": row["is_one_pan"],
                "estimated_time_min": row["estimated_time_min"],
                "label": 1  # 실제 존재하는 검증된 궁합
            })

            # 같은 개수의 무작위 식재료 조합 중 실제 레시피에 없는 조합을 부정 샘플(궁합 낮음 = 0)로 생성
            neg_combo = sorted(random.sample(all_ingredients, sample_k))
            if not set(neg_combo).issubset(set(ings)):
                training_rows.append({
                    "ingredients": "|".join(neg_combo),
                    "num_ingredients": len(neg_combo),
                    "is_one_pan": random.choice([0, 1]),
                    "estimated_time_min": random.randint(5, 35),
                    "label": 0  # 실제 레시피에 없는 부자연스러운 조합
                })

    df_train = pd.DataFrame(training_rows).drop_duplicates(subset=["ingredients", "label"])
    df_train.to_csv("data/pytorch_training_dataset.csv", index=False, encoding="utf-8-sig")
    print(f"   ✅ PyTorch 학습용 데이터셋 생성 완료: 총 {len(df_train)}건 (긍정 {sum(df_train['label']==1)}건 / 부정 {sum(df_train['label']==0)}건)")
    print("\n🎉 모든 Python 데이터 전처리 파이프라인이 성공적으로 완료되었습니다!")

if __name__ == "__main__":
    run_etl_pipeline()