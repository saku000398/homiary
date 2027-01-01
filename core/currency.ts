export type CurrencyCode =
  | 'JPY'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'KRW'
  | 'TWD'
  | 'THB'
  | 'AUD'
  | 'SGD'
  | 'CNY'
  | 'MYR';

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

export function currencyFractionDigits(currency: CurrencyCode): number {
  return currency === 'JPY' || currency === 'KRW' ? 0 : 2;
}

export function roundMoneyForCurrency(
  amount: number,
  currency: CurrencyCode,
): number {
  const scale = 10 ** currencyFractionDigits(currency);
  return Math.round(amount * scale) / scale;
}

export function normalizeCurrencyCode(raw?: string): CurrencyCode {
  const upper = (raw || 'JPY').trim().toUpperCase();
  if (SUPPORTED_CURRENCIES.includes(upper as CurrencyCode)) {
    return upper as CurrencyCode;
  }
  return 'JPY';
}
