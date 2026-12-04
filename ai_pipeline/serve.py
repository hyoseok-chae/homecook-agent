import json
import numpy as np
import torch
from fastapi import FastAPI
from pydantic import BaseModel
from typing import List

from model import IngredientCompatibilityNet
from preprocess_recipes import normalize_ingredient

app = FastAPI(title="집밥 Agent - PyTorch 식재료 궁합 추론 API")

# 1. 서버 시작 시 어휘 사전(Vocab) 및 학습된 PyTorch 모델 가중치 로드
with open("data/ingredient_vocab.json", "r", encoding="utf-8") as f:
    VOCAB = json.load(f)

MODEL = IngredientCompatibilityNet(vocab_size=len(VOCAB), meta_dim=2, hidden_dim=64)
MODEL.load_state_dict(torch.load("artifacts/best_model.pt", map_location="cpu"))
MODEL.eval()  # 추론(평가) 모드 고정

# 요청 데이터 형식 정의 (Pydantic 스키마 검증)
class RecipeScoreRequest(BaseModel):
    ingredients: List[str]
    is_one_pan: bool = True
    estimated_time_min: int = 15

@app.get("/health")
def health_check():
    return {"status": "ok", "vocab_size": len(VOCAB)}

@app.post("/predict/compatibility")
def predict_compatibility(req: RecipeScoreRequest):
    # 1) 입력된 식재료명들을 정규화 전처리 후 멀티-핫 벡터로 변환
    ing_vec = np.zeros(len(VOCAB), dtype=np.float32)
    matched_ingredients = []

    for raw_ing in req.ingredients:
        norm_ing = normalize_ingredient(raw_ing)
        if norm_ing in VOCAB:
            ing_vec[VOCAB[norm_ing]] = 1.0
            matched_ingredients.append(norm_ing)

    # 2) 메타 피처(원팬 여부, 정규화된 조리시간) 결합
    one_pan_val = 1.0 if req.is_one_pan else 0.0
    norm_time = min(float(req.estimated_time_min) / 45.0, 1.0)
    meta_vec = np.array([one_pan_val, norm_time], dtype=np.float32)

    x_tensor = torch.tensor(np.concatenate([ing_vec, meta_vec]), dtype=torch.float32).unsqueeze(0)

    # 3) PyTorch 신경망 추론 수행
    with torch.no_grad():
        logit = MODEL(x_tensor)
        prob = torch.sigmoid(logit).item()

    return {
        "compatibility_score": round(prob * 100, 1),  # 0 ~ 100% 점수
        "matched_vocab": matched_ingredients,
    }