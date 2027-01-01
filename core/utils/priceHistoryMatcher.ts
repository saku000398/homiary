import type {
  CurrencyCode,
  InventoryLot,
  ReceiptRecord,
} from '../types';
import { normalizeItemKey, simplifyItemName } from './itemNormalization';

export interface HistoryPriceEstimate {
  estimatedUnitPrice: number;
  estimatedTotalPrice: number;
  priceCurrency: CurrencyCode;
  sampleCount: number;
  latestPurchaseDate: string;
  latestStoreName?: string;
  matchedItemName: string;
  priceBasisLabel: string;
}

export function roundMoneyValue(
  amount: number,
  currency: CurrencyCode = 'JPY',
): number {
  if (!Number.isFinite(amount) || amount < 0) return 0;
  if (currency === 'JPY' || currency === 'KRW') {
    return Math.round(amount);
  }
  return Math.round(amount * 100) / 100;
}

function isWeightOrVolumeUnit(u: string): boolean {
  return /^(g|ｇ|kg|ｋｇ|ml|ｍｌ|l|ｌ)$/i.test(u.trim());
}

function normalizeUnitLower(u: string): string {
  return u
    .trim()
    .toLowerCase()
    .replace('ｇ', 'g')
    .replace('ｋｇ', 'kg')
    .replace('ｍｌ', 'ml')
    .replace('ｌ', 'l');
}

function deriveLotPriceForTarget(
  lot: Pick<
    InventoryLot,
    'initialQuantity' | 'unit' | 'unitPrice' | 'totalPrice'
  >,
  targetUnit: string,
): number | null {
  const lotQty = lot.initialQuantity > 0 ? lot.initialQuantity : 1;
  const lotTotal =
    lot.totalPrice > 0
      ? lot.totalPrice
      : lot.unitPrice > 0
        ? lot.unitPrice * lotQty
        : 0;
  if (lotTotal <= 0) return null;

  const lotU = normalizeUnitLower(lot.unit || '個');
  const targetU = normalizeUnitLower(targetUnit || '個');
  const isPackPriced =
    lotQty > 1 &&
    lot.unitPrice > 0 &&
    Math.abs(lot.unitPrice - lotTotal) < 0.01;

  if (isWeightOrVolumeUnit(lotU)) {
    if (targetU === lotU) {
      return lotTotal / lotQty;
    }
    if (targetU === 'kg' && lotU === 'g') {
      return (lotTotal / lotQty) * 1000;
    }
    if (targetU === 'g' && lotU === 'kg') {
      return lotTotal / lotQty / 1000;
    }
    if (targetU === 'l' && lotU === 'ml') {
      return (lotTotal / lotQty) * 1000;
    }
    if (targetU === 'ml' && lotU === 'l') {
      return lotTotal / lotQty / 1000;
    }
    // Shopping list asks for 1 pack / 1 bottle / 1 piece of a weight/vol lot
    return lotTotal;
  }

  if (lotU === targetU) {
    if (isPackPriced) {
      return lotTotal / lotQty;
    }
    return lot.unitPrice > 0 ? lot.unitPrice : lotTotal / lotQty;
  }

  // Different countable unit (e.g., past lot was 10個 ¥288, shopping item is 1パック)
  if (isPackPriced) {
    return lotTotal;
  }
  return lot.unitPrice > 0 ? lot.unitPrice : lotTotal / lotQty;
}

export function estimatePriceFromHistoryLots(params: {
  itemName: string;
  quantity: number;
  unit: string;
  items: InventoryLot[];
  receipts?: ReceiptRecord[];
  baseCurrency?: CurrencyCode;
  sourceItemId?: string | null;
}): HistoryPriceEstimate | null {
  const cleanName = params.itemName.trim();
  if (!cleanName) return null;

  const baseCurrency: CurrencyCode = params.baseCurrency || 'JPY';
  const safeQty = Number(params.quantity) > 0 ? Number(params.quantity) : 1;
  const targetUnit = (params.unit || '個').trim() || '個';

  const pricedLots = params.items.filter(
    (lot) => lot.unitPrice > 0 || lot.totalPrice > 0,
  );
  if (pricedLots.length === 0) return null;

  const targetKey = normalizeItemKey(cleanName);
  const targetSimple = simplifyItemName(cleanName).toLowerCase();
  const targetRawLower = cleanName.toLowerCase();

  const sourceMatch = params.sourceItemId
    ? pricedLots.find((l) => l.id === params.sourceItemId)
    : undefined;

  const exactMatches = pricedLots.filter(
    (lot) => targetKey.length > 0 && normalizeItemKey(lot.itemName) === targetKey,
  );

  let matchedLots: InventoryLot[] = [];
  if (exactMatches.length > 0) {
    matchedLots = exactMatches;
  } else {
    const partialMatches = pricedLots.filter((lot) => {
      const lotSimple = simplifyItemName(lot.itemName).toLowerCase();
      const lotRawLower = lot.itemName.trim().toLowerCase();
      if (targetSimple.length >= 2 && lotSimple.length >= 2) {
        if (lotSimple.includes(targetSimple) || targetSimple.includes(lotSimple)) {
          return true;
        }
      }
      if (targetRawLower.length >= 2 && lotRawLower.length >= 2) {
        return (
          lotRawLower.includes(targetRawLower) ||
          targetRawLower.includes(lotRawLower)
        );
      }
      return false;
    });
    matchedLots = partialMatches;
  }

  if (sourceMatch && !matchedLots.some((l) => l.id === sourceMatch.id)) {
    matchedLots = [sourceMatch, ...matchedLots];
  }

  if (matchedLots.length === 0) return null;

  const sorted = [...matchedLots].sort(
    (a, b) =>
      b.purchaseDate.localeCompare(a.purchaseDate) ||
      b.createdAt.localeCompare(a.createdAt),
  );
  const recent = sorted.slice(0, 5);

  const perUnitPrices: number[] = [];
  for (const lot of recent) {
    const derived = deriveLotPriceForTarget(lot, targetUnit);
    if (derived != null && derived > 0) {
      perUnitPrices.push(derived);
    }
  }
  if (perUnitPrices.length === 0) return null;

  const avgRawUnit =
    perUnitPrices.reduce((sum, val) => sum + val, 0) / perUnitPrices.length;

  const estimatedUnitPrice = roundMoneyValue(avgRawUnit, baseCurrency);
  const estimatedTotalPrice = roundMoneyValue(
    avgRawUnit * safeQty,
    baseCurrency,
  );

  const latestLot = recent[0];
  let latestStoreName: string | undefined;
  if (latestLot.receiptId && params.receipts) {
    const rcpt = params.receipts.find((r) => r.id === latestLot.receiptId);
    if (rcpt?.storeName) {
      latestStoreName = rcpt.storeName;
    }
  }

  const priceBasisLabel =
    perUnitPrices.length >= 2
      ? `過去データ (${perUnitPrices.length}件平均)`
      : latestStoreName
        ? `過去データ (${latestStoreName})`
        : '過去データ (アップロード履歴)';

  return {
    estimatedUnitPrice,
    estimatedTotalPrice,
    priceCurrency: baseCurrency,
    sampleCount: perUnitPrices.length,
    latestPurchaseDate: latestLot.purchaseDate,
    latestStoreName,
    matchedItemName: latestLot.itemName,
    priceBasisLabel,
  };
}
