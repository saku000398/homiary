# Kurashiko — 家族向け冷蔵庫・日用品在庫 & レシート管理アプリ

レシート・請求書や商品バーコードから購入品を読み取り、自動で分類して家族グループで在庫を共有・管理するアプリです。家計簿（月間合計・カテゴリ別支出）は副次機能として統合しています。

---

## フォルダ構成

| フォルダ | 内容 |
| --- | --- |
| `core/` | 共通の型、通貨処理、レシート OCR のテキスト処理と学習済みモデル、品目・価格のロジック |
| `web/` | React の画面、ブラウザー向け API クライアント、PWA と Vite の設定 |
| `mobile/ios-native/` | iPhone 向けの SwiftUI アプリ。レシートの取り込み、確認、端末内保存 |
| `mobile/` | SwiftUI プロジェクトと既存の Expo 検証コード |
| `server/` | 現行の Express API とサーバー側 OCR。ルートの `server.ts` とともに Cloudflare への移行対象 |
| `ml/` | レシートモデルの学習・評価。モデルの出力先は `core/receipts/learned_receipt_model.json` |

Web と API の開発・ビルドコマンドはリポジトリルートで実行します。iOS の開発手順は [mobile/README.md](mobile/README.md) を参照してください。

## 1. 要件整理と技術選定の比較

### 1-1. バックエンド（認証・家族グループ・データ同期・画像/PDF保存）

バックエンドは、API・認証・データ保存・リアルタイム同期・サーバー側 OCR を含めて Cloudflare に移行する予定です。以下は現行 MVP の構成と、開発時に比較した選択肢です。

| 候補 | 認証（Email / Apple / Google） | リアルタイム同期 | 画像・PDF保存 | 料金・無料枠・制約 |
| :--- | :--- | :--- | :--- | :--- |
| **Supabase (PostgreSQL + Auth + Storage)** | 標準対応（GoTrue、Apple/Google OAuth対応） | Realtime（WebSocket / Postgres Changes） | Supabase Storage（RLS連携） | 無料枠: DB 500MB / Storage 1GB / 月間5万MAU。1週間非アクティブで一時停止する制約あり。 |
| **Firebase (Firestore + Auth + Storage)** | 標準対応（Firebase Auth、Expo連携実績豊富） | `onSnapshot` によるオフライン対応リアルタイム同期 | Cloud Storage for Firebase | Spark無料枠: Firestore 1GB・5万読取/日、Storage 5GB。Apple/Google連携が容易だがNoSQLのため集計（月次家計簿）は工夫が必要。 |
| **Express + ファイル永続化 / PostgreSQL + S3 (本MVP構成)** | 独自セッション（scrypt + HMAC Bearer） / 本番はFirebase/Supabase併用 | 10秒ポーリング（またはWebSocket） | サーバーローカル保護ディレクトリ（本番はS3/GCS） | 外部アカウント設定なしで即時起動・検証可能。AI Studio環境で安全にGemini APIキーをサーバー側で保護できる。 |

**選定とMVPでの前提**:
- **本MVP**: 即時動作とセキュリティ（Gemini APIキーのサーバー側秘匿、認証付きレシート画像配信）を両立するため、**Express + TypeScript サーバー + 永続化JSONストア（`data/store.json` / `data/uploads/`）** を採用しています。
- **React Native / Expo 本番構成**: 複数端末のオフラインキャッシュとApple/Googleサインインを最短で実装する場合、**Firebase（Auth + Firestore + Storage）** または **Supabase（Auth + PostgreSQL + Storage）** へサーバー層を差し替え可能な構造（型定義 `core/types.ts` とAPI抽象 `web/src/api.ts`）にしています。

---

### 1-2. OCR・賞味期限読み取り・自動分類

