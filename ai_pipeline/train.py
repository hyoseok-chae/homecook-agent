import json
import os
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score

from model import IngredientCompatibilityNet

# 재현성(Reproducibility)을 위한 랜덤 시드 고정
def set_seed(seed=42):
    np.random.seed(seed)
    torch.manual_seed(seed)

# ==========================================
# 1. PyTorch 커스텀 데이터셋(Dataset) 클래스
# ==========================================
class RecipeCompatibilityDataset(Dataset):
    """
    CSV의 문자열 재료 조합('계란|대파')을 신경망 입력용 숫자 텐서(Tensor)로 변환합니다.
    - 식재료 벡터: 어휘 사전 크기만큼의 Multi-Hot 벡터 (포함=1.0, 미포함=0.0)
    - 메타 피처: [is_one_pan (0 또는 1), estimated_time_min / 45.0 (0~1 스케일링)]
    """
    def __init__(self, df: pd.DataFrame, vocab: dict):
        self.vocab = vocab
        self.vocab_size = len(vocab)
        self.features = []
        self.labels = []

        for _, row in df.iterrows():
            # 1) 식재료 멀티-핫 인코딩 (Multi-Hot Encoding)
            ing_vec = np.zeros(self.vocab_size, dtype=np.float32)
            for ing in str(row["ingredients"]).split("|"):
                if ing in self.vocab:
                    ing_vec[self.vocab[ing]] = 1.0

            # 2) 메타 피처 정규화 (Min-Max Scaling: 조리시간을 최대 45분 기준으로 0~1 변환)
            is_one_pan = float(row["is_one_pan"])
            norm_time = min(float(row["estimated_time_min"]) / 45.0, 1.0)
            meta_vec = np.array([is_one_pan, norm_time], dtype=np.float32)

            # 식재료 벡터(14차원) + 메타 벡터(2차원) 결합 -> 16차원 입력 벡터
            combined = np.concatenate([ing_vec, meta_vec])
            self.features.append(combined)
            self.labels.append(float(row["label"]))

        self.features = torch.tensor(np.array(self.features), dtype=torch.float32)
        self.labels = torch.tensor(np.array(self.labels), dtype=torch.float32)

    def __len__(self):
        return len(self.labels)

    def __getitem__(self, idx):
        return self.features[idx], self.labels[idx]

# ==========================================
# 2. 평가 함수 (Loss, Accuracy, F1, ROC-AUC 계산)
# ==========================================
def evaluate(model, dataloader, criterion):
    model.eval()  # 평가 모드 전환 (Dropout 비활성화)
    total_loss = 0.0
    all_probs = []
    all_labels = []

    with torch.no_grad():  # 평가 시에는 기울기(Gradient) 계산 생략하여 속도 향상
        for x_batch, y_batch in dataloader:
            logits = model(x_batch)
            loss = criterion(logits, y_batch)
            total_loss += loss.item() * len(y_batch)

            probs = torch.sigmoid(logits).numpy()
            all_probs.extend(probs)
            all_labels.extend(y_batch.numpy())

    avg_loss = total_loss / len(all_labels)
    preds = [1 if p >= 0.5 else 0 for p in all_probs]

    acc = accuracy_score(all_labels, preds)
    f1 = f1_score(all_labels, preds, zero_division=0)
    try:
        auc = roc_auc_score(all_labels, all_probs)
    except ValueError:
        auc = 0.5

    return avg_loss, acc, f1, auc

