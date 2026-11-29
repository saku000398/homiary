import type { CurrencyCode } from '../src/types';

export const SUPPORTED_CURRENCIES: CurrencyCode[] = [
  'JPY',
  'USD',
  'EUR',
  'GBP',
  'KRW',
  'TWD',
  'THB',
  'AUD',
  'SGD',
  'CNY',
  'MYR',
];

// Fallback approximate rates relative to 1 USD
const FALLBACK_PER_USD: Record<CurrencyCode, number> = {
  USD: 1,
  JPY: 152.0,
  EUR: 0.92,
  GBP: 0.79,
  KRW: 1380.0,
  TWD: 32.2,
  THB: 34.5,
  AUD: 1.53,
  SGD: 1.34,
  CNY: 7.22,
  MYR: 4.45,
};

interface CachedFx {
  fetchedAt: number;
  ratesPerUsd: Record<CurrencyCode, number>;
}

let fxCache: CachedFx | null = null;
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

async function getRatesPerUsd(): Promise<Record<CurrencyCode, number>> {
  if (fxCache && Date.now() - fxCache.fetchedAt < CACHE_TTL_MS) {
    return fxCache.ratesPerUsd;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const json = (await res.json()) as {
        result?: string;
        rates?: Record<string, number>;
      };
      if (json.result === 'success' && json.rates) {
        const nextRates: Record<CurrencyCode, number> = { ...FALLBACK_PER_USD };
        for (const code of SUPPORTED_CURRENCIES) {
          const val = json.rates[code];
          if (typeof val === 'number' && val > 0) {
            nextRates[code] = val;
          }
        }
        fxCache = { fetchedAt: Date.now(), ratesPerUsd: nextRates };
        return nextRates;
      }
    }
  } catch {
    // Use fallback table when offline
  }

  return FALLBACK_PER_USD;
}

/**
 * Returns a map where rates[currency] = how many units of `baseCurrency` equal 1 unit of `currency`.
 * Example when baseCurrency === 'JPY': rates['USD'] ≈ 152.0, rates['JPY'] = 1.
 */
export async function getRatesToBase(
  baseCurrency: CurrencyCode,
): Promise<Record<CurrencyCode, number>> {
  const perUsd = await getRatesPerUsd();
  const basePerUsd = perUsd[baseCurrency] || 1;
  const result = {} as Record<CurrencyCode, number>;
  for (const code of SUPPORTED_CURRENCIES) {
    if (code === baseCurrency) {
      result[code] = 1;
    } else {
      const codePerUsd = perUsd[code] || 1;
      const rate = basePerUsd / codePerUsd;
      result[code] = Math.round(rate * 10000) / 10000;
    }
  }
  return result;
}

export function roundMoneyForCurrency(
  amount: number,
  currency: CurrencyCode,
): number {
  if (currency === 'JPY' || currency === 'KRW') {
    return Math.round(amount);
  }
  return Math.round(amount * 100) / 100;
}

export function normalizeCurrencyCode(raw?: string): CurrencyCode {
  const upper = (raw || 'JPY').trim().toUpperCase();
  if (SUPPORTED_CURRENCIES.includes(upper as CurrencyCode)) {
    return upper as CurrencyCode;
  }
  return 'JPY';
}
