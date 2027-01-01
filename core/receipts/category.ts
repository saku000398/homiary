import type { LearnedCategoryRule } from './model';
import { normalizeFullWidthChars } from './text';

export function matchReceiptCategory(
  itemName: string,
  rules: LearnedCategoryRule[],
): LearnedCategoryRule | undefined {
  const lower = normalizeFullWidthChars(itemName).toLowerCase();
  return rules.find((rule) =>
    rule.keywords.some((keyword) => lower.includes(keyword.toLowerCase())),
  );
}

export function guessReceiptCategoryFromStore(
  storeName: string,
): 'dining' | 'travel' | 'food' | 'other' {
  const lower = normalizeFullWidthChars(storeName).toLowerCase();
  if (/bistro|restaurant|cafe|居酒屋|食堂|丸亀|すき家|ラーメン|焼肉|donut/i.test(lower)) {
    return 'dining';
  }
  if (/souvenir|duty free|土産|空港|airport|resort/i.test(lower)) {
    return 'travel';
  }
  if (/スーパー|supermarket|mart|マート|grocery|イオン|セブン|ローソン|familymart/i.test(lower)) {
    return 'food';
  }
  return 'other';
}
