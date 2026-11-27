import { formatQuantity } from '../api';
import type { InventoryLot } from '../types';

export interface SimplifiedItemMetrics {
  simpleName: string;
  displayQty: number;
  displayUnit: string;
  /** Multiply lot.remainingQuantity by this factor to get displayQty */
  lotUnitToDisplayFactor: number;
  /** Recommended single-tap decrement in displayUnit */
  reduceStepDisplay: number;
  reduceStepLabel: string;
}

const PREFIX_NOISE = [
  '国産',
  '北海道産',
  '北海道',
  '九州産',
  '青森県産',
  '特選',
  '厳選',
  'こだわり',
  'おいしい',
  '新鮮',
  '有機',
  'オーガニック',
  '無添加',
  'プレミアム',
  'ジャージー',
  '特濃',
  '毎日',
  '朝採れ',
  '赤玉',
  '白玉',
  '濃厚',
];

export function simplifyItemName(rawName: string): string {
  let name = rawName.trim();

  // Remove parenthetical notes and size/pack expressions
  name = name
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\d+(?:\.\d+)?\s*(?:ml|ｍｌ|l|ｌ|リットル|g|ｇ|kg|ｋｇ|枚|個入?|本入?|袋|パック|足組?|ロール)/gi, ' ')
    .replace(/詰替用|詰め替え用|つめかえ用|徳用|大容量|お徳用/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading/embedded marketing & origin words iteratively
  let changed = true;
  while (changed) {
    changed = false;
    for (const word of PREFIX_NOISE) {
      if (name.startsWith(word) && name.length > word.length) {
        name = name.slice(word.length).trim();
        changed = true;
      } else if (name.includes(word) && name.replace(word, '').trim().length >= 2) {
        name = name.replace(word, '').replace(/\s+/g, ' ').trim();
        changed = true;
      }
    }
  }

  // Canonicalize common staples so different brands group cleanly
  if (
    name.includes('牛乳') &&
    !name.includes('パン') &&
    !name.includes('キャンディ') &&
    !name.includes('プリン')
  ) {
    return '牛乳';
  }
  if (name.includes('豆乳')) return '豆乳';
  if (name.includes('たまご') || name.includes('卵')) {
    if (name.length <= 8) return 'たまご';
  }

  return name || rawName.trim();
}

export function getSimplifiedItemMetrics(lot: InventoryLot): SimplifiedItemMetrics {
  const simpleName = simplifyItemName(lot.itemName);
  const rawUnit = lot.unit.trim();
  let displayUnit = rawUnit;
  let factor = 1;

  // Extract volume/weight embedded in product name when unit is a container (本, パック, 袋, 個)
  const isContainerUnit = ['本', 'パック', '袋', '個', '箱', '缶'].includes(rawUnit);
  const specMatch = lot.itemName.match(
    /(\d+(?:\.\d+)?)\s*(ml|ｍｌ|l|ｌ|リットル|g|ｇ|kg|ｋｇ)/i,
  );

  if (isContainerUnit && specMatch) {
    const val = Number(specMatch[1]);
    const specUnit = specMatch[2].toLowerCase();
    if (val > 0) {
      if (specUnit === 'ml' || specUnit === 'ｍｌ') {
        if (val >= 500 || simpleName === '牛乳' || simpleName === '豆乳') {
          displayUnit = 'L';
          factor = val / 1000;
        } else {
          displayUnit = 'ml';
          factor = val;
        }
      } else if (specUnit === 'l' || specUnit === 'ｌ' || specUnit === 'リットル') {
        displayUnit = 'L';
        factor = val;
      } else if (specUnit === 'g' || specUnit === 'ｇ') {
        displayUnit = 'g';
        factor = val;
      } else if (specUnit === 'kg' || specUnit === 'ｋｇ') {
        displayUnit = 'kg';
        factor = val;
      }
    }
  } else if (rawUnit.toLowerCase() === 'ml') {
    if (lot.initialQuantity >= 500 || simpleName === '牛乳' || simpleName === '豆乳') {
      displayUnit = 'L';
      factor = 0.001;
    } else {
      displayUnit = 'ml';
      factor = 1;
    }
  } else if (rawUnit.toLowerCase() === 'l' || rawUnit === 'リットル') {
    displayUnit = 'L';
    factor = 1;
  }

  const displayQty = Math.round(lot.remainingQuantity * factor * 1000) / 1000;

  let reduceStepDisplay = 1;
  let reduceStepLabel = `-1${displayUnit}`;

  if (displayUnit === 'L') {
    reduceStepDisplay = 0.5;
    reduceStepLabel = '-0.5L';
  } else if (displayUnit === 'ml') {
    reduceStepDisplay = 100;
    reduceStepLabel = '-100ml';
  } else if (displayUnit === 'g') {
    reduceStepDisplay = 50;
    reduceStepLabel = '-50g';
  } else if (displayUnit === 'kg') {
    reduceStepDisplay = 0.25;
    reduceStepLabel = '-0.25kg';
  } else if (lot.categoryKind === 'food' && ['玉', '袋', '本', 'パック'].includes(displayUnit)) {
    reduceStepDisplay = 0.25;
    reduceStepLabel = `-1/4${displayUnit}`;
  } else if (lot.categoryKind === 'food' && displayUnit === '個') {
    reduceStepDisplay = 1;
    reduceStepLabel = '-1個';
  } else {
    reduceStepDisplay = 1;
    reduceStepLabel = `-1${displayUnit}`;
  }

  return {
    simpleName,
    displayQty,
    displayUnit,
    lotUnitToDisplayFactor: factor,
    reduceStepDisplay,
    reduceStepLabel,
  };
}

export function formatSimpleQuantity(qty: number, unit: string): string {
  if (unit === 'L' || unit === 'kg' || unit === 'ml' || unit === 'g') {
    const clean = Math.round(qty * 100) / 100;
    return `${clean}${unit}`;
  }
  return formatQuantity(qty, unit);
}