| 候補 | 日本語レシート精度 | PDF複数一括処理 | 賞味期限印字（商品パッケージ） | 料金・制約 |
| :--- | :--- | :--- | :--- | :--- |
| **Gemini 4 Hydrogen (Multimodal Vision + JSON Schema) [採用]** | 非常に高い（文脈理解・自動分類を1回で完了） | ネイティブ対応（画像・PDF混在で同時送信可） | 和暦・短縮表記（`26.12.05` 等）の正規化に強い | Gemini API 無料枠 / 従量課金。レシート1枚あたり数百〜千トークン程度。レート制限（RPM/TPM）あり。 |
| Google Cloud Vision API (Document Text Detection) | 高い（文字認識のみ） | GCS経由の非同期バッチが必要 | テキスト抽出後に自前の正規表現パーサが必要 | 月1,000ユニット無料、以降 $1.50 / 1,000枚。分類には別途LLMや辞書が必要。 |
| Apple Vision / Google ML Kit (端末内OCR) | 中〜高（レイアウト崩れに弱い） | PDFは自前で画像レンダリング必須 | 日付の取りこぼし・誤認識が多い | 無料・オフライン動作だが、品目名＋数量＋単価＋カテゴリの構造化には別途推論が必要。 |

**選定理由**:
`gemini-4-hydrogen` をサーバー側（`server/gemini.ts`）から呼び出すことで、**複数画像・PDFの一括OCR、品目・数量・単価の構造化、およびユーザー定義カテゴリへの自動分類を1リクエストで完結**できます。なお、レシートに賞味期限が記載されていない場合は推測せず空欄 `""` を返すようプロンプトで制約しています。外部APIエラー時やオフライン時は手入力フォームにフォールバックします。

---

### 1-3. 商品バーコード（JAN/EAN）情報取得

| 候補 | カバレッジ（日本食品・日用品） | 料金・利用規約・制約 |
| :--- | :--- | :--- |
| **Open Food Facts API + グループ登録履歴 [採用]** | 食品中心（日本のJANコードは一部未登録あり） | **完全無料・APIキー不要**。日用品やマイナー商品のカバレッジが低い。 |
| **Yahoo!ショッピング商品検索API / 楽天市場API** | 日本の食品・日用品ともに非常に広い | アプリケーションID登録が必要。1秒あたりのリクエスト制限あり（キャッシュ推奨）。 |
| **JANCODE LOOKUP / 楽天ブックス等** | 高い | 無料枠に回数制限あり、商用利用時は有料プラン要検討。 |

**選定理由と制約**:
MVPではAPIキー不要・無料で即時検証できる **Open Food Facts API** と **家族内の過去登録履歴検索** を組み合わせ、**商品情報が見つからない場合はそのまま手入力へシームレスに移行**できる設計にしています。日本の日用品カバレッジを高める場合は、Yahoo!ショッピングAPI（`YAHOO_CLIENT_ID` をサーバー側環境変数に設定）を追加してください。

---

## 2. 画面構成とデータモデル

### 画面構成
1. **認証画面 (`AuthScreen.tsx`)**: メールアドレス登録・ログイン、Google / Appleサインイン（MVPプレビュー）、および家族間リアルタイム同期・プライバシー分離を即座に試せるサンプル家族アカウント切替（佐藤 健太 / 佐藤 美咲）。
2. **在庫管理画面 (`InventoryView.tsx`)**:
   - サマリー表示（食材数・日用品数・注意件数）
   - フィルタ（すべて / 食材 / 日用品 / 注意 / 使い切り）＆検索
   - **品目別表示 / ロット順切替**: 同じ品目を買い足した場合、購入日・賞味期限ごとに別ロットとして管理し、期限が近いものから消化可能
   - **端数・単位使用ボタン**: `1/4使用` `1/2使用` `1使用` `-50g` `指定量` などのワンタップ更新
   - **使用履歴**: 誰が・いつ・どれだけ使ったかをロット単位で記録
   - **個別共有設定・編集**: ロットごとの `家族共有 / 本人用` 切替・通知基準の個別上書き
3. **読み取り・登録モーダル (`ScannerModal.tsx`)**:
   - **レシート・請求書OCR**: カメラ撮影・複数画像/PDF一括選択・サンプルレシート生成 → **元画像とOCR結果の左右比較画面**で修正し一括登録（レシート画像の共有/本人用設定つき）
   - **バーコード・期限OCR**: カメラ読み取り（`BarcodeDetector`対応環境）＋JAN手入力＋商品パッケージ写真からの賞味期限OCR
   - **手入力登録**: 品名入力で自動分類、単位・単価・数量・期限・共有設定を指定して登録
4. **家計簿・レシート画面 (`LedgerView.tsx`)**:
   - 月ごとの購入合計（全体 / 共有 / 本人用）
   - カテゴリ別支出グラフ（衣類などの在庫管理対象外品目も集計）
   - 保存されたレシート画像・PDFの認証付きプレビューと共有設定変更
