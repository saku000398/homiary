# Dev Log: My2ndbrain に Dev Log と Idea を同期する仕組みを作成

## Metadata

- Date: 2026-12-09
- Project: homiary
- Branch: feat/homiary-my2ndbrain-sync
- AI Agent: Codex
- Device: Codex Cloud
- Status: In Progress
- Related Issue:
- Related PR:

## User Request

`saku000398/pocketgear` は変更せず、参考にしながら Homiary の Dev Log と Idea を `saku000398/My2ndbrain` へ送り、Obsidian と Notion に Project と Dev Log を作成したい。

## AI Instruction

`pocketgear` の Dev Log 規約を読み取り専用で参考にし、Homiary → My2ndbrain のファイル同期を整える。AI Agent 名を各記録に含める。

## Plan

1. `pocketgear` の Dev Log / Notion 同期形式と My2ndbrain の Obsidian 構成を確認する。
2. Homiary に Dev Log / Idea の規約・テンプレートと My2ndbrain 同期 workflow を用意する。
3. My2ndbrain の Obsidian vault に Homiary Project、Dev Log、Idea の配置を作成する。
4. Notion の接続可否を確認し、必要な設定を特定する。

## Implementation Summary

- `pocketgear` を `/tmp` に読み取り専用で clone し、Dev Log の標準メタデータと運用、および Actions の Notion 同期実装を参考にした。
- Notion 上での Project / Dev Log 作成は、指定された Notion セットアップスキルと Notion 操作ツールが現在の実行環境で利用できず、未完了。必要な接続事項を `docs/DEVLOG-IDEA-SYNC.md` に記録する。

## Modified Files

- `.github/workflows/sync-my2ndbrain.yml`
- `docs/DEVLOG-IDEA-SYNC.md`
- `docs/dev-logs/202612092245-setup-my2ndbrain-sync.md`
- `docs/dev-logs/template.md`
- `docs/ideas/template.md`
- `docs/ideas/20261209-my2ndbrain-notes-sync.md`
- `01 - Projects/Homiary/Project.md`（My2ndbrain）
- `01 - Projects/Homiary/Dev Logs/202612092245-setup-my2ndbrain-sync.md`（My2ndbrain）
- `01 - Projects/Homiary/Ideas/template.md`（My2ndbrain）
- `01 - Projects/Homiary/Ideas/20261209-my2ndbrain-notes-sync.md`（My2ndbrain）

## Fix Log

- GitHub Actions の転送には `MY2NDBRAIN_TOKEN` Secret が必要なため、最小権限（My2ndbrain の Contents read/write）の要件を文書化。

## Verification

- [ ] lint
- [ ] typecheck
- [ ] build
- [ ] test
- [ ] manual check: Actions の実行と Notion API への書込みは未実施。必要な Secret / integration が未接続。

## Roadblocks

- Notion セットアップスキル `notion-setup` はスキル一覧に無く、`skills.read` でも「skill package is not available」となった。
- Notion plugin tools は tool discovery に現れず、Notion の Project / Dev Log ページを作成・確認できない。
- GitHub Actions から My2ndbrain への初回転送には、ユーザーが `MY2NDBRAIN_TOKEN` を GitHub Actions Secrets に設定する必要がある。

## Final Notes

同期を実稼働させるには workflow を Homiary の main に取り込み、GitHub Secret を設定する。Notion は plugin / integration が利用可能になったら Project と Dev Log を作り、このログを同期する。
