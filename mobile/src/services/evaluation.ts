import type {
  ConsentedCorrectionSample,
  OcrExecutionSnapshot,
  OcrPageRecord,
  TrainingConsentConfig,
} from '../types/ocr';

export interface CerEvaluationResult {
  cer: number;
  accuracyRate: number;
  editDistance: number;
  referenceLength: number;
  normalizedReference: string;
  normalizedHypothesis: string;
}

export interface BenchmarkDatasetItem {
  sampleId: string;
  countryCode: string;
  language: string;
  receiptType: string;
  storeKey: string;
  groundTruthText: string;
}

export interface StoreDisjointSplitSummary {
  totalSamples: number;
  distinctStores: number;
  trainStoreKeys: string[];
  evalStoreKeys: string[];
  hasOverlapBetweenTrainAndEval: boolean;
  countryLanguageCoverage: Record<string, number>;
  warnings: string[];
}

export function normalizeTextForCer(
  raw: string,
  options?: { ignoreWhitespace?: boolean; caseInsensitive?: boolean },
): string {
  let s = raw.normalize('NFKC').trim();
  if (options?.caseInsensitive) {
    s = s.toLowerCase();
  }
  if (options?.ignoreWhitespace) {
    s = s.replace(/\s+/g, '');
  } else {
    s = s.replace(/[ \t]+/g, ' ').replace(/\r?\n+/g, '\n');
  }
  return s;
}

/**
 * Computes Character Error Rate (CER = Levenshtein(ref, hyp) / max(1, |ref|)).
 * Use ground truth receipt transcriptions to measure actual OCR accuracy changes
 * rather than relying on API confidence values.
 */
