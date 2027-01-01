---
tags:
  - receipt-ocr
---
# Dev Log: 日本語レシートの読み取り精度改善

## Related Notes

- プロジェクト: [[01 - Projects/Homiary/Project.md|Homiary]]
- [[01 - Projects/Homiary/dev-logs/202612261440-split-web-mobile-core.md|Web・Expo・共通コードのフォルダ整理]] — 共通レシート処理の配置を参照。

## Metadata

- Date: 2026-12-26
- Project: homiary
- Branch: work
- AI Agent: Codex
- Device: Codex Cloud
- Status: Completed
- Related Issue:
- Related PR:

## User Request

OCR の精度を上げたい。
リポジトリ内のレシートデータを使って追加学習する。

## AI Instruction

日本語レシートの実画像と注釈付きテキストで現行の読み取り結果を測り、再現できた誤りを修正する。

## Plan

住所や商品コードの混入、複数行に分かれた明細、合計欄の誤読を調べる。Web 側は追加パスの候補を実画像で比較する。

## Implementation Summary

日本語住所の判定と合計欄の表記補正を共通化した。アプリ側では住所を除外し、同一商品の品名と価格が別行になった場合に復元する。Web のローカル OCR は低信頼度で明示的な合計が得られない場合に文字が散在する画像向けの認識モードを試し、合計または支払金額を確認できる結果を候補にする。

株式会社イングクラウドの注釈付きレシート画像から日付・明細・合計などの文字領域を切り出し、日本語 Tesseract の LSTM を600反復で追加学習した。学習から評価用画像と同じ店舗や画像を除いた。成果物は非商用検証用として `data/ocr-training/jpn-receipts/` に保存した。

## Modified Files

- `core/receipts/address.ts`、`core/receipts/text.ts`
- `mobile/src/services/receiptExtractor.ts`、`mobile/scripts/run-cer-check.ts`
- `server/receiptParser.ts`、`server/localOcr.ts`、`server/imagePreprocess.ts`
- `ml/training/train_japanese_receipt_ocr.py`、`ml/training/README.md`

## Fix Log

アプリ側で OCR テキストから住所や商品コードを誤って抽出するケースを修正し、行をまたぐ商品名と金額をつなげた。Web 側で認識結果を選ぶとき、明示的な金額ラベルも考慮するようにした。

## Verification

- [x] lint
- [x] typecheck
- [x] build
- [x] test
- [x] manual check

注釈付き日本語レシート6件で、アプリ側の住所の誤抽出は3件から0件になった。別行に分かれた明細を1件復元し、6件の合計額はすべて一致した。

日本語レシート画像4件を現行サーバーのローカル OCR で処理した結果、合計額の一致は1件から3件に増えた。日付や明細の精度は、この合計額の集計に含まない。

追加学習には23枚から切り出した243行を入力した。学習に含めていない4枚・32行で CER は現行モデル54.9%、学習元モデル54.1%、追加学習後29.2%だった。完全一致は1行から9行に増えた。画像全体で追加学習モデルに置き換えた場合、合計一致は現行モデルの3件に対して1件だったため、Web では明示的な合計額が得られない場合にだけ、環境変数で研究用モデルの追加試行を選べるようにした。追加試行ありの構成でも、同じ4枚での合計一致は3件だった。

## Roadblocks

画像1件では引き続き合計額を誤認識した。アプリ側は注釈付きテキストからの抽出を評価した。端末上の ML Kit の文字誤り率は未計測。

## Final Notes

今回の変更は日本語レシートを対象とする。