5. **お知らせ & 家族設定画面 (`AlertsAndSettingsView.tsx`)**:
   - 期限間近・残数不足のアラート一覧とWebブラウザ通知連携
   - グループ作成・招待コード発行/参加・メンバー確認・10秒ごとの自動同期
   - 4種類の初期共有設定（冷蔵庫 / 日用品 / 家計簿 / レシート画像）
   - 通知タイミング初期値（賞味期限3日前 / 残1個など）
   - カスタムカテゴリ・サブカテゴリの追加・編集

### データモデル（主要エンティティ）
詳細は `core/types.ts` を参照してください。
- `UserProfile`: `id`, `name`, `email`, `provider ('email' | 'google' | 'apple')`, `groupId`
- `FamilyGroup`: `id`, `name`, `inviteCode`, `members[]`, `defaultSharing { food, daily, ledger, receipt }`, `defaultAlerts { foodExpiryDays, dailyMinQty }`
- `CategoryDef`: `id`, `groupId`, `name`, `kind`, `trackInventory`, `subcategories[]`
- `InventoryLot`: `id`, `groupId`, `ownerId`, `itemName`, `categoryId`, `subcategory`, `initialQuantity`, `remainingQuantity`, `unit`, `unitPrice`, `totalPrice`, `purchaseDate`, `expirationDate | null`, `visibility ('shared' | 'personal')`, `alertThreshold | null`, `receiptId | null`, `barcode | null`, `trackInventory`, `usageHistory[]`
- `UsageLog`: `id`, `userId`, `userName`, `delta`, `remainingAfter`, `unit`, `note`, `createdAt`
- `ReceiptRecord`: `id`, `groupId`, `ownerId`, `storeName`, `purchaseDate`, `totalAmount`, `visibility`, `files[]`, `itemIds[]`

---

## 3. 起動方法と環境変数設定

### 必要環境
- Node.js 20以上

### セットアップ手順
1. 依存パッケージをインストールします。
   ```bash
   npm install
   ```
2. 環境変数（秘密情報）を設定します。**APIキーなどの秘密情報をソースコードに直接書かないでください。**
   - AI Studio 上で実行する場合: **Settings > Secrets** パネルに `GEMINI_API_KEY` を登録します（自動的にサーバー環境へ注入されます）。
   - ローカル環境で実行する場合: `.env.example` をコピーして `.env` を作成し（`.gitignore` 対象）、値を設定します。
     ```bash
     cp .env.example .env
     ```
     ```env
     GEMINI_API_KEY="your-gemini-api-key"
     APP_URL="http://localhost:3000"
     ```
3. 開発サーバーを起動します（ポート `3000`）。
   ```bash
   npm run dev
   ```
4. 本番ビルドと起動:
   ```bash
   npm run build
   npm start
   ```

---

## 4. 外部サービスの登録・本番連携方法

1. **Google Gemini API（レシートOCR・賞味期限OCR）**
   - [Google AI Studio](https://aistudio.google.com/) でAPIキーを発行し、サーバー側の `GEMINI_API_KEY` に設定します。ブラウザ側（`VITE_*`）には絶対に公開しないでください。
2. **React Native + Expo 本番モバイルアプリへの展開**
   - 本リポジトリの型定義（`core/types.ts`）とAPI契約（`server.ts` の `/api/*`）をそのまま利用し、Expo 側では以下のネイティブモジュールを接続します：
     - カメラ・バーコード: `expo-camera`（`CameraView` の `onBarcodeScanned`）
     - 写真・PDF選択: `expo-image-picker` / `expo-document-picker`
     - Apple / Google サインイン: `expo-apple-authentication` / `@react-native-google-signin/google-signin` → Firebase Auth または Supabase Auth へトークン連携
     - プッシュ通知: `expo-notifications`（賞味期限・残数アラートの定期トリガーをサーバーまたはローカルスケジュールで配信）
3. **日本のバーコードDB拡張（任意）**
   - Yahoo!デベロッパーネットワークでアプリケーションIDを取得し、`server.ts` の `/api/barcode/:code` 内で Open Food Facts に見つからない場合のフォールバック検索として追加してください（キーは `YAHOO_APP_ID` としてサーバー環境変数に保存）。
