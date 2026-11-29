#!/usr/bin/env python3
"""
Normalize SROIE v2 (Malaysia) and IngCrowd Japanese Receipts (Basic & Detailed)
into unified JSONL datasets for OCR / Vision-Language / Document-AI training.

Outputs under ml/prepared/:
  - train.jsonl          (records whose image file exists locally, 85%)
  - val.jsonl            (records whose image file exists locally, 15%)
  - all_annotations.jsonl (all available annotations/metadata even when images are not yet downloaded)
  - dataset_stats.json   (summary counts and label distribution)
"""

from __future__ import annotations

import argparse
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
                    {
                        "label": None,
                        "text": "",
                        "bbox_pct": None,
                    },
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
    # Match any img directory under sroie-datasetv2 (e.g. SROIE2019/train/img or train/img)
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


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare unified JSONL training data.")
    parser.add_argument("--val-ratio", type=float, default=0.15)
    args = parser.parse_args()

    all_records = parse_japanese_detailed() + parse_japanese_basic() + parse_sroie_v2()
    local_records = [r for r in all_records if r.get("image_exists")]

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

    by_source_all = Counter(r["source"] for r in all_records)
    by_source_local = Counter(r["source"] for r in local_records)
    stats = {
        "total_annotation_records": len(all_records),
        "total_local_image_records": len(local_records),
        "train_count": len(train_rows),
        "val_count": len(val_rows),
        "by_source_all": dict(by_source_all),
        "by_source_local_images": dict(by_source_local),
    }
    (PREPARED_DIR / "dataset_stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
