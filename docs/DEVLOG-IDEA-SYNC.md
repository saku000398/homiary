# Homiary Dev Log / Idea の記録と同期

`docs/dev-logs/` と `docs/ideas/` を Homiary 側の正本として管理し、main に push された Markdown を Obsidian vault の `01 - Projects/Homiary/` へ自動コピーします。転送先は `saku000398/My2ndbrain` です。

## GitHub Actions の設定

`saku000398/homiary` の Settings → Secrets and variables → Actions に、次の Secret を登録します。

| Secret | 用途 |
|---|---|
| `MY2NDBRAIN_TOKEN` | `saku000398/My2ndbrain` の main に contents write できる fine-grained token |

Repository access は `My2ndbrain` のみ、Permissions は `Contents: Read and write` に絞ります。値はチャットやファイルに書きません。Secret が未設定または書込み権限がない場合、同期 workflow は失敗します。

## 保存先

- `docs/dev-logs/*.md` → `01 - Projects/Homiary/Dev Logs/`
- `docs/ideas/*.md` → `01 - Projects/Homiary/Ideas/`

同期は同名ファイルを上書きし、新しいファイルを追加します。ソースから削除したファイルは vault から自動削除しません。workflow は `main` への push 時に対象 Markdown が変わった場合だけ実行されます。

## AI Agent の記録

各 Dev Log に `- AI Agent:` を必ず記録します。現在のエージェント名は `Codex` です。別のエージェントで作業する場合は `Claude Code` など実際のエージェント名に置き換え、`unknown` や空欄にしません。

## Notion

Notion の Project と Dev Log 同期は別途 Notion integration の接続が必要です。Notion セットアップスキルと操作ツールが有効になった後、Project page を作成して同期先を設定します。トークンは GitHub Actions Secret に安全に登録し、ファイルやログには出力しません。
