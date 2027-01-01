# Kurashiko for iPhone

iOS の開発は [SwiftUI の Xcode プロジェクト](ios-native/Kurashiko.xcodeproj) で進めます。iOS 17 以降に対応します。写真・カメラから Apple Vision で日本語レシートを読み取り、確認後に端末へ保存できます。手入力とサンプルでも同じ保存フローを試せます。

## Web 版と共通のレシート項目

iOS では Web の `ReceiptRecord` に合わせて `storeName`、`purchaseDate`、`currency`、`originalTotalAmount` を保存します。購入日は `YYYY-MM-DD` 形式です。Web は家族グループの基準通貨へ換算して家計簿を集計します。iOS の端末内合計は取引通貨ごとに表示し、異なる通貨を足し合わせません。

対応通貨と小数桁は [core/currency.ts](../core/currency.ts) で管理し、iOS 向けの定義をリポジトリルートから再生成します。

```bash
node --import tsx mobile/ios-native/scripts/sync-currencies.ts
node --import tsx mobile/ios-native/scripts/sync-currencies.ts --check
```

バックエンドを Cloudflare へ移すときは、これらの元データを Web と iOS の共通 API 契約に使います。現時点での iOS の保存先は端末内です。

## SwiftUI プレビュー

Codex の iOS Live Preview が使える Cloud 環境では、`ios-native/Kurashiko/` の Swift ソースをプレビューします。Mac では Xcode プロジェクトを開き、`KurashikoApp.swift` の `#Preview` を実行できます。実機でカメラを試すときは **Signing & Capabilities** でチームを選び、接続した iPhone を実行先に指定します。

## 既存の Expo 検証コード

Expo 版の ML Kit と PDF 展開にはネイティブモジュールが必要です。検証には Expo Development Build を使います。

### React Native のブラウザープレビュー

`mobile/` で `npm run preview` を実行すると、Expo が同じ React Native 画面をポート 3000 で配信します。「サンプルレシートを開く」から明細を編集して保存し、「CER評価・履歴」で購入記録を確認できます。保存先は開いているブラウザーです。ML Kit による文字認識、カメラ、PDF 展開は Expo の iOS 開発ビルドで確認します。

### 既存の構成
- `app.json` / `eas.json` / `plugins/withMlkitTextRecognition.js`
  - iOS (`deploymentTarget: "16.4"`, `RNMLKitTextRecognition` 15.5+要件に対応)
  - 5スクリプト (`japanese`, `latin`, `chinese`, `korean`, `devanagari`) 用のML Kit依存設定と権限説明
- `src/services/mlkitOcr.ts`: 言語スクリプト明示選択、ブロック/行/単語座標保持、API信頼度（取得時）+ 要確認ヒューリスティック
- `src/services/pdfRenderer.ts`: PDF各ページを高解像度PNGへ展開し `fileId` + `pageNumber` を維持
- `src/services/imagePreprocess.ts`: 元画像を非破壊保存し、EXIF回転正規化・安全余白トリムの派生画像を作成
- `src/services/ocrQueue.ts`: 同時実行数制限（最大2件）の非ブロッキングバッチ処理・リトライ
- `src/services/receiptExtractor.ts` & `src/services/categoryClassifier.ts`: OCRから完全分離された非AI明細抽出＆ルールベース分類
- `src/services/evaluation.ts`: CER（文字誤り率）、元画像vs補正画像比較、店舗非重複(store-disjoint)分割、初期値OFFの明示同意サンプル保存
- `../core/`: Web と共通の通貨型、レシート処理、分類ルール、学習済みモデル。Expo を実行するときはリポジトリ全体をチェックアウトします。

### Expo 版の iOS 検証

```bash
cd mobile
npm install

# 1. ネイティブプロジェクト生成 (ios/ および android/)
npx expo prebuild --platform ios

# 2. 実機・エミュレータへDevelopment Buildをビルド＆インストール
npx expo run:ios

# EAS Buildを使う場合
eas build --profile development --platform ios
```

起動後、Metro開発サーバーを起動:
```bash
npx expo start --dev-client
```

### Expo 版の検証コマンド
```bash
npm run typecheck
npm run eval:cer
```
