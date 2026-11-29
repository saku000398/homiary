# Receipt OCR Training Datasets (`ml/`)

このディレクトリは **レシートOCR・項目抽出モデルの学習・検証用データセットおよび前処理パイプライン** を管理するための専用領域です。
**Webアプリ（`src/`・`server.ts`・`dist/`）のビルドやランタイムには一切含まれません。**

## 収録データセット

| データセット | ソース | 国・言語 | 内容・ライセンス |
| :--- | :--- | :--- | :--- |
| **SROIE Dataset v2** | Kaggle: `urbikn/sroie-datasetv2` | マレーシア (英語) | レシート画像 + OCRテキスト座標 (`box/*.txt`) + 構造化ラベル (`entities/*.txt`: company, date, address, total) |
| **Japanese Receipts (Basic)** | Hugging Face: `IngCrowd/japanese-receipts-basic` | 日本 (日本語) | 1,010枚の日本語レシートメタデータ (`receipt_dataset_metadata.csv`) + 7業種サンプル画像 (**CC BY-NC 4.0**) |
| **Japanese Receipts (Detailed)** | Hugging Face: `IngCrowd/japanese-receipts-detailed` | 日本 (日本語) | 100枚のBBox・テキスト転記アノテーション (`annotations.json`: `store_name`, `item_line`, `total` 等 2,005領域) + サンプル画像 (**CC BY-NC 4.0**) |

> **ライセンス注意**: `IngCrowd/japanese-receipts-basic` および `IngCrowd/japanese-receipts-detailed` は **CC BY-NC 4.0（非商用研究・教育・実験用途）** です。商用アプリ本体への組み込みや再配布を行わない設計としています。

## ディレクトリ構成

```text
ml/
├── README.md
├── requirements.txt
├── datasets/
│   ├── sroie-datasetv2/              # マレーシア SROIE v2 (画像・box・entities)
│   ├── japanese-receipts-basic/      # 日本語レシート基本版 (全メタデータCSV + サンプル画像)
│   └── japanese-receipts-detailed/   # 日本語レシート詳細版 (全アノテーションJSON + サンプル画像)
├── prepared/
│   ├── train.jsonl                   # 学習用統合JSONL (ローカル画像あり, 85%)
│   ├── val.jsonl                     # 検証用統合JSONL (ローカル画像あり, 15%)
│   ├── all_annotations.jsonl         # 全アノテーション・メタデータ統合JSONL
│   └── dataset_stats.json            # データ件数サマリー
└── scripts/
    ├── download_datasets.py          # 3データセット取得スクリプト (sample / full切替対応)
    ├── prepare_training_dataset.py   # 統一フォーマット JSONL 生成スクリプト
    └── kagglehub_loader_example.py   # kagglehub / datasets ライブラリ利用例
```

## 使い方

### 1. リポジトリ内の初期データ（サンプル＋全アノテーション）を利用する
すでに `ml/datasets/` には学習テスト用のサンプル画像および全件のアノテーション／メタデータが保存され、`ml/prepared/` に統合済み JSONL が出力されています。

### 2. 全画像データセット（約2.5GB）を一括ダウンロードして再構築する
フル学習を行う場合は、以下を実行して全画像を取得・前処理できます。

```bash
# 全3データセットの全画像を取得
python3 ml/scripts/download_datasets.py --mode full

# 統一フォーマットの train.jsonl / val.jsonl を再生成
python3 ml/scripts/prepare_training_dataset.py
```

### 3. `kagglehub` / `datasets` 経由で直接読み込む場合

```bash
pip install -r ml/requirements.txt
python3 ml/scripts/kagglehub_loader_example.py
```