export function computeCharacterErrorRate(
  referenceText: string,
  hypothesisText: string,
  options?: { ignoreWhitespace?: boolean; caseInsensitive?: boolean },
): CerEvaluationResult {
  const ref = normalizeTextForCer(referenceText, options);
  const hyp = normalizeTextForCer(hypothesisText, options);

  const refChars = Array.from(ref);
  const hypChars = Array.from(hyp);
  const n = refChars.length;
  const m = hypChars.length;

  if (n === 0 && m === 0) {
    return {
      cer: 0,
      accuracyRate: 1,
      editDistance: 0,
      referenceLength: 0,
      normalizedReference: ref,
      normalizedHypothesis: hyp,
    };
  }

  let prev = new Array<number>(m + 1);
  let curr = new Array<number>(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;

  for (let i = 1; i <= n; i++) {
    curr[0] = i;
    const rc = refChars[i - 1];
    for (let j = 1; j <= m; j++) {
      const cost = rc === hypChars[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  const dist = prev[m];
  const denom = Math.max(1, n);
  const cer = dist / denom;

  return {
    cer,
    accuracyRate: Math.max(0, 1 - cer),
    editDistance: dist,
    referenceLength: n,
    normalizedReference: ref,
    normalizedHypothesis: hyp,
  };
}

export interface VariantBenchmarkComparison {
  hasGroundTruth: boolean;
  originalCer: CerEvaluationResult | null;
  preprocessedCer: CerEvaluationResult | null;
  recommendedWinner: 'original' | 'preprocessed' | 'unverified';
  summaryText: string;
}

/**
 * Compares raw vs preprocessed OCR output.
 * Explicitly avoids claiming accuracy improvement when ground truth is missing.
 */
export function compareOcrVariants(params: {
  original?: OcrExecutionSnapshot;
  preprocessed?: OcrExecutionSnapshot;
  groundTruthText?: string | null;
}): VariantBenchmarkComparison {
  const gt = params.groundTruthText?.trim();
  if (!gt) {
    return {
      hasGroundTruth: false,
      originalCer: null,
      preprocessedCer: null,
      recommendedWinner: 'unverified',
      summaryText:
        '正解テキストがないため精度比較は未検証です（文字数・目視確認のみ可能）。',
    };
  }

  const origCer = params.original
    ? computeCharacterErrorRate(gt, params.original.recognizedText, {
        ignoreWhitespace: false,
      })
    : null;
  const prepCer = params.preprocessed
    ? computeCharacterErrorRate(gt, params.preprocessed.recognizedText, {
        ignoreWhitespace: false,
      })
    : null;

  if (origCer && prepCer) {
    if (prepCer.cer + 0.002 < origCer.cer) {
      return {
        hasGroundTruth: true,
        originalCer: origCer,
        preprocessedCer: prepCer,
        recommendedWinner: 'preprocessed',
        summaryText: `補正版が CER ${(prepCer.cer * 100).toFixed(1)}% vs 元画像 ${(origCer.cer * 100).toFixed(1)}% で良好です。`,
      };
    }
    if (origCer.cer + 0.002 < prepCer.cer) {
      return {
        hasGroundTruth: true,
        originalCer: origCer,
        preprocessedCer: prepCer,
        recommendedWinner: 'original',
        summaryText: `元画像が CER ${(origCer.cer * 100).toFixed(1)}% vs 補正版 ${(prepCer.cer * 100).toFixed(1)}% で良好です（補正で文字欠損の可能性）。`,
      };
    }
  }

  return {
    hasGroundTruth: true,
    originalCer: origCer,
    preprocessedCer: prepCer,
    recommendedWinner: 'original',
    summaryText: '元画像と補正版のCER差は僅少です。',
  };
}

/**
 * Builds a store-disjoint benchmark split so identical store templates/chains
 * do not leak across tuning and evaluation sets.
 */
export function buildStoreDisjointSplit(
  items: BenchmarkDatasetItem[],
  evalRatio = 0.25,
): StoreDisjointSplitSummary {
  const byStore = new Map<string, BenchmarkDatasetItem[]>();
  const coverage: Record<string, number> = {};

  for (const item of items) {
    const key = item.storeKey.trim().toLowerCase() || item.sampleId;
    const list = byStore.get(key) || [];
    list.push(item);
    byStore.set(key, list);

    const covKey = `${item.countryCode}/${item.language}/${item.receiptType}`;
    coverage[covKey] = (coverage[covKey] || 0) + 1;
  }

  const stores = Array.from(byStore.keys()).sort();
  const evalCount = Math.max(1, Math.round(stores.length * evalRatio));
  const evalStoreKeys = stores.slice(0, evalCount);
  const trainStoreKeys = stores.slice(evalCount);

  const evalSet = new Set(evalStoreKeys);
  const hasOverlap = trainStoreKeys.some((s) => evalSet.has(s));

  const warnings: string[] = [];
  if (stores.length < 10) {
    warnings.push(
      '店舗テンプレート数が少ないため（10店舗未満）、偏りのない評価には各国・各言語・各業態の追加サンプルが必要です。',
    );
  }
  for (const [covKey, count] of Object.entries(coverage)) {
    if (count < 5) {
      warnings.push(`${covKey} の評価件数が ${count} 件と少なく、統計的に不十分です。`);
    }
  }

  return {
    totalSamples: items.length,
    distinctStores: stores.length,
    trainStoreKeys,
    evalStoreKeys,
    hasOverlapBetweenTrainAndEval: hasOverlap,
    countryLanguageCoverage: coverage,
    warnings,
  };
}

export const DEFAULT_TRAINING_CONSENT: TrainingConsentConfig = {
  optInEnabled: false,
  consentedAt: null,
  policyVersion: '2026-11-v1',
  retainOriginalImageWithCorrection: false,
};

/**
 * Records a user-corrected OCR sample ONLY when explicit opt-in consent is enabled.
 */
export function createConsentedCorrectionSample(
  record: OcrPageRecord,
  consent: TrainingConsentConfig,
): ConsentedCorrectionSample | null {
  if (!consent.optInEnabled || !record.userCorrectedText) {
    return null;
  }

  const activeSnapshot =
    record.activeVariant === 'preprocessed'
      ? record.preprocessedOcr || record.originalOcr
      : record.originalOcr;

  if (!activeSnapshot) return null;

  const cerInfo = computeCharacterErrorRate(
    record.userCorrectedText,
    activeSnapshot.recognizedText,
  );

  return {
    sampleId: `corr_${record.recordId}_${Date.now()}`,
    recordId: record.recordId,
    fileName: record.fileName,
    languageScript: record.languageScript,
    preprocessingProfile: activeSnapshot.preprocessingProfile,
    rawOcrText: activeSnapshot.recognizedText,
    userCorrectedText: record.userCorrectedText,
    cerBetweenRawAndCorrected: cerInfo.cer,
    capturedAt: new Date().toISOString(),
  };
}
