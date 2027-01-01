#!/usr/bin/env python3
"""
Benchmark the trained multilingual receipt parser across:
1. IngCrowd/japanese-receipts-detailed (JP, JPY)
2. urbikn/sroie-datasetv2 + darentang/sroie (Malaysia, MYR)
3. naver-clova-ix/cord-v2 (Restaurant/Retail, IDR/EN)
"""

import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
PREPARED_PATH = ROOT / "ml" / "prepared" / "all_annotations.jsonl"
MODEL_PATH = ROOT / "core" / "receipts" / "learned_receipt_model.json"

with open(MODEL_PATH, "r", encoding="utf-8") as f:
    MODEL = json.load(f)


def normalize_fw(text: str) -> str:
    trans = str.maketrans({
        "０": "0", "１": "1", "２": "2", "３": "3", "４": "4",
        "５": "5", "６": "6", "７": "7", "８": "8", "９": "9",
        "．": ".", "，": ",", "−": "-", "－": "-",
        "￥": "¥", "＄": "$", "％": "%", "＠": "@",
        "（": "(", "）": ")", "：": ":",
    })
    return text.translate(trans)


def compact_cjk_spaces(text: str) -> str:
    return re.sub(r"(?<=[\u3040-\u30ff\u4e00-\u9fff])\s+(?=[\u3040-\u30ff\u4e00-\u9fff])", "", text)


def tokenize(text: str) -> list[str]:
    if not text:
        return []
    cleaned = normalize_fw(text).lower()
    cleaned = re.sub(r"t\d{13}", " <regno> ", cleaned)
    cleaned = re.sub(r"\d{2,4}[-ー]\d{2,4}[-ー]\d{3,4}", " <phone> ", cleaned)
    cleaned = re.sub(r"[¥$€£₩฿]\s*[\d,\.]+", " <money> ", cleaned)
    cleaned = re.sub(r"[\d,\.]+\s*円", " <money> ", cleaned)
    cleaned = re.sub(r"\b\d+\b", " <num> ", cleaned)
    toks = list(re.findall(r"[a-z]{2,}|<[^>]+>", cleaned))
    for seq in re.findall(r"[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+", cleaned):
        if 1 <= len(seq) <= 8:
            toks.append(seq)
        for n in (2, 3):
            if len(seq) >= n:
                for i in range(len(seq) - n + 1):
                    toks.append(seq[i : i + n])
    return list(dict.fromkeys(toks))


def score_line_classes(line: str) -> dict[str, float]:
    toks = tokenize(line)
    scores: dict[str, float] = {}
    for cls, wmap in MODEL["lineClassWeights"].items():
        scores[cls] = sum(wmap.get(t, 0.0) for t in toks)
    return scores


