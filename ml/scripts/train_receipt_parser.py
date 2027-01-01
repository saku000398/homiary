#!/usr/bin/env python3
"""
Train a compact, multilingual receipt-parsing statistical model & lexicon
from the isolated `/ml/prepared/all_annotations.jsonl` datasets.

License compliance:
- Raw CC BY-NC 4.0 dataset images/records remain strictly inside `/ml/`.
- This script exports ONLY generalized token log-likelihood weights, structural
  priors, and multilingual parsing rules into `/core/receipts/learned_receipt_model.json`.
"""

import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREPARED_PATH = ROOT / "ml" / "prepared" / "all_annotations.jsonl"
OUT_MODEL_PATH = ROOT / "core" / "receipts" / "learned_receipt_model.json"


def tokenize_for_stats(text: str) -> list[str]:
    if not text:
        return []
    lower = text.lower()
    # Keep informative words & Japanese/CJK/Hangul chunks, drop pure digits/phone/reg
    cleaned = re.sub(r"t\d{13}", " <regno> ", lower)
    cleaned = re.sub(r"\d{2,4}[-ー]\d{2,4}[-ー]\d{3,4}", " <phone> ", cleaned)
    cleaned = re.sub(r"[¥￥$€£₩฿]\s*[\d,\.]+", " <money> ", cleaned)
    cleaned = re.sub(r"[\d,\.]+\s*円", " <money> ", cleaned)
    cleaned = re.sub(r"\b\d+\b", " <num> ", cleaned)

    tokens: list[str] = []
    # Alphanumeric words
    for m in re.findall(r"[a-z]{2,}|<[^>]+>", cleaned):
        tokens.append(m)
    # Japanese/CJK/Hangul short meaningful chunks + 2-grams/3-grams for key markers
    for seq in re.findall(r"[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+", cleaned):
        if 1 <= len(seq) <= 8:
            tokens.append(seq)
        for n in (2, 3):
            if len(seq) >= n:
                for i in range(len(seq) - n + 1):
                    gram = seq[i : i + n]
                    tokens.append(gram)
    return list(dict.fromkeys(tokens))


