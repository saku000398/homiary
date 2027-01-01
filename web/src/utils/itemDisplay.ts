import { formatQuantity } from '../api';
import type { InventoryLot } from '../../../core/types';
import { simplifyItemName } from '../../../core/utils/itemNormalization';

export { simplifyItemName };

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
