#!/usr/bin/env python3
"""
Download multilingual receipt OCR datasets into ml/datasets/ (isolated from the web app bundle).

Included Datasets:
1. Japan (Detailed): IngCrowd/japanese-receipts-detailed (100 annotated receipts)
2. Japan (Basic):    IngCrowd/japanese-receipts-basic (1,010 receipt images + metadata)
3. Malaysia SROIE:   urbikn/sroie-datasetv2 (Kaggle) + darentang/sroie (HF 973 OCR+NER records)
4. Multilingual Restaurant/Retail: naver-clova-ix/cord-v2 (200 val+test annotated receipts)
5. English/USD Invoices & Receipts: mychen76/invoices-and-receipts_ocr_v1 (125 test records)
6. Korea Sample Receipts: HumynLabs/Korean_Receipts_Dataset (sample images for Hangul OCR testing)

Usage:
  python3 ml/training/download_datasets.py --mode sample
  python3 ml/training/download_datasets.py --mode full
"""

from __future__ import annotations

import argparse
import csv
import json
import shutil
import tempfile
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parents[1]
DATASETS_DIR = ML_ROOT / "datasets"

HF_BASIC_REPO = "IngCrowd/japanese-receipts-basic"
HF_DETAILED_REPO = "IngCrowd/japanese-receipts-detailed"
HF_KOREAN_REPO = "HumynLabs/Korean_Receipts_Dataset"
KAGGLE_SROIE_URL = "https://www.kaggle.com/api/v1/datasets/download/urbikn/sroie-datasetv2"


def download_file(url: str, dest: Path, force: bool = False) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0 and not force:
        return
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as resp, open(dest, "wb") as out:
        shutil.copyfileobj(resp, out)


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


def hf_resolve_url(repo: str, rel_path: str) -> str:
    encoded = "/".join(urllib.parse.quote(p) for p in rel_path.split("/"))
    return f"https://huggingface.co/datasets/{repo}/resolve/main/{encoded}"


def download_japanese_detailed(mode: str, sample_limit: int) -> None:
    out_dir = DATASETS_DIR / "japanese-receipts-detailed"
    out_dir.mkdir(parents=True, exist_ok=True)

    print("[japanese-receipts-detailed] Downloading README & annotations.json...")
    download_file(hf_resolve_url(HF_DETAILED_REPO, "README.md"), out_dir / "README.md")
    download_file(hf_resolve_url(HF_DETAILED_REPO, "annotations.json"), out_dir / "annotations.json")

    records = json.loads((out_dir / "annotations.json").read_text(encoding="utf-8"))
    if mode == "full":
        target_records = records
    else:
        # Ensure balanced industry coverage (convenience, supermarket, restaurant, drugstore)
        buckets: dict[str, list[dict]] = {}
        for rec in records:
            rel = rec["data"]["image"]
            stem = Path(rel).stem
            cat = stem.split("_")[1] if "_" in stem else "other"
            buckets.setdefault(cat, []).append(rec)
        target_records = []
        per_cat = max(4, sample_limit // max(1, len(buckets)))
        for cat in sorted(buckets):
            target_records.extend(buckets[cat][:per_cat])
        for rec in records:
            if len(target_records) >= sample_limit:
                break
            if rec not in target_records:
                target_records.append(rec)

    print(f"[japanese-receipts-detailed] Downloading {len(target_records)}/{len(records)} images...")
    for idx, rec in enumerate(target_records, start=1):
        rel = rec["data"]["image"]
        download_file(hf_resolve_url(HF_DETAILED_REPO, rel), out_dir / rel)
        if idx % 20 == 0 or idx == len(target_records):
            print(f"  {idx}/{len(target_records)} images ready")


def download_japanese_basic(mode: str, per_category_sample: int) -> None:
    out_dir = DATASETS_DIR / "japanese-receipts-basic"
    out_dir.mkdir(parents=True, exist_ok=True)

    print("[japanese-receipts-basic] Downloading README & receipt_dataset_metadata.csv...")
    download_file(hf_resolve_url(HF_BASIC_REPO, "README.md"), out_dir / "README.md")
    download_file(
        hf_resolve_url(HF_BASIC_REPO, "receipt_dataset_metadata.csv"),
        out_dir / "receipt_dataset_metadata.csv",
    )

    with open(out_dir / "receipt_dataset_metadata.csv", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))

    if mode == "full":
        selected = [r["image_path"] for r in rows]
    else:
        counts: dict[str, int] = {}
        selected = []
        for r in rows:
            cat = r["industry_category"]
            if counts.get(cat, 0) < per_category_sample:
                counts[cat] = counts.get(cat, 0) + 1
                selected.append(r["image_path"])

    print(f"[japanese-receipts-basic] Downloading {len(selected)}/{len(rows)} images...")
    for idx, rel in enumerate(selected, start=1):
        download_file(hf_resolve_url(HF_BASIC_REPO, rel), out_dir / rel)
        if idx % 50 == 0 or idx == len(selected):
            print(f"  {idx}/{len(selected)} images ready")


