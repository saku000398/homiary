# `ml/training` — Multilingual Receipt OCR Training & Preprocessing Setup

アプリ内のローカルOCR（Tesseract.js + 学習済み統計パーサー）の精度を高めるための、**隔離された学習・前処理・評価ディレクトリ**です。  
本番のフロントエンドバンドル (`dist/`) には生データセット画像や CC BY-NC 4.0 データは一切含めず、学習スクリプトで一般化したトークン重み・多言語キーワード辞書のみを `/server/learned_receipt_model.json` へ書き出します。

## 収録データセット

1. **日本レシート (詳細版)**: `IngCrowd/japanese-receipts-detailed` (100件の領域アノテーション付き)
2. **日本レシート (基本版)**: `IngCrowd/japanese-receipts-basic` (1,010件のカテゴリ・撮影条件メタデータ)
3. **マレーシアレシート (SROIE)**: `urbikn/sroie-datasetv2` + `darentang/sroie` (973件のOCR文字・NERタグ)
4. **飲食店・小売レシート (CORD-v2)**: `naver-clova-ix/cord-v2` (200件の品目・小計・税・サービス料・合計)
5. **英語/USD領収書・請求書**: `mychen76/invoices-and-receipts_ocr_v1` (125件の英語/USD構造化データ)
6. **韓国語レシートサンプル**: `HumynLabs/Korean_Receipts_Dataset` (ハングルOCR検証用サンプル画像)

## 実行手順

```bash
# 1. データセットのダウンロード（sampleモード: 代表画像 + 全アノテーション）
python3 ml/training/download_datasets.py --mode sample

# 2. 前処理（統一JSONL・train/val分割・行分類データ生成）
python3 ml/training/preprocess_datasets.py

# 3. 統計パーサー重みと多言語辞書の学習（server/learned_receipt_model.json 更新）
python3 ml/training/train_receipt_parser.py

# 4. 多言語ベンチマーク評価
python3 ml/training/evaluate_receipt_ocr.py
```
