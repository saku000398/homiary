# Kurashiko Mobile OCR (Expo Development Build + Google ML Kit)

端末上で完結する（外部AI / LLM / クラウドOCR不使用）レシート・請求書OCRモバイル構成です。

## なぜ Expo Go では動かないか
- `@react-native-ml-kit/text-recognition`（Google ML Kit Text Recognition v2）および `@dariyd/react-native-pdf-page-image`（PDFページ高解像度展開）はネイティブC++/Swift/Kotlinライブラリを含むため、**Expo Go では利用できません**。
- `app.json` に `expo-dev-client` とカスタムConfig Plugin `./plugins/withMlkitTextRecognition.js` を組み込んでいるため、**Expo Development Build** としてネイティブビルドして起動します。

## 含まれる構成
- `app.json` / `eas.json` / `plugins/withMlkitTextRecognition.js`
  - iOS (`deploymentTarget: "16.4"`, `RNMLKitTextRecognition` 15.5+要件に対応) / Android (`minSdkVersion: 24`)
  - 5スクリプト (`japanese`, `latin`, `chinese`, `korean`, `devanagari`) 用のML Kit依存設定と権限説明
- `src/services/mlkitOcr.ts`: 言語スクリプト明示選択、ブロック/行/単語座標保持、API信頼度（取得時）+ 要確認ヒューリスティック
- `src/services/pdfRenderer.ts`: PDF各ページを高解像度PNGへ展開し `fileId` + `pageNumber` を維持
- `src/services/imagePreprocess.ts`: 元画像を非破壊保存し、EXIF回転正規化・安全余白トリムの派生画像を作成
- `src/services/ocrQueue.ts`: 同時実行数制限（最大2件）の非ブロッキングバッチ処理・リトライ
- `src/services/receiptExtractor.ts` & `src/services/categoryClassifier.ts`: OCRから完全分離された非AI明細抽出＆ルールベース分類
- `src/services/evaluation.ts`: CER（文字誤り率）、元画像vs補正画像比較、店舗非重複(store-disjoint)分割、初期値OFFの明示同意サンプル保存

## ビルド・起動手順（ローカルMac/Android環境またはEAS）

```bash
cd mobile
npm install

# 1. ネイティブプロジェクト生成 (ios/ および android/)
npx expo prebuild

# 2. 実機・エミュレータへDevelopment Buildをビルド＆インストール
npx expo run:ios
# または
npx expo run:android

# EAS Buildを使う場合
eas build --profile development --platform all
```

起動後、Metro開発サーバーを起動:
```bash
npx expo start --dev-client
```

## 検証コマンド（コンテナ/CI上で実行可能）
```bash
npm run typecheck
npm run eval:cer
```
