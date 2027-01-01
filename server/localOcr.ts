import fs from 'node:fs';
import path from 'node:path';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import type {
  CategoryDef,
  OcrLanguage,
  OcrRestaurantResponse,
} from '../core/types';
import { roundMoneyForCurrency } from './fx';
import type { ExtractedReceiptResult, UploadedDocPart } from './gemini';
import {
  prepareExpirationImage,
  prepareReceiptImageVariants,
  prepareSparseReceiptImage,
} from './imagePreprocess';
import {
  clusterBoxesToLines,
  extractExpirationDateFromText,
  hasExplicitJapaneseTotal,
  parseReceiptLinesMultilingual,
  parseRestaurantLinesLocally,
  type TextBox,
} from './receiptParser';

const TESS_CACHE_DIR = path.join(process.cwd(), 'data', 'tessdata');
const JAPANESE_RECEIPT_RESEARCH_LANG = 'jpn_receipt+eng';

const workerCache = new Map<string, Worker>();
const workerQueues = new Map<string, Promise<unknown>>();

function mapOcrLanguage(lang?: OcrLanguage): string {
  switch (lang) {
    case 'en':
      return 'eng';
    case 'zh':
      return 'chi_sim+chi_tra+eng';
    case 'ko':
      return 'kor+eng';
    case 'auto':
      return 'jpn+eng+chi_sim+kor';
    case 'ja':
    default:
      return 'jpn+eng';
  }
}

async function getWorker(tessLang: string): Promise<Worker> {
  const existing = workerCache.get(tessLang);
  if (existing) return existing;

  const researchDir =
    tessLang === JAPANESE_RECEIPT_RESEARCH_LANG
      ? process.env.RECEIPT_OCR_RESEARCH_DIR
      : undefined;
  if (researchDir) {
    for (const fileName of ['jpn_receipt.traineddata', 'eng.traineddata']) {
      await fs.promises.access(path.join(researchDir, fileName), fs.constants.R_OK);
    }
  } else {
    fs.mkdirSync(TESS_CACHE_DIR, { recursive: true });
  }
  const worker = await createWorker(tessLang, OEM.LSTM_ONLY, {
    cachePath: researchDir ? path.resolve(researchDir) : TESS_CACHE_DIR,
    cacheMethod: researchDir ? 'readOnly' : 'write',
    gzip: true,
  });
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.AUTO,
    preserve_interword_spaces: '1',
  });
  workerCache.set(tessLang, worker);
  return worker;
}

function enqueueWorkerJob<T>(
  tessLang: string,
  fn: (worker: Worker) => Promise<T>,
): Promise<T> {
  const prev = workerQueues.get(tessLang) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const worker = await getWorker(tessLang);
      return fn(worker);
    });
  workerQueues.set(tessLang, next);
  return next;
}

function decodeBase64ToBuffer(base64Data: string): Buffer {
  const clean = base64Data.includes(',')
    ? base64Data.split(',')[1]
    : base64Data;
  return Buffer.from(clean, 'base64');
}

export interface LocalRawOcrOutput {
  lines: string[];
  rawText: string;
  confidence: number;
  engineUsed: 'local-tesseract' | 'local-pdf';
}

function extractLinesFromRecognizeData(data: {
  text?: string;
  blocks?:
    | {
        paragraphs?: {
          lines?: {
            text?: string;
            bbox: { x0: number; y0: number; x1: number; y1: number };
          }[];
        }[];
      }[]
    | null;
}): string[] {
  const boxes: TextBox[] = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const txt = (line.text || '').replace(/\r?\n/g, ' ').trim();
        if (!txt) continue;
        const { x0, y0, x1, y1 } = line.bbox;
        void x1;
        boxes.push({
          text: txt,
          x: x0,
          y: (y0 + y1) / 2,
          h: Math.max(8, y1 - y0),
        });
      }
    }
  }

  let lines = clusterBoxesToLines(boxes);
  if (lines.length === 0 && data.text) {
    lines = data.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  return lines;
}

