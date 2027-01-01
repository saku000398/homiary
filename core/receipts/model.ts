export interface LearnedCategoryRule {
  target: 'food' | 'daily' | 'clothing' | 'dining' | 'travel' | 'other';
  subcategory: string;
  keywords: string[];
}

export interface LearnedReceiptModel {
  version: number;
  trainedOnRecords: number;
  lineClassWeights: Record<string, Record<string, number>>;
  keywords: {
    totalPositive: string[];
    totalStrongExact: string[];
    totalExclude: string[];
    subtotal: string[];
    tax: string[];
    discount: string[];
    paymentMeta: string[];
    nonItemLines: string[];
    storeBadTokens: string[];
    storeGoodSuffixes: string[];
    expirationMarkers: string[];
  };
  currencySignals: Record<
    string,
    { symbols: string[]; context: string[] }
  >;
  categoryRules: LearnedCategoryRule[];
}
