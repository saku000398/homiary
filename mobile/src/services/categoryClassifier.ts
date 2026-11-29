import learnedModelData from '../assets/learned_receipt_model.json';
import type { ItemCategoryClassification } from '../types/ocr';
import { normalizeFullWidthChars } from './receiptExtractor';

interface LearnedCategoryRule {
  target: 'food' | 'daily' | 'clothing' | 'dining' | 'travel' | 'other';
  subcategory: string;
  keywords: string[];
}

const categoryRules =
  (learnedModelData as { categoryRules?: LearnedCategoryRule[] }).categoryRules || [];

const CATEGORY_CATALOG: Record<
  LearnedCategoryRule['target'],
  Omit<ItemCategoryClassification, 'subcategory' | 'matchedByRule'>
> = {
  food: {
    categoryId: 'cat_food',
    categoryName: '食料品',
    categoryKind: 'food',
  },
  daily: {
    categoryId: 'cat_daily',
    categoryName: '日用品',
    categoryKind: 'daily',
  },
  clothing: {
    categoryId: 'cat_clothing',
    categoryName: '衣類',
    categoryKind: 'clothing',
  },
  dining: {
    categoryId: 'cat_dining',
    categoryName: '外食・レストラン',
    categoryKind: 'other',
  },
  travel: {
    categoryId: 'cat_travel',
    categoryName: '旅行・お土産',
    categoryKind: 'other',
  },
  other: {
    categoryId: 'cat_other',
    categoryName: 'その他',
    categoryKind: 'other',
  },
};

/**
 * Deterministic rule-based item category classifier.
 * Strictly separated from OCR recognition and receipt field parsing.
 * Does NOT call generative AI / LLM services.
 */
export function classifyReceiptItemLocally(
  itemName: string,
  storeHint = '',
): ItemCategoryClassification {
  const lower = normalizeFullWidthChars(itemName).toLowerCase();
  const storeLower = normalizeFullWidthChars(storeHint).toLowerCase();

  for (const rule of categoryRules) {
    if (rule.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      const base = CATEGORY_CATALOG[rule.target] || CATEGORY_CATALOG.other;
      return {
        ...base,
        subcategory: rule.subcategory || base.categoryName,
        matchedByRule: true,
      };
    }
  }

  if (
    /bistro|restaurant|cafe|居酒屋|食堂|丸亀|すき家|ラーメン|焼肉|donut/i.test(
      storeLower,
    )
  ) {
    return {
      ...CATEGORY_CATALOG.dining,
      subcategory: '外食',
      matchedByRule: false,
    };
  }
  if (/souvenir|duty free|土産|空港|airport|resort/i.test(storeLower)) {
    return {
      ...CATEGORY_CATALOG.travel,
      subcategory: 'お土産',
      matchedByRule: false,
    };
  }
  if (
    /スーパー|supermarket|mart|マート|grocery|イオン|セブン|ローソン|familymart/i.test(
      storeLower,
    )
  ) {
    return {
      ...CATEGORY_CATALOG.food,
      subcategory: '食品全般',
      matchedByRule: false,
    };
  }

  return {
    ...CATEGORY_CATALOG.other,
    subcategory: '未分類',
    matchedByRule: false,
  };
}
