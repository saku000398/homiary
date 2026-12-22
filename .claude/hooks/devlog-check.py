#!/usr/bin/env python3
"""Dev Log の書き漏れ・形式不備を検出する（Claude Code の Stop Hook と手動チェック兼用）。

役割は「検出と強制」だけ。Dev Log の中身を書くのは /devlog スキル（人間 / AI）、
Notion・Obsidian への送信は GitHub Actions が担う。この Hook は何も送信しない。

使い方:
  Stop Hook      : 標準入力に Claude Code の JSON が渡される（引数なし）。問題があれば
                   標準エラーに理由を出して終了コード 2（= 停止をブロックし、Claude に差し戻す）。
  手動チェック   : python3 .claude/hooks/devlog-check.py --file <Dev Log のパス>...
                   問題があれば終了コード 1。
  新規の一覧     : python3 .claude/hooks/devlog-check.py --new
                   ベースブランチ（origin/main）に無い、このブランチで新規の Dev Log を一覧する（統合の対象を探す）。

検査の対象:
  作業ツリーの変更と、未 push のコミット（upstream、無ければ origin/main との差）。
  Dev Log 自体・ロックファイル等（devlog.config.json の exempt*）を除く変更があるのに
  Dev Log が含まれていなければ NG。含まれている Dev Log は、命名・見出し・メタデータを検査する。

Obsidian 連携: devlog.config.json の obsidian.since 以降の日時を持つ Dev Log は、先頭の YAML frontmatter（tags）と
  `# Dev Log:` 直後の `## Related Notes`（1行目はプロジェクトの MOC リンク）も検査する。
  使用中のタグの一覧: python3 .claude/hooks/devlog-check.py --tags

上限: devlog.config.json の maxNewDevlogs（既定 0 = 無効）を超える数の Dev Log を、ブランチで新規に
  追加するとブロックする。似た修正の繰り返しで Dev Log が増えるのを防ぐ。

緊急回避: 環境変数 SKIP_DEVLOG_CHECK=1。
設定: 同じフォルダの devlog.config.json（リポジトリごとの命名規則・見出し）。
"""
from __future__ import annotations

import fnmatch
import json
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIG: dict = json.loads((HERE / "devlog.config.json").read_text(encoding="utf-8"))

MAX_COMMITS = 50  # これを超える差は「長く続いたブランチ」とみなし、コミット側の検査を省く


def git(root: str, *args: str) -> tuple[int, str]:
    r = subprocess.run(
        ["git", *args], cwd=root, capture_output=True, text=True, encoding="utf-8", errors="replace"
    )
    return r.returncode, r.stdout


# ---------------------------------------------------------------- 変更の収集

def worktree_changes(root: str) -> dict[str, str]:
    rc, out = git(root, "status", "--porcelain=v1", "-z", "-uall")
    if rc != 0:
        return {}
    items = out.split("\0")
    res: dict[str, str] = {}
    i = 0
    while i < len(items):
        entry = items[i]
        i += 1
        if len(entry) < 4:
            continue
        xy, path = entry[:2], entry[3:]
        if "R" in xy or "C" in xy:
            i += 1  # 改名・複製は次の要素が元のパス
        res[path] = "D" if "D" in xy else "M"
    return res


