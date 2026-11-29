"""
Reference loader using official `kagglehub` & `datasets` (Hugging Face) APIs.
For zero-dependency downloading in restricted environments, use `download_datasets.py`.
"""

from pathlib import Path


def load_with_kagglehub() -> None:
    import kagglehub
    from kagglehub import KaggleDatasetAdapter

    # 1. Malaysia SROIE v2 via KaggleHub
    sroie_path = kagglehub.dataset_download("urbikn/sroie-datasetv2")
    print("Path to SROIE v2 dataset files:", sroie_path)

    # Optional: Hugging Face adapter lookup when specifying a file_path
    # hf_dataset = kagglehub.load_dataset(
    #     KaggleDatasetAdapter.HUGGING_FACE,
    #     "urbikn/sroie-datasetv2",
    #     "",
    # )
    # print("Hugging Face Dataset:", hf_dataset)


def load_japanese_receipts_with_hf() -> None:
    from datasets import load_dataset

    basic = load_dataset("IngCrowd/japanese-receipts-basic")
    detailed = load_dataset("IngCrowd/japanese-receipts-detailed")
    print("Japanese receipts basic:", basic)
    print("Japanese receipts detailed:", detailed)


if __name__ == "__main__":
    print("Checking repository datasets directory:", Path(__file__).resolve().parents[1] / "datasets")
    load_with_kagglehub()
    load_japanese_receipts_with_hf()
