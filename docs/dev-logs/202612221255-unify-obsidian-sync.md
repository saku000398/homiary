---
tags:
  - obsidian-sync
  - dev-log-hook
---
# Dev Log: unify-obsidian-sync

## Related Notes

- プロジェクト: [[01 - Projects/Homiary/Project.md|Homiary]]
- [[01 - Projects/Homiary/dev-logs/202612092245-setup-my2ndbrain-sync.md|202612092245-setup-my2ndbrain-sync]] — Dev Log の同期・記録の仕組みを扱った回

## Metadata

- Date: 2026-12-22
- Project: homiary
- Branch: claude/keen-pascal-fzl0xj
- AI Agent: Claude Code
- Device: claude-code-web (remote)
- Status: Done
- Related Issue:
- Related PR:

## User Request

各リポジトリの My2ndBrain へ Dev Log を流す挙動を調整したい。必要なら Hook も調整し、各リポジトリを同じ挙動にする。対象は docs フォルダ内のファイル。Dev Log には frontmatter のタグと `## Related Notes` を入れる。

## AI Instruction

指定されたメタデータの規則を、規則文書・`/devlog` スキル・Stop Hook に反映し、My2ndBrain への同期を全リポジトリで揃える。

## Plan

同期ワークフローを共通化し、規則・テンプレート・スキル・Hook を更新して、検査スクリプトで確認する。

## Implementation Summary

- 同期ワークフローを共通化した。`docs/**/*.md` をサブフォルダごと `01 - Projects/Homiary/` へ送る（違いは `env.PROJECT` だけ）。PR のマージ時と手動実行で動く。
- Dev Log に frontmatter（tags 1〜3個）と `## Related Notes`（MOC リンク）を必須にした。Hook は `202612221200` 以降の日時の Dev Log を検査する（過去分は対象外）。`--tags` で使用中のタグを確認できる。

- このリポジトリには Hook とスキルが無かったので追加した。

## Modified Files

- `.github/workflows/sync-my2ndbrain.yml`
- `docs/DEVLOG-IDEA-SYNC.md`
- `docs/dev-logs/template.md`
- `.claude/hooks/devlog-check.py`
- `.claude/hooks/devlog.config.json`
- `.claude/settings.json`
- `.claude/skills/devlog/SKILL.md`
- `.github/workflows/obsidian-sync.yml`
- `AGENTS.md`
- `CLAUDE.md`
- `docs/dev-logs/202612221255-unify-obsidian-sync.md`

## Fix Log

なし

## Verification

- [ ] lint
- [ ] typecheck
- [ ] build
- [ ] test
- [x] manual check（`devlog-check.py --file` でこのファイルを検査、ワークフローの YAML を解析）

lint・typecheck・build・test は、アプリのコードを変えていないので実行していない。

## Roadblocks

GitHub Actions の実行は、PR のマージ後でないと確認できない。

## Final Notes

My2ndBrain の KagiVault・Homiary の `Dev Logs/`・`Ideas/` を `dev-logs/`・`ideas/` へ改名する変更（同じブランチ名）を先にマージする。