async function runSingleTesseractPass(
  tessLang: string,
  imgBuffer: Buffer,
  psm: PSM,
): Promise<LocalRawOcrOutput> {
  const result = await enqueueWorkerJob(tessLang, async (worker) => {
    await worker.setParameters({
      tessedit_pageseg_mode: psm,
      preserve_interword_spaces: '1',
    });
    return worker.recognize(imgBuffer, {}, { text: true, blocks: true });
  });

  const lines = extractLinesFromRecognizeData(result.data);
  const conf = lines.length === 0 ? 0 : Number(result.data.confidence) || 0;
  return {
    lines,
    rawText: lines.join('\n') || result.data.text || '',
    confidence: conf,
    engineUsed: 'local-tesseract',
  };
}

async function extractLinesFromPdfBuffer(
  buffer: Buffer,
): Promise<LocalRawOcrOutput> {
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      verbosity: 0,
    });
    const doc = await loadingTask.promise;
    const allLines: string[] = [];

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const boxes: TextBox[] = [];
      for (const item of content.items) {
        if ('str' in item && item.str && item.str.trim()) {
          const transform = item.transform || [1, 0, 0, 1, 0, 0];
          const x = Number(transform[4]) || 0;
          const y = -(Number(transform[5]) || 0);
          const h = Math.max(8, Math.abs(Number(item.height) || 12));
          boxes.push({ text: item.str, x, y, h });
        }
      }
      const pageLines = clusterBoxesToLines(boxes);
      allLines.push(...pageLines);
    }

    await doc.cleanup();
    const rawText = allLines.join('\n');
    return {
      lines: allLines,
      rawText,
      confidence: allLines.length > 0 ? 92 : 0,
      engineUsed: 'local-pdf',
    };
  } catch {
    return {
      lines: [],
      rawText: '',
      confidence: 0,
      engineUsed: 'local-pdf',
    };
  }
}

export async function recognizeDocumentLocally(
  file: UploadedDocPart,
  ocrLang: OcrLanguage = 'ja',
): Promise<LocalRawOcrOutput> {
  const buffer = decodeBase64ToBuffer(file.base64Data);

  if (file.mimeType === 'application/pdf') {
    return extractLinesFromPdfBuffer(buffer);
  }

  const tessLang = mapOcrLanguage(ocrLang);
  const { primary, fallback } = await prepareReceiptImageVariants(buffer);

  // Pass 1: Adaptive preprocessed image with PSM.AUTO (no unreliable rotateAuto OSD)
  const pass1 = await runSingleTesseractPass(tessLang, primary, PSM.AUTO);
  if (pass1.lines.length >= 6 && pass1.confidence >= 60) {
    return pass1;
  }

  // Pass 2: PSM.SINGLE_BLOCK on primary (recovers receipts where AUTO skips bordered blocks)
  const pass2 = await runSingleTesseractPass(
    tessLang,
    primary,
    PSM.SINGLE_BLOCK,
  );

  let best = scoreRawPass(pass2) > scoreRawPass(pass1) ? pass2 : pass1;

  // Pass 3: Contrast-boosted variant if still weak
  if (best.lines.length < 5 || best.confidence < 54) {
    const pass3 = await runSingleTesseractPass(
      tessLang,
      fallback,
      PSM.SINGLE_BLOCK,
    );
    if (scoreRawPass(pass3) > scoreRawPass(best)) {
      best = pass3;
    }
  }

  return best;
}

function scoreRawPass(pass: LocalRawOcrOutput): number {
  return pass.lines.length * 4 + pass.confidence;
}

