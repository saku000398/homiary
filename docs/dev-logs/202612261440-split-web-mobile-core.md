---
tags:
  - project-structure
  - receipt-ocr
---
# Dev Log: Web・Expo・共通コードのフォルダ整理

## Related Notes

- プロジェクト: [[01 - Projects/Homiary/Project.md|Homiary]]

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

Web とアプリで共通の機能を使えるように、共通部品と各クライアントを別フォルダに整理する。

## AI Instruction

既存の Web と Expo の起動方法を維持し、動作確認する。

## Plan

Web、Expo、共通処理の配置を分け、ビルド設定、参照先、学習・評価スクリプトを更新する。

## Implementation Summary

Web のコードと設定を `web/` に移し、Expo は `mobile/` に配置した。両者で使う通貨処理、レシートのテキスト処理、分類ルール、学習済みモデルを `core/` に集約した。Express API は `server.ts` と `server/` に配置し、開発時は Vite、本番時はルートの `dist/` を使う。

## Modified Files

- `web/`、`core/`、`mobile/` のソースとビルド設定
- `server.ts`、`server/`、`package.json`、`tsconfig.json` の参照先
- `README.md`、`mobile/README.md`、`ml/` の学習・評価ファイル

## Fix Log

重複していた学習済みモデルを同一ハッシュと確認し、`core/receipts/` のファイルへ参照を統一した。

## Verification

- [x] lint
- [x] typecheck
- [x] build
- [x] test
- [x] manual check

Web の型チェックと PWA ビルド、開発・本番の HTTP 配信、Expo の型チェックとバンドル出力、レシート抽出と分類を確認した。

## Roadblocks

Expo の既存ロックファイルは npm の標準モードで peer 依存関係の差分が出たため、検証環境では `npm ci --legacy-peer-deps` でインストールした。

## Final Notes

Web の起動はルートからの `npm run dev`、Expo の起動は `mobile/` からの `npm start`。

SwiftUI の iPhone 向けレシート帳を `mobile/ios-native/` に追加した。Apple Vision による画像の読み取りと、入力内容の端末内保存を実装した。Xcode プロジェクトのターゲット参照と ZIP の内容を確認した。この Cloud 環境では SwiftUI プレビュー用コンパイラと HTTP ポートを確認できず、実機ビルドおよび Live Preview は未検証。

React Native 版は Expo の Web 対応を追加し、ブラウザーでも既存の明細確認・修正・購入履歴の画面を使う。ブラウザープレビューではサンプルを取り込み、編集・保存して再読み込み後も履歴から確認できる。iPhone 相当のビューポートで一連の操作を確認した。

iOS の開発先を SwiftUI に決めた。Web と同じ店舗名、購入日、取引通貨、換算前の合計額を iOS で保存し、月ごとの合計を通貨別に表示する。既存の円建て端末内データも読み込める形式にした。Web の通貨・小数桁ルールと生成した Swift 定義の一致、Swift 構文、Xcode のソース参照を確認した。Cloud の SwiftUI プレビュー用コンパイラは未提供のため実機動作と Live Preview は確認できていない。
