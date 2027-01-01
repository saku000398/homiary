import type {
  CategoryKind,
  CurrencyCode,
  FamilyGroup,
  InventoryLot,
  ReceiptRecord,
  ShoppingPriceSource,
  UserProfile,
} from '../core/types';
import { estimatePriceFromHistoryLots } from '../core/utils/priceHistoryMatcher';
import { getRatesToBase, roundMoneyForCurrency } from './fx';

export interface EstimatedShoppingPrice {
  estimatedUnitPrice: number | null;
  estimatedTotalPrice: number | null;
  priceCurrency: CurrencyCode;
  priceSource: ShoppingPriceSource;
  priceBasisLabel: string;
  priceCheckedAt: string;
}

interface CachedWebPrice {
  expiresAt: number;
  unitPriceJpy: number | null;
  per100Base: boolean;
  providerLabel: string;
}

const WEB_PRICE_CACHE = new Map<string, CachedWebPrice>();
const WEB_PRICE_TTL_MS = 30 * 60 * 1000;

const PRICE_BOUNDS: Record<CategoryKind, { min: number; max: number }> = {
  food: { min: 45, max: 6000 },
  daily: { min: 60, max: 9000 },
  clothing: { min: 250, max: 25000 },
  other: { min: 60, max: 25000 },
};

function canAccessLot(
  user: Pick<UserProfile, 'id' | 'groupId'>,
  lot: Pick<InventoryLot, 'visibility' | 'ownerId' | 'groupId'>,
): boolean {
  if (lot.visibility === 'personal') {
    return lot.ownerId === user.id;
  }
  return Boolean(user.groupId && lot.groupId === user.groupId);
}

function canAccessReceipt(
  user: Pick<UserProfile, 'id' | 'groupId'>,
  rcpt: Pick<ReceiptRecord, 'visibility' | 'ownerId' | 'groupId'>,
): boolean {
  if (rcpt.visibility === 'personal') {
    return rcpt.ownerId === user.id;
  }
  return Boolean(user.groupId && rcpt.groupId === user.groupId);
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&yen;/gi, '¥')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPricesFromText(
  cleanText: string,
  minPrice: number,
  maxPrice: number,
): number[] {
  const prices: number[] = [];
  const yenRegex = /([^\n。]{0,18})([1-9]\d{1,4}(?:,\d{3})*)\s*円/g;
  let match: RegExpExecArray | null;
  while ((match = yenRegex.exec(cleanText)) !== null) {
    const prefix = match[1] || '';
    if (
      /(?:送料|以上|ポイント|割引|引き|OFF|クーポン|手数料|最大|合計|還元|月額|年額|年|名|倍)/i.test(
        prefix,
      )
    ) {
      continue;
    }
    const numeric = Number(match[2].replace(/,/g, ''));
    if (Number.isFinite(numeric) && numeric >= minPrice && numeric <= maxPrice) {
      prices.push(numeric);
    }
    if (prices.length >= 24) break;
  }

  if (prices.length < 3) {
    const symbolRegex = /([^\n。]{0,16})(?:¥|￥)\s*([1-9]\d{1,4}(?:,\d{3})*)/g;
    while ((match = symbolRegex.exec(cleanText)) !== null) {
      const prefix = match[1] || '';
      if (
        /(?:送料|以上|ポイント|割引|引き|OFF|クーポン|手数料)/i.test(prefix)
      ) {
        continue;
      }
      const numeric = Number(match[2].replace(/,/g, ''));
      if (
        Number.isFinite(numeric) &&
        numeric >= minPrice &&
        numeric <= maxPrice
      ) {
        prices.push(numeric);
      }
      if (prices.length >= 24) break;
    }
  }

  return prices;
}

function computeTrimmedMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const trimmed =
    sorted.length >= 6 ? sorted.slice(1, sorted.length - 1) : sorted;
  const mid = Math.floor(trimmed.length / 2);
  if (trimmed.length % 2 === 1) {
    return trimmed[mid];
  }
  return Math.round((trimmed[mid - 1] + trimmed[mid]) / 2);
}