function scoreParsedReceipt(
  parsed: ExtractedReceiptResult,
  raw: LocalRawOcrOutput,
): number {
  const validItems = parsed.items.length;
  const sumItems = parsed.items.reduce((s, it) => s + it.totalPrice, 0);
  const totalMatchBonus =
    parsed.totalAmount > 0 &&
    validItems > 0 &&
    Math.abs(sumItems - parsed.totalAmount) / parsed.totalAmount <= 0.15
      ? 25
      : 0;
  const explicitTotalBonus =
    parsed.currency === 'JPY' && hasExplicitJapaneseTotal(raw.lines, parsed.totalAmount) ? 35 : 0;
  return validItems * 22 + raw.confidence * 0.7 + totalMatchBonus + explicitTotalBonus;
}

export async function extractReceiptBatchLocally(
  files: UploadedDocPart[],
  categories: CategoryDef[],
  ocrLang: OcrLanguage = 'ja',
): Promise<
  ExtractedReceiptResult & {
    engineUsed: 'local-tesseract' | 'local-pdf';
    ocrConfidence: number;
    ocrRawText: string;
  }
> {
  const perFileResults: {
    parsed: ExtractedReceiptResult;
    raw: LocalRawOcrOutput;
  }[] = [];

  const tessLang = mapOcrLanguage(ocrLang);
  const useResearchModel = ocrLang === 'ja' && Boolean(process.env.RECEIPT_OCR_RESEARCH_DIR);

  for (const file of files) {
    if (file.mimeType === 'application/pdf') {
      const raw = await recognizeDocumentLocally(file, ocrLang);
      const parsed = parseReceiptLinesMultilingual(raw.lines, categories, {
        confidenceScore: raw.confidence,
      });
      if (raw.lines.length === 0) {
        parsed.warnings.push(
          `PDF「${file.fileName}」に埋め込みテキストが見つかりません（画像スキャンPDFの場合は画像としてアップロードするか「ローカル＋AI補助」をご利用ください）。`,
        );
      }
      perFileResults.push({ parsed, raw });
      continue;
    }

    const buffer = decodeBase64ToBuffer(file.base64Data);
    const { primary, fallback } = await prepareReceiptImageVariants(buffer);

    const pass1Raw = await runSingleTesseractPass(tessLang, primary, PSM.AUTO);
    const pass1Parsed = parseReceiptLinesMultilingual(pass1Raw.lines, categories, {
      confidenceScore: pass1Raw.confidence,
    });

    let bestRaw = pass1Raw;
    let bestParsed = pass1Parsed;

    // Run PSM.SINGLE_BLOCK pass if Pass 1 missed items or had moderate/low confidence
    if (
      pass1Parsed.items.length === 0 ||
      pass1Raw.confidence < 62 ||
      pass1Raw.lines.length < 6
    ) {
      const pass2Raw = await runSingleTesseractPass(
        tessLang,
        primary,
        PSM.SINGLE_BLOCK,
      );
      const pass2Parsed = parseReceiptLinesMultilingual(
        pass2Raw.lines,
        categories,
        { confidenceScore: pass2Raw.confidence },
      );
      if (
        scoreParsedReceipt(pass2Parsed, pass2Raw) >
        scoreParsedReceipt(bestParsed, bestRaw)
      ) {
        bestRaw = pass2Raw;
        bestParsed = pass2Parsed;
      }

      if (bestParsed.items.length < 2 || bestRaw.confidence < 60) {
        const pass3Raw = await runSingleTesseractPass(
          tessLang,
          fallback,
          PSM.SINGLE_BLOCK,
        );
        const pass3Parsed = parseReceiptLinesMultilingual(
          pass3Raw.lines,
          categories,
          { confidenceScore: pass3Raw.confidence },
        );
        if (
          scoreParsedReceipt(pass3Parsed, pass3Raw) >
          scoreParsedReceipt(bestParsed, bestRaw)
        ) {
          bestRaw = pass3Raw;
          bestParsed = pass3Parsed;
        }
      }
    }

    if (
      (ocrLang === 'ja' || ocrLang === 'auto') &&
      bestParsed.currency === 'JPY' &&
      (bestRaw.confidence < 62 || bestParsed.items.length === 0) &&
      !hasExplicitJapaneseTotal(bestRaw.lines, bestParsed.totalAmount)
    ) {
      const sparseImage = await prepareSparseReceiptImage(buffer).catch(() => buffer);
      const sparseLanguages = useResearchModel
        ? [tessLang, JAPANESE_RECEIPT_RESEARCH_LANG]
        : [tessLang];
      for (const language of sparseLanguages) {
        if (hasExplicitJapaneseTotal(bestRaw.lines, bestParsed.totalAmount)) break;
        const sparseRaw = await runSingleTesseractPass(language, sparseImage, PSM.SPARSE_TEXT)
          .catch((error: unknown) => {
            if (language === JAPANESE_RECEIPT_RESEARCH_LANG) {
              console.warn('Could not load or run the research receipt OCR model:', error);
            }
            return null;
          });
        if (!sparseRaw) continue;
        const sparseParsed = parseReceiptLinesMultilingual(sparseRaw.lines, categories, {
          confidenceScore: sparseRaw.confidence,
        });
        if (
          hasExplicitJapaneseTotal(sparseRaw.lines, sparseParsed.totalAmount) &&
          scoreParsedReceipt(sparseParsed, sparseRaw) > scoreParsedReceipt(bestParsed, bestRaw)
        ) {
          bestRaw = sparseRaw;
          bestParsed = sparseParsed;
        }
      }
    }

    perFileResults.push({ parsed: bestParsed, raw: bestRaw });
  }

  if (perFileResults.length === 1) {
    const { parsed, raw } = perFileResults[0];
    return {
      ...parsed,
      engineUsed: raw.engineUsed,
      ocrConfidence: Math.round(raw.confidence),
      ocrRawText: raw.rawText,
    };
  }

  const primary = perFileResults[0].parsed;
  const mergedItems = perFileResults.flatMap((r) => r.parsed.items);
  const warnings = Array.from(
    new Set(perFileResults.flatMap((r) => r.parsed.warnings)),
  );
  const totalSum = perFileResults.reduce(
    (sum, r) => sum + (r.parsed.totalAmount || 0),
    0,
  );
  const avgConf =
    perFileResults.reduce((s, r) => s + r.raw.confidence, 0) /
    perFileResults.length;

  return {
    storeName:
      primary.storeName !== '店舗名未検出'
        ? primary.storeName
        : perFileResults.find((r) => r.parsed.storeName !== '店舗名未検出')
            ?.parsed.storeName || '複数レシート合算',
    purchaseDate: primary.purchaseDate,
    currency: primary.currency,
    totalAmount: roundMoneyForCurrency(totalSum, primary.currency),
    items: mergedItems,
    warnings,
    engineUsed: perFileResults[0].raw.engineUsed,
    ocrConfidence: Math.round(avgConf),
    ocrRawText: perFileResults.map((r) => r.raw.rawText).join('\n---\n'),
  };
}

