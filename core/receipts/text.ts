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

export function compactCjkSpaces(text: string): string {
  return text.replace(
    /(?<=[\u3040-\u30ff\u4e00-\u9fff])\s+(?=[\u3040-\u30ff\u4e00-\u9fff])/g,
    '',
  );
}

export function normalizeReceiptTotalLine(text: string): string {
  return compactCjkSpaces(normalizeFullWidthChars(text))
    .replace(/^(合言[十寺†])(?=\s*[¥\\\d])/, '合計')
    .replace(/(\d)[、,]\s*(?=\d{3}(?!\d))/g, '$1,');
}

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function containsKeyword(low: string, kw: string): boolean {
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

export function scoreLineClass(
  line: string,
  lineClassWeights: Record<string, Record<string, number>>,
): Record<string, number> {
  const toks = tokenizeForStats(line);
  const scores: Record<string, number> = {};
  for (const [cls, weights] of Object.entries(lineClassWeights || {})) {
    let sum = 0;
    for (const t of toks) {
      if (t in weights) sum += weights[t];
    }
    scores[cls] = sum;
  }
  return scores;
}