def download_sroie_v2(mode: str, sample_limit: int, existing_zip: Path | None = None) -> None:
    out_dir = DATASETS_DIR / "sroie-datasetv2"
    existing_imgs = list(out_dir.rglob("img/*.jpg"))
    if mode == "sample" and len(existing_imgs) >= sample_limit and not existing_zip:
        print(f"[sroie-datasetv2] Already have {len(existing_imgs)} sample images, skipping zip.")
        return

    out_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir: Path | None = None
    zip_path = existing_zip
    if zip_path is None or not zip_path.exists():
        tmp_dir = Path(tempfile.mkdtemp(prefix="sroie_"))
        zip_path = tmp_dir / "sroie-datasetv2.zip"
        print("[sroie-datasetv2] Downloading Kaggle archive (~834 MB)...")
        download_file(KAGGLE_SROIE_URL, zip_path, force=True)
    else:
        print(f"[sroie-datasetv2] Using existing archive: {zip_path}")

    with zipfile.ZipFile(zip_path) as zf:
        names = zf.namelist()
        if mode == "full":
            print(f"[sroie-datasetv2] Extracting all {len(names)} entries...")
            zf.extractall(out_dir)
        else:
            train_imgs = sorted(n for n in names if "/train/img/" in n and not n.endswith("/"))
            test_imgs = sorted(n for n in names if "/test/img/" in n and not n.endswith("/"))
            half = max(1, sample_limit // 2)
            chosen_imgs = train_imgs[:half] + test_imgs[: (sample_limit - half)]
            chosen_stems = {Path(p).stem for p in chosen_imgs}
            to_extract = [
                n
                for n in names
                if not n.endswith("/")
                and (
                    Path(n).stem in chosen_stems
                    or n.endswith(".csv")
                    or n.endswith(".md")
                    or (n.endswith(".txt") and "/img/" not in n and "/box/" not in n and "/entities/" not in n)
                )
            ]
            print(f"[sroie-datasetv2] Extracting {len(chosen_imgs)} sample receipt triplets...")
            for member in to_extract:
                target = out_dir / member
                target.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(member) as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)

    if tmp_dir is not None and tmp_dir.exists():
        shutil.rmtree(tmp_dir, ignore_errors=True)


def download_sroie_hf() -> None:
    """Fetch all 973 SROIE OCR+NER records (train 626 + test 347) via HF Datasets Server."""
    out_dir = DATASETS_DIR / "sroie-hf"
    out_dir.mkdir(parents=True, exist_ok=True)

    for split in ("train", "test"):
        out_file = out_dir / f"{split}.jsonl"
        if out_file.exists() and out_file.stat().st_size > 10000:
            print(f"[sroie-hf] {split}.jsonl already exists, skipping.")
            continue
        rows_all = []
        offset = 0
        page_size = 100
        while True:
            url = (
                f"https://datasets-server.huggingface.co/rows"
                f"?dataset=darentang/sroie&config=sroie&split={split}&offset={offset}&length={page_size}"
            )
            data = fetch_json(url)
            batch = [r["row"] for r in data.get("rows", [])]
            if not batch:
                break
            rows_all.extend(batch)
            total = data.get("num_rows_total", len(rows_all))
            offset += len(batch)
            if offset >= total:
                break
        with open(out_file, "w", encoding="utf-8") as f:
            for r in rows_all:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print(f"[sroie-hf] Saved {len(rows_all)} {split} OCR+NER records -> {out_file.name}")


def download_cord_v2(sample_images_per_split: int = 10) -> None:
    """Fetch CORD-v2 validation (100) + test (100) annotated restaurant/retail receipts + sample images."""
    out_dir = DATASETS_DIR / "cord-v2"
    img_dir = out_dir / "images"
    out_dir.mkdir(parents=True, exist_ok=True)
    img_dir.mkdir(parents=True, exist_ok=True)

    for split in ("validation", "test"):
        out_file = out_dir / f"{split}.jsonl"
        rows_all = []
        offset = 0
        page_size = 50
        while True:
            url = (
                f"https://datasets-server.huggingface.co/rows"
                f"?dataset=naver-clova-ix/cord-v2&config=default&split={split}&offset={offset}&length={page_size}"
            )
            data = fetch_json(url)
            batch = data.get("rows", [])
            if not batch:
                break
            for item in batch:
                row_idx = item.get("row_idx", offset)
                row = item["row"]
                img_info = row.get("image") or {}
                img_src = img_info.get("src")
                rel_img = f"images/{split}_{row_idx:04d}.jpg"
                if img_src and row_idx < sample_images_per_split:
                    try:
                        download_file(img_src, out_dir / rel_img)
                    except Exception:
                        pass
                rows_all.append({
                    "row_idx": row_idx,
                    "split": split,
                    "image_rel": rel_img if (out_dir / rel_img).exists() else "",
                    "ground_truth": row.get("ground_truth", "{}"),
                })
            total = data.get("num_rows_total", len(rows_all))
            offset += len(batch)
            if offset >= total:
                break
        with open(out_file, "w", encoding="utf-8") as f:
            for r in rows_all:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print(f"[cord-v2] Saved {len(rows_all)} {split} annotated receipts -> {out_file.name}")


