import TextRecognition, {
  TextRecognitionScript,
  type TextBlock,
  type TextElement,
  type TextLine,
} from '@react-native-ml-kit/text-recognition';
import type {
  ImagePreprocessingProfile,
  OcrBlockNode,
  OcrConfidenceSummary,
  OcrElementNode,
  OcrExecutionSnapshot,
  OcrLineNode,
  OcrScriptLanguage,
} from '../types/ocr';

export interface OcrLanguageOption {
  id: OcrScriptLanguage;
  label: string;
  shortLabel: string;
  scriptEnum: TextRecognitionScript;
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
    scriptEnum: TextRecognitionScript.JAPANESE,
    notes: '日本のレシート・領収書向け（漢字・かな・英数字）',
  },
  {
    id: 'latin',
    label: '英語・マレーシア・欧文 (Latin)',
    shortLabel: 'EN / MYR',
    scriptEnum: TextRecognitionScript.LATIN,
    notes: '英語・マレーシア(MYR)・インドネシア等の請求書向け',
  },
  {
    id: 'chinese',
    label: '中国語 + 英数字 (Chinese)',
    shortLabel: '中文',
    scriptEnum: TextRecognitionScript.CHINESE,
    notes: '簡体字・繁体字レシート向け',
  },
  {
    id: 'korean',
    label: '韓国語 + 英数字 (Korean)',
    shortLabel: '한국어',
    scriptEnum: TextRecognitionScript.KOREAN,
    notes: '韓国語(KRW)レシート向け',
  },
  {
    id: 'devanagari',
    label: 'デーヴァナーガリー (Devanagari)',
    shortLabel: 'Devanagari',
    scriptEnum: TextRecognitionScript.DEVANAGARI,
    notes: 'ヒンディー語等のデーヴァナーガリー文字向け',
  },
];

export function getMlkitScriptEnum(lang: OcrScriptLanguage): TextRecognitionScript {
  const found = OCR_LANGUAGE_OPTIONS.find((opt) => opt.id === lang);
  return found ? found.scriptEnum : TextRecognitionScript.JAPANESE;
}

const CONFIDENCE_SUSPECT_THRESHOLD = 0.72;

