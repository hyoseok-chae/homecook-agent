import torch
import torch.nn as nn

class IngredientCompatibilityNet(nn.Module):
    """
    「집밥 Agent」 식재료 궁합 및 레시피 적합도 예측 신경망 (Multi-Layer Perceptron)
    - 입력(Input): 표준 식재료 멀티-핫 벡터(vocab_size) + 메타 피처(is_one_pan, normalized_time)
    - 은닉층(Hidden): Linear -> BatchNorm1d -> ReLU -> Dropout 구조의 2단 심층 신경망
    - 출력(Output): 궁합 적합도 로짓(Logit) -> Sigmoid 통과 시 0~1 확률 반환
    """
    def __init__(self, vocab_size: int, meta_dim: int = 2, hidden_dim: int = 64, dropout_rate: float = 0.3):
        super().__init__()
        input_dim = vocab_size + meta_dim

        # 특징 추출 및 비선형 결합 블록 (Feature Extractor)
        self.network = nn.Sequential(
            # 1층: 입력 차원 -> 64차원 확장
            nn.Linear(input_dim, hidden_dim),
            nn.BatchNorm1d(hidden_dim),
            nn.ReLU(),
            nn.Dropout(dropout_rate),

            # 2층: 64차원 -> 32차원 압축 (핵심 패턴 추출)
            nn.Linear(hidden_dim, hidden_dim // 2),
            nn.BatchNorm1d(hidden_dim // 2),
            nn.ReLU(),
            nn.Dropout(dropout_rate / 2),

            # 출력층: 32차원 -> 1차원 스칼라 점수(Logit)
            nn.Linear(hidden_dim // 2, 1)
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.network(x).squeeze(-1)