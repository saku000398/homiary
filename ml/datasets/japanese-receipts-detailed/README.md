---
pretty_name: Japanese Receipt Image Dataset (Detailed Annotations)
language:
  - ja
license: cc-by-nc-4.0
task_categories:
  - image-to-text
  - object-detection
tags:
  - image
  - japanese
  - receipts
  - receipt-ocr
  - document-ai
  - bounding-boxes
  - label-studio
  - pii-masked
size_categories:
  - n<1K
---

# Japanese Receipt Image Dataset (Detailed Annotations)

## Overview

This dataset contains **100 Japanese receipt images with region labels, bounding boxes, and text transcriptions**, selected from IngCrowd's [1,010-image basic receipt dataset](https://huggingface.co/datasets/IngCrowd/japanese-receipts-basic). It contains **2,005 labeled regions and 1,802 transcription entries**.

IngCrowd shares this sample to demonstrate its image collection, OCR annotation, quality-review, and dataset-production capabilities. You are welcome to use, adapt, and share it for non-commercial research, education, and experimentation under **CC BY-NC 4.0**.

The basic release provides 1,010 images and image-level metadata. This detailed release adds region-level annotations to a subset of 100 receipts. The same image filenames are used across both releases; these are overlapping samples, not 100 additional receipts. Image dimensions or masking revisions may differ between releases: always use the images supplied with this detailed release for its bounding boxes.

This is a sample of selected receipt fields, **not exhaustive transcription of every printed character**. Advertisements, explanatory text, and other content may be unannotated. The annotations are field-labeled text regions, not a complete normalized table of products, quantities, unit prices, and totals.

## Contents

| Category | Filename category | Images |
|---|---|---:|
| Convenience stores | `convenience` | 17 |
| Supermarkets | `supermarket` | 21 |
| Drugstores | `drugstore` | 13 |
| Restaurants and food service | `restaurant` | 18 |
| Electronics, apparel, and general retail | `retail` | 16 |
| Gas stations, parking, and transportation | `transport` | 10 |
| Services and other businesses | `services_other` | 5 |
| **Total** | | **100** |

Categories follow this project's operational rules rather than an official industry classification. The sample includes varied receipt layouts and capture conditions, and is not statistically representative of receipts issued in Japan.

## Files

```text
README.md
annotations.json
images/
    receipt_convenience_0001.jpg
    ...
```

Images are stored directly under `images/`, without category subdirectories. Original basic-release filenames are retained, so numbering in this subset has gaps. Each `data.image` value in `annotations.json` is a relative path from the repository root to the corresponding image.

No training, validation, or test split is prescribed. If you create splits, consider grouping by store chain or receipt format to reduce format overlap. Avoid treating the same receipt in the basic and detailed releases as independent examples.

## Labels

Counts below are numbers of regions, not numbers of images.

| Label | Meaning | Regions |
|---|---|---:|
| `store_name` | Store or brand name | 104 |
| `branch_name` | Branch name | 93 |
| `store_address` | Store address | 44 |
| `store_phone` | Store telephone number | 97 |
| `registration_number` | Business / invoice registration number | 94 |
| `store_info` | Other store, company, register, or receipt information | 42 |
| `datetime` | Printed transaction, entry, or settlement date/time | 102 |
| `item_line` | Item, service, or discount line | 537 |
| `subtotal` | Subtotal | 88 |
| `taxable_amount` | Amount subject to a tax rate; not the tax itself | 130 |
| `tax` | Tax amount | 193 |
| `total` | Receipt total | 102 |
| `payment` | Payment method, payment amount, or tendered amount | 123 |
| `change` | Change returned | 52 |
| `pii` | Region selected for privacy masking | 112 |
| `barcode_qr` | Barcode or QR-code region | 92 |

### Annotation conventions

- A box generally covers a text line or a meaningful field, rather than each individual character. Some regions contain multiple lines. Granularity may vary with layout.
- Text is transcribed from visible receipt content. Printed abbreviations are retained rather than expanded into inferred product names.
- Parentheses, currency signs, and other visible symbols are retained where annotated. Wide visual gaps are not intended to encode physical spacing in the transcription.
- The working convention favors half-width Latin letters, digits, and common symbols, full-width katakana, and a single space between separated fields. The release is not guaranteed to be uniformly Unicode-normalized; consumers should define and disclose their own normalization for text matching.
- Discount lines, including discount totals, are handled as `item_line`. Tax-rate target amounts use `taxable_amount`; the tax itself uses `tax`. A mixed line can be split into separate target-amount and tax regions.
- `payment` includes payment methods and tendered amounts. A printed payment line is not automatically relabeled as `total` when no separate total line exists. A missing label does not necessarily mean an annotation error: the field may be absent or outside the annotation scope.
- Boxes may be axis-aligned or rotated. They are not word-level polygons and do not guarantee character-tight boundaries.
- Reading order and links between multiple lines of the same item are not separately encoded. Do not assume the JSON array order is reading order.
- `pii` regions have no non-empty transcription. `barcode_qr` identifies code locations; decoded payloads are not supplied.

