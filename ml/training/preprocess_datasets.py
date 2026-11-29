#!/usr/bin/env python3
"""
Preprocess and normalize multilingual receipt datasets under ml/datasets/ into unified JSONL files.

Supported sources:
- IngCrowd/japanese-receipts-detailed (JP, JPY, region boxes & labels)
- IngCrowd/japanese-receipts-basic (JP, JPY, image classification & quality metadata)
- urbikn/sroie-datasetv2 (MY, MYR, OCR boxes & entity targets)
- darentang/sroie (MY, MYR, 973 token-level BIO NER receipts)
- naver-clova-ix/cord-v2 (ID/EN restaurant & retail receipts, menu/subtotal/tax/service/total)
- mychen76/invoices-and-receipts_ocr_v1 (EN/USD invoices & receipts)

Outputs under ml/prepared/:
- all_annotations.jsonl
- train.jsonl
- val.jsonl
- line_classification.jsonl
- dataset_stats.json
"""

from __future__ import annotations

import argparse
import ast
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path
from typing import Any

ML_ROOT = Path(__file__).resolve().parents[1]
DATASETS_DIR = ML_ROOT / "datasets"
PREPARED_DIR = ML_ROOT / "prepared"


def stable_is_val(record_id: str, val_ratio: float = 0.15) -> bool:
    digest = hashlib.sha256(record_id.encode("utf-8")).hexdigest()
    bucket = int(digest[:8], 16) / 0xFFFFFFFF
    return bucket < val_ratio


def parse_japanese_detailed() -> list[dict[str, Any]]:
    base = DATASETS_DIR / "japanese-receipts-detailed"
    ann_path = base / "annotations.json"
    if not ann_path.exists():
        return []

    raw = json.loads(ann_path.read_text(encoding="utf-8"))
    records: list[dict[str, Any]] = []

    for idx, entry in enumerate(raw):
        rel_img = entry.get("data", {}).get("image", "")
        img_file = base / rel_img
        region_map: dict[str, dict[str, Any]] = {}

        for ann in entry.get("annotations", []):
            for res in ann.get("result", []):
                rid = res.get("id") or f"r-{idx}"
                reg = region_map.setdefault(
                    rid,
                    {"label": None, "text": "", "bbox_pct": None},
                )
                val = res.get("value", {})
                if res.get("type") == "rectanglelabels":
                    lbls = val.get("rectanglelabels") or []
                    reg["label"] = lbls[0] if lbls else None
                    reg["bbox_pct"] = {
                        "x": val.get("x"),
                        "y": val.get("y"),
                        "width": val.get("width"),
                        "height": val.get("height"),
                        "rotation": val.get("rotation", 0),
                    }
                elif res.get("type") == "textarea":
                    texts = val.get("text") or []
                    reg["text"] = "\n".join(str(t) for t in texts).strip()

        regions = [r for r in region_map.values() if r["label"]]
        fields: dict[str, Any] = {
            "store_name": None,
            "branch_name": None,
            "store_address": None,
            "store_phone": None,
            "registration_number": None,
            "datetime": None,
            "subtotal": None,
            "tax": [],
            "total": None,
            "payment": [],
            "change": None,
            "item_lines": [],
        }

        for r in regions:
            lbl = r["label"]
            txt = r["text"]
            if not txt:
                continue
            if lbl == "item_line":
                fields["item_lines"].append(txt)
            elif lbl in ("tax", "payment"):
                fields[lbl].append(txt)
            elif lbl in fields and fields[lbl] is None:
                fields[lbl] = txt

        stem = Path(rel_img).stem or f"det-{idx}"
        records.append(
            {
                "id": f"jp-detailed-{stem}",
                "source": "IngCrowd/japanese-receipts-detailed",
                "task": "receipt_ocr_and_kie",
                "language": "ja",
                "country": "JP",
                "currency": "JPY",
                "image_path": f"japanese-receipts-detailed/{rel_img}",
                "image_exists": img_file.exists(),
                "fields": fields,
                "regions": regions,
            }
        )

    return records


