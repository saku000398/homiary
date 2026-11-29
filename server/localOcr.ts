import fs from 'node:fs';
import path from 'node:path';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import type {
  CategoryDef,
  OcrLanguage,
  OcrRestaurantResponse,
} from '../src/types';
import { roundMoneyForCurrency } from './fx';
import type { ExtractedReceiptResult, UploadedDocPart } from './gemini';
import {
  clusterBoxesToLines,
  extractExpirationDateFromText,
  parseReceiptLinesMultilingual,
  parseRestaurantLinesLocally,
  type TextBox,
} from './receiptParser';

const TESS_CACHE_DIR = path.join(process.cwd(), 'data', 'tessdata');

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

  fs.mkdirSync(TESS_CACHE_DIR, { recursive: true });
  const worker = await createWorker(tessLang, OEM.LSTM_ONLY, {
    cachePath: TESS_CACHE_DIR,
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
  const result = await enqueueWorkerJob(tessLang, async (worker) => {
    return worker.recognize(
      buffer,
      { rotateAuto: true },
      { text: true, blocks: true },
    );
  });

  const boxes: TextBox[] = [];
  for (const block of result.data.blocks || []) {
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
  if (lines.length === 0 && result.data.text) {
    lines = result.data.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }

  return {
    lines,
    rawText: lines.join('\n') || result.data.text || '',
    confidence: Number(result.data.confidence) || 0,
    engineUsed: 'local-tesseract',
  };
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

  for (const file of files) {
    const raw = await recognizeDocumentLocally(file, ocrLang);
    const parsed = parseReceiptLinesMultilingual(raw.lines, categories, {
      confidenceScore: raw.confidence,
    });
    if (file.mimeType === 'application/pdf' && raw.lines.length === 0) {
      parsed.warnings.push(
        `PDF「${file.fileName}」に埋め込みテキストが見つかりません（画像スキャンPDFの場合は画像としてアップロードするか「ローカル＋AI補助」をご利用ください）。`,
      );
    }
    perFileResults.push({ parsed, raw });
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

  for (const file of files) {
    const raw = await recognizeDocumentLocally(file, ocrLang);
    const parsed = parseRestaurantLinesLocally(raw.lines, {
      confidenceScore: raw.confidence,
    });
    parsed.engineUsed = raw.engineUsed;
    parsed.ocrConfidence = Math.round(raw.confidence);
    perFile.push({ parsed, raw });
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
  const raw = await recognizeDocumentLocally(file, ocrLang);
  const extracted = extractExpirationDateFromText(raw.rawText);
  return {
    ...extracted,
    engineUsed: raw.engineUsed,
  };
}