## JSON format

`annotations.json` is a JSON array retaining Label Studio's result structure, with worker/account details, project metadata, timestamps, and internal completion controls removed.

Each image record contains:

- `data.image`: relative image path.
- `annotations[0].result`: region and transcription results.
- `type: "rectanglelabels"`: geometry and a semantic label in `value.rectanglelabels`.
- `type: "textarea"`: transcription in `value.text`, an array of strings.

A box and its transcription are paired by the **same `id` within the same image annotation**. Region IDs should not be treated as globally unique across images. Geometry may also be present on the transcription result; the `rectanglelabels` result is the box definition. PII and barcode regions do not require transcriptions.

### Coordinates and rotation

`original_width` and `original_height` are image dimensions in pixels. In each box's `value`, `x`, `y`, `width`, and `height` are percentages of the image width or height, not pixel coordinates. `rotation` is in degrees. `image_rotation` is separate image-level rotation metadata; it is 0 in this release.

Convert percentages before applying rotation:

```python
x = value["x"] / 100 * original_width
y = value["y"] / 100 * original_height
w = value["width"] / 100 * original_width
h = value["height"] / 100 * original_height
```

The rectangle rotates about its top-left anchor `(x, y)`. In image coordinates (x rightward, y downward), its corners are:

```python
import math

a = math.radians(value.get("rotation", 0))
corners = [
    (x + u * math.cos(a) - v * math.sin(a),
     y + u * math.sin(a) + v * math.cos(a))
    for u, v in [(0, 0), (w, 0), (w, h), (0, h)]
]
```

Rotating the image, changing its crop, or applying EXIF orientation differently can invalidate alignment. Use the supplied image orientation and dimensions. Values near 360 degrees represent small rotations equivalent to negative angles.

### Minimal reading example

This example uses Python's standard library and does not require Label Studio:

```python
import json
from pathlib import Path

root = Path(".")
records = json.loads((root / "annotations.json").read_text(encoding="utf-8"))
for record in records:
    results = record["annotations"][0]["result"]
    text_by_id = {
        r["id"]: r["value"].get("text", [])
        for r in results if r["type"] == "textarea"
    }
    for r in results:
        if r["type"] == "rectanglelabels":
            print(record["data"]["image"], r["value"]["rectanglelabels"],
                  text_by_id.get(r["id"], []))
```

## Collection, annotation, and review

Contributors in Japan photographed receipts in everyday environments using their own smartphones. Devices, backgrounds, and lighting were not standardized. This subset was selected from the basic release for detailed annotation.

Annotators used Label Studio to draw regions, assign labels, and transcribe text. The annotations were reviewed, selected corrections were applied, and the exported JSON was checked for image-reference consistency and region/text correspondence. All 100 image references and recorded image dimensions were matched to the supplied detailed-release images.

This process does not constitute independent double annotation or establish a measured accuracy rate. Transcription errors, missed fields, inconsistent boundaries, and ambiguous labels may remain. No OCR model performance is reported.

## Privacy masking

Selected privacy-sensitive regions were permanently covered with black rectangles in the released images. These include personal names and visible portions of membership and payment-card identifiers where selected during review. Unmasked originals and transcriptions of masked PII are not included.

Public store and corporate information can remain visible. **Barcodes, QR codes, and transaction numbers are not masked solely because they identify a transaction.** The `barcode_qr` label describes a code's location and is not a masking instruction. A `pii` region describes a selected masking region; neither label should be treated as an exhaustive privacy-detection benchmark.

Masking does not guarantee elimination of every re-identification risk. Please avoid attempts to identify or profile individuals. Report privacy concerns or annotation issues to `aidatasets@ingcrowd.jp`, quoting the image filename and, if relevant, the region ID.

## Uses and limitations

Potential uses include non-commercial Japanese receipt OCR experiments, semantic field detection, layout analysis, and annotation-workflow exploration.

- The 100-image sample is small and not representative of all Japanese receipts.
- Chains, regions, layouts, products, dates, and payment methods are not evenly sampled.
- Selected text regions are annotated; full-page OCR coverage and complete item-level relationships are not provided.
- Text, label, spacing, and boundary consistency may vary. Define an evaluation scope and normalization before measuring accuracy.
- Privacy-masked content is unavailable as recognition ground truth. A missing text entry for a PII or barcode region is expected.
- This release is not supplied in COCO or another task-specific benchmark schema. Consumers may convert the JSON for their chosen tools.

