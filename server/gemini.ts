import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { CategoryDef, CurrencyCode, OcrRestaurantResponse } from '../core/types';
import { normalizeCurrencyCode } from './fx';

export function hasGeminiApiKey(): boolean {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY が未設定です（ローカルOCRモードではAPIキー不要でご利用いただけます）。',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface UploadedDocPart {
  fileName: string;
  mimeType: string;
  base64Data: string;
}

export interface ExtractedReceiptResult {
  storeName: string;
  purchaseDate: string;
  currency: CurrencyCode;
  totalAmount: number;
  items: {
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    totalPrice: number;
    categoryName: string;
    subcategory: string;
    expirationDate: string;
    confidence: string;
  }[];
  warnings: string[];
}

export async function extractReceiptBatchWithGemini(
  files: UploadedDocPart[],
  categories: CategoryDef[],
): Promise<ExtractedReceiptResult> {
  const ai = getGeminiClient();

  const categoryGuide = categories
    .map(
      (c) =>
        `- カテゴリ「${c.name}」(在庫管理:${c.trackInventory ? 'あり' : '家計簿のみ'}) サブカテゴリ候補: ${c.subcategories.join('、')}`,
    )
    .join('\n');

  const todayStr = new Date().toISOString().slice(0, 10);

  const parts = files.map((file) => {
    const cleanBase64 = file.base64Data.includes(',')
      ? file.base64Data.split(',')[1]
      : file.base64Data;
    return {
      inlineData: {
        mimeType: file.mimeType,
        data: cleanBase64,
      },
    };
  });

  const prompt = `あなたは多言語・多通貨対応の家計・家庭在庫管理アプリのOCR解析アシスタントです。
添付されたレシート・請求書・レストラン伝票の画像またはPDF（複数枚の場合はすべて合算または順に抽出）を読み取り、購入品目を構造化JSONで返してください。海外（英語・中国語・韓国語・欧州言語など）のレシートにも対応します。

本日の日付（参考）: ${todayStr}

利用可能なカテゴリ一覧:
${categoryGuide}

重要な抽出ルール:
1. currency にはレシートの通貨コード（JPY, USD, EUR, GBP, KRW, TWD, THB, AUD, SGD, CNY のいずれか）を判定して入れてください。記号（$, €, ₩, NT$, ฿, £, ¥）や店舗所在地から判断し、不明時は JPY にしてください。
2. 各品目の「品目名(name)」「数量(quantity)」「単位(unit: 個, 本, 玉, 袋, g, ml, 着, 名分 など)」「単価(unitPrice: 通貨の数値、外貨は小数可)」「合計金額(totalPrice: 通貨の数値、外貨は小数可)」を抽出してください。
3. それぞれの品目を上記カテゴリ一覧から最も適切な「categoryName」と「subcategory」に自動分類してください（レストラン・カフェの食事は「外食・レストラン」、旅行先のお土産は「旅行・お土産」に分類）。
4. 賞味期限・消費期限がレシートや請求書に明記されている場合のみ YYYY-MM-DD 形式で「expirationDate」に入れてください。記載がない場合は推測せず必ず空文字 "" にしてください。
5. purchaseDate は YYYY-MM-DD 形式で出力し、読み取れない場合は "${todayStr}" にしてください。
6. 読み取りが不鮮明な箇所がある場合は warnings 配列に注記してください。`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [...parts, { text: prompt }],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          storeName: { type: Type.STRING, description: '店舗名または請求元名' },
          purchaseDate: { type: Type.STRING, description: '購入日 YYYY-MM-DD' },
          currency: {
            type: Type.STRING,
            description: '通貨コード JPY/USD/EUR/GBP/KRW/TWD/THB/AUD/SGD/CNY',
          },
          totalAmount: { type: Type.NUMBER, description: '合計金額（対象通貨）' },
          warnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '読み取り時の注意事項',
          },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                unitPrice: { type: Type.NUMBER },
                totalPrice: { type: Type.NUMBER },
                categoryName: { type: Type.STRING },
                subcategory: { type: Type.STRING },
                expirationDate: { type: Type.STRING },
                confidence: { type: Type.STRING },
              },
              required: [
                'name',
                'quantity',
                'unit',
                'unitPrice',
                'totalPrice',
                'categoryName',
                'subcategory',
                'expirationDate',
                'confidence',
              ],
            },
          },
        },
        required: [
          'storeName',
          'purchaseDate',
          'currency',
          'totalAmount',
          'items',
          'warnings',
        ],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as ExtractedReceiptResult;
  return {
    storeName: parsed.storeName || '店舗名未検出',
    purchaseDate: /^\d{4}-\d{2}-\d{2}$/.test(parsed.purchaseDate || '')
      ? parsed.purchaseDate
      : todayStr,
    currency: normalizeCurrencyCode(parsed.currency),
    totalAmount: Number(parsed.totalAmount) || 0,
    items: Array.isArray(parsed.items) ? parsed.items : [],
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
  };
}

