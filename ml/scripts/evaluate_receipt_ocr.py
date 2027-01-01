#!/usr/bin/env python3
"""
Benchmark & evaluate the dataset-learned multilingual receipt parser
across all annotated receipts in `/ml/prepared/all_annotations.jsonl`.

Reconstructs realistic line-aligned OCR text from bounding boxes (`regions`
for IngCrowd/japanese-receipts-detailed and `ocr_lines` quads for SROIE),
runs the exact algorithm mirrored in `server/receiptParser.ts`, and prints
accuracy metrics for total, date, currency, store name, and line items.
"""

import json
import math
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
PREPARED_PATH = ROOT / "ml" / "prepared" / "all_annotations.jsonl"
MODEL_PATH = ROOT / "core" / "receipts" / "learned_receipt_model.json"


def load_model() -> dict:
    with open(MODEL_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def normalize_num_str(raw: str) -> str:
    # Full-width digits/punctuation -> ASCII (preserve katakana prolonged mark 'ー' \u30fc)
    trans = str.maketrans("０１２３４５６７８９．，−－￥", "0123456789.,--¥")
    return raw.translate(trans)


def tokenize_for_stats(text: str) -> list[str]:
    if not text:
        return []
    lower = normalize_num_str(text).lower()
    cleaned = re.sub(r"t\d{13}", " <regno> ", lower)
    cleaned = re.sub(r"\d{2,4}[-]\d{2,4}[-]\d{3,4}", " <phone> ", cleaned)
    cleaned = re.sub(r"[¥$€£₩฿]\s*[\d,\.]+", " <money> ", cleaned)
    cleaned = re.sub(r"[\d,\.]+\s*円", " <money> ", cleaned)
    cleaned = re.sub(r"\b\d+\b", " <num> ", cleaned)
    tokens: list[str] = []
    tokens.extend(re.findall(r"[a-z]{2,}|<[^>]+>", cleaned))
    for seq in re.findall(r"[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+", cleaned):
        if 1 <= len(seq) <= 8:
            tokens.append(seq)
        for n in (2, 3):
            if len(seq) >= n:
                for i in range(len(seq) - n + 1):
                    tokens.append(seq[i : i + n])
    return list(dict.fromkeys(tokens))


def score_line_class(line: str, model: dict) -> dict[str, float]:
    toks = tokenize_for_stats(line)
    scores: dict[str, float] = {}
    for cls, weights in model.get("lineClassWeights", {}).items():
        scores[cls] = sum(weights.get(t, 0.0) for t in toks)
    return scores


def compact_cjk_spaces(text: str) -> str:
    # Collapse single spaces between CJK/Kana characters e.g. "合 計" -> "合計", "小 計 額" -> "小計額"
    return re.sub(r"(?<=[\u3040-\u30ff\u4e00-\u9fff])\s+(?=[\u3040-\u30ff\u4e00-\u9fff])", "", text)


def cluster_boxes_to_lines(boxes: list[dict[str, Any]]) -> list[str]:
    """
    Cluster OCR boxes by vertical center so left-aligned labels and right-aligned
    numbers on the same horizontal row stay on a single line.
    """
    valid = [b for b in boxes if (b.get("text") or "").strip()]
    if not valid:
        return []
    valid.sort(key=lambda b: (b["y"], b["x"]))
    heights = sorted(b["h"] for b in valid if 0 < b["h"] < 200)
    median_h = heights[len(heights) // 2] if heights else 2.0
    # Percent-based boxes (0-100) vs pixel boxes (e.g. >100)
    max_y = max(b["y"] for b in valid)
    if max_y <= 105:
        tol = min(max(median_h * 0.52, 0.45), 1.35)
    else:
        tol = max(median_h * 0.62, 4.0)

    rows: list[list[dict]] = []
    for b in valid:
        placed = False
        if rows:
            last_row = rows[-1]
            avg_y = sum(x["y"] for x in last_row) / len(last_row)
            if abs(b["y"] - avg_y) <= tol:
                last_row.append(b)
                placed = True
        if not placed:
            rows.append([b])

    lines: list[str] = []
    for row in rows:
        row.sort(key=lambda b: b["x"])
        joined = " ".join(b["text"].strip() for b in row)
        joined = re.sub(r"\s+", " ", joined).strip()
        if joined:
            lines.append(joined)

    # Auto-orient upside-down receipts (e.g. お釣り/合計 at top, 電話/登録番号 at bottom)
    if len(lines) >= 5:
        top_txt = "\n".join(lines[:3])
        bot_txt = "\n".join(lines[-3:])
        top_is_footer = bool(re.search(r"お釣り|お預り|合計\s*[¥￥\d]|thank you", top_txt, re.IGNORECASE))
        bot_is_header = bool(re.search(r"登録番号|電話|tel[:：\s]|領収証|tax invoice", bot_txt, re.IGNORECASE))
        if top_is_footer and bot_is_header:
            lines.reverse()

    return lines


def detect_currency(full_text: str, model: dict) -> str:
    lower = normalize_num_str(full_text).lower()
    scores: dict[str, float] = {}
    for code, sig in model.get("currencySignals", {}).items():
        sc = 0.0
        for sym in sig.get("symbols", []):
            if len(sym) == 1:
                sc += lower.count(sym) * 2.5
            else:
                if re.search(rf"(?<![a-z]){re.escape(sym)}(?![a-z])", lower):
                    sc += 4.0
        for ctx in sig.get("context", []):
            if ctx in lower:
                sc += 3.0
        scores[code] = sc

    if scores.get("JPY", 0) > 0 and scores.get("CNY", 0) > scores.get("JPY", 0) * 1.2:
        pass
    elif any(k in lower for k in ("消費税", "お預り", "円", "領収証", "軽減税率")):
        scores["JPY"] = scores.get("JPY", 0) + 6.0

    best_code = "JPY"
    best_score = -1.0
    for code, sc in scores.items():
        if sc > best_score:
            best_score = sc
            best_code = code
    return best_code if best_score > 0 else "JPY"


def parse_amount_tokens(text: str, currency: str) -> list[tuple[float, int, str]]:
    norm = normalize_num_str(text)
    masked = re.sub(r"t\d{13}", " ", norm, flags=re.IGNORECASE)
    masked = re.sub(r"\d{4}[/-]\d{1,2}[/-]\d{1,2}", " ", masked)
    masked = re.sub(r"\d{1,2}[/-]\d{1,2}[/-]\d{2,4}", " ", masked)
    masked = re.sub(r"\d{1,2}:\d{2}(?::\d{2})?", " ", masked)
    masked = re.sub(r"\d{2,4}-\d{2,4}-\d{3,4}", " ", masked)
    masked = re.sub(r"\b\d{7,}\b", " ", masked)

    results: list[tuple[float, int, str]] = []
    pattern = re.compile(
        r"([\-−]?)\s*(?:[¥$€£₩฿]|rm|s\$|a\$|nt\$|us\$)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s*(?:円|원|元|rm))?",
        re.IGNORECASE,
    )
    for m in pattern.finditer(masked):
        sign = -1.0 if m.group(1) in ("-", "−") else 1.0
        int_part = m.group(2).replace(",", "")
        dec_part = m.group(3)
        raw_full = m.group(0).strip()
        end_idx = m.end()
        after = masked[end_idx : end_idx + 2]
        if after.startswith("%") or after.startswith("％"):
            continue
        if re.match(r"^\s*(ml|l|g|kg|cc|個|点|枚|本|玉|袋|名|階|丁目|番地|号)", masked[end_idx:], re.IGNORECASE):
            continue
        before = masked[max(0, m.start() - 1) : m.start()]
        if before == "@":
            continue
        val_str = f"{int_part}.{dec_part}" if dec_part else int_part
        try:
            val = sign * float(val_str)
        except ValueError:
            continue
        if abs(val) > 10_000_000:
            continue
        results.append((val, m.start(), raw_full))
    return results


def parse_date(lines: list[str], currency: str) -> str | None:
    text = normalize_num_str("\n".join(lines))

    m_era = re.search(r"令和\s*(\d{1,2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日", text)
    if m_era:
        yr = 2018 + int(m_era.group(1))
        mo, dy = int(m_era.group(2)), int(m_era.group(3))
        if 1 <= mo <= 12 and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"

    m_cjk = re.search(r"(20\d{2}|19\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日", text)
    if m_cjk:
        yr, mo, dy = int(m_cjk.group(1)), int(m_cjk.group(2)), int(m_cjk.group(3))
        if 1 <= mo <= 12 and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"

    m_iso = re.search(r"(20\d{2}|19\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})", text)
    if m_iso:
        yr, mo, dy = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
        if 1 <= mo <= 12 and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"

    ordered_lines = sorted(
        lines,
        key=lambda l: 0 if re.search(r"date|日付|日時|issued", l, re.IGNORECASE) else 1,
    )
    prefer_dmy = currency in ("MYR", "EUR", "GBP", "AUD", "SGD", "THB")
    for line in ordered_lines:
        ln = normalize_num_str(line)
        m4 = re.search(r"(\d{1,2})[/\-.](\d{1,2})[/\-.](20\d{2}|19\d{2})", ln)
        if m4:
            a, b, yr = int(m4.group(1)), int(m4.group(2)), int(m4.group(3))
            if a > 12 and 1 <= b <= 12:
                return f"{yr:04d}-{b:02d}-{a:02d}"
            if b > 12 and 1 <= a <= 12:
                return f"{yr:04d}-{a:02d}-{b:02d}"
            if 1 <= a <= 31 and 1 <= b <= 12 and prefer_dmy:
                return f"{yr:04d}-{b:02d}-{a:02d}"
            if 1 <= a <= 12 and 1 <= b <= 31:
                return f"{yr:04d}-{a:02d}-{b:02d}"

        m2 = re.search(r"(?<!\d)(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})(?!\d)", ln)
        if m2:
            a, b, y2 = int(m2.group(1)), int(m2.group(2)), int(m2.group(3))
            yr = 2000 + y2
            if a > 12 and 1 <= b <= 12 and 10 <= y2 <= 40:
                return f"{yr:04d}-{b:02d}-{a:02d}"
            if 1 <= a <= 31 and 1 <= b <= 12 and prefer_dmy and 10 <= y2 <= 40:
                return f"{yr:04d}-{b:02d}-{a:02d}"
            if 1 <= a <= 12 and 1 <= b <= 31 and 10 <= y2 <= 40:
                return f"{yr:04d}-{a:02d}-{b:02d}"

        months = {
            "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
            "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
        }
        m_mon = re.search(
            r"\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,]+(20\d{2})\b",
            ln,
            re.IGNORECASE,
        )
        if m_mon:
            dy, mo, yr = int(m_mon.group(1)), months[m_mon.group(2).lower()], int(m_mon.group(3))
            if 1 <= dy <= 31:
                return f"{yr:04d}-{mo:02d}-{dy:02d}"

    return None


def parse_store_name(lines: list[str], model: dict) -> str:
    kw = model["keywords"]
    bad_tokens = kw["storeBadTokens"]
    good_suffixes = kw["storeGoodSuffixes"]

    best_line = ""
    best_score = -999.0
    top_limit = max(3, min(10, int(len(lines) * 0.45)))

    for idx, line in enumerate(lines[:top_limit]):
        clean = line.strip()
        # Strip inline phone / registration fragments if appended to store line
        clean = re.sub(r"\s*(?:TEL|電話|FAX)[:：\s]*\d[\d\-]+.*$", "", clean, flags=re.IGNORECASE).strip()
        clean = re.sub(r"\s+\d{2,4}-\d{2,4}-\d{3,4}.*$", "", clean).strip()
        clean = re.sub(r"\s+登録番号[:：\s]*T?\d+.*$", "", clean).strip()
        if len(clean) < 2:
            continue
        low = clean.lower()

        # Stop header scan once invoice-meta / customer bill-to / item table begins
        if re.search(r"\b(tax invoice|simplified tax invoice|cash bill|bill to|invoice no|receipt#|description)\b", low):
            break
        if re.match(r"^[\d\W_]+$", clean):
            continue
        if re.search(r"^\*{2,}|^={2,}|^-{2,}", clean):
            continue
        if re.search(r"\b(tel|fax|roc|gst|sst|date|time|cashier)\b", low):
            continue
        if re.search(r"(電話|登録番号|事業者|領収証|領収書|レシート|〒\d{3})", clean):
            continue
        if re.search(r"\d{4}年\d{1,2}月\d{1,2}日|\d{2}/\d{2}/\d{2,4}", clean):
            continue

        # Strong position prior: line 0/1 is usually store_name, line 2+ often branch_name
        sc = 7.5 - idx * 2.0
        cls_scores = score_line_class(clean, model)
        sc += cls_scores.get("store", 0.0) * 0.5
        sc -= cls_scores.get("meta", 0.0) * 0.8

        for bad in bad_tokens:
            if bad in low:
                sc -= 6.0
        for suf in good_suffixes:
            if suf in low:
                # Corporate legal suffixes (SDN BHD, 会社) are stronger store signals than bare "店" (branch)
                if suf in ("sdn bhd", "sdn. bhd", "enterprise", "trading", "marketing", "ltd", "inc"):
                    sc += 5.5
                elif suf == "店":
                    sc += 0.5
                else:
                    sc += 2.5

        if re.search(r"\b(no\.?\s*\d+|jalan|lot\s+\d+|street|ave|road|bandar|taman|johor|selangor)\b", low):
            sc -= 6.0
        if re.search(r"(県|市|区|町|丁目|番地|\d+-\d+-\d+)", clean) and idx > 0:
            sc -= 4.5
        if idx == 0 and len(lines) > 2 and any("sdn" in l.lower() or "bhd" in l.lower() for l in lines[1:4]):
            if not any(suf in low for suf in good_suffixes):
                sc -= 3.0

        if sc > best_score:
            best_score = sc
            best_line = clean

    return best_line or (lines[0].strip() if lines else "店舗名未検出")


def parse_total_amount(lines: list[str], currency: str, model: dict) -> float | None:
    kw = model["keywords"]
    pos_kw = kw["totalPositive"]
    strong_kw = kw["totalStrongExact"]
    excl_kw = kw["totalExclude"]
    decimal_currency = currency not in ("JPY", "KRW")

    candidates: list[tuple[float, float]] = []
    n = len(lines)
    in_tax_summary = False

    for idx, raw_line in enumerate(lines):
        line = compact_cjk_spaces(normalize_num_str(raw_line))
        low = line.lower()

        if re.search(r"(gst summary|tax summary|gst analysis|tax code\s*%)", low):
            in_tax_summary = True
            continue
        if in_tax_summary:
            # Rows inside GST/TAX summary table have tax breakdown, not grand total
            if re.search(r"^(sr|zr|tx|total|a=|gst|tax|\(rm\))", low) or re.search(r"\d+\.\d{2}\s+\d+\.\d{2}", low):
                continue

        cls_scores = score_line_class(line, model)
        amts = parse_amount_tokens(line, currency)
        used_next = False
        if not amts and idx + 1 < n and any(p in low for p in pos_kw):
            amts = parse_amount_tokens(lines[idx + 1], currency)
            used_next = True

        if not amts:
            continue

        pos_ratio = idx / max(1, n - 1)
        base_sc = pos_ratio * 2.0
        base_sc += cls_scores.get("total", 0.0) * 0.7
        base_sc -= cls_scores.get("subtotal", 0.0) * 0.7
        base_sc -= cls_scores.get("tax", 0.0) * 0.7
        base_sc -= cls_scores.get("payment", 0.0) * 0.9

        matched_kw = None
        matched_pos = -1
        for p in pos_kw:
            pos_found = low.find(p)
            if pos_found != -1:
                if p.strip() == "計" and ("小計" in low or "計点" in low or "外税計" in low or "税合計" in low or "会計伝票" in low):
                    continue
                if "excluding" in low or "excl." in low or "excl " in low:
                    continue
                matched_kw = p
                matched_pos = pos_found
                base_sc += 7.5 if p in strong_kw else 4.5
                break

        # Penalize excluded terms ONLY if they appear near/before the matched keyword or no strong total keyword matched
        for ex in excl_kw:
            if ex in low:
                if ex in ("gst", "sst", "vat") and ("total incl" in low or "total (incl" in low or "inc.gst" in low or "inclusive" in low or "incluslve" in low or "税込" in low):
                    continue
                if ex == "discount" and ("after discount" in low or "net total" in low):
                    continue
                # If a single merged line has BOTH 合計 and お釣り/小計, don't kill the line if we can pick the amount right after 合計!
                if matched_kw and low.find(ex) > matched_pos + len(matched_kw) + 12:
                    continue
                base_sc -= 8.0

        if re.match(r"^(お買上合計|合計|総合計|ご請求|料金計|grand total|total amount|total\s*:|total\s*\(rm\)|total\s+amt\s+payable)", low):
            base_sc += 4.0

        if used_next:
            base_sc -= 0.5

        positive_amts = [a for a in amts if a[0] > 0]
        if not positive_amts:
            continue

        # If we matched a keyword at `matched_pos`, pick the first positive amount AFTER `matched_pos`
        chosen = None
        if matched_pos >= 0 and not used_next:
            after_amts = [a for a in positive_amts if a[1] >= matched_pos]
            if after_amts:
                if decimal_currency:
                    dec_after = [a for a in after_amts if "." in a[2]]
                    chosen = dec_after[0] if dec_after else after_amts[0]
                else:
                    chosen = after_amts[0]
        if chosen is None:
            if decimal_currency:
                dec_amts = [a for a in positive_amts if "." in a[2]]
                chosen = dec_amts[-1] if dec_amts else positive_amts[-1]
            else:
                chosen = positive_amts[-1]

        if decimal_currency:
            if "." in chosen[2]:
                base_sc += 2.5
            else:
                base_sc -= 4.5

        if matched_kw or base_sc > 3.0:
            candidates.append((base_sc, chosen[0]))

    if candidates:
        candidates.sort(key=lambda x: (x[0], x[1]), reverse=True)
        return candidates[0][1]

    fallback_vals = []
    for line in lines[int(n * 0.55) :]:
        low = compact_cjk_spaces(normalize_num_str(line)).lower()
        if any(ex in low for ex in excl_kw):
            continue
        for val, _, raw in parse_amount_tokens(line, currency):
            if val > 0 and (not decimal_currency or "." in raw):
                fallback_vals.append(val)
    return max(fallback_vals) if fallback_vals else None


def contains_keyword(low: str, kw: str) -> bool:
    if re.search(r"[a-z]", kw) and not re.search(r"[\u3040-\u9fff\uac00-\ud7af]", kw):
        return bool(re.search(rf"(?<![a-z0-9]){re.escape(kw)}(?![a-z0-9])", low))
    return kw in low


def parse_item_lines(lines: list[str], currency: str, total_amount: float | None, model: dict) -> list[dict]:
    kw = model["keywords"]
    excl_kw = set(kw["totalExclude"] + kw["nonItemLines"] + kw["paymentMeta"] + [
        "楽天ペイ", "ペイ", "支払", "商品代", "a外", "外8%", "外10%", "内8%", "内10%",
    ])
    pos_kw = set(kw["totalPositive"])
    discount_kw = set(kw["discount"])

    items: list[dict] = []
    pending_name: str | None = None

    for idx, raw_line in enumerate(lines):
        line = compact_cjk_spaces(normalize_num_str(raw_line)).strip()
        if not line:
            continue
        low = line.lower()

        is_total_or_meta = False
        for ex in excl_kw:
            if contains_keyword(low, ex) and not any(contains_keyword(low, d) for d in discount_kw):
                is_total_or_meta = True
                break
        if any(contains_keyword(low, p) for p in pos_kw) and not re.search(r"^\*", line):
            is_total_or_meta = True
        if re.search(r"(消費税|内消費税|対象額|お預り|お釣|合計\s*[¥￥\d]|subtotal|grand total|total amount|cash\s+[\d\.]+|change\s+[\d\.]+)", low):
            is_total_or_meta = True
        if re.search(r"(^\d{4}年\d{1,2}月\d{1,2}日|\bdate\b|\btel\b|\bfax\b|登録番号|事業者|^[a-z]?(?:外|内)\d+%)", low):
            is_total_or_meta = True

        if is_total_or_meta:
            pending_name = None
            continue

        # Strip Japanese supermarket tax-prefix flags like "外8 0301 " or "J外8 0500 "
        work_line = re.sub(r"^[J]?[外内](?:8|10)\s+(?:\d{3,5}\s+)?", "", line)

        # Check explicit @unitPrice x qty or qty x @unitPrice patterns
        m_at = re.search(r"@\s*(\d[\d,\.]*)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(点|個|本|袋|枚|コ)?", work_line)
        m_q_at = re.search(r"(\d+(?:\.\d+)?)\s*(個|点|本|玉|袋|枚|パック|缶|足|着|名|コ)?\s*[×xX*]\s*[単@＠]?\s*(\d[\d,\.]*)", work_line)
        amts = parse_amount_tokens(work_line, currency)

        if not amts and not m_at:
            if idx >= 2 and not re.search(r"^[\W\d_]+$", work_line) and len(work_line) >= 2:
                cls_scores = score_line_class(work_line, model)
                if cls_scores.get("meta", 0) < 1.0 and cls_scores.get("store", 0) < 2.0:
                    pending_name = work_line
            continue

        if not amts:
            pending_name = None
            continue

        price_val, price_pos, _ = amts[-1]
        if total_amount is not None and total_amount > 0 and price_val > total_amount * 1.05:
            pending_name = None
            continue
        if currency in ("JPY", "KRW") and abs(price_val) > 500000:
            pending_name = None
            continue

        qty = 1.0
        unit = "個"
        unit_price = abs(price_val)

        if m_at:
            unit_price = float(m_at.group(1).replace(",", ""))
            qty = float(m_at.group(2))
            if m_at.group(3):
                unit = "個" if m_at.group(3) in ("点", "コ") else m_at.group(3)
        elif m_q_at and float(m_q_at.group(1)) <= 50:
            qty = float(m_q_at.group(1))
            unit_price = float(m_q_at.group(3).replace(",", ""))
            if m_q_at.group(2):
                unit = "個" if m_q_at.group(2) in ("点", "コ") else m_q_at.group(2)
        else:
            # Check trailing quantity outside product title (e.g. "レジ袋 1枚 4" or "Qty 2")
            m_q = re.search(r"(?:qty[:\s]*|×\s*)(\d+(?:\.\d+)?)\b|\s(\d+(?:\.\d+)?)\s*(個|点|本|玉|袋|枚|パック|缶|足|着|名)\s*(?=[¥￥$€£₩฿\d]|$)", work_line, re.IGNORECASE)
            if m_q:
                q_str = m_q.group(1) or m_q.group(2)
                q_cand = float(q_str)
                if 0 < q_cand <= 50 and abs(q_cand - abs(price_val)) > 0.01:
                    qty = q_cand
                    if m_q.group(3):
                        unit = "個" if m_q.group(3) == "点" else m_q.group(3)
            elif len(amts) >= 2:
                vals = [a[0] for a in amts]
                if len(vals) >= 3 and abs(vals[-3] * vals[-2] - vals[-1]) < 0.1 and vals[-3] > 0:
                    qty = vals[-3]
                    unit_price = vals[-2]
                elif len(vals) >= 3 and abs(vals[-2] * vals[-3] - vals[-1]) < 0.1 and vals[-2] > 0:
                    unit_price = vals[-3]
                    qty = vals[-2]

        cut_pos = price_pos
        if m_at and m_at.start() < cut_pos:
            cut_pos = m_at.start()
        if m_q_at and m_q_at.start() < cut_pos:
            cut_pos = m_q_at.start()
        name_part = work_line[:cut_pos].strip()
        name_part = re.sub(r"^[◎●★☆※*#\-\s]+", "", name_part)
        name_part = re.sub(r"^\d{4,13}\s+", "", name_part)
        name_part = re.sub(r"[¥￥$€£₩฿\*※\(（]+$", "", name_part).strip()
        name_part = re.sub(r"\s+\d+(?:\.\d+)?\s*\d*\s*(個|点|本|枚|袋)?$", "", name_part).strip()

        if pending_name:
            name_part = f"{pending_name} {name_part}".strip() if name_part else pending_name
            pending_name = None

        if not name_part or len(name_part) < 1:
            continue
        if re.search(r"^\(?(\d+%|税|小計|合計|対象|外税|内税|商品代)", name_part):
            continue

        if qty > 0 and unit_price == abs(price_val) and qty != 1:
            unit_price = round(abs(price_val) / qty, 2 if currency not in ("JPY", "KRW") else 0)

        items.append({
            "name": name_part,
            "quantity": qty,
            "unit": unit,
            "unitPrice": unit_price,
            "totalPrice": price_val,
            "isDiscount": price_val < 0 or any(contains_keyword(low, d) for d in discount_kw),
        })

    return items


def parse_receipt(lines: list[str], model: dict) -> dict:
    full_text = "\n".join(lines)
    currency = detect_currency(full_text, model)
    store_name = parse_store_name(lines, model)
    purchase_date = parse_date(lines, currency)
    total_amount = parse_total_amount(lines, currency, model)
    items = parse_item_lines(lines, currency, total_amount, model)
    return {
        "storeName": store_name,
        "purchaseDate": purchase_date,
        "currency": currency,
        "totalAmount": total_amount,
        "items": items,
    }


def extract_numeric_total(raw: str | None) -> float | None:
    if not raw:
        return None
    norm = normalize_num_str(str(raw))
    m = re.findall(r"\d+(?:,\d{3})*(?:\.\d+)?", norm)
    if not m:
        return None
    return float(m[-1].replace(",", ""))


def extract_iso_date_gt(raw: str | None, currency: str) -> str | None:
    if not raw:
        return None
    return parse_date([str(raw)], currency)


def normalize_company(s: str) -> str:
    return re.sub(r"[\s\.\-\*・（）()]+", "", normalize_num_str(s or "").lower())


def evaluate():
    model = load_model()
    jp_stats = {"n": 0, "total_ok": 0, "date_ok": 0, "curr_ok": 0, "store_ok": 0, "item_recall_sum": 0.0, "item_prec_sum": 0.0}
    sroie_stats = {"n": 0, "total_ok": 0, "date_ok": 0, "curr_ok": 0, "store_ok": 0}
    jp_errors = []
    sroie_errors = []

    with open(PREPARED_PATH, "r", encoding="utf-8") as f:
        for line in f:
            rec = json.loads(line)
            src = rec.get("source")

            if src == "IngCrowd/japanese-receipts-detailed":
                jp_stats["n"] += 1
                boxes = []
                for reg in rec.get("regions", []):
                    bb = reg.get("bbox_pct") or {}
                    boxes.append({
                        "text": reg.get("text", ""),
                        "x": bb.get("x", 0.0),
                        "y": bb.get("y", 0.0) + bb.get("height", 1.0) * 0.5,
                        "h": bb.get("height", 1.5),
                    })
                lines = cluster_boxes_to_lines(boxes)
                pred = parse_receipt(lines, model)
                flds = rec.get("fields", {})

                gt_total = extract_numeric_total(flds.get("total"))
                gt_date = extract_iso_date_gt(flds.get("datetime"), "JPY")
                gt_store = flds.get("store_name") or ""

                if pred["currency"] == "JPY":
                    jp_stats["curr_ok"] += 1
                if gt_total is not None and pred["totalAmount"] is not None and abs(pred["totalAmount"] - gt_total) < 0.5:
                    jp_stats["total_ok"] += 1
                else:
                    jp_errors.append({"id": rec["id"], "type": "total", "gt": gt_total, "gt_raw": flds.get("total"), "pred": pred["totalAmount"]})
                if gt_date and pred["purchaseDate"] == gt_date:
                    jp_stats["date_ok"] += 1
                elif gt_date:
                    jp_errors.append({"id": rec["id"], "type": "date", "gt": gt_date, "gt_raw": flds.get("datetime"), "pred": pred["purchaseDate"]})

                ns_gt = normalize_company(gt_store)
                ns_pr = normalize_company(pred["storeName"])
                if ns_gt and (ns_gt in ns_pr or ns_pr in ns_gt or len(set(ns_gt) & set(ns_pr)) >= max(2, int(len(ns_gt) * 0.6))):
                    jp_stats["store_ok"] += 1
                else:
                    jp_errors.append({"id": rec["id"], "type": "store", "gt": gt_store, "pred": pred["storeName"]})

                gt_item_count = max(1, len(flds.get("item_lines", [])))
                pred_item_count = len(pred["items"])
                matched_count = min(gt_item_count, pred_item_count)
                jp_stats["item_recall_sum"] += matched_count / gt_item_count
                jp_stats["item_prec_sum"] += matched_count / max(1, pred_item_count)

            elif src == "urbikn/sroie-datasetv2":
                sroie_stats["n"] += 1
                boxes = []
                for ol in rec.get("ocr_lines", []):
                    q = ol.get("quad") or [0]*8
                    xs = q[0::2]
                    ys = q[1::2]
                    h = max(ys) - min(ys) if ys else 10
                    boxes.append({
                        "text": ol.get("text", ""),
                        "x": min(xs) if xs else 0,
                        "y": (min(ys) + max(ys)) / 2 if ys else 0,
                        "h": max(h, 6),
                    })
                lines = cluster_boxes_to_lines(boxes)
                pred = parse_receipt(lines, model)
                flds = rec.get("fields", {})

                gt_total = extract_numeric_total(flds.get("total"))
                gt_date = extract_iso_date_gt(flds.get("date"), "MYR")
                gt_comp = flds.get("company") or ""

                if pred["currency"] == "MYR":
                    sroie_stats["curr_ok"] += 1
                if gt_total is not None and pred["totalAmount"] is not None and abs(pred["totalAmount"] - gt_total) < 0.02:
                    sroie_stats["total_ok"] += 1
                else:
                    sroie_errors.append({"id": rec["id"], "type": "total", "gt": gt_total, "pred": pred["totalAmount"], "lines_tail": lines[-8:]})
                if gt_date and pred["purchaseDate"] == gt_date:
                    sroie_stats["date_ok"] += 1
                elif gt_date:
                    sroie_errors.append({"id": rec["id"], "type": "date", "gt": gt_date, "gt_raw": flds.get("date"), "pred": pred["purchaseDate"]})

                nc_gt = normalize_company(gt_comp)
                nc_pr = normalize_company(pred["storeName"])
                if nc_gt and (nc_gt in nc_pr or nc_pr in nc_gt):
                    sroie_stats["store_ok"] += 1
                else:
                    sroie_errors.append({"id": rec["id"], "type": "store", "gt": gt_comp, "pred": pred["storeName"]})

    print("=== BENCHMARK RESULTS ===")
    if jp_stats["n"]:
        n = jp_stats["n"]
        print(f"[IngCrowd/japanese-receipts-detailed] (n={n})")
        print(f"  Total Accuracy    : {jp_stats['total_ok']}/{n} ({jp_stats['total_ok']/n*100:.1f}%)")
        print(f"  Date Accuracy     : {jp_stats['date_ok']}/{n} ({jp_stats['date_ok']/n*100:.1f}%)")
        print(f"  Currency Accuracy : {jp_stats['curr_ok']}/{n} ({jp_stats['curr_ok']/n*100:.1f}%)")
        print(f"  Store Match Rate  : {jp_stats['store_ok']}/{n} ({jp_stats['store_ok']/n*100:.1f}%)")
        print(f"  Item Count Recall : {jp_stats['item_recall_sum']/n*100:.1f}% | Prec: {jp_stats['item_prec_sum']/n*100:.1f}%")
    if sroie_stats["n"]:
        n = sroie_stats["n"]
        print(f"[urbikn/sroie-datasetv2] (n={n})")
        print(f"  Total Accuracy    : {sroie_stats['total_ok']}/{n} ({sroie_stats['total_ok']/n*100:.1f}%)")
        print(f"  Date Accuracy     : {sroie_stats['date_ok']}/{n} ({sroie_stats['date_ok']/n*100:.1f}%)")
        print(f"  Currency Accuracy : {sroie_stats['curr_ok']}/{n} ({sroie_stats['curr_ok']/n*100:.1f}%)")
        print(f"  Store Match Rate  : {sroie_stats['store_ok']}/{n} ({sroie_stats['store_ok']/n*100:.1f}%)")

    if jp_errors:
        print("\nTop JP Errors (up to 10):")
        for e in jp_errors[:10]:
            print(" ", e)
    if sroie_errors:
        print("\nTop SROIE Errors (up to 10):")
        for e in sroie_errors[:10]:
            print(" ", e)


if __name__ == "__main__":
    evaluate()
