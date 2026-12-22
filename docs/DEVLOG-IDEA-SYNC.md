# Homiary Dev Log / Idea の記録と同期

`docs/dev-logs/` と `docs/ideas/` を Homiary 側の正本として管理し、PR がマージされると `docs/` 配下の Markdown を Obsidian vault の `01 - Projects/Homiary/` へ自動コピーします。転送先は `saku000398/My2ndBrain` です。

## GitHub Actions の設定

`saku000398/homiary` の Settings → Secrets and variables → Actions に、次の Secret を登録します。

| Secret | 用途 |
|---|---|
| `MY2NDBRAIN_TOKEN` | `saku000398/My2ndBrain` の main に contents write できる fine-grained token |

Repository access は `My2ndBrain` のみ、Permissions は `Contents: Read and write` に絞ります。値はチャットやファイルに書きません。Secret が未設定または書込み権限がない場合、同期 workflow は失敗します。

## 保存先

- `docs/**/*.md` → `01 - Projects/Homiary/`（サブフォルダ `dev-logs/`・`ideas/` などはそのまま）

PR マージ時は、その PR で追加・変更した Markdown だけを送ります（同名ファイルは上書き）。手動実行は vault に無いファイルだけを送ります。ソースから削除したファイルは vault から自動削除しません。workflow（`.github/workflows/obsidian-sync.yml`）は `docs/**` を変更した PR がマージされたときに実行されます（直接 push では動きません。Actions の「Run workflow」で手動送信できます）。

## AI Agent の記録

各 Dev Log に `- AI Agent:` を必ず記録します。現在のエージェント名は `Codex` です。別のエージェントで作業する場合は `Claude Code` など実際のエージェント名に置き換え、`unknown` や空欄にしません。

## Notion

Notion の Project と Dev Log 同期は別途 Notion integration の接続が必要です。Notion セットアップスキルと操作ツールが有効になった後、Project page を作成して同期先を設定します。トークンは GitHub Actions Secret に安全に登録し、ファイルやログには出力しません。