def parse_japanese_basic() -> list[dict[str, Any]]:
    base = DATASETS_DIR / "japanese-receipts-basic"
    csv_path = base / "receipt_dataset_metadata.csv"
    if not csv_path.exists():
        return []

    records: list[dict[str, Any]] = []
    with open(csv_path, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            rel_img = row.get("image_path", "")
            img_file = base / rel_img
            rec_id = row.get("record_id") or Path(rel_img).stem
            records.append(
                {
                    "id": f"jp-basic-{rec_id}",
                    "source": "IngCrowd/japanese-receipts-basic",
                    "task": "receipt_classification_and_quality",
                    "language": "ja",
                    "country": "JP",
                    "currency": "JPY",
                    "image_path": f"japanese-receipts-basic/{rel_img}",
                    "image_exists": img_file.exists(),
                    "metadata": {
                        "industry_category": row.get("industry_category"),
                        "industry_category_ja": row.get("industry_category_ja"),
                        "capture_condition": row.get("capture_condition"),
                        "ocr_difficulty": row.get("ocr_difficulty"),
                        "is_angled": row.get("is_angled") == "true",
                        "has_shadow": row.get("has_shadow") == "true",
                        "has_wrinkle_or_curve": row.get("has_wrinkle_or_curve") == "true",
                        "has_faint_print": row.get("has_faint_print") == "true",
                        "width_px": int(row["width_px"]) if row.get("width_px") else None,
                        "height_px": int(row["height_px"]) if row.get("height_px") else None,
                    },
                }
            )
    return records


def parse_sroie_v2() -> list[dict[str, Any]]:
    base = DATASETS_DIR / "sroie-datasetv2"
    if not base.exists():
        return []

    records: list[dict[str, Any]] = []
    for img_dir in sorted(base.rglob("img")):
        if not img_dir.is_dir():
            continue
        split_dir = img_dir.parent
        split_name = split_dir.name
        box_dir = split_dir / "box"
        ent_dir = split_dir / "entities"

        for img_file in sorted(img_dir.iterdir()):
            if img_file.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            stem = img_file.stem
            entities: dict[str, Any] = {}
            ent_file = ent_dir / f"{stem}.txt"
            if ent_file.exists():
                try:
                    entities = json.loads(ent_file.read_text(encoding="utf-8", errors="replace"))
                except json.JSONDecodeError:
                    entities = {"raw": ent_file.read_text(encoding="utf-8", errors="replace")}

            ocr_lines: list[dict[str, Any]] = []
            box_file = box_dir / f"{stem}.txt"
            if box_file.exists():
                for line in box_file.read_text(encoding="utf-8", errors="replace").splitlines():
                    parts = line.split(",", 8)
                    if len(parts) == 9:
                        try:
                            quad = [int(p) for p in parts[:8]]
                        except ValueError:
                            quad = []
                        ocr_lines.append({"quad": quad, "text": parts[8].strip()})

            rel_path = img_file.relative_to(DATASETS_DIR).as_posix()
            records.append(
                {
                    "id": f"sroie-{split_name}-{stem}",
                    "source": "urbikn/sroie-datasetv2",
                    "split_origin": split_name,
                    "task": "receipt_ocr_and_kie",
                    "language": "en",
                    "country": "MY",
                    "currency": "MYR",
                    "image_path": rel_path,
                    "image_exists": True,
                    "fields": entities,
                    "ocr_lines": ocr_lines,
                }
            )

    return records


def parse_sroie_hf() -> list[dict[str, Any]]:
    """Parse darentang/sroie OCR words + NER tags into line-grouped structured records."""
    base = DATASETS_DIR / "sroie-hf"
    if not base.exists():
        return []

    records: list[dict[str, Any]] = []
    # SROIE NER tags: 0=O, 1=B-COMPANY, 2=I-COMPANY, 3=B-DATE, 4=I-DATE, 5=B-ADDRESS, 6=I-ADDRESS, 7=B-TOTAL, 8=I-TOTAL
    for split_file in sorted(base.glob("*.jsonl")):
        split_name = split_file.stem
        with open(split_file, encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                row = json.loads(line)
                words = row.get("words") or []
                bboxes = row.get("bboxes") or []
                tags = row.get("ner_tags") or []

                company_toks, date_toks, addr_toks, total_toks = [], [], [], []
                word_items = []
                for w, bb, tg in zip(words, bboxes, tags):
                    y_mid = ((bb[1] + bb[3]) / 2.0) if len(bb) == 4 else 0.0
                    x_min = bb[0] if len(bb) == 4 else 0
                    h = max(4, (bb[3] - bb[1])) if len(bb) == 4 else 12
                    word_items.append((y_mid, x_min, h, str(w), tg))
                    if tg in (1, 2):
                        company_toks.append(str(w))
                    elif tg in (3, 4):
                        date_toks.append(str(w))
                    elif tg in (5, 6):
                        addr_toks.append(str(w))
                    elif tg in (7, 8):
                        total_toks.append(str(w))

                # Group words into visual lines using y-coordinate clustering
                word_items.sort(key=lambda t: (t[0], t[1]))
                grouped_lines: list[list[tuple[float, int, int, str, int]]] = []
                for it in word_items:
                    if grouped_lines:
                        avg_y = sum(x[0] for x in grouped_lines[-1]) / len(grouped_lines[-1])
                        tol = max(10.0, grouped_lines[-1][0][2] * 0.65)
                        if abs(it[0] - avg_y) <= tol:
                            grouped_lines[-1].append(it)
                            continue
                    grouped_lines.append([it])

                ocr_lines = []
                for grp in grouped_lines:
                    grp.sort(key=lambda t: t[1])
                    txt = " ".join(t[3] for t in grp).strip()
                    if txt:
                        ocr_lines.append({"text": txt})

                rec_id = row.get("id", len(records))
                records.append(
                    {
                        "id": f"sroie-hf-{split_name}-{rec_id}",
                        "source": "darentang/sroie",
                        "split_origin": split_name,
                        "task": "receipt_ocr_and_kie",
                        "language": "en",
                        "country": "MY",
                        "currency": "MYR",
                        "image_path": "",
                        "image_exists": False,
                        "fields": {
                            "company": " ".join(company_toks).strip(),
                            "date": " ".join(date_toks).strip(),
                            "address": " ".join(addr_toks).strip(),
                            "total": " ".join(total_toks).strip(),
                        },
                        "ocr_lines": ocr_lines,
                    }
                )
    return records


def parse_cord_v2() -> list[dict[str, Any]]:
    """Parse naver-clova-ix/cord-v2 restaurant/retail receipts."""
    base = DATASETS_DIR / "cord-v2"
    if not base.exists():
        return []

    records: list[dict[str, Any]] = []
    for split_file in sorted(base.glob("*.jsonl")):
        split_name = split_file.stem
        with open(split_file, encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                row = json.loads(line)
                gt_raw = row.get("ground_truth") or "{}"
                try:
                    gt = json.loads(gt_raw) if isinstance(gt_raw, str) else gt_raw
                except json.JSONDecodeError:
                    continue

                gt_parse = gt.get("gt_parse") or {}
                valid_lines = gt.get("valid_line") or []

                # Group words by y-coordinate or valid_line category
                ocr_lines: list[dict[str, Any]] = []
                for vl in valid_lines:
                    cat = vl.get("category", "")
                    words = vl.get("words") or []
                    txt = " ".join(str(w.get("text", "")).strip() for w in words if w.get("text")).strip()
                    if txt:
                        ocr_lines.append({"category": cat, "text": txt})

                rel_img = row.get("image_rel") or ""
                img_exists = bool(rel_img and (base / rel_img).exists())

                records.append(
                    {
                        "id": f"cordv2-{split_name}-{row.get('row_idx', len(records))}",
                        "source": "naver-clova-ix/cord-v2",
                        "split_origin": split_name,
                        "task": "receipt_ocr_and_kie",
                        "language": "en",
                        "country": "ID",
                        "currency": "IDR",
                        "image_path": f"cord-v2/{rel_img}" if rel_img else "",
                        "image_exists": img_exists,
                        "fields": gt_parse,
                        "ocr_lines": ocr_lines,
                    }
                )
    return records


def parse_invoices_receipts() -> list[dict[str, Any]]:
    """Parse mychen76/invoices-and-receipts_ocr_v1 (English/USD invoices & receipts)."""
    base = DATASETS_DIR / "invoices-receipts-en"
    jsonl_path = base / "test.jsonl"
    if not jsonl_path.exists():
        return []

    records: list[dict[str, Any]] = []
    with open(jsonl_path, encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            row = json.loads(line)
            parsed_raw = row.get("parsed_data") or {}
            if isinstance(parsed_raw, str):
                try:
                    parsed_raw = json.loads(parsed_raw)
                except Exception:
                    parsed_raw = {}
            json_str = parsed_raw.get("json") or "" if isinstance(parsed_raw, dict) else ""
            parsed_json: dict[str, Any] = {}
            if isinstance(json_str, str) and json_str.strip():
                try:
                    parsed_json = ast.literal_eval(json_str)
                except Exception:
                    try:
                        parsed_json = json.loads(json_str)
                    except Exception:
                        parsed_json = {}

            raw_data = row.get("raw_data") or {}
            if isinstance(raw_data, str):
                try:
                    raw_data = json.loads(raw_data)
                except Exception:
                    raw_data = {}
            ocr_words_raw = raw_data.get("ocr_words") or "[]" if isinstance(raw_data, dict) else "[]"
            ocr_words: list[str] = []
            if isinstance(ocr_words_raw, str):
                try:
                    ocr_words = [str(w) for w in ast.literal_eval(ocr_words_raw)]
                except Exception:
                    ocr_words = []
            elif isinstance(ocr_words_raw, list):
                ocr_words = [str(w) for w in ocr_words_raw]

            rel_img = row.get("image_rel") or ""
            img_exists = bool(rel_img and (base / rel_img).exists())
            records.append(
                {
                    "id": f"en-inv-{row.get('id', len(records))}",
                    "source": "mychen76/invoices-and-receipts_ocr_v1",
                    "split_origin": "test",
                    "task": "receipt_ocr_and_kie",
                    "language": "en",
                    "country": "US",
                    "currency": "USD",
                    "image_path": f"invoices-receipts-en/{rel_img}" if rel_img else "",
                    "image_exists": img_exists,
                    "fields": parsed_json,
                    "ocr_lines": [{"text": w} for w in ocr_words if w.strip()],
                }
            )
    return records


def build_line_classification_rows(all_records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build normalized (text, label, language, source) pairs for classifier training."""
    rows: list[dict[str, Any]] = []
    for rec in all_records:
        src = rec.get("source", "")
        lang = rec.get("language", "en")
        if src == "IngCrowd/japanese-receipts-detailed":
            for reg in rec.get("regions", []):
                lbl = reg.get("label", "")
                txt = (reg.get("text") or "").strip()
                if not txt:
                    continue
                if lbl == "total":
                    cls = "total"
                elif lbl in ("subtotal", "taxable_amount"):
                    cls = "subtotal"
                elif lbl == "tax":
                    cls = "tax"
                elif lbl in ("payment", "change"):
                    cls = "payment"
                elif lbl in ("store_name", "branch_name"):
                    cls = "store"
                elif lbl == "item_line":
                    cls = "item"
                elif lbl in ("store_address", "store_phone", "registration_number", "barcode_qr", "pii", "store_info"):
                    cls = "meta"
                else:
                    continue
                rows.append({"text": txt, "label": cls, "language": lang, "source": src})
        elif src == "naver-clova-ix/cord-v2":
            for ol in rec.get("ocr_lines", []):
                cat = ol.get("category", "")
                txt = (ol.get("text") or "").strip()
                if not txt:
                    continue
                if cat.startswith("total.total_price"):
                    cls = "total"
                elif cat.startswith(("sub_total.subtotal", "sub_total.etc")):
                    cls = "subtotal"
                elif cat.startswith(("sub_total.tax", "sub_total.service")):
                    cls = "tax"
                elif cat.startswith(("total.cash", "total.change", "total.creditcard", "total.emoney")):
                    cls = "payment"
                elif cat.startswith(("menu.nm", "menu.price", "menu.cnt", "menu.unitprice")):
                    cls = "item"
                else:
                    continue
                rows.append({"text": txt, "label": cls, "language": lang, "source": src})
        elif src in ("urbikn/sroie-datasetv2", "darentang/sroie"):
            flds = rec.get("fields", {}) or {}
            company = (flds.get("company") or "").lower()
            for ol in rec.get("ocr_lines", []):
                txt = (ol.get("text") or "").strip()
                if not txt:
                    continue
                low = txt.lower()
                if any(
                    k in low
                    for k in (
                        "total incl",
                        "total (incl",
                        "total inclusive",
                        "total amt payable",
                        "total payable",
                        "amount payable",
                        "grand total",
                        "total amount",
                        "net total",
                        "amount due",
                    )
                ):
                    cls = "total"
                elif any(k in low for k in ("subtotal", "sub total", "sub-total")):
                    cls = "subtotal"
                elif any(k in low for k in ("gst", "sst", "vat", "tax summary", "service tax")):
                    cls = "tax"
                elif any(k in low for k in ("cash", "change", "tender", "visa", "master", "card")):
                    cls = "payment"
                elif company and (company in low or low in company):
                    cls = "store"
                else:
                    continue
                rows.append({"text": txt, "label": cls, "language": lang, "source": src})
    return rows


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Preprocess multilingual receipt datasets into unified JSONL.")
    parser.add_argument("--val-ratio", type=float, default=0.15)
    args = parser.parse_args()

    all_records = (
        parse_japanese_detailed()
        + parse_japanese_basic()
        + parse_sroie_v2()
        + parse_sroie_hf()
        + parse_cord_v2()
        + parse_invoices_receipts()
    )
    local_records = [r for r in all_records if r.get("image_exists")]
    line_cls_rows = build_line_classification_rows(all_records)

    train_rows: list[dict[str, Any]] = []
    val_rows: list[dict[str, Any]] = []
    for rec in local_records:
        if stable_is_val(rec["id"], args.val_ratio):
            val_rows.append(rec)
        else:
            train_rows.append(rec)

    PREPARED_DIR.mkdir(parents=True, exist_ok=True)
    write_jsonl(PREPARED_DIR / "all_annotations.jsonl", all_records)
    write_jsonl(PREPARED_DIR / "train.jsonl", train_rows)
    write_jsonl(PREPARED_DIR / "val.jsonl", val_rows)
    write_jsonl(PREPARED_DIR / "line_classification.jsonl", line_cls_rows)

    stats = {
        "total_annotation_records": len(all_records),
        "total_local_image_records": len(local_records),
        "line_classification_examples": len(line_cls_rows),
        "train_count": len(train_rows),
        "val_count": len(val_rows),
        "by_source_all": dict(Counter(r["source"] for r in all_records)),
        "by_source_local_images": dict(Counter(r["source"] for r in local_records)),
    }
    (PREPARED_DIR / "dataset_stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