# ==========================================
# 3. 전체 학습 및 검증 파이프라인 실행
# ==========================================
def train_pipeline():
    set_seed(42)

    # 전처리된 어휘 사전 및 학습 데이터 로드
    with open("data/ingredient_vocab.json", "r", encoding="utf-8") as f:
        vocab = json.load(f)

    df = pd.read_csv("data/pytorch_training_dataset.csv")
    print(f"📂 데이터 로드 완료: 총 {len(df)}건 | 표준 식재료 수: {len(vocab)}개")

    # 데이터 누수(Data Leakage) 방지를 위한 계층적 분할 (Train 70% / Val 15% / Test 15%)
    train_df, temp_df = train_test_split(df, test_size=0.30, random_state=42, stratify=df["label"])
    val_df, test_df = train_test_split(temp_df, test_size=0.50, random_state=42, stratify=temp_df["label"])

    print(f"📊 데이터 분할: Train {len(train_df)}건 / Val {len(val_df)}건 / Test {len(test_df)}건")

    train_loader = DataLoader(RecipeCompatibilityDataset(train_df, vocab), batch_size=16, shuffle=True)
    val_loader = DataLoader(RecipeCompatibilityDataset(val_df, vocab), batch_size=16, shuffle=False)
    test_loader = DataLoader(RecipeCompatibilityDataset(test_df, vocab), batch_size=16, shuffle=False)

    # 모델, 손실함수(BCEWithLogitsLoss), 옵티마이저(Adam) 초기화
    model = IngredientCompatibilityNet(vocab_size=len(vocab), meta_dim=2, hidden_dim=64, dropout_rate=0.3)
    criterion = nn.BCEWithLogitsLoss()
    optimizer = torch.optim.Adam(model.parameters(), lr=0.005, weight_decay=1e-4)

    os.makedirs("artifacts", exist_ok=True)
    best_val_loss = float("inf")
    epochs = 80

    print("\n🚀 PyTorch 신경망 학습 시작 (80 Epochs)...")
    for epoch in range(1, epochs + 1):
        model.train()  # 학습 모드 전환
        train_loss = 0.0

        for x_batch, y_batch in train_loader:
            optimizer.zero_grad()          # 이전 배치의 기울기 초기화
            logits = model(x_batch)        # 1. 순전파(Forward)
            loss = criterion(logits, y_batch)  # 2. 오차(Loss) 계산
            loss.backward()                # 3. 역전파(Backward)
            optimizer.step()               # 4. 가중치 업데이트
            train_loss += loss.item() * len(y_batch)

        train_loss /= len(train_df)
        val_loss, val_acc, val_f1, val_auc = evaluate(model, val_loader, criterion)

        # 검증 오차(Val Loss)가 가장 낮을 때마다 최고 성능 모델 가중치 저장 (Checkpointing)
        if val_loss < best_val_loss:
            best_val_loss = val_loss
            torch.save(model.state_dict(), "artifacts/best_model.pt")

        if epoch % 10 == 0 or epoch == 1:
            print(
                f"Epoch [{epoch:02d}/{epochs}] | "
                f"Train Loss: {train_loss:.4f} | "
                f"Val Loss: {val_loss:.4f} | "
                f"Val Acc: {val_acc*100:.1f}% | Val AUC: {val_auc:.3f}"
            )

    # 최종 Test 세트 성능 평가 (학습 중 한 번도 보지 않은 데이터)
    model.load_state_dict(torch.load("artifacts/best_model.pt"))
    test_loss, test_acc, test_f1, test_auc = evaluate(model, test_loader, criterion)

    print("\n" + "=" * 55)
    print("🏆 [최종 Test 세트 모델 성능 평가 결과]")
    print(f"   - Test Loss     : {test_loss:.4f}")
    print(f"   - Test Accuracy : {test_acc * 100:.2f}%")
    print(f"   - Test F1-Score : {test_f1:.4f}")
    print(f"   - Test ROC-AUC  : {test_auc:.4f}")
    print("=" * 55)
    print("💾 최고 성능 모델 가중치 저장 완료: ai_pipeline/artifacts/best_model.pt")

    # 직관적인 추론 시연 (실제 요리 궁합 vs 엉뚱한 조합 비교)
    print("\n🔍 [학습된 신경망 실제 추론 테스트]")
    test_cases = [
        ("검증된 궁합 (계란 + 대파 + 진간장, 원팬 10분)", ["계란", "대파", "진간장"], 1, 10),
        ("검증된 궁합 (배추김치 + 돼지고기 앞다리살 + 두부, 15분)", ["배추김치", "돼지고기 앞다리살", "두부"], 1, 15),
        ("부자연스러운 조합 (배추김치 + 설탕 + 청양고추 + 식용유, 35분)", ["배추김치", "설탕", "청양고추", "식용유"], 0, 35),
    ]

    model.eval()
    with torch.no_grad():
        for desc, ings, one_pan, time_min in test_cases:
            vec = np.zeros(len(vocab), dtype=np.float32)
            for ing in ings:
                if ing in vocab:
                    vec[vocab[ing]] = 1.0
            meta = np.array([float(one_pan), min(time_min / 45.0, 1.0)], dtype=np.float32)
            x_tensor = torch.tensor(np.concatenate([vec, meta]), dtype=torch.float32).unsqueeze(0)
            prob = torch.sigmoid(model(x_tensor)).item()
            print(f"   • {desc}\n     → AI 예측 궁합 적합도 점수: {prob * 100:.1f}%")

if __name__ == "__main__":
    train_pipeline()