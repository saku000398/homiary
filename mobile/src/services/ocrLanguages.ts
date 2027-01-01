import type { OcrScriptLanguage } from '../types/ocr';

export interface OcrLanguageOption {
  id: OcrScriptLanguage;
  label: string;
  shortLabel: string;
  notes: string;
}

/**
 * Official Google ML Kit Text Recognition v2 scripts supported offline on iOS & Android.
 * Note: Latin script is bundled in the Japanese/Chinese/Korean/Devanagari models as well,
 * but selecting the primary script optimizes character disambiguation.
 */
export const OCR_LANGUAGE_OPTIONS: OcrLanguageOption[] = [
  {
    id: 'japanese',
    label: '日本語 + 英数字 (Japanese)',
    shortLabel: '日本語',
    notes: '日本のレシート・領収書向け（漢字・かな・英数字）',
  },
  {
    id: 'latin',
    label: '英語・マレーシア・欧文 (Latin)',
    shortLabel: 'EN / MYR',
    notes: '英語・マレーシア(MYR)・インドネシア等の請求書向け',
  },
  {
    id: 'chinese',
    label: '中国語 + 英数字 (Chinese)',
    shortLabel: '中文',
    notes: '簡体字・繁体字レシート向け',
  },
  {
    id: 'korean',
    label: '韓国語 + 英数字 (Korean)',
    shortLabel: '한국어',
    notes: '韓国語(KRW)レシート向け',
  },
  {
    id: 'devanagari',
    label: 'デーヴァナーガリー (Devanagari)',
    shortLabel: 'Devanagari',
    notes: 'ヒンディー語等のデーヴァナーガリー文字向け',
  },
];
