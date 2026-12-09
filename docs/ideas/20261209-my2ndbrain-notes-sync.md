---
project: homiary
status: in-progress
created: 2026-12-09
ai_agent: Codex
---

# Idea: Dev Log と Idea を My2ndbrain に集約する

## 背景

Homiary の開発記録と改善案をコードリポジトリ内に残し、Obsidian の My2ndbrain vault からも一元的に参照したい。

## 提案

Homiary の `docs/dev-logs/` と `docs/ideas/` を正本とし、GitHub Actions で `saku000398/My2ndbrain` の `01 - Projects/Homiary/` へ同期する。各記録には実際に作業した AI Agent 名を記録する。

## 期待する効果

- Homiary の開発履歴とアイデアが Obsidian の Project に集約される。
- GitHub に記録が残るため、複数の AI Agent で共通の規約を使える。

## 検討事項

- GitHub Actions Secret `MY2NDBRAIN_TOKEN` の登録。
- Notion integration を接続し、同じ Project / Dev Log を Notion に作成・同期する。

## 参照

- `docs/DEVLOG-IDEA-SYNC.md`
