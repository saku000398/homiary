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

const SCRIPT_BY_LANGUAGE: Record<OcrScriptLanguage, TextRecognitionScript> = {
  japanese: TextRecognitionScript.JAPANESE,
  latin: TextRecognitionScript.LATIN,
  chinese: TextRecognitionScript.CHINESE,
  korean: TextRecognitionScript.KOREAN,
  devanagari: TextRecognitionScript.DEVANAGARI,
};

export function getMlkitScriptEnum(lang: OcrScriptLanguage): TextRecognitionScript {
  return SCRIPT_BY_LANGUAGE[lang] ?? TextRecognitionScript.JAPANESE;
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
