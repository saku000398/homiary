import type { OcrPageRecord } from '../types/ocr';

export function createPreviewReceipt(): OcrPageRecord {
  const now = new Date();
  const recordId = `sample_${now.getTime()}`;
  const executedAt = now.toISOString();
  return {
    recordId,
    fileId: recordId,
    fileName: 'サンプルレシート',
    mimeType: 'text/plain',
    sourceType: 'file_image',
    pageNumber: null,
    totalPages: null,
    originalImageUri: '',
    originalWidth: 0,
    originalHeight: 0,
    languageScript: 'japanese',
    preprocessingApplied: false,
    activeVariant: 'original',
    originalOcr: {
      variant: 'original',
      imageUri: '',
      imageWidth: 0,
      imageHeight: 0,
      preprocessingProfile: 'none',
      operationsApplied: [],
      languageScript: 'japanese',
      recognizedText: [
        'みどりマート',
        '2026年12月28日 14:22',
        '牛乳 ¥258',
        '食パン ¥220',
        'りんご ¥302',
        'たまご ¥500',
        '合計 ¥1,280',
      ].join('\n'),
      blocks: [],
      recognizedLanguages: ['ja'],
      confidenceSummary: {
        apiConfidenceProvided: false,
        meanConfidence: null,
        minConfidence: null,
        suspectTokenCount: 0,
        suspectLineCount: 0,
        disclaimer: '操作確認用のサンプルです。',
      },
      executedAt,
      durationMs: 0,
    },
    userCorrectedText: null,
    status: 'success',
    retryCount: 0,
    executedAt,
    errorInfo: null,
  };
}