async function fetchYahooSearchPrices(
  query: string,
  bounds: { min: number; max: number },
): Promise<{ ok: boolean; prices: number[] }> {
  const url = `https://search.yahoo.co.jp/search?p=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) {
    return { ok: false, prices: [] };
  }
  const html = await res.text();
  const clean = stripHtmlToText(html);
  return {
    ok: true,
    prices: extractPricesFromText(clean, bounds.min, bounds.max),
  };
}

async function fetchDuckDuckGoPrices(
  query: string,
  bounds: { min: number; max: number },
): Promise<{ ok: boolean; prices: number[] }> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) {
    return { ok: false, prices: [] };
  }
  const html = await res.text();
  const clean = stripHtmlToText(html);
  return {
    ok: true,
    prices: extractPricesFromText(clean, bounds.min, bounds.max),
  };
}

export async function searchWebItemPrice(params: {
  itemName: string;
  quantity: number;
  unit: string;
  categoryKind: CategoryKind;
  baseCurrency: CurrencyCode;
}): Promise<{
  status: 'found' | 'offline_or_unavailable';
  estimatedUnitPrice: number | null;
  estimatedTotalPrice: number | null;
  priceBasisLabel: string;
}> {
  const cleanName = params.itemName.trim().slice(0, 80);
  const unit = (params.unit || '個').trim();
  const lowerUnit = unit.toLowerCase();
  const qty = Number(params.quantity) > 0 ? Number(params.quantity) : 1;
  const isWeightOrVolSmall =
    (lowerUnit === 'g' || lowerUnit === 'ｇ' || lowerUnit === 'ml' || lowerUnit === 'ｍｌ') &&
    qty >= 50;

  const bounds = PRICE_BOUNDS[params.categoryKind] || PRICE_BOUNDS.other;
  const cacheKey = `${cleanName.toLowerCase()}::${isWeightOrVolSmall ? '100' + lowerUnit : unit}::${params.categoryKind}`;
  const now = Date.now();
  const cached = WEB_PRICE_CACHE.get(cacheKey);

  let unitPriceJpy: number | null = null;
  let per100Base = isWeightOrVolSmall;
  let providerLabel = 'Yahoo!検索';

  if (cached && cached.expiresAt > now) {
    unitPriceJpy = cached.unitPriceJpy;
    per100Base = cached.per100Base;
    providerLabel = cached.providerLabel;
  } else {
    const query = isWeightOrVolSmall
      ? `${cleanName} 100${lowerUnit === 'g' || lowerUnit === 'ｇ' ? 'g' : 'ml'} 価格 円`
      : params.categoryKind === 'food'
        ? `${cleanName} スーパー 価格 円`
        : `${cleanName} 価格 円`;

    let anyNetworkSuccess = false;
    let collected: number[] = [];

    try {
      const yahoo = await fetchYahooSearchPrices(query, bounds);
      if (yahoo.ok) anyNetworkSuccess = true;
      collected = yahoo.prices;
    } catch {
      // Fall through to DuckDuckGo fallback or offline detection
    }

    if (collected.length < 2) {
      try {
        const ddg = await fetchDuckDuckGoPrices(query, bounds);
        if (ddg.ok) anyNetworkSuccess = true;
        if (ddg.prices.length > collected.length) {
          collected = ddg.prices;
          providerLabel = 'Web検索';
        }
      } catch {
        // Network unreachable or timed out
      }
    }

    if (!anyNetworkSuccess || collected.length === 0) {
      return {
        status: 'offline_or_unavailable',
        estimatedUnitPrice: null,
        estimatedTotalPrice: null,
        priceBasisLabel: anyNetworkSuccess ? '未取得（相場情報なし）' : '未取得（オフライン）',
      };
    }

    unitPriceJpy = computeTrimmedMedian(collected.slice(0, 16));
    if (unitPriceJpy == null || unitPriceJpy <= 0) {
      return {
        status: 'offline_or_unavailable',
        estimatedUnitPrice: null,
        estimatedTotalPrice: null,
        priceBasisLabel: '未取得（相場情報なし）',
      };
    }

    WEB_PRICE_CACHE.set(cacheKey, {
      expiresAt: now + WEB_PRICE_TTL_MS,
      unitPriceJpy,
      per100Base,
      providerLabel,
    });
  }

  if (unitPriceJpy == null) {
    return {
      status: 'offline_or_unavailable',
      estimatedUnitPrice: null,
      estimatedTotalPrice: null,
      priceBasisLabel: '未取得（オフライン）',
    };
  }

  let fxToBase = 1;
  if (params.baseCurrency !== 'JPY') {
    const rates = await getRatesToBase(params.baseCurrency);
    fxToBase = rates.JPY || 1;
  }

  const rawUnitInBase = per100Base
    ? (unitPriceJpy / 100) * fxToBase
    : unitPriceJpy * fxToBase;

  const estimatedUnitPrice = roundMoneyForCurrency(
    rawUnitInBase,
    params.baseCurrency,
  );
  const estimatedTotalPrice = roundMoneyForCurrency(
    rawUnitInBase * qty,
    params.baseCurrency,
  );

  return {
    status: 'found',
    estimatedUnitPrice,
    estimatedTotalPrice,
    priceBasisLabel: `ネット検索相場 (${providerLabel})`,
  };
}

export async function estimateShoppingItemPrice(params: {
  user: Pick<UserProfile, 'id' | 'groupId'>;
  group: FamilyGroup | null;
  itemName: string;
  quantity: number;
  unit: string;
  categoryKind: CategoryKind;
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  sourceItemId?: string | null;
  clientOffline?: boolean;
}): Promise<EstimatedShoppingPrice> {
  const baseCurrency: CurrencyCode = params.group?.baseCurrency || 'JPY';
  const checkedAt = new Date().toISOString();

  const accessibleItems = params.items.filter((lot) =>
    canAccessLot(params.user, lot),
  );
  const accessibleReceipts = params.receipts.filter((rcpt) =>
    canAccessReceipt(params.user, rcpt),
  );

  // 1. Try uploaded/past user data first (works offline too!)
  const historyMatch = estimatePriceFromHistoryLots({
    itemName: params.itemName,
    quantity: params.quantity,
    unit: params.unit,
    items: accessibleItems,
    receipts: accessibleReceipts,
    baseCurrency,
    sourceItemId: params.sourceItemId,
  });

  if (historyMatch) {
    return {
      estimatedUnitPrice: historyMatch.estimatedUnitPrice,
      estimatedTotalPrice: historyMatch.estimatedTotalPrice,
      priceCurrency: baseCurrency,
      priceSource: 'history',
      priceBasisLabel: historyMatch.priceBasisLabel,
      priceCheckedAt: checkedAt,
    };
  }

  // 2. If no past data and client reports offline, mark as unavailable (未取得)
  if (params.clientOffline) {
    return {
      estimatedUnitPrice: null,
      estimatedTotalPrice: null,
      priceCurrency: baseCurrency,
      priceSource: 'unavailable',
      priceBasisLabel: '未取得（オフライン）',
      priceCheckedAt: checkedAt,
    };
  }

  // 3. Otherwise search the web for an estimated retail price
  const webResult = await searchWebItemPrice({
    itemName: params.itemName,
    quantity: params.quantity,
    unit: params.unit,
    categoryKind: params.categoryKind,
    baseCurrency,
  });

  if (webResult.status === 'found') {
    return {
      estimatedUnitPrice: webResult.estimatedUnitPrice,
      estimatedTotalPrice: webResult.estimatedTotalPrice,
      priceCurrency: baseCurrency,
      priceSource: 'web',
      priceBasisLabel: webResult.priceBasisLabel,
      priceCheckedAt: checkedAt,
    };
  }

  return {
    estimatedUnitPrice: null,
    estimatedTotalPrice: null,
    priceCurrency: baseCurrency,
    priceSource: 'unavailable',
    priceBasisLabel: webResult.priceBasisLabel,
    priceCheckedAt: checkedAt,
  };
}