function inspectSuspectElement(
  text: string,
  confidence: number | null,
): { isSuspect: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (confidence !== null && confidence < CONFIDENCE_SUSPECT_THRESHOLD) {
    reasons.push(`API信頼度低 (${Math.round(confidence * 100)}%)`);
  }
  if (/[□]/.test(text)) {
    reasons.push('欠落/置換文字の可能性');
  }
  if (/^[|\\/`~^]+$/.test(text.trim())) {
    reasons.push('記号・罫線誤認識の可能性');
  }
  if (/\d[OoIl]\d|[OoIl]\d+[.,]\d{2}/.test(text)) {
    reasons.push('数字と英字(0/O, 1/I/l)混同の可能性');
  }
  return {
    isSuspect: reasons.length > 0,
    reasons,
  };
}

function readOptionalConfidence(node: unknown): number | null {
  if (!node || typeof node !== 'object') return null;
  const raw = (node as { confidence?: unknown }).confidence;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Normalize if native returns 0..100 vs 0..1
    return raw > 1 ? Math.min(1, raw / 100) : Math.max(0, raw);
  }
  return null;
}

function normalizeElement(
  el: TextElement,
  inheritedLanguages: string[],
): OcrElementNode {
  const confidence = readOptionalConfidence(el);
  const langs = Array.isArray((el as { recognizedLanguages?: { languageCode: string }[] }).recognizedLanguages)
    ? ((el as { recognizedLanguages?: { languageCode: string }[] }).recognizedLanguages || []).map(
        (l) => l.languageCode,
      )
    : inheritedLanguages;
  const check = inspectSuspectElement(el.text, confidence);

  return {
    text: el.text,
    frame: el.frame ? { ...el.frame } : undefined,
    cornerPoints: el.cornerPoints ? el.cornerPoints.map((p) => ({ x: p.x, y: p.y })) : undefined,
    confidence,
    recognizedLanguages: langs,
    isLowConfidenceSuspect: check.isSuspect,
    suspectReasons: check.reasons,
  };
}

function normalizeLine(line: TextLine): OcrLineNode {
  const langs = (line.recognizedLanguages || []).map((l) => l.languageCode);
  const lineConf = readOptionalConfidence(line);
  const elements = (line.elements || []).map((el) => normalizeElement(el, langs));
  const anyElementSuspect = elements.some((e) => e.isLowConfidenceSuspect);
  const lowLineConf = lineConf !== null && lineConf < CONFIDENCE_SUSPECT_THRESHOLD;

  return {
    text: line.text,
    frame: line.frame ? { ...line.frame } : undefined,
    cornerPoints: line.cornerPoints ? line.cornerPoints.map((p) => ({ x: p.x, y: p.y })) : undefined,
    confidence: lineConf,
    recognizedLanguages: langs,
    elements,
    isLowConfidenceSuspect: lowLineConf || anyElementSuspect,
  };
}

function normalizeBlock(block: TextBlock): OcrBlockNode {
  const langs = (block.recognizedLanguages || []).map((l) => l.languageCode);
  const blockConf = readOptionalConfidence(block);
  const lines = (block.lines || []).map(normalizeLine);

  return {
    text: block.text,
    frame: block.frame ? { ...block.frame } : undefined,
    cornerPoints: block.cornerPoints ? block.cornerPoints.map((p) => ({ x: p.x, y: p.y })) : undefined,
    confidence: blockConf,
    recognizedLanguages: langs,
    lines,
  };
}

function summarizeConfidence(blocks: OcrBlockNode[]): {
  summary: OcrConfidenceSummary;
  languages: string[];
} {
  const apiScores: number[] = [];
  const langSet = new Set<string>();
  let suspectTokenCount = 0;
  let suspectLineCount = 0;

  for (const b of blocks) {
    for (const l of b.recognizedLanguages) langSet.add(l);
    for (const line of b.lines) {
      for (const l of line.recognizedLanguages) langSet.add(l);
      if (line.confidence !== null && line.confidence !== undefined) {
        apiScores.push(line.confidence);
      }
      if (line.isLowConfidenceSuspect) suspectLineCount += 1;
      for (const el of line.elements) {
        if (el.confidence !== null && el.confidence !== undefined) {
          apiScores.push(el.confidence);
        }
        if (el.isLowConfidenceSuspect) suspectTokenCount += 1;
      }
    }
  }

  const apiConfidenceProvided = apiScores.length > 0;
  const meanConfidence = apiConfidenceProvided
    ? apiScores.reduce((s, v) => s + v, 0) / apiScores.length
    : null;
  const minConfidence = apiConfidenceProvided ? Math.min(...apiScores) : null;

  return {
    languages: Array.from(langSet),
    summary: {
      apiConfidenceProvided,
      meanConfidence,
      minConfidence,
      suspectTokenCount,
      suspectLineCount,
      disclaimer: apiConfidenceProvided
        ? 'API信頼度は参考値であり、文字正解率(CER)とは異なります。数値と誤読疑い箇所を画像と照合してください。'
        : '利用中のML Kitバインディングは単語信頼度スコアを返さないため、記号/数字混同などのヒューリスティックで要確認箇所を強調しています。',
    },
  };
}

/**
 * Runs Google ML Kit Text Recognition strictly on-device.
 * Never transmits images or text to any external AI, LLM, or cloud OCR service.
 */
export async function runOnDeviceMlkitOcr(params: {
  imageUri: string;
  imageWidth: number;
  imageHeight: number;
  languageScript: OcrScriptLanguage;
  variant: 'original' | 'preprocessed';
  preprocessingProfile: ImagePreprocessingProfile;
  operationsApplied: string[];
}): Promise<OcrExecutionSnapshot> {
  const startedAt = Date.now();
  const scriptEnum = getMlkitScriptEnum(params.languageScript);

  const rawResult = await TextRecognition.recognize(params.imageUri, scriptEnum);
  const blocks = (rawResult.blocks || []).map(normalizeBlock);
  const { summary, languages } = summarizeConfidence(blocks);

  return {
    variant: params.variant,
    imageUri: params.imageUri,
    imageWidth: params.imageWidth,
    imageHeight: params.imageHeight,
    preprocessingProfile: params.preprocessingProfile,
    operationsApplied: params.operationsApplied,
    languageScript: params.languageScript,
    recognizedText: rawResult.text || '',
    blocks,
    recognizedLanguages: languages,
    confidenceSummary: summary,
    executedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
  };
}
