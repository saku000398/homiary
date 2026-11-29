import fs from 'node:fs';
import path from 'node:path';
import type {
  CategoryDef,
  CurrencyCode,
  OcrRestaurantResponse,
} from '../src/types';
import { normalizeCurrencyCode, roundMoneyForCurrency } from './fx';
import type { ExtractedReceiptResult } from './gemini';

export interface TextBox {
  text: string;
  x: number;
  y: number;
  h: number;
}

interface LearnedCategoryRule {
  target: 'food' | 'daily' | 'clothing' | 'dining' | 'travel' | 'other';
  subcategory: string;
  keywords: string[];
}

interface LearnedReceiptModel {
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

let cachedModel: LearnedReceiptModel | null = null;

export function getLearnedReceiptModel(): LearnedReceiptModel {
  if (cachedModel) return cachedModel;
  const modelPath = path.join(
    process.cwd(),
    'server',
    'learned_receipt_model.json',
  );
  const raw = fs.readFileSync(modelPath, 'utf-8');
  cachedModel = JSON.parse(raw) as LearnedReceiptModel;
  return cachedModel;
}

export function normalizeFullWidthChars(raw: string): string {
  // Preserve katakana prolonged mark 'ー' (\u30fc); normalize digits, punctuation, minus signs, yen sign
  const map: Record<string, string> = {
    '０': '0',
    '１': '1',
    '２': '2',
    '３': '3',
    '４': '4',
    '５': '5',
    '６': '6',
    '７': '7',
    '８': '8',
    '９': '9',
    '．': '.',
    '，': ',',
    '−': '-',
    '－': '-',
    '￥': '¥',
    '＄': '$',
    '％': '%',
    '＠': '@',
    '（': '(',
    '）': ')',
    '：': ':',
  };
  return raw.replace(/[０-９．，−－￥＄％＠（）：]/g, (ch) => map[ch] || ch);
}

function compactCjkSpaces(text: string): string {
  return text.replace(
    /(?<=[\u3040-\u30ff\u4e00-\u9fff])\s+(?=[\u3040-\u30ff\u4e00-\u9fff])/g,
    '',
  );
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsKeyword(low: string, kw: string): boolean {
  if (/[a-z]/.test(kw) && !/[\u3040-\u9fff\uac00-\ud7af]/.test(kw)) {
    const re = new RegExp(`(?<![a-z0-9])${escapeRegex(kw)}(?![a-z0-9])`);
    return re.test(low);
  }
  return low.includes(kw);
}

function tokenizeForStats(text: string): string[] {
  if (!text) return [];
  let cleaned = normalizeFullWidthChars(text).toLowerCase();
  cleaned = cleaned.replace(/t\d{13}/g, ' <regno> ');
  cleaned = cleaned.replace(/\d{2,4}-\d{2,4}-\d{3,4}/g, ' <phone> ');
  cleaned = cleaned.replace(/[¥$€£₩฿]\s*[\d,.]+/g, ' <money> ');
  cleaned = cleaned.replace(/[\d,.]+\s*円/g, ' <money> ');
  cleaned = cleaned.replace(/\b\d+\b/g, ' <num> ');

  const seen = new Set<string>();
  const latinMatches = cleaned.match(/[a-z]{2,}|<[^>]+>/g) || [];
  for (const t of latinMatches) seen.add(t);

  const cjkSeqs =
    cleaned.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g) || [];
  for (const seq of cjkSeqs) {
    if (seq.length >= 1 && seq.length <= 8) seen.add(seq);
    for (const n of [2, 3]) {
      if (seq.length >= n) {
        for (let i = 0; i <= seq.length - n; i++) {
          seen.add(seq.slice(i, i + n));
        }
      }
    }
  }
  return Array.from(seen);
}

function scoreLineClass(
  line: string,
  model: LearnedReceiptModel,
): Record<string, number> {
  const toks = tokenizeForStats(line);
  const scores: Record<string, number> = {};
  for (const [cls, weights] of Object.entries(model.lineClassWeights || {})) {
    let sum = 0;
    for (const t of toks) {
      if (t in weights) sum += weights[t];
    }
    scores[cls] = sum;
  }
  return scores;
}

export function clusterBoxesToLines(boxes: TextBox[]): string[] {
  const valid = boxes.filter((b) => b.text && b.text.trim().length > 0);
  if (valid.length === 0) return [];

  valid.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  const heights = valid
    .map((b) => b.h)
    .filter((h) => h > 0 && h < 200)
    .sort((a, b) => a - b);
  const medianH = heights.length > 0 ? heights[Math.floor(heights.length / 2)] : 12;
  const maxY = Math.max(...valid.map((b) => b.y));
  const tol =
    maxY <= 105
      ? Math.min(Math.max(medianH * 0.52, 0.45), 1.35)
      : Math.max(medianH * 0.44, 3.5);

  const rows: TextBox[][] = [];
  for (const b of valid) {
    if (rows.length > 0) {
      const lastRow = rows[rows.length - 1];
      const avgY = lastRow.reduce((s, x) => s + x.y, 0) / lastRow.length;
      if (Math.abs(b.y - avgY) <= tol) {
        lastRow.push(b);
        continue;
      }
    }
    rows.push([b]);
  }

  const lines: string[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    const joined = row
      .map((b) => b.text.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (joined) lines.push(joined);
  }

  // Auto-orient upside-down receipts
  if (lines.length >= 5) {
    const topTxt = lines.slice(0, 3).join('\n');
    const botTxt = lines.slice(-3).join('\n');
    const topIsFooter = /お釣り|お預り|合計\s*[¥\d]|thank you/i.test(topTxt);
    const botIsHeader = /登録番号|電話|tel[:\s]|領収証|tax invoice/i.test(
      botTxt,
    );
    if (topIsFooter && botIsHeader) {
      lines.reverse();
    }
  }

  return lines;
}

export function detectCurrencyFromText(
  fullText: string,
  model: LearnedReceiptModel,
): CurrencyCode {
  const lower = normalizeFullWidthChars(fullText).toLowerCase();
  const scores: Record<string, number> = {};

  for (const [code, sig] of Object.entries(model.currencySignals || {})) {
    let sc = 0;
    for (const sym of sig.symbols || []) {
      if (sym === '$') {
        const matches = lower.match(/\$\s*\d/g);
        sc += (matches ? matches.length : 0) * 2.5;
      } else if (sym.length === 1) {
        const count = lower.split(sym).length - 1;
        sc += count * 2.5;
      } else {
        const re = new RegExp(`(?<![a-z])${escapeRegex(sym)}(?![a-z])`);
        if (re.test(lower)) sc += 4.0;
      }
    }
    for (const ctx of sig.context || []) {
      if (lower.includes(ctx)) sc += 3.0;
    }
    scores[code] = sc;
  }

  if (
    /消費税|軽減税率|お預り|円|領収証|登録番号|株式会社|埼玉県|東京都|大阪府|愛知県|神奈川県|千葉県|\\\d{2,}/.test(
      lower,
    ) &&
    (scores.CNY || 0) <= (scores.JPY || 0) * 1.2
  ) {
    scores.JPY = (scores.JPY || 0) + 8.0;
  }

  let bestCode = 'JPY';
  let bestScore = -1;
  for (const [code, sc] of Object.entries(scores)) {
    if (sc > bestScore) {
      bestScore = sc;
      bestCode = code;
    }
  }
  return normalizeCurrencyCode(bestScore > 0 ? bestCode : 'JPY');
}

interface AmountToken {
  value: number;
  pos: number;
  raw: string;
}

function parseAmountTokens(text: string): AmountToken[] {
  let masked = normalizeFullWidthChars(text);
  masked = masked.replace(/t\s*\d{10,14}/gi, ' ');
  masked = masked.replace(/(?:^|\s)\d{4,8}\s*\*/g, ' ');
  masked = masked.replace(/\d+(?:-\d+){2,}/g, ' ');
  masked = masked.replace(/\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/g, ' ');
  masked = masked.replace(/\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}/g, ' ');
  masked = masked.replace(/\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}/g, ' ');
  masked = masked.replace(/\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm|ph)?/gi, ' ');
  masked = masked.replace(/\d{2,4}-\d{2,4}-\d{3,4}/g, ' ');
  masked = masked.replace(/\b(?:no\.?|責|tel|fax|pos|store\s*no\.?)\s*[:.]?\s*\d+\b/gi, ' ');
  masked = masked.replace(/\d{7,}/g, ' ');

  const results: AmountToken[] = [];
  // Include '\\' because Tesseract often reads Japanese '¥' as backslash '\'
  const re =
    /(-?)\s*(?:[¥\\$€£₩฿]|rm|rp|s\$|a\$|nt\$|us\$)?\s*(\d{1,3}(?:[.,]\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s*(?:円|원|元|rm))?/gi;

  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    const sign = m[1] === '-' ? -1 : 1;
    const rawNum = m[2];
    const intPart = /^\d{1,3}(?:\.\d{3})+$/.test(rawNum)
      ? rawNum.replace(/\./g, '')
      : rawNum.replace(/,/g, '');
    const decPart = m[3];
    const rawFull = m[0].trim();
    const endIdx = m.index + m[0].length;
    const after = masked.slice(endIdx);
    if (after.startsWith('%')) continue;
    if (
      /^\s*(ml|l|g|kg|cc|個|点|枚|本|玉|袋|名|階|丁目|番地|号)/i.test(after)
    ) {
      continue;
    }
    const before = m.index > 0 ? masked[m.index - 1] : '';
    if (before === '@') continue;

    const val =
      sign * Number(decPart ? `${intPart}.${decPart}` : intPart);
    if (!Number.isFinite(val) || Math.abs(val) > 100_000_000) continue;

    results.push({ value: val, pos: m.index, raw: rawFull });
  }
  return results;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseDateFromLines(
  lines: string[],
  currency: CurrencyCode,
): string | null {
  const text = normalizeFullWidthChars(lines.join('\n'));

  // 1. Japanese era: 令和X年Y月Z日
  const mEra = text.match(
    /令和\s*(\d{1,2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/,
  );
  if (mEra) {
    const yr = 2018 + Number(mEra[1]);
    const mo = Number(mEra[2]);
    const dy = Number(mEra[3]);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${yr}-${pad2(mo)}-${pad2(dy)}`;
    }
  }

  // 2. CJK explicit YYYY年M月D日
  const mCjk = text.match(
    /(20\d{2}|19\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/,
  );
  if (mCjk) {
    const yr = Number(mCjk[1]);
    const mo = Number(mCjk[2]);
    const dy = Number(mCjk[3]);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${yr}-${pad2(mo)}-${pad2(dy)}`;
    }
  }

  // 3. ISO YYYY-MM-DD or YYYY/MM/DD
  const mIso = text.match(
    /(20\d{2}|19\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})/,
  );
  if (mIso) {
    const yr = Number(mIso[1]);
    const mo = Number(mIso[2]);
    const dy = Number(mIso[3]);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${yr}-${pad2(mo)}-${pad2(dy)}`;
    }
  }

  // 4. DMY / MDY
  const ordered = [...lines].sort((a, b) => {
    const aHit = /date|日付|日時|issued/i.test(a) ? 0 : 1;
    const bHit = /date|日付|日時|issued/i.test(b) ? 0 : 1;
    return aHit - bHit;
  });
  const preferDmy = ['MYR', 'EUR', 'GBP', 'AUD', 'SGD', 'THB'].includes(
    currency,
  );
  const months: Record<string, number> = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
  };

  for (const line of ordered) {
    const ln = normalizeFullWidthChars(line);
    const m4 = ln.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](20\d{2}|19\d{2})/);
    if (m4) {
      const a = Number(m4[1]);
      const b = Number(m4[2]);
      const yr = Number(m4[3]);
      if (a > 12 && b >= 1 && b <= 12) return `${yr}-${pad2(b)}-${pad2(a)}`;
      if (b > 12 && a >= 1 && a <= 12) return `${yr}-${pad2(a)}-${pad2(b)}`;
      if (a >= 1 && a <= 31 && b >= 1 && b <= 12 && preferDmy) {
        return `${yr}-${pad2(b)}-${pad2(a)}`;
      }
      if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
        return `${yr}-${pad2(a)}-${pad2(b)}`;
      }
    }

    const m2 = ln.match(/(?<!\d)(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})(?!\d)/);
    if (m2) {
      const a = Number(m2[1]);
      const b = Number(m2[2]);
      const y2 = Number(m2[3]);
      const yr = 2000 + y2;
      if (y2 >= 10 && y2 <= 40) {
        if (a > 12 && b >= 1 && b <= 12) return `${yr}-${pad2(b)}-${pad2(a)}`;
        if (a >= 1 && a <= 31 && b >= 1 && b <= 12 && preferDmy) {
          return `${yr}-${pad2(b)}-${pad2(a)}`;
        }
        if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
          return `${yr}-${pad2(a)}-${pad2(b)}`;
        }
      }
    }

    const mMon = ln.match(
      /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,]+(20\d{2})\b/i,
    );
    if (mMon) {
      const dy = Number(mMon[1]);
      const mo = months[mMon[2].toLowerCase()];
      const yr = Number(mMon[3]);
      if (dy >= 1 && dy <= 31 && mo) {
        return `${yr}-${pad2(mo)}-${pad2(dy)}`;
      }
    }
  }

  return null;
}

function parseStoreName(
  lines: string[],
  model: LearnedReceiptModel,
): string {
  const { storeBadTokens, storeGoodSuffixes } = model.keywords;
  let bestLine = '';
  let bestScore = -999;
  const topLimit = Math.max(3, Math.min(10, Math.floor(lines.length * 0.45)));

  for (let idx = 0; idx < Math.min(lines.length, topLimit); idx++) {
    let clean = normalizeFullWidthChars(lines[idx]).trim();
    clean = clean
      .replace(/\s*(?:TEL|電話|FAX)[:\s]*\d[\d-]+.*$/i, '')
      .replace(/\s+\d{2,4}-\d{2,4}-\d{3,4}.*$/, '')
      .replace(/\s+登録番号[:\s]*T?\d+.*$/, '')
      .trim();
    if (clean.length < 2) continue;

    const low = clean.toLowerCase();
    if (
      /\b(tax invoice|simplified tax invoice|cash bill|bill to|invoice no|receipt#|description)\b/.test(
        low,
      )
    ) {
      break;
    }
    if (/^[\d\W_]+$/.test(clean)) continue;
    if (/^\*{2,}|^={2,}|^-{2,}/.test(clean)) continue;
    if (/\b(tel|fax|roc|gst|sst|date|time|cashier)\b/.test(low)) continue;
    if (/電話|登録番号|事業者|領収証|領収書|レシート|〒\d{3}/.test(clean)) {
      continue;
    }
    if (/\d{4}年\d{1,2}月\d{1,2}日|\d{2}\/\d{2}\/\d{2,4}/.test(clean)) continue;

    let sc = 7.5 - idx * 2.0;
    const clsScores = scoreLineClass(clean, model);
    sc += (clsScores.store || 0) * 0.5;
    sc -= (clsScores.meta || 0) * 0.8;

    for (const bad of storeBadTokens) {
      if (low.includes(bad)) sc -= 6.0;
    }
    for (const suf of storeGoodSuffixes) {
      if (low.includes(suf)) {
        if (
          [
            'sdn bhd',
            'sdn. bhd',
            'enterprise',
            'trading',
            'marketing',
            'ltd',
            'inc',
          ].includes(suf)
        ) {
          sc += 5.5;
        } else if (suf === '店') {
          sc += 0.5;
        } else {
          sc += 2.5;
        }
      }
    }

    if (
      /\b(no\.?\s*\d+|jalan|lot\s+\d+|street|ave|road|bandar|taman|johor|selangor)\b/.test(
        low,
      )
    ) {
      sc -= 6.0;
    }
    if (/(県|市|区|町|丁目|番地|\d+-\d+-\d+)/.test(clean) && idx > 0) {
      sc -= 4.5;
    }
    if (
      idx === 0 &&
      lines.length > 2 &&
      lines
        .slice(1, 4)
        .some((l) => /sdn|bhd/i.test(l)) &&
      !storeGoodSuffixes.some((suf) => low.includes(suf))
    ) {
      sc -= 3.0;
    }

    if (sc > bestScore) {
      bestScore = sc;
      bestLine = clean;
    }
  }

  return bestLine || lines[0]?.trim() || '店舗名未検出';
}

function parseTotalAmount(
  lines: string[],
  currency: CurrencyCode,
  model: LearnedReceiptModel,
): number | null {
  const { totalPositive, totalStrongExact, totalExclude } = model.keywords;
  const decimalCurrency = currency !== 'JPY' && currency !== 'KRW';
  const candidates: { score: number; value: number }[] = [];
  const n = lines.length;
  let inTaxSummary = false;

  for (let idx = 0; idx < n; idx++) {
    const line = compactCjkSpaces(normalizeFullWidthChars(lines[idx]));
    const low = line.toLowerCase();

    if (
      idx > n * 0.45 &&
      /お買上明細は上記|利用期限|本クーポン|クーポ[ンボ]|goods sold|thank you|please come again|ポイント情報印字/.test(
        low,
      )
    ) {
      break;
    }
    if (/合計獲得|獲得ポイント|kembali|tunai|円引/.test(low)) {
      continue;
    }
    if (/gst summary|tax summary|gst analysis|tax code\s*%/.test(low)) {
      inTaxSummary = true;
      continue;
    }
    if (
      inTaxSummary &&
      (/^(sr|zr|tx|total|a=|gst|tax|\(rm\))/.test(low) ||
        /\d+\.\d{2}\s+\d+\.\d{2}/.test(low))
    ) {
      continue;
    }

    const clsScores = scoreLineClass(line, model);
    let amts = parseAmountTokens(line);
    let usedNext = false;
    if (
      amts.length === 0 &&
      idx + 1 < n &&
      totalPositive.some((p) => low.includes(p))
    ) {
      amts = parseAmountTokens(lines[idx + 1]);
      usedNext = true;
    }
    if (amts.length === 0) continue;

    const posRatio = idx / Math.max(1, n - 1);
    let baseSc = posRatio * 2.0;
    baseSc += (clsScores.total || 0) * 0.7;
    baseSc -= (clsScores.subtotal || 0) * 0.7;
    baseSc -= (clsScores.tax || 0) * 0.7;
    baseSc -= (clsScores.payment || 0) * 0.9;

    let matchedKw: string | null = null;
    let matchedPos = -1;
    for (const p of totalPositive) {
      const posFound = low.indexOf(p);
      if (posFound !== -1) {
        if (
          p.trim() === '計' &&
          (low.includes('小計') ||
            low.includes('計点') ||
            low.includes('外税計') ||
            low.includes('税合計') ||
            low.includes('会計伝票'))
        ) {
          continue;
        }
        if (
          low.includes('excluding') ||
          low.includes('excl.') ||
          low.includes('excl ')
        ) {
          continue;
        }
        matchedKw = p;
        matchedPos = posFound;
        baseSc += totalStrongExact.includes(p) ? 7.5 : 4.5;
        break;
      }
    }

    for (const ex of totalExclude) {
      if (containsKeyword(low, ex)) {
        if (
          (ex === 'gst' || ex === 'sst' || ex === 'vat') &&
          (low.includes('total incl') ||
            low.includes('total (incl') ||
            low.includes('inc.gst') ||
            low.includes('inclusive') ||
            low.includes('incluslve') ||
            low.includes('税込'))
        ) {
          continue;
        }
        if (
          ex === 'discount' &&
          (low.includes('after discount') || low.includes('net total'))
        ) {
          continue;
        }
        if (
          matchedKw &&
          low.indexOf(ex) > matchedPos + matchedKw.length + 12
        ) {
          continue;
        }
        baseSc -= 8.0;
      }
    }

    if (
      /^(お買上合計|合計|総合計|ご請求|料金計|grand total|total amount|total\s*:|total\s*\(rm\)|total\s+amt\s+payable)/.test(
        low,
      )
    ) {
      baseSc += 4.0;
    }

    if (usedNext) baseSc -= 0.5;

    const positiveAmts = amts.filter((a) => a.value > 0);
    if (positiveAmts.length === 0) continue;

    let chosen: AmountToken | null = null;
    if (matchedPos >= 0 && !usedNext) {
      const afterAmts = positiveAmts.filter((a) => a.pos >= matchedPos);
      if (afterAmts.length > 0) {
        if (decimalCurrency) {
          chosen =
            afterAmts.find((a) => a.raw.includes('.')) || afterAmts[0];
        } else {
          chosen = afterAmts[0];
        }
      }
    }
    if (!chosen) {
      if (decimalCurrency) {
        const decAmts = positiveAmts.filter((a) => a.raw.includes('.'));
        chosen =
          decAmts.length > 0
            ? decAmts[decAmts.length - 1]
            : positiveAmts[positiveAmts.length - 1];
      } else {
        chosen = positiveAmts[positiveAmts.length - 1];
      }
    }

    if (decimalCurrency) {
      if (chosen.raw.includes('.')) baseSc += 2.5;
      else baseSc -= 4.5;
    }

    if (matchedKw || baseSc > 3.0) {
      candidates.push({ score: baseSc, value: chosen.value });
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) =>
      b.score !== a.score ? b.score - a.score : b.value - a.value,
    );
    return roundMoneyForCurrency(candidates[0].value, currency);
  }

  // Fallback (stop at coupon/footer lines)
  const fallbackVals: number[] = [];
  for (const line of lines.slice(Math.floor(n * 0.55))) {
    const low = compactCjkSpaces(normalizeFullWidthChars(line)).toLowerCase();
    if (/お買上明細は上記|利用期限|本クーポン|クーポ[ンボ]|ポイント情報|goods sold|thank you/.test(low)) {
      break;
    }
    if (/円引|合計獲得|kembali|tunai/.test(low)) continue;
    if (totalExclude.some((ex) => containsKeyword(low, ex))) continue;
    for (const tok of parseAmountTokens(line)) {
      if (tok.value > 0 && (!decimalCurrency || tok.raw.includes('.'))) {
        fallbackVals.push(tok.value);
      }
    }
  }
  return fallbackVals.length > 0
    ? roundMoneyForCurrency(Math.max(...fallbackVals), currency)
    : null;
}

interface ParsedItemLine {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  isDiscount: boolean;
}

function parseItemLines(
  lines: string[],
  currency: CurrencyCode,
  totalAmount: number | null,
  model: LearnedReceiptModel,
): ParsedItemLine[] {
  const { totalExclude, nonItemLines, paymentMeta, totalPositive, discount } =
    model.keywords;
  const exclKw = Array.from(
    new Set([
      ...totalExclude,
      ...nonItemLines,
      ...paymentMeta,
      '楽天ペイ',
      'ペイ',
      '支払',
      '商品代',
      'a外',
      '外8%',
      '外10%',
      '内8%',
      '内10%',
    ]),
  );

  const items: ParsedItemLine[] = [];
  let pendingName: string | null = null;
  let reachedFooter = false;

  for (let idx = 0; idx < lines.length; idx++) {
    if (reachedFooter) break;
    const line = compactCjkSpaces(normalizeFullWidthChars(lines[idx])).trim();
    if (!line) continue;
    const low = line.toLowerCase();

    // Hard stop when receipt footer / payment / coupon block begins
    if (
      items.length > 0 &&
      /お買上明細は上記|thank you|please come again|goods sold|approval code|visa card|mastercard|gst summary|tax summary|利用期限|クーポン/.test(
        low,
      )
    ) {
      reachedFooter = true;
      break;
    }

    let isTotalOrMeta = false;
    for (const ex of exclKw) {
      if (
        containsKeyword(low, ex) &&
        !discount.some((d) => containsKeyword(low, d))
      ) {
        isTotalOrMeta = true;
        break;
      }
    }
    if (
      totalPositive.some((p) => containsKeyword(low, p)) &&
      !/^\*/.test(line)
    ) {
      isTotalOrMeta = true;
    }
    if (
      /消費税|内消費税|対象額|お預り|お釣|合計\s*[¥\\\d]|subtotal|grand total|total amount|cash\s+[\d.]+|change\s+[\d.]+/.test(
        low,
      )
    ) {
      isTotalOrMeta = true;
    }
    if (
      /^\d{4}\s*年\d{1,2}\s*月\d{1,2}\s*日|\bdate\b|\btel\b|\bfax\b|\bpos\b|\bstore\s*no|\btax\s*id|\biban\b|mastercard|登録番号|事業者|会員番|ポイント情報|合計獲得|^[a-z]?(?:外|内)\d+%|^\s*\d+\s*,\s*[a-z\s]+\d*\s*,?$/.test(
        low,
      )
    ) {
      isTotalOrMeta = true;
    }
    // Skip top store header lines that happen to contain digits (e.g. "NO 2 & 4, JALAN BAYU 4")
    if (idx <= 5 && /\b(no\.?\s*\d+|jalan|bandar|taman|lorong|ave|street|road|email|roc)\b/.test(low)) {
      isTotalOrMeta = true;
    }

    // Stop once subtotal/total summary section begins after at least 1 item
    if (
      items.length > 0 &&
      idx >= Math.floor(lines.length * 0.35) &&
      (/^(?:小計|小計額|subtotal|sub\s*total|お預り|お釣|合計\s*[¥\\\d]|total\s+inclusive|grand\s+total|summary)/.test(low) ||
        (/消費税/.test(low) && !/税込/.test(low)))
    ) {
      reachedFooter = true;
      break;
    }

    if (isTotalOrMeta) {
      pendingName = null;
      continue;
    }

    const workLine = line.replace(/^[J]?[外内](?:8|10)\s+(?:\d{3,5}\s+)?/, '');
    const mAt = workLine.match(
      /@\s*(\d[\d,.]*)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(点|個|本|袋|枚|コ)?/,
    );
    const mQAt = workLine.match(
      /(\d+(?:\.\d+)?)\s*(個|点|本|玉|袋|枚|パック|缶|足|着|名|コ)?\s*[×xX*]\s*[単@]?\s*(\d[\d,.]*)/,
    );
    const amts = parseAmountTokens(workLine);

    if (amts.length === 0 && !mAt) {
      if (idx >= 2 && !/^[\W\d_]+$/.test(workLine) && workLine.length >= 2) {
        const clsScores = scoreLineClass(workLine, model);
        if ((clsScores.meta || 0) < 1.0 && (clsScores.store || 0) < 2.0) {
          pendingName = workLine;
        }
      }
      continue;
    }

    if (amts.length === 0) {
      pendingName = null;
      continue;
    }

    const lastAmt = amts[amts.length - 1];
    const priceVal = lastAmt.value;
    const pricePos = lastAmt.pos;

    const minReasonableTotal = currency === 'JPY' || currency === 'KRW' ? 20 : 1;
    if (
      totalAmount !== null &&
      totalAmount >= minReasonableTotal &&
      priceVal > totalAmount * 1.05
    ) {
      pendingName = null;
      continue;
    }
    if ((currency === 'JPY' || currency === 'KRW') && Math.abs(priceVal) > 500000) {
      pendingName = null;
      continue;
    }

    let qty = 1;
    let unit = '個';
    let unitPrice = Math.abs(priceVal);

    if (mAt) {
      unitPrice = Number(mAt[1].replace(/,/g, '')) || unitPrice;
      qty = Number(mAt[2]) || 1;
      if (mAt[3]) unit = mAt[3] === '点' || mAt[3] === 'コ' ? '個' : mAt[3];
    } else if (mQAt && Number(mQAt[1]) <= 50) {
      qty = Number(mQAt[1]) || 1;
      unitPrice = Number(mQAt[3].replace(/,/g, '')) || unitPrice;
      if (mQAt[2]) unit = mQAt[2] === '点' || mQAt[2] === 'コ' ? '個' : mQAt[2];
    } else {
      const mQ = workLine.match(
        /(?:qty[:\s]*|×\s*)(\d+(?:\.\d+)?)\b|\s(\d+(?:\.\d+)?)\s*(個|点|本|玉|袋|枚|パック|缶|足|着|名)\s*(?=[¥\\$€£₩฿\d]|$)/i,
      );
      if (mQ) {
        const qCand = Number(mQ[1] || mQ[2]);
        if (qCand > 0 && qCand <= 50 && Math.abs(qCand - Math.abs(priceVal)) > 0.01) {
          qty = qCand;
          if (mQ[3]) unit = mQ[3] === '点' ? '個' : mQ[3];
        }
      } else if (amts.length >= 3) {
        const vals = amts.map((a) => a.value);
        const a = vals[vals.length - 3];
        const b = vals[vals.length - 2];
        const c = vals[vals.length - 1];
        if (a > 0 && Math.abs(a * b - c) < 0.1) {
          qty = a;
          unitPrice = b;
        }
      }
    }

    let cutPos = pricePos;
    if (mAt && mAt.index !== undefined && mAt.index < cutPos) cutPos = mAt.index;
    if (mQAt && mQAt.index !== undefined && mQAt.index < cutPos) cutPos = mQAt.index;

    let namePart = workLine.slice(0, cutPos).trim();
    namePart = namePart
      .replace(/^\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm|ph)?)?\s*/i, '')
      .replace(/^[◎●★☆※*#\-\s]+/, '')
      .replace(/^\d{4,13}\s*[*・を]?\s*/, '')
      .replace(/^[ゃを]\s+/, '')
      .replace(/[¥\\$€£₩฿*※(]+$/, '')
      .replace(/\s+\d+(?:\.\d+)?\s*\d*\s*(個|点|本|枚|袋|コ)?$/, '')
      .trim();

    if (pendingName) {
      namePart = namePart ? `${pendingName} ${namePart}`.trim() : pendingName;
      pendingName = null;
    }

    if (!namePart) continue;
    if (/^\(?(\d+%|税|小計|合計|対象|外税|内税|商品代)/.test(namePart)) continue;

    if (qty > 0 && unitPrice === Math.abs(priceVal) && qty !== 1) {
      unitPrice = roundMoneyForCurrency(Math.abs(priceVal) / qty, currency);
    }

    items.push({
      name: namePart,
      quantity: qty,
      unit,
      unitPrice,
      totalPrice: roundMoneyForCurrency(Math.abs(priceVal), currency),
      isDiscount: priceVal < 0 || discount.some((d) => containsKeyword(low, d)),
    });
  }

  return items;
}

export function classifyItemMultilingual(
  itemName: string,
  categories: CategoryDef[],
  storeHint = '',
): { category: CategoryDef; subcategory: string } {
  const model = getLearnedReceiptModel();
  const lower = normalizeFullWidthChars(itemName).toLowerCase();
  const storeLower = normalizeFullWidthChars(storeHint).toLowerCase();

  const foodCat = categories.find((c) => c.kind === 'food') || categories[0];
  const dailyCat = categories.find((c) => c.kind === 'daily') || categories[0];
  const diningCat =
    categories.find((c) => c.name.includes('外食') || c.name.includes('レストラン')) ||
    categories[0];
  const travelCat =
    categories.find((c) => c.name.includes('旅行') || c.name.includes('お土産')) ||
    categories[0];
  const clothingCat =
    categories.find((c) => c.kind === 'clothing') || categories[0];
  const otherCat = categories.find((c) => c.kind === 'other') || categories[0];

  const catMap: Record<LearnedCategoryRule['target'], CategoryDef> = {
    food: foodCat,
    daily: dailyCat,
    clothing: clothingCat,
    dining: diningCat,
    travel: travelCat,
    other: otherCat,
  };

  for (const rule of model.categoryRules || []) {
    if (rule.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      const cat = catMap[rule.target] || otherCat;
      const sub = cat.subcategories.includes(rule.subcategory)
        ? rule.subcategory
        : cat.subcategories[0] || '';
      return { category: cat, subcategory: sub };
    }
  }

  // Store-type fallback bias
  if (/bistro|restaurant|cafe|居酒屋|食堂|丸亀|すき家|ラーメン|焼肉|donut/i.test(storeLower)) {
    return {
      category: diningCat,
      subcategory: diningCat.subcategories[0] || 'レストラン・居酒屋',
    };
  }
  if (/souvenir|duty free|土産|空港|airport|resort/i.test(storeLower)) {
    return {
      category: travelCat,
      subcategory: travelCat.subcategories[0] || 'お土産',
    };
  }
  if (/スーパー|supermarket|mart|マート|grocery|イオン|セブン|ローソン|familymart/i.test(storeLower)) {
    return {
      category: foodCat,
      subcategory: foodCat.subcategories[0] || '',
    };
  }

  return {
    category: otherCat,
    subcategory: otherCat.subcategories[0] || '',
  };
}

export function parseReceiptLinesMultilingual(
  lines: string[],
  categories: CategoryDef[],
  options?: { confidenceScore?: number },
): ExtractedReceiptResult {
  const model = getLearnedReceiptModel();
  const fullText = lines.join('\n');
  const todayStr = new Date().toISOString().slice(0, 10);

  const currency = detectCurrencyFromText(fullText, model);
  const storeName = parseStoreName(lines, model);
  const purchaseDate = parseDateFromLines(lines, currency) || todayStr;
  const parsedTotal = parseTotalAmount(lines, currency, model);
  const parsedItems = parseItemLines(lines, currency, parsedTotal, model);

  // Filter out negative discount lines from inventory creation, or keep positive items cleanly
  const positiveItems = parsedItems.filter((i) => !i.isDiscount && i.totalPrice > 0);
  const itemsSum = positiveItems.reduce((s, i) => s + i.totalPrice, 0);
  const totalAmount =
    parsedTotal !== null && parsedTotal > 0
      ? parsedTotal
      : roundMoneyForCurrency(itemsSum, currency);

  const warnings: string[] = [];
  if (positiveItems.length === 0) {
    warnings.push(
      'ローカルOCRで品目行を自動抽出できませんでした（文字が不鮮明・斜め撮影の場合は再撮影や手入力修正をご利用ください）。',
    );
  } else if (
    totalAmount > 0 &&
    Math.abs(itemsSum - totalAmount) / totalAmount > 0.25
  ) {
    warnings.push(
      `読み取った品目合計 (${itemsSum}) とレシート合計 (${totalAmount}) に差があります。税・値引や品目金額をご確認ください。`,
    );
  }
  if (options?.confidenceScore !== undefined && options.confidenceScore < 55) {
    warnings.push(
      `画像解像度・コントラストが低めです（OCR信頼度 ${Math.round(options.confidenceScore)}%）。誤読がないかご確認ください。`,
    );
  }

  const confLabel =
    options?.confidenceScore !== undefined
      ? options.confidenceScore >= 75
        ? 'high'
        : options.confidenceScore >= 50
          ? 'medium'
          : 'low'
      : 'medium';

  return {
    storeName,
    purchaseDate,
    currency,
    totalAmount,
    items: positiveItems.map((it) => {
      const cls = classifyItemMultilingual(it.name, categories, storeName);
      return {
        name: it.name,
        quantity: it.quantity,
        unit: it.unit,
        unitPrice: it.unitPrice,
        totalPrice: it.totalPrice,
        categoryName: cls.category.name,
        subcategory: cls.subcategory,
        expirationDate: '',
        confidence: confLabel,
      };
    }),
    warnings,
  };
}

export function parseRestaurantLinesLocally(
  lines: string[],
  options?: { confidenceScore?: number },
): OcrRestaurantResponse {
  const model = getLearnedReceiptModel();
  const fullText = lines.join('\n');
  const todayStr = new Date().toISOString().slice(0, 10);

  const currency = detectCurrencyFromText(fullText, model);
  const storeName = parseStoreName(lines, model) || '飲食店';
  const date = parseDateFromLines(lines, currency) || todayStr;
  const parsedTotal = parseTotalAmount(lines, currency, model);
  const parsedItems = parseItemLines(lines, currency, parsedTotal, model).filter(
    (i) => !i.isDiscount && i.totalPrice > 0,
  );

  const sharedRe =
    /ボトル|bottle|ピッチャー|pitcher|デキャンタ|盛り合わせ|盛合せ|大皿|シェア|ピザ|pizza|サラダ|salad|お通し|チャージ|席料|鍋|コース|platter|appetizer|shared/i;

  const itemsSum = parsedItems.reduce((s, i) => s + i.totalPrice, 0);
  const totalAmount =
    parsedTotal !== null && parsedTotal > 0
      ? parsedTotal
      : roundMoneyForCurrency(itemsSum, currency);

  const warnings: string[] = [];
  if (parsedItems.length === 0) {
    warnings.push('伝票の品目を抽出できませんでした。必要に応じて品目を追加してください。');
  }

  return {
    storeName,
    date,
    currency,
    totalAmount,
    items: parsedItems.map((it) => ({
      name: it.name,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      totalPrice: it.totalPrice,
      suggestedSplitType: sharedRe.test(it.name) ? 'shared' : 'personal',
    })),
    warnings,
    engineUsed: 'local-tesseract',
    ocrConfidence: options?.confidenceScore,
  };
}

export function extractExpirationDateFromText(rawText: string): {
  expirationDate: string;
  rawText: string;
  confidence: string;
} {
  const norm = normalizeFullWidthChars(rawText);
  const lines = norm
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const model = getLearnedReceiptModel();
  const markers = model.keywords.expirationMarkers || [];

  // Prioritize lines containing expiration keywords
  const ordered = [...lines].sort((a, b) => {
    const aHit = markers.some((m) => a.toLowerCase().includes(m.toLowerCase())) ? 0 : 1;
    const bHit = markers.some((m) => b.toLowerCase().includes(m.toLowerCase())) ? 0 : 1;
    return aHit - bHit;
  });

  for (const line of ordered) {
    // Standard full date first
    const standard = parseDateFromLines([line], 'JPY');
    if (standard) {
      return {
        expirationDate: standard,
        rawText: line.slice(0, 80),
        confidence: 'high',
      };
    }

    // Compact YYMMDD or YYYYMMDD (e.g. 261205, 20261205)
    const m8 = line.match(/(?<!\d)(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/);
    if (m8) {
      return {
        expirationDate: `${m8[1]}-${m8[2]}-${m8[3]}`,
        rawText: m8[0],
        confidence: 'medium',
      };
    }
    const m6 = line.match(/(?<!\d)(2[4-9]|3\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/);
    if (m6) {
      return {
        expirationDate: `20${m6[1]}-${m6[2]}-${m6[3]}`,
        rawText: m6[0],
        confidence: 'medium',
      };
    }

    // YYYY.MM / YY.MM (month-year only -> end of month)
    const mYm = line.match(/(20\d{2}|2[4-9]|3\d)[./-](0?[1-9]|1[0-2])(?![./-\d])/);
    if (mYm) {
      const yr = mYm[1].length === 2 ? 2000 + Number(mYm[1]) : Number(mYm[1]);
      const mo = Number(mYm[2]);
      const lastDay = new Date(yr, mo, 0).getDate();
      return {
        expirationDate: `${yr}-${pad2(mo)}-${pad2(lastDay)}`,
        rawText: mYm[0],
        confidence: 'medium',
      };
    }
  }

  return {
    expirationDate: '',
    rawText: lines.slice(0, 3).join(' / ').slice(0, 80),
    confidence: 'low',
  };
}