def contains_kw(low: str, kw: str) -> bool:
    if re.search(r"[a-z]", kw) and not re.search(r"[\u3040-\u9fff\uac00-\ud7af]", kw):
        return bool(re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", low))
    return kw in low


def parse_amounts(line: str) -> list[tuple[float, int, str]]:
    masked = normalize_fw(line)
    masked = re.sub(r"t\s*\d{10,14}", " ", masked, flags=re.I)
    masked = re.sub(r"\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日", " ", masked)
    masked = re.sub(r"\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}", " ", masked)
    masked = re.sub(r"\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}", " ", masked)
    masked = re.sub(r"\d{1,2}:\d{2}(?::\d{2})?", " ", masked)
    masked = re.sub(r"\d{2,4}-\d{2,4}-\d{3,4}", " ", masked)
    masked = re.sub(r"\b(?:no\.?|責|tel|fax)\s*\d+\b", " ", masked, flags=re.I)
    masked = re.sub(r"\b\d{7,}\b", " ", masked)
    res: list[tuple[float, int, str]] = []
    pat = re.compile(
        r"(-?)\s*(?:[¥\\$€£₩฿]|rm|rp|s\$|a\$|nt\$|us\$)?\s*(\d{1,3}(?:[.,]\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s*(?:円|원|元|rm))?",
        re.I,
    )
    for m in pat.finditer(masked):
        sign = -1.0 if m.group(1) == "-" else 1.0
        raw_num = m.group(2)
        if re.match(r"^\d{1,3}(?:\.\d{3})+$", raw_num):
            int_part = raw_num.replace(".", "")
        else:
            int_part = raw_num.replace(",", "")
        dec_part = m.group(3)
        after = masked[m.end() :]
        if after.startswith("%") or re.match(r"^\s*(ml|l|g|kg|cc|個|点|枚|本|玉|袋|名|階|丁目|番地|号)", after, re.I):
            continue
        if m.start() > 0 and masked[m.start() - 1] == "@":
            continue
        val = sign * float(f"{int_part}.{dec_part}" if dec_part else int_part)
        if abs(val) > 100_000_000:
            continue
        res.append((val, m.start(), m.group(0).strip()))
    return res


def extract_total(lines: list[str], currency: str) -> float | None:
    total_pos = MODEL["keywords"]["totalPositive"]
    total_strong = set(MODEL["keywords"]["totalStrongExact"])
    total_excl = MODEL["keywords"]["totalExclude"]
    decimal_currency = currency not in ("JPY", "KRW", "IDR")
    candidates: list[tuple[float, float]] = []
    n = len(lines)
    in_tax_summary = False

    for idx, raw_line in enumerate(lines):
        line = compact_cjk_spaces(normalize_fw(raw_line))
        low = line.lower()
        if re.search(r"お買上明細は上記|利用期限|本クーポン|goods sold|thank you|please come again", low) and idx > n * 0.45:
            break
        if re.search(r"gst summary|tax summary|gst analysis|tax code\s*%", low):
            in_tax_summary = True
            continue
        if in_tax_summary and (re.match(r"^(sr|zr|tx|total|a=|gst|tax|\(rm\))", low) or re.search(r"\d+\.\d{2}\s+\d+\.\d{2}", low)):
            continue

        cls_sc = score_line_classes(line)
        amts = parse_amounts(line)
        used_next = False
        if not amts and idx + 1 < n and any(p in low for p in total_pos):
            amts = parse_amounts(lines[idx + 1])
            used_next = True
        if not amts:
            continue

        sc = (idx / max(1, n - 1)) * 2.0
        sc += cls_sc.get("total", 0.0) * 0.7
        sc -= cls_sc.get("subtotal", 0.0) * 0.7
        sc -= cls_sc.get("tax", 0.0) * 0.7
        sc -= cls_sc.get("payment", 0.0) * 0.9

        matched_kw = None
        matched_pos = -1
        for p in total_pos:
            pos_found = low.find(p)
            if pos_found != -1:
                if p.strip() == "計" and any(x in low for x in ("小計", "計点", "外税計", "税合計", "会計伝票")):
                    continue
                if any(x in low for x in ("excluding", "excl.", "excl ")):
                    continue
                matched_kw = p
                matched_pos = pos_found
                sc += 7.5 if p in total_strong else 4.5
                break

        for ex in total_excl:
            if contains_kw(low, ex):
                if ex in ("gst", "sst", "vat") and any(k in low for k in ("total incl", "total (incl", "inc.gst", "inclusive", "incluslve", "税込")):
                    continue
                if ex == "discount" and ("after discount" in low or "net total" in low):
                    continue
                if matched_kw and low.find(ex) > matched_pos + len(matched_kw) + 12:
                    continue
                sc -= 8.0

        if used_next:
            sc -= 0.5

        pos_amts = [a for a in amts if a[0] > 0]
        if not pos_amts:
            continue

        chosen = None
        if matched_pos >= 0 and not used_next:
            after_amts = [a for a in pos_amts if a[1] >= matched_pos]
            if after_amts:
                chosen = next((a for a in after_amts if "." in a[2]), after_amts[0]) if decimal_currency else after_amts[0]
        if chosen is None:
            if decimal_currency:
                dec_amts = [a for a in pos_amts if "." in a[2]]
                chosen = dec_amts[-1] if dec_amts else pos_amts[-1]
            else:
                chosen = pos_amts[-1]

        if decimal_currency:
            sc += 2.5 if "." in chosen[2] else -4.5

        if matched_kw or sc > 3.0:
            candidates.append((sc, chosen[0]))

    if candidates:
        candidates.sort(key=lambda x: (x[0], x[1]), reverse=True)
        return candidates[0][1]
    return None


def main() -> None:
    if not PREPARED_PATH.exists():
        print("Run preprocess_datasets.py first.")
        return

    records = [json.loads(line) for line in open(PREPARED_PATH, encoding="utf-8") if line.strip()]
    jp = [r for r in records if r["source"] == "IngCrowd/japanese-receipts-detailed"]
    sroie_v2 = [r for r in records if r["source"] == "urbikn/sroie-datasetv2"]
    sroie_hf = [r for r in records if r["source"] == "darentang/sroie" and r.get("split_origin") == "test"]
    cord_test = [r for r in records if r["source"] == "naver-clova-ix/cord-v2" and r.get("split_origin") == "test"]

    def eval_group(name: str, items: list[dict[str, Any]], get_lines, get_gt, currency: str) -> None:
        ok, total_n = 0, 0
        for rec in items:
            gt = get_gt(rec)
            if gt is None:
                continue
            total_n += 1
            pred = extract_total(get_lines(rec), currency)
            if pred is not None and abs(pred - gt) <= (0.05 if currency == "MYR" else 1.0):
                ok += 1
        pct = (ok / total_n * 100.0) if total_n else 0.0
        print(f"  {name:<38}: {ok}/{total_n} ({pct:.1f}%)")

    def gt_num(s: str | None) -> float | None:
        if not s:
            return None
        amts = parse_amounts(str(s))
        return max((a[0] for a in amts if a[0] > 0), default=None)

    def cluster_sroie_boxes(ocr_lines: list[dict[str, Any]]) -> list[str]:
        boxes = []
        for ol in ocr_lines:
            quad = ol.get("quad") or []
            txt = (ol.get("text") or "").strip()
            if not txt or len(quad) != 8:
                continue
            xs = [quad[0], quad[2], quad[4], quad[6]]
            ys = [quad[1], quad[3], quad[5], quad[7]]
            boxes.append((sum(ys) / 4.0, min(xs), max(1, max(ys) - min(ys)), txt))
        if not boxes:
            return [x.get("text", "") for x in ocr_lines if x.get("text")]
        boxes.sort(key=lambda b: (b[0], b[1]))
        heights = sorted(b[2] for b in boxes)
        med_h = heights[len(heights) // 2] if heights else 12
        tol = max(med_h * 0.6, 5.0)
        rows: list[list[tuple[float, int, int, str]]] = []
        for b in boxes:
            if rows:
                avg_y = sum(x[0] for x in rows[-1]) / len(rows[-1])
                if abs(b[0] - avg_y) <= tol:
                    rows[-1].append(b)
                    continue
            rows.append([b])
        lines = []
        for row in rows:
            row.sort(key=lambda x: x[1])
            joined = " ".join(x[3] for x in row).strip()
            if joined:
                lines.append(joined)
        return lines

    print("=== MULTILINGUAL BENCHMARK RESULTS ===")
    eval_group(
        "IngCrowd/japanese-receipts-detailed",
        jp,
        lambda r: [x.get("text", "") for x in r.get("regions", []) if x.get("text")],
        lambda r: gt_num((r.get("fields") or {}).get("total")),
        "JPY",
    )
    eval_group(
        "urbikn/sroie-datasetv2 (sample)",
        sroie_v2,
        lambda r: cluster_sroie_boxes(r.get("ocr_lines", [])),
        lambda r: gt_num((r.get("fields") or {}).get("total")),
        "MYR",
    )
    eval_group(
        "darentang/sroie (test split)",
        sroie_hf,
        lambda r: [x.get("text", "") for x in r.get("ocr_lines", []) if x.get("text")],
        lambda r: gt_num((r.get("fields") or {}).get("total")),
        "MYR",
    )
    eval_group(
        "naver-clova-ix/cord-v2 (test split)",
        cord_test,
        lambda r: [x.get("text", "") for x in r.get("ocr_lines", []) if x.get("text")],
        lambda r: gt_num(((r.get("fields") or {}).get("total") or {}).get("total_price")),
        "IDR",
    )


if __name__ == "__main__":
    main()