export async function extractRestaurantBillWithGemini(
  files: UploadedDocPart[],
): Promise<OcrRestaurantResponse> {
  const ai = getGeminiClient();
  const todayStr = new Date().toISOString().slice(0, 10);

  const parts = files.map((file) => {
    const cleanBase64 = file.base64Data.includes(',')
      ? file.base64Data.split(',')[1]
      : file.base64Data;
    return {
      inlineData: {
        mimeType: file.mimeType,
        data: cleanBase64,
      },
    };
  });

  const prompt = `あなたは外食・居酒屋・レストランの割り勘計算用レシートOCRアシスタントです。
添付された飲食店レシート・伝票から、注文品目・数量・金額を読み取ってください。

ルール:
1. ボトルのお酒、ピッチャー、大皿料理、盛り合わせ、お通し・チャージなど複数人でシェアしそうな品目は suggestedSplitType を "shared" にしてください。
2. ランチセット、定食、個別のラーメン、グラスドリンクなど1人分の注文は suggestedSplitType を "personal" にしてください。
3. 数量が2以上で個人が複数頼んだ場合は unitPrice と quantity を正しく抽出してください。
4. currency は JPY, USD, EUR, GBP, KRW, TWD, THB, AUD, SGD, CNY から判定してください。`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [...parts, { text: prompt }],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          storeName: { type: Type.STRING },
          date: { type: Type.STRING },
          currency: { type: Type.STRING },
          totalAmount: { type: Type.NUMBER },
          warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                unitPrice: { type: Type.NUMBER },
                totalPrice: { type: Type.NUMBER },
                suggestedSplitType: { type: Type.STRING },
              },
              required: [
                'name',
                'quantity',
                'unitPrice',
                'totalPrice',
                'suggestedSplitType',
              ],
            },
          },
        },
        required: ['storeName', 'date', 'currency', 'totalAmount', 'items'],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as OcrRestaurantResponse;
  return {
    storeName: parsed.storeName || '飲食店',
    date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.date || '') ? parsed.date : todayStr,
    currency: normalizeCurrencyCode(parsed.currency),
    totalAmount: Number(parsed.totalAmount) || 0,
    items: (Array.isArray(parsed.items) ? parsed.items : []).map((i) => ({
      name: i.name || '注文品',
      quantity: Number(i.quantity) > 0 ? Number(i.quantity) : 1,
      unitPrice: Number(i.unitPrice) || 0,
      totalPrice: Number(i.totalPrice) || 0,
      suggestedSplitType: i.suggestedSplitType === 'shared' ? 'shared' : 'personal',
    })),
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
  };
}

export async function extractExpirationFromPackageWithGemini(
  file: UploadedDocPart,
): Promise<{ expirationDate: string; rawText: string; confidence: string }> {
  const ai = getGeminiClient();
  const cleanBase64 = file.base64Data.includes(',')
    ? file.base64Data.split(',')[1]
    : file.base64Data;

  const todayStr = new Date().toISOString().slice(0, 10);

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: file.mimeType,
            data: cleanBase64,
          },
        },
        {
          text: `商品パッケージ画像から「賞味期限」または「消費期限」の日付を読み取ってください。
本日の日付（年の推定参考）: ${todayStr}
注意:
- 「26.12.05」「2026.12.5」「2026/12/05」「261205」「令和8年12月5日」などの印字を YYYY-MM-DD 形式に変換してください。
- 読み取れない場合は expirationDate を空文字 "" にしてください。推測で別の日付を作らないでください。
- rawText にはパッケージ上で確認できた印字テキストそのままを返してください。`,
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          expirationDate: { type: Type.STRING },
          rawText: { type: Type.STRING },
          confidence: { type: Type.STRING },
        },
        required: ['expirationDate', 'rawText', 'confidence'],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as {
    expirationDate?: string;
    rawText?: string;
    confidence?: string;
  };
  return {
    expirationDate: /^\d{4}-\d{2}-\d{2}$/.test(parsed.expirationDate || '')
      ? (parsed.expirationDate as string)
      : '',
    rawText: parsed.rawText || '',
    confidence: parsed.confidence || 'medium',
  };
}

