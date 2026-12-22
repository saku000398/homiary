# Homiary AI Agent Notes

## Dev Logs and Ideas

- Dev Log は `docs/dev-logs/YYYYMMDDHHMM-{title}.md`（`template.md` の見出し、本文は日本語）。記録と同期の手順は `docs/DEVLOG-IDEA-SYNC.md`。

## Dev Log の Obsidian メタデータ

Dev Log（`docs/dev-logs/YYYYMMDDHHMM-{title}.md`）は PR のマージ時に My2ndBrain（Obsidian）の `01 - Projects/Homiary/dev-logs/` へ送られます。作成するときは、本文の先頭に YAML frontmatter を必ず入れます。

```
---
tags:
  - some-topic
---
```

- `# Dev Log: {title}` の直前（ファイル最上部）に置きます。空行・BOM 無しで `---` から始めます。
- タグは kebab-case。この回の変更が触れた機能領域・コンポーネント名（例: `trade-titles`、`portal`、`push-notifications`、`ci-build`）を1〜3個。
- 新しいタグを増やす前に、`docs/dev-logs/` の既存ファイルで使われているタグを確認し（`python3 .claude/hooks/devlog-check.py --tags`）、同じ概念には同じタグ名を再利用します（似た名前の重複タグを作らない）。
- 汎用語（例: `fix`、`feature`）や、プロジェクト名そのものはタグにしません（プロジェクトは下記のリンクで表します）。

`# Dev Log: {title}` の直後には `## Related Notes` を置き、1行目にプロジェクトの Map of Content へのリンクを入れます。

```
## Related Notes

- プロジェクト: [[00 - Maps of Content/Homiary.md|Homiary]]
```

- MOC ノート名は `Homiary`（Vault の `00 - Maps of Content/`）。まだ無くてもそのまま記載し、Vault 側で後から作ります。
- 直近の Dev Log に、同じファイル（`## Modified Files`）や同じ機能を触っているものがあれば、そのリンクも日本語の短い理由つきで追加します。

```
- [[01 - Projects/Homiary/dev-logs/<ファイル名>.md|<ファイル名>]] — <理由>
```

- `## Metadata` 以降のセクション構成・内容は変えません。
