#!/usr/bin/env python3
"""Fine-tune Tesseract on local IngCrowd receipt images for non-commercial research."""

import argparse
import json
import math
import os
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import subprocess
import unicodedata

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
SOURCE = "IngCrowd/japanese-receipts-detailed"
LABELS = {"datetime", "item_line", "subtotal", "tax", "taxable_amount", "total"}


def normalized(text):
    # The Japanese Tesseract charset uses a backslash for the yen glyph.
    return unicodedata.normalize("NFKC", text).replace("¥", "\\")


def store_key(row):
    store = normalized(row["fields"].get("store_name") or "").casefold()
    return "".join(char for char in store if char.isalnum())


def load_split(split):
    records = []
    for line in (ROOT / "ml" / "prepared" / f"{split}.jsonl").read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row["source"] == SOURCE:
            path = ROOT / "ml" / "datasets" / row["image_path"]
            if path.is_file() and store_key(row):
                records.append((row, path, sha256(path.read_bytes()).digest()))
    return records


def crop_line(image, box):
    x = image.width * box["x"] / 100
    y = image.height * box["y"] / 100
    width = image.width * box["width"] / 100
    height = image.height * box["height"] / 100
    if width < 12 or height < 8:
        return None
    angle = math.radians(box.get("rotation", 0))
    cosine, sine = math.cos(angle), math.sin(angle)
    # Label Studio rotates rectangles clockwise around the top-left point.
    padding = 0.12 * height
    output = image.transform(
        (math.ceil(width + 2 * padding), math.ceil(height + 2 * padding)),
        Image.Transform.AFFINE,
        (
            cosine, -sine, x - padding * (cosine - sine),
            sine, cosine, y - padding * (sine + cosine),
        ),
        resample=Image.Resampling.BICUBIC,
        fillcolor=255,
    )
    return ImageOps.expand(ImageOps.autocontrast(output), border=8, fill=255)


def write_crops(records, output_dir):
    output_dir.mkdir(parents=True, exist_ok=True)
    samples = []
    for row, path, _ in records:
        with Image.open(path) as source:
            image = source.convert("L")
        for index, region in enumerate(row["regions"]):
            text = normalized(region.get("text") or "").strip()
            if region["label"] not in LABELS or not region.get("bbox_pct"):
                continue
            if not text or len(text.splitlines()) != 1:
                continue
            text = " ".join(text.split())
            crop = crop_line(image, region["bbox_pct"])
            if crop is None:
                continue
            stem = output_dir / f"{row['id']}-{index:03d}"
            crop.save(stem.with_suffix(".png"), dpi=(300, 300))
            bounds = f"0 0 {crop.width} {crop.height} 0\n"
            stem.with_suffix(".box").write_text(
                "".join(f"{char} {bounds}" for char in text) + f"\t {bounds}",
                encoding="utf-8",
            )
            samples.append((stem, text))
    return samples


def command(*args, **kwargs):
    return subprocess.run([str(arg) for arg in args], check=True, **kwargs)


def make_lstmf(sample, base_dir):
    stem, _ = sample
    result = command(
        "tesseract", stem.with_suffix(".png"), stem,
        "--tessdata-dir", base_dir, "-l", "jpn", "--psm", "13", "-c", "tessedit_train_line_recognizer=1",
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
    )
    output = stem.with_suffix(".lstmf")
    if not output.is_file():
        raise RuntimeError(f"Training example was not generated: {stem.name}: {result.stderr}")
    return str(output)


def edit_distance(actual, expected):
    previous = list(range(len(expected) + 1))
    for i, char in enumerate(actual, start=1):
        current = [i]
        for j, ref in enumerate(expected, start=1):
            current.append(min(previous[j] + 1, current[-1] + 1, previous[j - 1] + (char != ref)))
        previous = current
    return previous[-1]


def score(samples, model_dir, model, executor):
    def recognize(sample):
        stem, text = sample
        result = command(
            "tesseract", stem.with_suffix(".png"), "stdout",
            "--tessdata-dir", model_dir, "-l", model, "--psm", "13",
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        )
        actual = "".join(normalized(result.stdout).split())
        expected = "".join(text.split())
        return edit_distance(actual, expected), len(expected), actual == expected

    results = list(executor.map(recognize, samples))
    edits = sum(result[0] for result in results)
    chars = sum(result[1] for result in results)
    exact = sum(result[2] for result in results)
    return {"errors": edits, "characters": chars, "cer": edits / chars, "exactLines": exact}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-model", type=Path, required=True, help="Float jpn.traineddata from tessdata_best")
    parser.add_argument("--baseline-dir", type=Path, required=True, help="Directory of the current runtime jpn.traineddata")
    parser.add_argument("--output", type=Path, default=ROOT / "data" / "ocr-training" / "run")
    parser.add_argument("--iterations", type=int, default=600)
    args = parser.parse_args()
    if args.iterations < 1:
        parser.error("--iterations must be positive")
    base = args.base_model.resolve()
    if base.name != "jpn.traineddata" or not base.is_file():
        parser.error("--base-model must point to an existing jpn.traineddata")
    baseline_dir = args.baseline_dir.resolve()
    if not (baseline_dir / "jpn.traineddata").is_file():
        parser.error("--baseline-dir must contain the runtime jpn.traineddata")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    os.environ["OMP_THREAD_LIMIT"] = "1"

    held_out = load_split("val")
    held_out_ids = {row["id"] for row, _, _ in held_out}
    held_out_stores = {store_key(row) for row, _, _ in held_out}
    used_hashes = {digest for _, _, digest in held_out}
    training = []
    for row, path, digest in load_split("train"):
        if row["id"] in held_out_ids or store_key(row) in held_out_stores or digest in used_hashes:
            continue
        training.append((row, path, digest))
        used_hashes.add(digest)
    train_samples = write_crops(training, output / "train")
    eval_samples = write_crops(held_out, output / "held-out")
    if not train_samples or not eval_samples:
        raise RuntimeError("Both splits need local images with text-line annotations")
    print(f"Training: {len(training)} receipts / {len(train_samples)} lines", flush=True)
    print(f"Held-out: {len(held_out)} receipts / {len(eval_samples)} lines", flush=True)

    with ThreadPoolExecutor(max_workers=2) as executor:
        lstmf_files = list(executor.map(lambda sample: make_lstmf(sample, base.parent), train_samples))
        train_list = output / "train.list"
        train_list.write_text("\n".join(lstmf_files) + "\n", encoding="utf-8")
        base_lstm = output / "jpn.lstm"
        command("combine_tessdata", "-e", base, base_lstm)
        prefix = output / "receipt"
        command(
            "lstmtraining", "--continue_from", base_lstm, "--traineddata", base,
            "--train_listfile", train_list, "--model_output", prefix,
            "--learning_rate", "0.0001", "--max_iterations", args.iterations,
        )
        command(
            "lstmtraining", "--stop_training", "--convert_to_int",
            "--continue_from", output / "receipt_checkpoint",
            "--traineddata", base, "--model_output", output / "jpn_receipt.traineddata",
        )
        report = {
            "source": SOURCE,
            "license": "CC BY-NC 4.0",
            "trainingReceipts": len(training),
            "trainingLines": len(train_samples),
            "heldOutReceipts": len(held_out),
            "heldOutLines": len(eval_samples),
            "iterations": args.iterations,
            "runtimeJapaneseModel": score(eval_samples, baseline_dir, "jpn", executor),
            "baseFloatModel": score(eval_samples, base.parent, "jpn", executor),
            "trainedModel": score(eval_samples, output, "jpn_receipt", executor),
        }
        report_path = output / "report.json"
        report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    main()
