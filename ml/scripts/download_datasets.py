#!/usr/bin/env python3
"""
Download receipt OCR datasets for ML training & evaluation (isolated from the web app).

Datasets:
1. Malaysia SROIE v2 (Kaggle: urbikn/sroie-datasetv2)
2. Japanese Receipts Basic (Hugging Face: IngCrowd/japanese-receipts-basic, 1,010 images)
3. Japanese Receipts Detailed (Hugging Face: IngCrowd/japanese-receipts-detailed, 100 annotated images)

Usage:
  python3 ml/scripts/download_datasets.py --mode sample   # Fast, repo-friendly curated subset + full metadata/annotations
  python3 ml/scripts/download_datasets.py --mode full     # Full ~2.5 GB download of all images across all 3 datasets
"""

from __future__ import annotations

import argparse
import csv
import json
import shutil
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parents[1]
DATASETS_DIR = ML_ROOT / "datasets"

HF_BASIC_REPO = "IngCrowd/japanese-receipts-basic"
HF_DETAILED_REPO = "IngCrowd/japanese-receipts-detailed"
KAGGLE_SROIE_URL = "https://www.kaggle.com/api/v1/datasets/download/urbikn/sroie-datasetv2"


def download_file(url: str, dest: Path, force: bool = False) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0 and not force:
        return
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as resp, open(dest, "wb") as out:
        shutil.copyfileobj(resp, out)


def hf_resolve_url(repo: str, rel_path: str) -> str:
    return f"https://huggingface.co/datasets/{repo}/resolve/main/{rel_path}"


def download_japanese_detailed(mode: str, sample_limit: int) -> None:
    out_dir = DATASETS_DIR / "japanese-receipts-detailed"
    out_dir.mkdir(parents=True, exist_ok=True)

    print("[japanese-receipts-detailed] Downloading README & annotations.json...")
    download_file(hf_resolve_url(HF_DETAILED_REPO, "README.md"), out_dir / "README.md")
    download_file(hf_resolve_url(HF_DETAILED_REPO, "annotations.json"), out_dir / "annotations.json")

    records = json.loads((out_dir / "annotations.json").read_text(encoding="utf-8"))
    target_records = records if mode == "full" else records[:sample_limit]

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
            # Find sample IDs from train and test splits, keeping img + box + entities triplets intact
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
                    or n.endswith(".txt") and "/img/" not in n and "/box/" not in n and "/entities/" not in n
                )
            ]
            print(f"[sroie-datasetv2] Extracting {len(chosen_imgs)} sample receipt triplets ({len(to_extract)} files)...")
            for member in to_extract:
                target = out_dir / member
                target.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(member) as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)

    if tmp_dir is not None and tmp_dir.exists():
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Download receipt training datasets.")
    parser.add_argument(
        "--mode",
        choices=["sample", "full"],
        default="sample",
        help="sample: metadata + curated images (~30MB); full: all ~2.5GB raw images",
    )
    parser.add_argument("--detailed-samples", type=int, default=20)
    parser.add_argument("--basic-per-cat", type=int, default=2)
    parser.add_argument("--sroie-samples", type=int, default=20)
    parser.add_argument("--sroie-zip", type=str, default="")
    parser.add_argument(
        "--only",
        choices=["all", "detailed", "basic", "sroie"],
        default="all",
        help="Select which dataset(s) to download",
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
    print("Done! Datasets stored under:", DATASETS_DIR)


if __name__ == "__main__":
    main()