## License and contact

Released under [Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)](https://creativecommons.org/licenses/by-nc/4.0/). Please credit **IngCrowd Inc.** and this dataset when using it, and follow the license conditions.

For custom image collection, OCR transcription, bounding-box annotation, quality review, or research support:

- English website: https://www.ingcrowd.jp/en/
- Japanese website: https://www.ingcrowd.jp/
- Email: `aidatasets@ingcrowd.jp`
- Hugging Face organization: https://huggingface.co/IngCrowd

---

# 日本語

## 概要

[日本のレシート画像1,010枚の基本版](https://huggingface.co/datasets/IngCrowd/japanese-receipts-basic)から選んだ**100枚**に、領域ラベル・バウンディングボックス・文字転記を付けた詳細版です。**2,005領域、1,802件の文字転記**を収録しています。

株式会社イングクラウドの画像収集、OCRアノテーション、検品、データセット制作のサンプルとして公開します。CC BY-NC 4.0の条件に従い、非商用の研究・教育・検証等に自由にご利用・加工・共有いただけます。

基本版は1,010枚の画像と画像単位の基本属性、詳細版はそのうち100枚の画像と領域単位の注釈です。同じレシートには共通のファイル名を使用します。詳細版は追加の100枚ではありません。画像サイズやマスキングの更新状況が基本版と異なる場合があるため、ボックスには必ず詳細版に同梱した画像を使用してください。

**すべての印字を網羅する全文OCRではありません。** 広告・説明文等は注釈対象に含まれない場合があります。また、商品・数量・単価・金額を正規化した完全な明細テーブルではなく、項目ラベルを付けた文字領域を収録しています。

## 収録内容・構成

| 業種 | ファイル名内のカテゴリ | 枚数 |
|---|---|---:|
| コンビニ | `convenience` | 17 |
| スーパー | `supermarket` | 21 |
| ドラッグストア | `drugstore` | 13 |
| 飲食店 | `restaurant` | 18 |
| 家電・衣料・雑貨等の小売 | `retail` | 16 |
| ガソリンスタンド・駐車場・交通 | `transport` | 10 |
| サービス・その他 | `services_other` | 5 |
| **合計** | | **100** |

業種はプロジェクト上の分類です。日本のレシート全体を統計的に代表する標本ではありません。

リポジトリ直下に `README.md` と `annotations.json`、`images/` 直下に100枚の画像を配置します。詳細版の画像はカテゴリ別サブフォルダに分けません。基本版のファイル名を維持しているため、番号には欠番があります。`data.image` はリポジトリ直下からの相対パスです。

学習・検証・テストの分割は指定していません。利用者が分割する際は、同じチェーンや様式の偏り、基本版と詳細版に含まれる同一レシートの重複に注意してください。

## ラベル

件数は画像数ではなく領域数です。

| ラベル | 意味 | 領域数 |
|---|---|---:|
| `store_name` | 店舗名・ブランド名 | 104 |
| `branch_name` | 支店名・店舗の支店表記 | 93 |
| `store_address` | 店舗住所 | 44 |
| `store_phone` | 店舗電話番号 | 97 |
| `registration_number` | 事業者・適格請求書発行事業者の登録番号 | 94 |
| `store_info` | その他の店舗・運営会社・レジ・伝票等の情報 | 42 |
| `datetime` | 取引・入庫・精算等の日時 | 102 |
| `item_line` | 商品・サービス・値引きの明細行 | 537 |
| `subtotal` | 小計 | 88 |
| `taxable_amount` | 税率別の対象額。税額そのものとは区別 | 130 |
| `tax` | 税額 | 193 |
| `total` | 合計金額 | 102 |
| `payment` | 支払方法・支払額・預り金額等 | 123 |
| `change` | お釣り | 52 |
| `pii` | 個人情報等のマスキング対象領域 | 112 |
| `barcode_qr` | バーコード・QRコード領域 | 92 |

### 注釈の読み方

- 原則として文字1字ごとではなく、行や意味のある項目単位で囲みます。複数行の領域や、様式による粒度の差も含みます。
- 印字された略称等を転記し、正式な商品名等を推測して補完することは目的としていません。
- 括弧・通貨記号等は注釈対象の表記に含めます。紙面上の広い余白を、その幅に比例する数のスペースで表すものではありません。
- 作業上は英数字・一般的な記号を半角、カタカナを全角、項目間の空白を1個とする方針ですが、全件のUnicode正規化を保証するものではありません。文字列評価では正規化条件を定めてください。
- 値引き明細・値引き合計は `item_line`、税率別対象額は `taxable_amount`、税額そのものは `tax` と扱います。同じ行の対象額と税額を別々の領域に分けた例もあります。
- `payment` は支払方法・支払額・預り金額等です。独立した合計行がない場合に、支払い行を機械的に `total` とするものではありません。ラベルがない項目は、印字自体がない場合や注釈対象外の場合もあります。
- ボックスには回転のないものと回転のあるものが混在します。文字単位の輪郭や、文字に密着したポリゴンではありません。
- 読み順や、同じ商品の複数行を関連付ける情報は別途付与していません。JSONの配列順を読み順とみなさないでください。
- `pii` に非空の文字転記は含めません。`barcode_qr` は位置の注釈で、コードを読み取った内容は収録しません。

## JSONと座標

`annotations.json` はLabel Studioの結果構造を維持したJSON配列です。作業者・アカウント・プロジェクト情報、日時、内部の作業完了チェック等は公開用JSONから除いています。

各画像の `data.image` が画像パス、`annotations[0].result` が結果配列です。`rectanglelabels` 型に座標と `value.rectanglelabels` のラベル、`textarea` 型に `value.text` の文字列配列を格納します。**同じ画像の同じ注釈内で `id` が一致する結果**が、ボックスと文字転記の組です。IDを画像横断で一意とは扱わないでください。PIIやコード領域には文字転記を必須としていません。

`original_width`・`original_height` は画像のピクセル寸法です。`value` 内の `x`・`y`・`width`・`height` は画像幅・高さに対する百分率、`rotation` は度数です。矩形は左上の基準点を中心に回転します。ピクセル変換・四隅の計算例は英語セクションに掲載しています。`image_rotation` は別の画像回転情報で、本リリースでは0です。

転記結果にも座標が入る場合がありますが、ボックスの定義は `rectanglelabels` 側を使用してください。画像の回転・切り抜き・EXIF解釈を変更すると位置がずれる場合があります。同梱画像の向きと寸法を基準にしてください。

JSONはLabel Studioなしでも読み取れます。英語セクションにPython標準ライブラリによる読み取り例を掲載しています。

## 収集・注釈・確認

日本国内の協力者が、自身のスマートフォンで日常環境のレシートを撮影しました。端末・背景・照明は統一していません。基本版から100枚を選び、Label Studioで領域指定・ラベル付与・文字転記を行いました。

注釈を確認して一部を修正し、画像参照・記録寸法・ボックスと転記の対応を検査しています。100枚すべてについて、参照先と寸法を詳細版の同梱画像と照合しました。

独立した二重アノテーションによる精度測定ではありません。転記誤り、囲み忘れ、領域の粒度やラベルの揺れが残る可能性があります。OCRモデルの性能評価値は付けていません。

## マスキング

確認時に選んだ個人名、会員番号・決済カード番号の表示部分等は、公開画像へ黒い長方形として反映しています。マスキング前の原画像や、マスキングしたPIIの文字転記は含みません。

一般公開されている店舗・法人情報は残る場合があります。**バーコード・QRコード・取引番号は、取引を識別するという理由だけでは黒塗りしません。** `barcode_qr` は位置ラベルであり、黒塗りの指示ではありません。`pii` は選定したマスキング領域を示します。いずれも網羅的な個人情報検出ベンチマークとして設計したラベルではありません。

マスキングにより再識別リスクが完全になくなることを保証するものではありません。個人の特定・プロファイリングを目的とする利用はお控えください。問題を確認した場合は、画像ファイル名と必要に応じて領域IDを添えて `aidatasets@ingcrowd.jp` へご連絡ください。

## 用途・制約

日本語レシートOCR、項目領域検出、レイアウト解析、アノテーション工程の検証等に利用できます。

- 小規模なサンプルで、地域・チェーン・様式・商品・日付・決済方法の分布は均等ではありません。
- 注釈は選定した文字領域が対象です。全文の網羅性や、商品ごとの完全な構造化・行間の関連付けは提供しません。
- 転記・ラベル・空白・ボックス境界に揺れが残る可能性があります。評価対象と文字列正規化の条件を定めて使用してください。
- 黒塗り箇所は文字認識の正解データとして使用できません。PII・コード領域の転記がないことは仕様です。
- COCO等の用途別形式には変換していません。必要に応じてJSONを変換して利用してください。

## ライセンス・お問い合わせ

[Creative Commons Attribution-NonCommercial 4.0 International（CC BY-NC 4.0）](https://creativecommons.org/licenses/by-nc/4.0/)で公開します。利用時は株式会社イングクラウドと本データセットを明示し、ライセンス条件に従ってください。

独自の画像収集、OCR文字転記、ボックスアノテーション、検品、研究支援についてもお問い合わせいただけます。

- Website: https://www.ingcrowd.jp/
- English: https://www.ingcrowd.jp/en/
- Email: `aidatasets@ingcrowd.jp`
- Hugging Face: https://huggingface.co/IngCrowd