export async function extractRestaurantBillLocally(
  files: UploadedDocPart[],
  ocrLang: OcrLanguage = 'ja',
): Promise<OcrRestaurantResponse> {
  const perFile: {
    parsed: OcrRestaurantResponse;
    raw: LocalRawOcrOutput;
  }[] = [];

  const tessLang = mapOcrLanguage(ocrLang);

  for (const file of files) {
    if (file.mimeType === 'application/pdf') {
      const raw = await recognizeDocumentLocally(file, ocrLang);
      const parsed = parseRestaurantLinesLocally(raw.lines, {
        confidenceScore: raw.confidence,
      });
      parsed.engineUsed = raw.engineUsed;
      parsed.ocrConfidence = Math.round(raw.confidence);
      perFile.push({ parsed, raw });
      continue;
    }

    const buffer = decodeBase64ToBuffer(file.base64Data);
    const { primary, fallback } = await prepareReceiptImageVariants(buffer);

    const pass1Raw = await runSingleTesseractPass(tessLang, primary, PSM.AUTO);
    const pass1Parsed = parseRestaurantLinesLocally(pass1Raw.lines, {
      confidenceScore: pass1Raw.confidence,
    });

    let bestRaw = pass1Raw;
    let bestParsed = pass1Parsed;

    const scoreBill = (p: OcrRestaurantResponse, r: LocalRawOcrOutput) => {
      const sum = p.items.reduce((s, it) => s + it.totalPrice, 0);
      const bonus =
        p.totalAmount > 0 &&
        p.items.length > 0 &&
        Math.abs(sum - p.totalAmount) / p.totalAmount <= 0.15
          ? 25
          : 0;
      return p.items.length * 22 + r.confidence * 0.7 + bonus;
    };

    if (
      pass1Parsed.items.length === 0 ||
      pass1Raw.confidence < 62 ||
      pass1Raw.lines.length < 6
    ) {
      const pass2Raw = await runSingleTesseractPass(
        tessLang,
        primary,
        PSM.SINGLE_BLOCK,
      );
      const pass2Parsed = parseRestaurantLinesLocally(pass2Raw.lines, {
        confidenceScore: pass2Raw.confidence,
      });
      if (scoreBill(pass2Parsed, pass2Raw) > scoreBill(bestParsed, bestRaw)) {
        bestRaw = pass2Raw;
        bestParsed = pass2Parsed;
      }

      if (bestParsed.items.length < 2 || bestRaw.confidence < 60) {
        const pass3Raw = await runSingleTesseractPass(
          tessLang,
          fallback,
          PSM.SINGLE_BLOCK,
        );
        const pass3Parsed = parseRestaurantLinesLocally(pass3Raw.lines, {
          confidenceScore: pass3Raw.confidence,
        });
        if (scoreBill(pass3Parsed, pass3Raw) > scoreBill(bestParsed, bestRaw)) {
          bestRaw = pass3Raw;
          bestParsed = pass3Parsed;
        }
      }
    }

    bestParsed.engineUsed = bestRaw.engineUsed;
    bestParsed.ocrConfidence = Math.round(bestRaw.confidence);
    perFile.push({ parsed: bestParsed, raw: bestRaw });
  }

  if (perFile.length === 1) {
    return perFile[0].parsed;
  }

  const primary = perFile[0].parsed;
  const mergedItems = perFile.flatMap((r) => r.parsed.items);
  const totalSum = perFile.reduce((s, r) => s + (r.parsed.totalAmount || 0), 0);
  const avgConf =
    perFile.reduce((s, r) => s + r.raw.confidence, 0) / perFile.length;

  return {
    storeName: primary.storeName || '飲食店',
    date: primary.date,
    currency: primary.currency,
    totalAmount: roundMoneyForCurrency(totalSum, primary.currency),
    items: mergedItems,
    warnings: Array.from(
      new Set(perFile.flatMap((r) => r.parsed.warnings || [])),
    ),
    engineUsed: perFile[0].raw.engineUsed,
    ocrConfidence: Math.round(avgConf),
  };
}

export async function extractExpirationLocally(
  file: UploadedDocPart,
  ocrLang: OcrLanguage = 'ja',
): Promise<{
  expirationDate: string;
  rawText: string;
  confidence: string;
  engineUsed: 'local-tesseract' | 'local-pdf';
}> {
  if (file.mimeType === 'application/pdf') {
    const raw = await recognizeDocumentLocally(file, ocrLang);
    const extracted = extractExpirationDateFromText(raw.rawText);
    return { ...extracted, engineUsed: raw.engineUsed };
  }

  const buffer = decodeBase64ToBuffer(file.base64Data);
  const enhanced = await prepareExpirationImage(buffer);
  const tessLang = mapOcrLanguage(ocrLang);
  const raw = await runSingleTesseractPass(tessLang, enhanced, PSM.SINGLE_BLOCK);
  const extracted = extractExpirationDateFromText(raw.rawText);
  return {
    ...extracted,
    engineUsed: raw.engineUsed,
  };
}
