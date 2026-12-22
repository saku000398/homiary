---
tags:
  - obsidian-sync
  - dev-log-hook
---
# Dev Log: move-moc-link-and-safe-sync

## Related Notes

- プロジェクト: [[01 - Projects/Homiary/Project.md|Homiary]]
- [[01 - Projects/Homiary/dev-logs/202612221255-unify-obsidian-sync.md|202612221255-unify-obsidian-sync]] — 同じ同期ルールと workflow を整えた回

## Metadata

- Date: 2026-12-22
- Project: homiary
- Branch: claude/keen-pascal-fzl0xj
- AI Agent: Claude Code
- Device: claude-code-web (remote)
- Status: Done（PR 未作成）
- Related Issue:
- Related PR:

## User Request

MOC は My2ndBrain の各プロジェクトフォルダ配下（README など）にあるので、各リポジトリを調整してほしい。

## AI Instruction

プロジェクトの MOC へのリンクを、vault の実際の配置に合わせて全リポジトリで同じ形に直す。

## Plan

1. My2ndBrain を pull して MOC の場所を確認する。
2. ルール・skill・hook・テンプレート・Dev Log のリンクを直す。
3. 同期が vault 側の編集を上書きしないようにする。

## Implementation Summary

- MOC リンクを `[[01 - Projects/Homiary/Project.md|Homiary]]` に変更した。hook は `obsidian.mocNote` でファイル名を持つ。
- `obsidian-sync.yml` は、PR マージ時はその PR で追加・変更した Markdown だけ、手動実行時は vault に無いファイルだけを送るようにした。全件上書きで vault 側のタグが消えていたため。

## Modified Files

- `.claude/hooks/devlog-check.py`、`.claude/hooks/devlog.config.json`
- `.claude/skills/devlog/SKILL.md`、ルール文書（CLAUDE.md / AGENTS.md）、テンプレート
- `.github/workflows/obsidian-sync.yml`
- `docs/dev-logs/202612221255-unify-obsidian-sync.md`
- `docs/DEVLOG-IDEA-SYNC.md`

## Fix Log

- 前回のマージで走った同期が、vault 側で付けられた frontmatter を消していた。同期対象を絞って再発を防ぐ。

## Verification

- [ ] lint
- [ ] typecheck
- [ ] build
- [ ] test
- [x] manual check（`devlog-check.py --file` と workflow の YAML 解析。アプリのコードは変えていないので他は未実行）

## Roadblocks

- 変更した workflow は、マージ後の実行でまだ確認していない。

## Final Notes

同じファイルを repo と vault の両方で編集した場合は、そのファイルを含む PR のマージで repo 側が勝つ。