def base_ref(root: str) -> str | None:
    if git(root, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")[0] == 0:
        return "@{u}"
    for cand in CONFIG.get("baseRefs", ["origin/main", "origin/master", "main", "master"]):
        if git(root, "rev-parse", "--verify", "--quiet", cand)[0] == 0:
            return cand
    return None


def unpushed_changes(root: str) -> dict[str, str]:
    base = base_ref(root)
    if base is None:
        return {}
    rc, out = git(root, "rev-list", "--no-merges", f"{base}..HEAD")
    shas = out.split()
    if rc != 0 or not shas or len(shas) > MAX_COMMITS:
        return {}
    res: dict[str, str] = {}
    for sha in shas:
        _, names = git(root, "diff-tree", "--root", "--no-commit-id", "--name-status", "-r", "-M", sha)
        for line in names.splitlines():
            parts = line.split("\t")
            if len(parts) < 2:
                continue
            res[parts[-1]] = "D" if parts[0].startswith("D") else "M"
    return res


def new_devlogs(root: str) -> list[str] | None:
    """ベースブランチに無い、新規追加の Dev Log（コミット済み + 作業ツリー）。基準が無ければ None。"""
    base = None
    for cand in CONFIG.get("capBaseRefs", ["origin/main", "origin/master", "main", "master"]):
        if git(root, "rev-parse", "--verify", "--quiet", cand)[0] == 0:
            base = cand
            break
    if base is None:
        return None
    found: set[str] = set()
    rc, out = git(root, "diff", "--name-status", "--diff-filter=A", "-M", f"{base}...HEAD")
    if rc == 0:
        for line in out.splitlines():
            parts = line.split("\t")
            if len(parts) >= 2:
                found.add(parts[-1])
    rc, out = git(root, "status", "--porcelain=v1", "-z", "-uall")
    if rc == 0:
        items = out.split("\0")
        i = 0
        while i < len(items):
            entry = items[i]
            i += 1
            if len(entry) < 4:
                continue
            xy, path = entry[:2], entry[3:]
            if "R" in xy or "C" in xy:
                i += 1
            if xy == "??" or xy[0] == "A":
                found.add(path)
    return sorted(p for p in found if is_devlog_file(p) and (Path(root) / p).is_file())


# ---------------------------------------------------------------- 分類

def is_devlog_area(path: str) -> bool:
    return path.startswith(CONFIG["dir"].rstrip("/") + "/")


def is_devlog_file(path: str) -> bool:
    return (
        is_devlog_area(path)
        and path.endswith(".md")
        and "/" not in path[len(CONFIG["dir"].rstrip("/")) + 1 :]
        and Path(path).name not in CONFIG.get("ignoreNames", [])
    )


def is_exempt(path: str) -> bool:
    if is_devlog_area(path):
        return True
    if any(path.startswith(p) for p in CONFIG.get("exemptPrefixes", [])):
        return True
    name = Path(path).name
    return any(fnmatch.fnmatch(name, g) or fnmatch.fnmatch(path, g) for g in CONFIG.get("exemptGlobs", []))


# ---------------------------------------------------------------- Dev Log の検査

def split_sections(text: str) -> dict[str, str]:
    """`## 見出し` ごとの本文。キーは見出し文字列。"""
    sections: dict[str, str] = {}
    current: str | None = None
    buf: list[str] = []
    for line in text.splitlines():
        m = re.match(r"^##\s+(.+?)\s*$", line)
        if m:
            if current is not None:
                sections[current] = "\n".join(buf).strip()
            current, buf = m.group(1), []
        elif current is not None:
            buf.append(line)
    if current is not None:
        sections[current] = "\n".join(buf).strip()
    return sections


def find_section(sections: dict[str, str], want) -> tuple[str, str] | None:
    """want は文字列、または別名の配列。見出しは前方一致で探す。"""
    wants = [want] if isinstance(want, str) else list(want)
    for w in wants:
        for head, body in sections.items():
            if head == w or head.startswith(w):
                return head, body
    return None


def parse_meta(text: str) -> dict[str, str]:
    meta: dict[str, str] = {}
    for m in re.finditer(r"^\s*-\s*([^:：\n]+?)\s*[:：]\s*(.*)$", text, re.M):
        meta.setdefault(m.group(1).strip(), m.group(2).strip())
    return meta


# ---------------------------------------------------------------- Obsidian 用メタデータ

FRONTMATTER = re.compile(r"\A---[ \t]*\r?\n(.*?)^---[ \t]*(?:\r?\n|\Z)", re.S | re.M)


def parse_tags(block: str) -> list[str]:
    """frontmatter の tags。`tags: [a, b]` と `- a` の箇条書きの両方を読む。"""
    m = re.search(r"^tags:[ \t]*(.*)$((?:\r?\n[ \t]*-.*)*)", block, re.M)
    if not m:
        return []
    inline = m.group(1).strip().strip("[]")
    items = inline.split(",") if inline else re.findall(r"^[ \t]*-(.*)$", m.group(2), re.M)
    return [t.strip().strip("'\"") for t in items if t.strip()]


def kebab(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def obsidian_required(name: str) -> bool:
    conf = CONFIG.get("obsidian")
    stamp = re.match(r"\d{12}", name)
    return bool(conf) and (stamp is None or stamp.group(0) >= conf.get("since", ""))


def validate_obsidian(text: str) -> list[str]:
    project = CONFIG["obsidian"]["project"]
    problems: list[str] = []
    fm = FRONTMATTER.match(text)
    if not fm:
        problems.append("ファイルの先頭（空行・BOM 無し）に YAML frontmatter（`---` / `tags:` / `---`）がありません")
    else:
        tags = parse_tags(fm.group(1))
        if not 1 <= len(tags) <= 3:
            problems.append(f"frontmatter の tags は 1〜3 個にする（現在: {len(tags)} 個）")
        banned = set(CONFIG["obsidian"].get("bannedTags", [])) | {kebab(project)}
        for tag in tags:
            if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", tag):
                problems.append(f"タグ `{tag}` が kebab-case ではありません")
            elif tag in banned:
                problems.append(f"タグ `{tag}` は使わない（汎用語・プロジェクト名は不可）")

    body = text[fm.end() :] if fm else text.lstrip("\ufeff")
    lines = [ln.strip() for ln in body.splitlines() if ln.strip()]
    if len(lines) < 2 or lines[1] != "## Related Notes":
        problems.append("`# Dev Log: {title}` の直後に `## Related Notes` がありません")
    else:
        # f-string の中で外側と同じ引用符を使うと Python 3.11 以前で構文エラーになるので、先に変数へ出す
        moc = CONFIG["obsidian"]["mocNote"]
        link = f"- プロジェクト: [[01 - Projects/{project}/{moc}.md|{project}]]"
        if len(lines) < 3 or lines[2] != link:
            problems.append(f"`## Related Notes` の1行目は `{link}` にする")
    return problems


def used_tags(root: str) -> dict[str, int]:
    counts: dict[str, int] = {}
    for path in sorted((Path(root) / CONFIG["dir"]).glob("*.md")):
        if path.name in CONFIG.get("ignoreNames", []):
            continue
        fm = FRONTMATTER.match(path.read_text(encoding="utf-8", errors="replace"))
        for tag in parse_tags(fm.group(1)) if fm else []:
            counts[tag] = counts.get(tag, 0) + 1
    return counts


def validate(root: str, rel: str) -> list[str]:
    problems: list[str] = []
    path = Path(root) / rel
    if not path.is_file():
        return problems
    name = path.name
    if not re.match(CONFIG["filenameRegex"], name):
        problems.append(
            f"ファイル名が規則に合いません（{CONFIG['filenameExample']}。英語の kebab-case。日本語・スペース不可）"
        )
    text = path.read_text(encoding="utf-8", errors="replace")
    if obsidian_required(name):
        problems.extend(validate_obsidian(text))
    fm = FRONTMATTER.match(text.lstrip("\ufeff"))
    body = text.lstrip("\ufeff")[fm.end() :] if fm else text.lstrip("\ufeff")
    first = next((ln for ln in body.splitlines() if ln.strip()), "")
    if not re.match(CONFIG["titleRegex"], first):
        problems.append(f"1行目の見出しが規則に合いません（期待: /{CONFIG['titleRegex']}/）")

    sections = split_sections(text)
    for want in CONFIG.get("requiredHeadings", []):
        if find_section(sections, want) is None:
            label = want if isinstance(want, str) else " / ".join(want)
            problems.append(f"見出し `## {label}` がありません（見出し名は変えない）")
    for want in CONFIG.get("nonEmptySections", []):
        hit = find_section(sections, want)
        if hit is not None and hit[1].strip(" \n-*") == "":
            problems.append(f"`## {hit[0]}` が空です（無ければ「なし」と書く）")
    min_chars = CONFIG.get("minBodyChars")
    if min_chars and len(re.sub(r"\s", "", text)) < min_chars:
        problems.append(f"本文が短すぎます（{min_chars}文字以上）")

    meta = parse_meta(text)
    for key in CONFIG.get("metadataKeys", []):
        if key not in meta:
            problems.append(f"メタデータ `- {key}:` がありません")
    for key in CONFIG.get("metadataRequired", []):
        if key in meta and not meta[key]:
            problems.append(f"メタデータ `- {key}:` が空です")
    for key, allowed in CONFIG.get("metadataAllowed", {}).items():
        if meta.get(key) and meta[key] not in allowed:
            problems.append(f"`- {key}:` は {' / '.join(allowed)} のいずれか（現在: {meta[key]}）")
    for key, value in CONFIG.get("metadataEquals", {}).items():
        if meta.get(key) and meta[key] != value:
            problems.append(f"`- {key}:` は `{value}` にする（現在: {meta[key]}）")
    for key, pattern in CONFIG.get("metadataPatterns", {}).items():
        if meta.get(key) and not re.match(pattern, meta[key]):
            problems.append(f"`- {key}:` の形式が違います（現在: {meta[key]}）")

    for rule in CONFIG.get("requiredText", []):
        if not re.search(rule["pattern"], text, re.M):
            problems.append(rule["message"])

    index = CONFIG.get("indexFile")
    if index:
        idx = Path(root) / index
        if not idx.is_file() or name not in idx.read_text(encoding="utf-8", errors="replace"):
            problems.append(f"{index} の一覧に `{name}` がありません（一覧にも足す）")
    return problems


# ---------------------------------------------------------------- 入口

def run_files(files: list[str]) -> int:
    root = os.getcwd()
    bad = 0
    for f in files:
        rel = os.path.relpath(os.path.abspath(f), root)
        problems = validate(root, rel)
        if problems:
            bad += 1
            print(f"NG  {rel}")
            for p in problems:
                print(f"    - {p}")
        else:
            print(f"OK  {rel}")
    return 1 if bad else 0


def run_hook() -> int:
    if os.environ.get("SKIP_DEVLOG_CHECK") == "1":
        return 0
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError:
        payload = {}
    if payload.get("stop_hook_active"):
        return 0  # 差し戻しの途中で再度ブロックして無限ループにしない

    start = payload.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
    rc, top = git(start, "rev-parse", "--show-toplevel")
    if rc != 0:
        return 0
    root = top.strip()

    changes = {**unpushed_changes(root), **worktree_changes(root)}
    work = sorted(p for p, st in changes.items() if not is_exempt(p))

    lines: list[str] = []

    # 上限（ブランチで新規に増えた Dev Log の数）。0 または未設定なら無効
    cap = int(CONFIG.get("maxNewDevlogs", 0) or 0)
    if cap > 0:
        added = new_devlogs(root)
        if added is not None and len(added) > cap:
            lines.append(f"このブランチで新規に追加された Dev Log が {len(added)} 件あり、上限（{cap} 件）を超えています:")
            lines.extend(f"  - {p}" for p in added)
            lines.append(
                "  → 新しい Dev Log を増やさないでください。同じ目的のやり直しは、まだ commit していなければ既存の Dev Log の "
                "`## Fix Log` に追記します。すでに commit 済みなら、未マージの Dev Log を1つに統合し（`/devlog` スキルの「統合」手順。"
                "`python3 .claude/hooks/devlog-check.py --new` で一覧）、不要になったものを `git rm` して commit します。"
            )

    if work:
        devlogs = sorted(p for p, st in changes.items() if is_devlog_file(p) and st != "D")
        devlogs = [p for p in devlogs if (Path(root) / p).is_file()]
        shown = ", ".join(work[:6]) + (f" ほか{len(work) - 6}件" if len(work) > 6 else "")
        if not devlogs:
            lines.append(f"Dev Log がありません。変更: {shown}")
            lines.append(
                f"  → `{CONFIG.get('skill', '/devlog')}` スキルで {CONFIG['dir']}/{CONFIG['filenameExample']} を作成し、"
                "実装内容・変更ファイル・検証結果を書いてから終了してください。"
            )
        else:
            for rel in devlogs:
                problems = validate(root, rel)
                if problems:
                    lines.append(f"{rel} に不備があります:")
                    lines.extend(f"  - {p}" for p in problems)
    if not lines:
        return 0

    sys.stderr.write(
        "[devlog-check] Dev Log の書き漏れ・不備を検出したため、終了をブロックしました。\n"
        + "\n".join(lines)
        + "\n"
        + CONFIG.get("footer", "（commit 済みの Dev Log への追記は不可。commit 後の追加作業は新しい Dev Log を作る。ただし未マージの Dev Log の統合と、同じ目的のやり直しの Fix Log への追記は可。）")
        + "\n（意図的に不要な場合のみ SKIP_DEVLOG_CHECK=1 で回避できる）\n"
    )
    return 2


def main() -> int:
    argv = sys.argv[1:]
    if argv and argv[0] == "--file":
        return run_files(argv[1:])
    if argv and argv[0] == "--tags":
        root = git(os.getcwd(), "rev-parse", "--show-toplevel")[1].strip() or os.getcwd()
        counts = used_tags(root)
        for tag, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
            print(f"{n:4d}  {tag}")
        if not counts:
            print("使用中のタグはありません")
        return 0
    if argv and argv[0] == "--new":
        root = git(os.getcwd(), "rev-parse", "--show-toplevel")[1].strip() or os.getcwd()
        added = new_devlogs(root)
        if added is None:
            print("ベースブランチ（origin/main など）が見つかりません")
            return 1
        cap = int(CONFIG.get("maxNewDevlogs", 0) or 0)
        print(f"このブランチで新規の Dev Log: {len(added)} 件（上限 {cap or '無し'}）")
        for p in added:
            print(f"  {p}")
        return 0
    return run_hook()


if __name__ == "__main__":
    sys.exit(main())