export function classifyItemHeuristic(
  itemName: string,
  categories: CategoryDef[],
): { category: CategoryDef; subcategory: string } {
  const lower = itemName.toLowerCase();

  const foodCat = categories.find((c) => c.kind === 'food') || categories[0];
  const dailyCat = categories.find((c) => c.kind === 'daily') || categories[0];
  const diningCat =
    categories.find((c) => c.name.includes('外食')) || categories[0];
  const travelCat =
    categories.find((c) => c.name.includes('旅行') || c.name.includes('お土産')) ||
    categories[0];
  const clothingCat =
    categories.find((c) => c.kind === 'clothing') || categories[0];
  const otherCat = categories.find((c) => c.kind === 'other') || categories[0];

  const rules: { keywords: string[]; cat: CategoryDef; sub: string }[] = [
    {
      keywords: [
        'ランチ',
        'ディナー',
        '定食',
        'ラーメン',
        'パスタ',
        'カフェ',
        '居酒屋',
        'レストラン',
        '食事',
        '割り勘',
        'bistro',
        'restaurant',
        'coffee',
      ],
      cat: diningCat,
      sub: 'レストラン・居酒屋',
    },
    {
      keywords: ['土産', 'みやげ', 'souvenir', 'duty free', '免税', '観光'],
      cat: travelCat,
      sub: 'お土産',
    },
    {
      keywords: [
        'キャベツ',
        'レタス',
        'トマト',
        'きゅうり',
        '玉ねぎ',
        '人参',
        'にんじん',
        'じゃがいも',
        'ねぎ',
        '大根',
        '野菜',
        'りんご',
        'バナナ',
        'もやし',
        'ほうれん草',
      ],
      cat: foodCat,
      sub: '野菜',
    },
    {
      keywords: [
        '豚',
        '牛',
        '鶏',
        'ひき肉',
        'ベーコン',
        'ソーセージ',
        'ハム',
        '鮭',
        'さば',
        'マグロ',
        '魚',
        'エビ',
        '肉',
      ],
      cat: foodCat,
      sub: '肉・魚',
    },
    {
      keywords: [
        '牛乳',
        'ミルク',
        '卵',
        'たまご',
        'ヨーグルト',
        'チーズ',
        'バター',
        '生クリーム',
        '豆乳',
      ],
      cat: foodCat,
      sub: '乳製品・卵',
    },
    {
      keywords: ['冷凍', 'アイス', '餃子', 'うどん冷凍'],
      cat: foodCat,
      sub: '冷凍食品',
    },
    {
      keywords: [
        '醤油',
        'みそ',
        '味噌',
        '塩',
        '砂糖',
        '油',
        'マヨネーズ',
        'ケチャップ',
        'ソース',
        'だし',
        '米',
        '麺',
      ],
      cat: foodCat,
      sub: '調味料・乾物',
    },
    {
      keywords: [
        '茶',
        '水',
        'コーヒー',
        'ジュース',
        'コーラ',
        'ビール',
        '炭酸',
        '飲料',
        'pet',
      ],
      cat: foodCat,
      sub: '飲料',
    },
    {
      keywords: ['パン', '食パン', '菓子', 'チョコ', 'スナック', 'プリン', 'クッキー'],
      cat: foodCat,
      sub: 'パン・菓子',
    },
    {
      keywords: [
        '洗剤',
        '漂白',
        '柔軟剤',
        'クリーナー',
        '掃除',
        'カビ',
        '消臭',
        'ファブリーズ',
      ],
      cat: dailyCat,
      sub: '洗剤・掃除',
    },
    {
      keywords: [
        'トイレット',
        'ティッシュ',
        'ペーパー',
        'マスク',
        'おむつ',
        '綿棒',
        'ウェット',
      ],
      cat: dailyCat,
      sub: '紙類・衛生',
    },
    {
      keywords: [
        'シャンプー',
        'リンス',
        'ボディソープ',
        '石鹸',
        '歯磨き',
        '歯ブラシ',
        '入浴剤',
      ],
      cat: dailyCat,
      sub: 'バス・トイレ',
    },
    {
      keywords: [
        'ラップ',
        'アルミホイル',
        'スポンジ',
        'ゴミ袋',
        'ポリ袋',
        'キッチンペーパー',
        '食器用',
      ],
      cat: dailyCat,
      sub: 'キッチン消耗品',
    },
    {
      keywords: [
        'シャツ',
        'tシャツ',
        'インナー',
        '靴下',
        'パンツ',
        'ズボン',
        'ジャケット',
        'コート',
        '服',
        '下着',
        'パーカー',
      ],
      cat: clothingCat,
      sub: 'トップス',
    },
  ];

  for (const rule of rules) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      const sub = rule.cat.subcategories.includes(rule.sub)
        ? rule.sub
        : rule.cat.subcategories[0] || '';
      return { category: rule.cat, subcategory: sub };
    }
  }

  return {
    category: otherCat,
    subcategory: otherCat.subcategories[0] || '',
  };
}
