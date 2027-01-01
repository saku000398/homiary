# `ml/training` — Multilingual Receipt OCR Training & Preprocessing Setup

アプリ内のローカルOCR（Tesseract.js + 学習済み統計パーサー）の精度を高めるための、**隔離された学習・前処理・評価ディレクトリ**です。  
本番のフロントエンドバンドル (`dist/`) には生データセット画像や CC BY-NC 4.0 データは一切含めず、学習スクリプトで一般化したトークン重み・多言語キーワード辞書のみを `/core/receipts/learned_receipt_model.json` へ書き出します。

## 日本語の文字認識モデルを追加学習する

`train_japanese_receipt_ocr.py` は、株式会社イングクラウドの [Japanese Receipt Image Dataset (Detailed Annotations)](https://huggingface.co/datasets/IngCrowd/japanese-receipts-detailed) の画像と文字転記を使い、Tesseract の日本語 LSTM 自体を追加学習します。データセットは [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) です。生成したモデルと切り出し画像は非商用のローカル検証用として、Git 管理外の `data/` に保存します。

Python の Pillow と、Tesseract 5 の `tesseract`、`combine_tessdata`、`lstmtraining` が必要です。リポジトリルートで実行します。

```bash
mkdir -p data/ocr-training/base
curl -fsSL https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/jpn.traineddata \
  -o data/ocr-training/base/jpn.traineddata
python3 ml/training/train_japanese_receipt_ocr.py \
  --base-model data/ocr-training/base/jpn.traineddata \
  --baseline-dir data/tessdata \
  --output data/ocr-training/jpn-receipts
```

`--baseline-dir` には現行 Web OCR の `jpn.traineddata` が必要です。既定のサーバーで日本語画像を一度読み取ると `data/tessdata/` にキャッシュされます。再学習する場合は、新しい `--output` を指定します。

合計、日付、税、品目などの注釈領域を切り出し、既存の `val.jsonl` を評価用に確保します。学習側からは評価側と同じレシートや店舗を除きます。`report.json` に文字誤り率（CER）と完全一致行数を出力します。比較では NFKC を適用し、円記号とバックスラッシュを同一視して、空白を除きます。評価対象は注釈付きの行画像です。

Web で試すには、英語モデルのキャッシュを同じディレクトリにコピーし、研究用モデルを指定して起動します。レシート取り込みで「日本語」と「ローカル」を選び、現行モデルが明示的な合計額を確認できない場合に、研究用モデルで再認識します。

```bash
cp data/tessdata/eng.traineddata data/ocr-training/jpn-receipts/
RECEIPT_OCR_RESEARCH_DIR=data/ocr-training/jpn-receipts npm run dev
```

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

# 3. 統計パーサー重みと多言語辞書の学習（core/receipts/learned_receipt_model.json 更新）
python3 ml/training/train_receipt_parser.py

# 4. 多言語ベンチマーク評価
python3 ml/training/evaluate_receipt_ocr.py
```