def download_invoices_receipts(sample_images: int = 8) -> None:
    """Fetch mychen76/invoices-and-receipts_ocr_v1 test split (125 English/USD invoices & receipts)."""
    out_dir = DATASETS_DIR / "invoices-receipts-en"
    img_dir = out_dir / "images"
    out_dir.mkdir(parents=True, exist_ok=True)
    img_dir.mkdir(parents=True, exist_ok=True)

    out_file = out_dir / "test.jsonl"
    rows_all = []
    offset = 0
    page_size = 50
    while True:
        url = (
            f"https://datasets-server.huggingface.co/rows"
            f"?dataset=mychen76/invoices-and-receipts_ocr_v1&config=default&split=test&offset={offset}&length={page_size}"
        )
        data = fetch_json(url)
        batch = data.get("rows", [])
        if not batch:
            break
        for item in batch:
            row_idx = item.get("row_idx", offset)
            row = item["row"]
            img_info = row.get("image") or {}
            img_src = img_info.get("src")
            rel_img = f"images/en_{row_idx:04d}.jpg"
            if img_src and row_idx < sample_images:
                try:
                    download_file(img_src, out_dir / rel_img)
                except Exception:
                    pass
            rows_all.append({
                "id": row.get("id", row_idx),
                "image_rel": rel_img if (out_dir / rel_img).exists() else "",
                "parsed_data": row.get("parsed_data", {}),
                "raw_data": row.get("raw_data", {}),
            })
        total = data.get("num_rows_total", len(rows_all))
        offset += len(batch)
        if offset >= total:
            break
    with open(out_file, "w", encoding="utf-8") as f:
        for r in rows_all:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"[invoices-receipts-en] Saved {len(rows_all)} English/USD records -> {out_file.name}")


def download_korean_samples(limit: int = 4) -> None:
    """Fetch sample Korean receipt images from HumynLabs/Korean_Receipts_Dataset."""
    out_dir = DATASETS_DIR / "korean-receipts" / "images"
    out_dir.mkdir(parents=True, exist_ok=True)
    try:
        tree = fetch_json(f"https://huggingface.co/api/datasets/{HF_KOREAN_REPO}/tree/main")
        imgs = [
            it["path"]
            for it in tree
            if str(it.get("path", "")).lower().endswith((".jpg", ".jpeg", ".png"))
        ][:limit]
        for rel in imgs:
            safe_name = Path(rel).name.replace(" ", "_")
            download_file(hf_resolve_url(HF_KOREAN_REPO, rel), out_dir / safe_name)
        print(f"[korean-receipts] Saved {len(imgs)} sample Korean receipt images.")
    except Exception as exc:
        print(f"[korean-receipts] Skipped ({exc})")


def main() -> None:
    parser = argparse.ArgumentParser(description="Download multilingual receipt OCR training datasets.")
    parser.add_argument(
        "--mode",
        choices=["sample", "full"],
        default="sample",
        help="sample: curated images + full metadata/JSON annotations; full: all raw images",
    )
    parser.add_argument("--detailed-samples", type=int, default=32)
    parser.add_argument("--basic-per-cat", type=int, default=2)
    parser.add_argument("--sroie-samples", type=int, default=20)
    parser.add_argument("--sroie-zip", type=str, default="")
    parser.add_argument(
        "--only",
        choices=["all", "detailed", "basic", "sroie", "sroie-hf", "cord", "invoices", "korean"],
        default="all",
    )
    args = parser.parse_args()

    if args.only in ("all", "detailed"):
        download_japanese_detailed(args.mode, args.detailed_samples)
    if args.only in ("all", "basic"):
        download_japanese_basic(args.mode, args.basic_per_cat)
    if args.only in ("all", "sroie"):
        download_sroie_v2(
            args.mode,
            args.sroie_samples,
            Path(args.sroie_zip) if args.sroie_zip else None,
        )
    if args.only in ("all", "sroie-hf"):
        download_sroie_hf()
    if args.only in ("all", "cord"):
        download_cord_v2(sample_images_per_split=15 if args.mode == "full" else 8)
    if args.only in ("all", "invoices"):
        download_invoices_receipts(sample_images=12 if args.mode == "full" else 6)
    if args.only in ("all", "korean"):
        download_korean_samples(limit=6 if args.mode == "full" else 3)

    print("Done! Datasets stored under:", DATASETS_DIR)


if __name__ == "__main__":
    main()
