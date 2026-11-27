import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { CategoryDef } from '../src/types';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY が設定されていません。AI Studio の Settings > Secrets で設定するか、手入力フォームをご利用ください。',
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

  const prompt = `あなたは日本の家計・家庭在庫管理アプリのOCR解析アシスタントです。
添付されたレシート・請求書の画像またはPDF（複数枚の場合はすべて合算または順に抽出）を読み取り、購入品目を構造化JSONで返してください。

本日の日付（参考）: ${todayStr}

利用可能なカテゴリ一覧:
${categoryGuide}

重要な抽出ルール:
1. 各品目の「品目名(name)」「数量(quantity)」「単位(unit: 個, 本, 玉, 袋, g, ml, 着 など)」「単価(unitPrice: 円整数)」「合計金額(totalPrice: 円整数)」を抽出してください。
2. 値引き行がある場合は品目金額から差し引くか、割引行として扱ってください。レジ袋や消費税は必要に応じて調整し、品目リストには実際の購入品を優先してください。
3. それぞれの品目を上記カテゴリ一覧から最も適切な「categoryName」と「subcategory」に自動分類してください。
4. 賞味期限・消費期限がレシートや請求書に明記されている場合のみ YYYY-MM-DD 形式で「expirationDate」に入れてください。記載がない場合は推測せず必ず空文字 "" にしてください。
5. purchaseDate は YYYY-MM-DD 形式で出力し、読み取れない場合は "${todayStr}" にしてください。
6. 読み取りが不鮮明な箇所がある場合は warnings 配列に日本語で注記してください。`;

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
          totalAmount: { type: Type.NUMBER, description: '合計金額（円）' },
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
        required: ['storeName', 'purchaseDate', 'totalAmount', 'items', 'warnings'],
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
    totalAmount: Number(parsed.totalAmount) || 0,
    items: Array.isArray(parsed.items) ? parsed.items : [],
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
  const clothingCat = categories.find((c) => c.kind === 'clothing') || categories[0];
  const otherCat = categories.find((c) => c.kind === 'other') || categories[0];

  const rules: { keywords: string[]; cat: CategoryDef; sub: string }[] = [
    {
      keywords: ['キャベツ', 'レタス', 'トマト', 'きゅうり', '玉ねぎ', '人参', 'にんじん', 'じゃがいも', 'ねぎ', '大根', '野菜', 'りんご', 'バナナ', 'もやし', 'ほうれん草'],
      cat: foodCat,
      sub: '野菜',
    },
    {
      keywords: ['豚', '牛', '鶏', 'ひき肉', 'ベーコン', 'ソーセージ', 'ハム', '鮭', 'さば', 'マグロ', '魚', 'エビ', '肉'],
      cat: foodCat,
      sub: '肉・魚',
    },
    {
      keywords: ['牛乳', 'ミルク', '卵', 'たまご', 'ヨーグルト', 'チーズ', 'バター', '生クリーム', '豆乳'],
      cat: foodCat,
      sub: '乳製品・卵',
    },
    {
      keywords: ['冷凍', 'アイス', '餃子', 'うどん冷凍'],
      cat: foodCat,
      sub: '冷凍食品',
    },
    {
      keywords: ['醤油', 'みそ', '味噌', '塩', '砂糖', '油', 'マヨネーズ', 'ケチャップ', 'ソース', 'だし', '米', 'パスタ', '麺'],
      cat: foodCat,
      sub: '調味料・乾物',
    },
    {
      keywords: ['茶', '水', 'コーヒー', 'ジュース', 'コーラ', 'ビール', '炭酸', '飲料', 'pet'],
      cat: foodCat,
      sub: '飲料',
    },
    {
      keywords: ['パン', '食パン', '菓子', 'チョコ', 'スナック', 'プリン', 'クッキー'],
      cat: foodCat,
      sub: 'パン・菓子',
    },
    {
      keywords: ['洗剤', '漂白', '柔軟剤', 'クリーナー', '掃除', 'カビ', '消臭', 'ファブリーズ'],
      cat: dailyCat,
      sub: '洗剤・掃除',
    },
    {
      keywords: ['トイレット', 'ティッシュ', 'ペーパー', 'マスク', 'おむつ', '綿棒', 'ウェット'],
      cat: dailyCat,
      sub: '紙類・衛生',
    },
    {
      keywords: ['シャンプー', 'リンス', 'ボディソープ', '石鹸', '歯磨き', '歯ブラシ', '入浴剤'],
      cat: dailyCat,
      sub: 'バス・トイレ',
    },
    {
      keywords: ['ラップ', 'アルミホイル', 'スポンジ', 'ゴミ袋', 'ポリ袋', 'キッチンペーパー', '食器用'],
      cat: dailyCat,
      sub: 'キッチン消耗品',
    },
    {
      keywords: ['シャツ', 'tシャツ', 'インナー', '靴下', 'パンツ', 'ズボン', 'ジャケット', 'コート', '服', '下着', 'パーカー'],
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
