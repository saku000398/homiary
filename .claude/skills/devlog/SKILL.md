---
name: devlog
description: Dev Log（docs/dev-logs/*.md）を標準フォーマットで作成・追記する。コード・設定・ドキュメントを変更する作業の開始時と完了前に使う。Stop Hook が「Dev Log がありません／不備があります」と終了をブロックしたときにも使う。
---

# /devlog — Dev Log の作成・更新

AGENTS.md / CLAUDE.md の Dev Log の規則の規則を、手順にしたもの。**書き漏れは Stop Hook（`.claude/hooks/devlog-check.py`）が検出して終了をブロックする。** Obsidian への送信は GitHub Actions が PR マージ時に行うので、ここでは送信しない（push もしない）。

## 1. 新規作成か、追記かを決める（commit の前後で変わる）

```bash
git status --short          # 未 commit の変更
git log --oneline @{u}..HEAD 2>/dev/null || git log --oneline origin/main..HEAD
```

| 状況 | やること |
|---|---|
| 今回の作業の Dev Log がまだ無い | 新しく作る（手順2へ） |
| 今回の作業の Dev Log が**未 commit** | その Dev Log に追記する |
| 対応する Dev Log が**すでに commit 済み**で、追加の依頼・修正・再検証がある | 既存は書き換えず、**新しい Dev Log を作る**。追加依頼・修正・再検証・追加コミットの内容だけを書く |

1 commit につき対応する Dev Log が1つ以上ある状態を保つ。古い Dev Log の履歴は後から書き換えない。

### やり直し・似た修正を繰り返すとき（Dev Log を増やさない）

- 同じ目的のやり直し・微修正のたびに commit しない。まとまった単位で**1回** commit する。
- 未 commit の間のやり直しは、新しい Dev Log を作らず、今回の Dev Log の `## Fix Log` に追記する。
- 1ブランチで**新規に追加できる Dev Log は最大2件**。3件目を作ろうとすると Stop Hook がブロックする。
- すでに増えてしまったら、手順5の「統合」で1つにまとめる。

## 2. 新規作成

```bash
TZ=Asia/Kuala_Lumpur date +%Y%m%d%H%M    # YYYYMMDDHHMM（作業開始時刻。**マレーシア時間**）
TZ=Asia/Kuala_Lumpur date +%F            # Date 用（YYYY-MM-DD。マレーシア時間）
hostname            # Device 用
git branch --show-current
```

- ファイル: `docs/dev-logs/YYYYMMDDHHMM-{title}.md`（`{title}` は短い英語の kebab-case。日本語・スペース不可）
- `- Project:` は `homiary`
- `- AI Agent:` は `Claude Code`
- `- Device:` `hostname` の出力をそのまま。VM（claude-dev）なら `claude-dev (VM)`
- 本文は日本語。見出しとメタデータキーは英語のまま（Notion 同期スクリプトが見出し名で抽出する）

```md
---
tags:
  - some-topic
---
# Dev Log: {title}

## Related Notes

- プロジェクト: [[01 - Projects/Homiary/Project.md|Homiary]]

## Metadata

- Date: YYYY-MM-DD（マレーシア時間）
- Project: homiary
- Branch: {現在のブランチ}
- AI Agent: Claude Code
- Device: {手順の規則どおり}
- Status: 進行中
- Related Issue:
- Related PR:

## User Request

{ユーザーの元依頼を日本語で}

## AI Instruction

{AI に与えられた実際の指示を日本語で}

## Plan

{作業計画を日本語で。実装前に書く}

## Implementation Summary

{実装後に更新。Notion の ImplMemo になる。何を・なぜ・どう変えたか}

## Modified Files

- `path/to/file`

## Fix Log

{バグ・手戻り・修正があれば追記。以前の記録は上書きしない。無ければ「なし」}

## Verification

- [ ] lint
- [ ] typecheck
- [ ] build
- [ ] test
- [ ] manual check

## Roadblocks

{問題・失敗したコマンド・未解決事項。無ければ「なし」。Notion の Roadblocks になる}

## Final Notes

{次にやること・引き継ぎ。無ければ「なし」}
```

### Obsidian 用のメタデータ（frontmatter と Related Notes）

- ファイルの最上部（空行・BOM 無し）に frontmatter を置く。`tags` は kebab-case で1〜3個。この回の変更が触れた機能領域・コンポーネント名にする。汎用語（`fix`・`feature` など）とプロジェクト名は使わない。
- タグを決める前に `python3 .claude/hooks/devlog-check.py --tags` で使用中のタグを確認し、同じ概念には同じ名前を使う。
- `## Related Notes` の1行目は、テンプレートのプロジェクトへのリンクのまま。直近の Dev Log に同じファイルや同じ機能を触ったものがあれば（`git log --oneline -10 -- <変更ファイル>`、`docs/dev-logs/` の検索）、次の形で足す:
  `- [[01 - Projects/Homiary/dev-logs/<ファイル名>.md|<ファイル名>]] — <理由>`
- 統合するときは、tags を3個以内にまとめ、残すファイルの Related Notes に他方のリンクを引き継ぐ（削除するファイルへのリンクは残さない）。

## 3. 書くタイミング

1. **コードを編集する前**に作る。`User Request` / `AI Instruction` / `Plan` を先に書く。
2. 実装後に `Implementation Summary` / `Modified Files` を更新し、`git diff` と突き合わせて**ズレを直す**。
3. バグ・手戻りは `Fix Log` に追記する（上書きしない）。
4. `Verification` は**実際に実行した項目だけ** `[x]` にする。飛ばした項目は `[ ]` のまま、理由を書く。
5. 完了時に `Status` を `Done` などへ更新する。

## 4. 検査してから終わる

```bash
python3 .claude/hooks/devlog-check.py --file docs/dev-logs/<作ったファイル>.md
```

`OK` が出れば Stop Hook も通る。`NG` の項目は直す。

## 守ること

- **秘密情報を書かない**（`.env`・トークン・API キー・パスワード・認証情報）。
- 見出し名・メタデータキーを変えない。
- 空にしてよいのは `Related Issue` / `Related PR` だけ。ほかは「なし」と書く。
- 緊急時のみ `SKIP_DEVLOG_CHECK=1` で Hook を回避できる（常用しない）。

## 5. 統合（PR を作る前に、未マージの Dev Log を1つにまとめる）

上限を超えたとき、または似た内容の Dev Log が並んだときに行う。Notion 等への同期は PR のマージ時にだけ走るので、**未マージの Dev Log を統合・削除しても同期には影響しない**。

```bash
python3 .claude/hooks/devlog-check.py --new     # このブランチで新規の Dev Log を一覧
git cat-file -e origin/main:<path> 2>/dev/null && echo マージ済み  # マージ済みは触らない
```

1. 対象は、`origin/main` に**無い**（未マージの）Dev Log だけ。マージ済みの Dev Log は書き換えない。
2. いちばん古いファイルを残す1つとして選ぶ。
3. 各セクションを統合する: `User Request` / `AI Instruction` / `Plan` は元の依頼を失わないようにまとめる。`Implementation Summary` は最終状態に。`Modified Files` は `git diff --name-only origin/main...HEAD` で作り直す。`Fix Log` は時系列で全部残す。`Verification` は最新の結果。`Roadblocks` は未解決のものを残す。
4. 残りのファイルを `git rm` する。
5. `python3 .claude/hooks/devlog-check.py --file <残したファイル>` で `OK` を確認し、commit する。