def build_model() -> dict:
    label_token_counts: dict[str, Counter] = defaultdict(Counter)
    label_doc_counts: Counter = Counter()
    store_suffix_tokens: Counter = Counter()

    records_used = 0
    if PREPARED_PATH.exists():
        with open(PREPARED_PATH, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                rec = json.loads(line)
                src = rec.get("source", "")
                if src == "IngCrowd/japanese-receipts-detailed":
                    records_used += 1
                    for reg in rec.get("regions", []):
                        lbl = reg.get("label", "")
                        txt = reg.get("text", "")
                        if not lbl or not txt:
                            continue
                        # Map granular labels into parser line classes
                        if lbl in ("total",):
                            cls = "total"
                        elif lbl in ("subtotal", "taxable_amount"):
                            cls = "subtotal"
                        elif lbl in ("tax",):
                            cls = "tax"
                        elif lbl in ("payment", "change"):
                            cls = "payment"
                        elif lbl in ("datetime",):
                            cls = "datetime"
                        elif lbl in ("store_name", "branch_name"):
                            cls = "store"
                        elif lbl in (
                            "store_address",
                            "store_phone",
                            "registration_number",
                            "barcode_qr",
                            "pii",
                            "store_info",
                        ):
                            cls = "meta"
                        elif lbl == "item_line":
                            cls = "item"
                        else:
                            continue

                        label_doc_counts[cls] += 1
                        for tok in tokenize_for_stats(txt):
                            label_token_counts[cls][tok] += 1

                    # Generalize store suffix hints (no full names stored unless generic suffix)
                    sname = (rec.get("fields", {}) or {}).get("store_name") or ""
                    for suf in ("店", "マート", "スーパー", "薬局", "ドラッグ", "珈琲", "カフェ", "食堂", "製麺"):
                        if suf in sname:
                            store_suffix_tokens[suf] += 1

                elif src == "urbikn/sroie-datasetv2":
                    records_used += 1
                    flds = rec.get("fields", {}) or {}
                    company = (flds.get("company") or "").lower()
                    for suf in ("sdn bhd", "sdn. bhd", "enterprise", "trading", "marketing", "hardware", "mart", "pharmacy", "restaurant", "cafe", "bakery"):
                        if suf in company:
                            store_suffix_tokens[suf] += 1
                    for ol in rec.get("ocr_lines", []):
                        txt = (ol.get("text") or "").strip()
                        if not txt:
                            continue
                        low = txt.lower()
                        if any(k in low for k in ("total incl", "grand total", "total amount", "net total", "amount due")):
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
                        label_doc_counts[cls] += 1
                        for tok in tokenize_for_stats(txt):
                            label_token_counts[cls][tok] += 1

    # Compute smoothed log-odds weights for key structural line classes
    # Exclude personal/specific identifiers; retain tokens occurring >= 2 times and <= 6 chars or generic tags
    classes = ["total", "subtotal", "tax", "payment", "store", "item", "meta"]
    total_docs = sum(label_doc_counts[c] for c in classes) or 1
    vocab = set()
    for c in classes:
        for tok, cnt in label_token_counts[c].items():
            if cnt >= 2 and (tok.startswith("<") or len(tok) <= 6 or tok in ("subtotal", "discount", "receipt", "invoice", "change")):
                vocab.add(tok)

    line_class_weights: dict[str, dict[str, float]] = {}
    for c in classes:
        c_docs = label_doc_counts[c] or 1
        other_docs = max(1, total_docs - c_docs)
        weights: dict[str, float] = {}
        for tok in vocab:
            pos = label_token_counts[c][tok]
            neg = sum(label_token_counts[oc][tok] for oc in classes if oc != c)
            p_pos = (pos + 0.5) / (c_docs + 1.0)
            p_neg = (neg + 0.5) / (other_docs + 1.0)
            log_odds = math.log(p_pos / p_neg)
            if abs(log_odds) >= 0.8 and (pos >= 2 or neg >= 3):
                weights[tok] = round(log_odds, 3)
        # Keep top 80 most informative tokens per class to stay compact
        sorted_w = sorted(weights.items(), key=lambda kv: abs(kv[1]), reverse=True)[:80]
        line_class_weights[c] = dict(sorted_w)

    model = {
        "version": 1,
        "trainedOnRecords": records_used,
        "description": "Multilingual learned receipt parser weights & lexicons (no raw CC BY-NC text/images).",
        "lineClassWeights": line_class_weights,
        "keywords": {
            "totalPositive": [
                # Japanese
                "お買上合計", "お買い上げ合計", "お会計合計", "ご請求金額", "ご請求額",
                "合計金額", "総合計", "領収金額", "税込合計", "支払合計", "お支払合計",
                "料金計", "合計", "総計", "計(", "計 ",
                # English / Malay (SROIE)
                "total amt payable", "total payable", "amount payable", "net payable",
                "total sales (inclusive", "total sales inclusive", "total sales incluslve",
                "total inclusive gst", "total inclusive", "total incl. gst", "total incl gst",
                "total rm inc.gst", "total rm incl", "total amt incl",
                "grand total", "total amount", "net total", "amount due",
                "balance due", "total(rm)", "total (rm)", "total rm",
                "total incl", "total (incl", "total sales",
                "jumlah besar", "jumlah", "total",
                # Chinese / Taiwanese
                "总计", "総計", "合计", "合計", "实付", "實付", "应付", "應付", "总金额", "總金額",
                # Korean
                "합계", "총액", "총합계", "결제금액", "청구금액",
                # European
                "montant total", "total ttc", "gesamtsumme", "summe", "importe total", "totale",
            ],
            "totalStrongExact": [
                "合計", "お買上合計", "総合計", "ご請求額", "合計金額", "料金計",
                "total amt payable", "total payable", "amount payable",
                "total sales (inclusive", "total sales inclusive", "total sales incluslve",
                "total inclusive gst", "total inclusive",
                "total rm inc.gst", "total amt incl", "total(rm)", "total (rm)",
                "grand total", "total amount", "net total", "amount due",
                "jumlah besar", "总计", "合计", "实付", "합계", "총액", "결제금액",
            ],
            "totalExclude": [
                # Subtotal / pre-tax / excluding tax
                "小計", "小計額", "税抜小計", "外税対象", "内税対象", "対象額", "非課税", "タイショウ",
                "subtotal", "sub total", "sub-total", "sub.total", "小计", "소계",
                "excluding gst", "excl. gst", "excl gst", "excluded gst", "excilide gst", "before gst", "before tax",
                # Tax lines & GST summary tables
                "消費税", "内消費税", "外税", "内税", "軽減税", "税額", "課税", "税合計", "外税計", "税率",
                "tax summary", "gst summary", "tax code", "total gst", "gst(rm)", "gst rm:",
                "gst", "sst", "vat", "mwst", "tva",
                "부가세", "부가가치세", "增值税", "稅額",
                # Payment / change / rounding / points / discount totals
                "お預り", "お預かり", "お釣り", "お釣", "釣銭", "つり銭",
                "現金", "クレジット", "電子マネー", "paypay", "suica", "pasmo", "icoca",
                "ポイント", "獲得", "利用ポイント", "残高", "miles", "petron miles",
                "値引合計", "割引合計", "合計値引", "discount", "total discount",
                "change", "cash", "tender", "tendered", "paid amount", "paid", "payment",
                "visa", "visa card", "mastercard", "amex", "approval code", "auth code",
                "rounding", "round adj", "adjustment",
                # Item counts / meta
                "点数", "買上点数", "登録番号", "事業者", "tel", "fax", "roc no", "invoice no",
                "qty", "quantity", "tot qty", "total qty", "total item", "item(s)",
                "おつり", "거스름돈", "현금", "카드", "找零", "实收", "现金",
            ],
            "subtotal": [
                "小計", "小计", "소계", "subtotal", "sub total", "sub-total",
                "税抜", "excl. gst", "before tax", "net amount",
            ],
            "tax": [
                "消費税", "内消費税", "外税", "内税", "軽減税率", "税率",
                "gst", "sst", "vat", "service charge", "svc chg", "tax",
                "부가세", "税", "稅",
            ],
            "discount": [
                "割引", "値引", "クーポン", "見切", "特売引", "タイムセール",
                "discount", "disc", "off", "promo", "coupon", "rebate", "less",
                "折扣", "优惠", "할인", "쿠폰",
            ],
            "paymentMeta": [
                "お預り", "お預かり", "お釣", "お釣り", "釣銭", "つり", "現金",
                "クレジット", "一括", "電子マネー", "交通系", "バーコード決済",
                "cash", "change", "visa", "visa card", "master", "card", "paid", "tender",
                "approval code", "auth code", "trace no", "batch no", "terminal",
                "ewallet", "grabpay", "tng", "rounding", "points", "ポイント",
                "找零", "现金", "거스름돈", "카드", "현금",
            ],
            "nonItemLines": [
                "領収証", "領収書", "レシート", "お買い上げ", "ありがとう", "またのお越し",
                "お買上明細", "利用期限", "登録番号", "事業者", "電話", "tel", "fax", "営業時間", "担当", "レジ",
                "税率", "対象", "印紙", "控え", "お客様控", "店舗", "住所",
                "tax invoice", "simplified tax invoice", "cash bill", "official receipt",
                "receipt#", "invoice no", "date", "time", "cashier", "sales person",
                "salesperson", "bill to", "address", "description", "qty", "price", "amount",
                "jalan", "bandar", "taman", "lorong", "johor", "selangor", "masai",
                "thank you", "welcome", "please come again", "goods sold",
                "copy", "duplicate", "customer copy", "roc no", "gst no", "sst no",
                "reg no", "email", "www.", "http", "powered by",
            ],
            "storeBadTokens": [
                "copy", "tax invoice", "simplified tax invoice", "cash bill",
                "official receipt", "receipt", "invoice", "領収証", "領収書", "レシート",
                "tel", "fax", "email", "roc no", "gst no", "date", "time", "cashier",
                "bill to", "welcome", "thank you", "事業者", "登録番号", "電話",
            ],
            "storeGoodSuffixes": [
                "sdn bhd", "sdn. bhd", "bhd", "enterprise", "trading", "marketing",
                "mart", "supermarket", "pharmacy", "bakery", "cafe", "bistro",
                "restaurant", "kitchen", "hotel", "resort", "souvenir", "store",
                "shop", "ltd", "inc", "llc", "co.,", "gmbh",
                "店", "マート", "スーパー", "ストア", "薬局", "ドラッグ", "食堂",
                "レストラン", "居酒屋", "カフェ", "珈琲", "ベーカリー", "百貨店", "モール",
                "超市", "便利店", "药房", "餐厅", "마트", "편의점", "약국", "식당",
            ],
            "expirationMarkers": [
                "賞味期限", "消費期限", "賞味", "消費", "有効期限", "品質保持期限",
                "best before", "use by", "sell by", "exp", "expiry", "bb",
                "保质期", "有效期限", "유통기한", "소비기한", "까지",
            ],
        },
        "currencySignals": {
            "JPY": {
                "symbols": ["¥", "￥", "円", "jpy"],
                "context": ["消費税", "軽減税率", "税込", "税抜", "お預り", "事業者登録番号", "東京都", "大阪府", "名古屋", "領収証"],
            },
            "MYR": {
                "symbols": ["rm", "myr"],
                "context": ["sdn bhd", "sdn. bhd", "gst no", "sst", "johor", "selangor", "kuala lumpur", "penang", "masai", "jalan", "taman", "malaysia"],
            },
            "USD": {
                "symbols": ["us$", "usd", "$"],
                "context": ["usa", "united states", "waikiki", "honolulu", "new york", "california", "texas", "sales tax", "state tax", "zip"],
            },
            "EUR": {
                "symbols": ["€", "eur"],
                "context": ["tva", "mwst", "iva", "paris", "berlin", "munich", "madrid", "rome", "amsterdam", "brutto", "netto"],
            },
            "GBP": {
                "symbols": ["£", "gbp"],
                "context": ["uk", "london", "manchester", "vat reg", "united kingdom"],
            },
            "KRW": {
                "symbols": ["₩", "krw", "원"],
                "context": ["부가세", "합계", "영수증", "사업자", "서울", "부산"],
            },
            "TWD": {
                "symbols": ["nt$", "twd", "台幣", "新台幣"],
                "context": ["統一發票", "發票", "台北", "高雄", "台灣", "統編"],
            },
            "THB": {
                "symbols": ["฿", "thb", "บาท"],
                "context": ["bangkok", "thailand", "vat included"],
            },
            "SGD": {
                "symbols": ["s$", "sgd"],
                "context": ["singapore", "gst reg"],
            },
            "AUD": {
                "symbols": ["a$", "aud"],
                "context": ["australia", "abn", "sydney", "melbourne"],
            },
            "CNY": {
                "symbols": ["cny", "rmb", "元", "人民币"],
                "context": ["增值税", "发票", "实付", "微信", "支付宝", "北京", "上海", "深圳"],
            },
        },
        "categoryRules": [
            {
                "target": "dining",
                "subcategory": "レストラン・居酒屋",
                "keywords": [
                    "ランチ", "ディナー", "定食", "ラーメン", "うどん", "そば", "パスタ", "ピザ",
                    "カフェ", "居酒屋", "レストラン", "食事", "割り勘", "お通し", "チャージ",
                    "盛合せ", "盛り合わせ", "刺身", "焼き鳥", "からあげ", "唐揚げ", "生ビール",
                    "ハイボール", "サワー", "ワインボトル", "bistro", "restaurant", "cafe",
                    "latte", "espresso", "burger", "pizza", "pasta", "steak", "ramen",
                    "sushi", "noodle", "fried rice", "laksa", "nasi lemak", "teh tarik",
                    "kopi", "makan", "dim sum", "火锅", "拉面", "비빔밥", "김치찌개", "삼겹살",
                ],
            },
            {
                "target": "travel",
                "subcategory": "お土産",
                "keywords": [
                    "土産", "みやげ", "souvenir", "duty free", "免税", "観光", "キーホルダー",
                    "マグネット", "aloha", "hawaii", "post card", "postcard", "記念品",
                    "기념품", "特产", "伴手礼",
                ],
            },
            {
                "target": "food",
                "subcategory": "野菜",
                "keywords": [
                    "キャベツ", "レタス", "トマト", "きゅうり", "キュウリ", "玉ねぎ", "たまねぎ",
                    "人参", "にんじん", "じゃがいも", "ねぎ", "大根", "野菜", "りんご", "バナナ",
                    "もやし", "ほうれん草", "小松菜", "白菜", "ブロッコリー", "きのこ", "しめじ",
                    "グレープフルーツ", "いちご", "みかん", "ぶどう", "アボカド", "なす",
                    "vegetable", "tomato", "onion", "potato", "carrot", "cabbage", "lettuce",
                    "apple", "banana", "fruit", "salad", "broccoli", "spinach", "mushroom",
                    "sayur", "buah", "蔬菜", "水果", "番茄", "채소", "과일", "양파", "토마토",
                ],
            },
            {
                "target": "food",
                "subcategory": "肉・魚",
                "keywords": [
                    "豚", "牛", "鶏", "とり", "ひき肉", "ミンチ", "ベーコン", "ソーセージ",
                    "ウインナー", "ハム", "鮭", "しゃけ", "さけ", "さば", "マグロ", "まぐろ",
                    "魚", "エビ", "えび", "いか", "たこ", "肉", "ロース", "バラ", "もも", "むね",
                    "コロッケ", "紅しゃけ", "ツナ", "pork", "beef", "chicken", "fish", "salmon",
                    "tuna", "shrimp", "bacon", "sausage", "ham", "meat", "steak", "ayam",
                    "daging", "ikan", "猪肉", "牛肉", "鸡肉", "鱼", "돼지고기", "소고기", "닭고기", "생선",
                ],
            },
            {
                "target": "food",
                "subcategory": "乳製品・卵",
                "keywords": [
                    "牛乳", "ミルク", "卵", "たまご", "タマゴ", "玉子", "ヨーグルト", "チーズ",
                    "バター", "マーガリン", "生クリーム", "豆乳", "milk", "egg", "yogurt",
                    "cheese", "butter", "cream", "dairy", "susu", "telur", "牛奶", "鸡蛋",
                    "酸奶", "奶酪", "우유", "계란", "달걀", "치즈", "요거트",
                ],
            },
            {
                "target": "food",
                "subcategory": "冷凍食品",
                "keywords": [
                    "冷凍", "アイス", "シャーベット", "アイスクリーム", "餃子", "冷凍うどん",
                    "frozen", "ice cream", "sorbet", "ais krim", "冰淇淋", "冷冻", "아이스크림", "냉동",
                ],
            },
            {
                "target": "food",
                "subcategory": "調味料・乾物",
                "keywords": [
                    "醤油", "しょうゆ", "みそ", "味噌", "塩", "砂糖", "油", "オリーブオイル",
                    "マヨネーズ", "ケチャップ", "ソース", "だし", "米", "お米", "麺", "パスタ乾麺",
                    "ドレッシング", "カレー", "しょうが", "わさび", "soy sauce", "salt", "sugar",
                    "oil", "rice", "flour", "spice", "sauce", "noodles", "garam", "gula",
                    "beras", "minyak", "酱油", "大米", "面条", "간장", "쌀", "라면", "설탕",
                ],
            },
            {
                "target": "food",
                "subcategory": "飲料",
                "keywords": [
                    "茶", "ムギチャ", "麦茶", "緑茶", "烏龍茶", "水", "天然水", "ミネラルウォーター",
                    "コーヒー", "珈琲", "ジュース", "コーラ", "ビール", "生ビール", "酒", "炭酸",
                    "ポカリ", "アクエリアス", "飲料", "ミルクティー", "カフェラテ", "pet", "500ml",
                    "600ml", "900ml", "1000ml", "water", "coffee", "tea", "juice", "soda",
                    "cola", "beer", "wine", "drink", "beverage", "air mineral", "kopi",
                    "矿泉水", "咖啡", "茶", "啤酒", "饮料", "물", "커피", "차", "맥주", "음료",
                ],
            },
            {
                "target": "food",
                "subcategory": "パン・菓子",
                "keywords": [
                    "パン", "食パン", "ロール", "バターロール", "サンド", "おにぎり", "手巻",
                    "弁当", "菓子", "チョコ", "チョコレート", "スナック", "プリン", "クッキー",
                    "デニッシュ", "パイの実", "ハバネロ", "ドーナツ", "ポテト", "アメリカンドッグ",
                    "bread", "bakery", "sandwich", "chocolate", "snack", "cookie", "biscuit",
                    "cake", "candy", "chip", "roti", "kuih", "biskut", "面包", "巧克力",
                    "饼干", "零食", "빵", "과자", "초콜릿", "샌드위치", "김밥",
                ],
            },
            {
                "target": "daily",
                "subcategory": "洗剤・掃除",
                "keywords": [
                    "洗剤", "漂白", "柔軟剤", "クリーナー", "掃除", "カビ", "消臭",
                    "ファブリーズ", "キュキュット", "アタック", "アリエール", "ハイター",
                    "detergent", "bleach", "cleaner", "fabric softener", "sabun cuci",
                    "洗衣液", "洗洁精", "세제", "섬유유연제",
                ],
            },
            {
                "target": "daily",
                "subcategory": "紙類・衛生",
                "keywords": [
                    "トイレット", "ティッシュ", "ペーパー", "マスク", "おむつ", "綿棒",
                    "ウェット", "除菌", "化粧水", "ケショウスイ", "メイク", "コンタクト",
                    "レジ袋", "バイオ", "tissue", "toilet paper", "mask", "diaper", "cotton",
                    "sanitizer", "plastic bag", "tisu", "纸巾", "口罩", "휴지", "마스크", "물티슈",
                ],
            },
            {
                "target": "daily",
                "subcategory": "バス・トイレ",
                "keywords": [
                    "シャンプー", "リンス", "コンディショナー", "ボディソープ", "石鹸", "せっけん",
                    "歯磨き", "歯ブラシ", "入浴剤", "タオル", "shampoo", "conditioner", "soap",
                    "body wash", "toothpaste", "toothbrush", "towel", "sabun", "syampu",
                    "洗发水", "牙膏", "샴푸", "비누", "치약", "칫솔",
                ],
            },
            {
                "target": "daily",
                "subcategory": "キッチン消耗品",
                "keywords": [
                    "ラップ", "アルミホイル", "スポンジ", "ゴミ袋", "ポリ袋", "キッチンペーパー",
                    "食器用", "保存袋", "ジップロック", "sponge", "trash bag", "garbage bag",
                    "foil", "cling wrap", "保鲜膜", "垃圾袋", "랩", "수세미", "쓰레기봉투",
                ],
            },
            {
                "target": "clothing",
                "subcategory": "トップス",
                "keywords": [
                    "シャツ", "tシャツ", "t-shirt", "shirt", "インナー", "靴下", "ソックス",
                    "socks", "パンツ", "ズボン", "ジャケット", "コート", "服", "下着",
                    "パーカー", "セーター", "ニット", "hoodie", "jacket", "pants", "jeans",
                    "shoes", "safety shoes", "baju", "kasut", "衣服", "鞋子", "셔츠", "양말", "바지",
                ],
            },
        ],
        "unitRules": [
            {"pattern": r"(\d+(?:\.\d+)?)\s*(ml|l|cc|g|kg|枚|本|個|玉|袋|パック|箱|缶|足|組|着|点|名|ロール)", "priority": 1},
            {"pattern": r"(?:\d+)\s*[×xX*]\s*(\d+)", "priority": 2},
        ],
    }

    OUT_MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_MODEL_PATH, "w", encoding="utf-8") as f:
        json.dump(model, f, ensure_ascii=False, indent=2)

    print(f"Trained model written to {OUT_MODEL_PATH}")
    print(f"Records used: {records_used}")
    print(f"Learned class weights: { {k: len(v) for k, v in line_class_weights.items()} }")
    print(f"Top store suffixes observed: {store_suffix_tokens.most_common(10)}")


if __name__ == "__main__":
    build_model()
