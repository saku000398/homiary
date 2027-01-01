import learnedModelData from '../../../core/receipts/learned_receipt_model.json';
import type { LearnedCategoryRule, LearnedReceiptModel } from '../../../core/receipts/model';
import { guessReceiptCategoryFromStore, matchReceiptCategory } from '../../../core/receipts/category';
import type { ItemCategoryClassification } from '../types/ocr';

const categoryRules = (learnedModelData as LearnedReceiptModel).categoryRules || [];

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
  const rule = matchReceiptCategory(itemName, categoryRules);
  if (rule) {
    const base = CATEGORY_CATALOG[rule.target] || CATEGORY_CATALOG.other;
    return {
      ...base,
      subcategory: rule.subcategory || base.categoryName,
      matchedByRule: true,
    };
  }

  const storeCategory = guessReceiptCategoryFromStore(storeHint);
  const fallbackSubcategories = {
    dining: '外食',
    travel: 'お土産',
    food: '食品全般',
    other: '未分類',
  };
  return {
    ...CATEGORY_CATALOG[storeCategory],
    subcategory: fallbackSubcategories[storeCategory],
    matchedByRule: false,
  };
}
