import {
  generatePreprocessedDerivative,
  persistOriginalImage,
} from './imagePreprocess';
import { runOnDeviceMlkitOcr } from './mlkitOcr';
import { renderPdfToHighResPages } from './pdfRenderer';
import type {
  BatchSourceInput,
  OcrErrorInfo,
  OcrPageRecord,
  OcrScriptLanguage,
  PreprocessingOptions,
} from '../types/ocr';

export interface BatchProcessOptions {
  languageScript: OcrScriptLanguage;
  preprocessing: PreprocessingOptions;
  /** When true and preprocessing is active, run OCR on BOTH original and preprocessed so user can compare. */
  alsoCompareWithOriginal: boolean;
  /** Bounded worker concurrency (default 2) so UI stays responsive on mobile devices. */
  maxConcurrency?: number;
  onRecordUpdated: (record: OcrPageRecord) => void;
}

function makeErrorInfo(
  stage: OcrErrorInfo['stage'],
  err: unknown,
): OcrErrorInfo {
  const message =
    err instanceof Error ? err.message : String(err || 'Unknown OCR error');
  const isExpoGoMissingNative = /Expo managed workflow|not linked/i.test(message);
  return {
    code: isExpoGoMissingNative ? 'NATIVE_MODULE_UNLINKED' : 'OCR_STAGE_FAILED',
    message: isExpoGoMissingNative
      ? 'ML Kitネイティブモジュールが見つかりません。Expo GoではなくExpo Development Buildで起動してください。元画像は保持されているため手入力登録が可能です。'
      : message,
    stage,
    recoverable: true,
    occurredAt: new Date().toISOString(),
  };
}

/**
 * Expands multi-file selection (images + multi-page PDFs) into initial page-level records.
 * Original images are persisted untouched so failed OCR still allows manual entry.
 */
export async function expandBatchInputsToRecords(params: {
  inputs: BatchSourceInput[];
  languageScript: OcrScriptLanguage;
  preprocessing: PreprocessingOptions;
  onRecordCreated: (record: OcrPageRecord) => void;
}): Promise<OcrPageRecord[]> {
  const createdRecords: OcrPageRecord[] = [];

  for (const input of params.inputs) {
    const isPdf =
      input.sourceType === 'pdf_document' ||
      input.mimeType.toLowerCase().includes('pdf') ||
      input.fileName.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      const placeholderId = `rec_${input.fileId}_pdf`;
      const pendingPlaceholder: OcrPageRecord = {
        recordId: placeholderId,
        fileId: input.fileId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sourceType: 'pdf_page',
        pageNumber: 1,
        totalPages: null,
        originalImageUri: input.uri,
        originalWidth: input.width || 0,
        originalHeight: input.height || 0,
        languageScript: params.languageScript,
        preprocessingApplied: params.preprocessing.profile !== 'none',
        activeVariant:
          params.preprocessing.profile !== 'none' ? 'preprocessed' : 'original',
        userCorrectedText: null,
        status: 'rendering_pdf',
        retryCount: 0,
        executedAt: null,
        errorInfo: null,
      };
      params.onRecordCreated(pendingPlaceholder);

      try {
        const renderedPages = await renderPdfToHighResPages({
          pdfUri: input.uri,
          fileId: input.fileId,
          fileName: input.fileName,
        });

        for (const page of renderedPages) {
          const rec: OcrPageRecord = {
            recordId: `rec_${input.fileId}_p${page.pageNumber}`,
            fileId: page.fileId,
            fileName: page.fileName,
            mimeType: input.mimeType,
            sourceType: 'pdf_page',
            pageNumber: page.pageNumber,
            totalPages: page.totalPages,
            originalImageUri: page.imageUri,
            originalWidth: page.width,
            originalHeight: page.height,
            languageScript: params.languageScript,
            preprocessingApplied: params.preprocessing.profile !== 'none',
            activeVariant:
              params.preprocessing.profile !== 'none' ? 'preprocessed' : 'original',
            userCorrectedText: null,
            status: 'pending',
            retryCount: 0,
            executedAt: null,
            errorInfo: null,
          };
          createdRecords.push(rec);
          params.onRecordCreated(rec);
        }
      } catch (err) {
        const failedPdfRec: OcrPageRecord = {
          ...pendingPlaceholder,
          status: 'error',
          executedAt: new Date().toISOString(),
          errorInfo: makeErrorInfo('pdf_render', err),
        };
        createdRecords.push(failedPdfRec);
        params.onRecordCreated(failedPdfRec);
      }
    } else {
      let persistedUri = input.uri;
      try {
        persistedUri = await persistOriginalImage({
          sourceUri: input.uri,
          fileId: input.fileId,
          fileName: input.fileName,
        });
      } catch {
        // Fallback to input.uri if copy fails
      }

      const rec: OcrPageRecord = {
        recordId: `rec_${input.fileId}_img`,
        fileId: input.fileId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sourceType:
          input.sourceType === 'camera' || input.sourceType === 'gallery'
            ? input.sourceType
            : 'file_image',
        pageNumber: null,
        totalPages: null,
        originalImageUri: persistedUri,
        originalWidth: input.width || 0,
        originalHeight: input.height || 0,
        languageScript: params.languageScript,
        preprocessingApplied: params.preprocessing.profile !== 'none',
        activeVariant:
          params.preprocessing.profile !== 'none' ? 'preprocessed' : 'original',
        userCorrectedText: null,
        status: 'pending',
        retryCount: 0,
        executedAt: null,
        errorInfo: null,
      };
      createdRecords.push(rec);
      params.onRecordCreated(rec);
    }
  }

  return createdRecords;
}

/**
 * Executes preprocessing + on-device ML Kit OCR for a single page record.
 */
export async function processSingleOcrRecord(
  record: OcrPageRecord,
  options: BatchProcessOptions,
): Promise<OcrPageRecord> {
  if (record.status === 'error' && record.errorInfo?.stage === 'pdf_render') {
    return record;
  }

  let current: OcrPageRecord = {
    ...record,
    languageScript: options.languageScript,
    preprocessingApplied: options.preprocessing.profile !== 'none',
    errorInfo: null,
  };

  const emit = (next: OcrPageRecord) => {
    current = next;
    options.onRecordUpdated(next);
  };

  try {
    let derivative = current.preprocessedDerivative;
    if (options.preprocessing.profile !== 'none') {
      emit({ ...current, status: 'preprocessing' });
      try {
        derivative =
          (await generatePreprocessedDerivative({
            originalImageUri: current.originalImageUri,
            recordId: current.recordId,
            options: options.preprocessing,
            sourceWidth: current.originalWidth,
            sourceHeight: current.originalHeight,
          })) || undefined;
      } catch (prepErr) {
        emit({
          ...current,
          status: 'error',
          executedAt: new Date().toISOString(),
          errorInfo: makeErrorInfo('preprocess', prepErr),
        });
        return current;
      }
    } else {
      derivative = undefined;
    }

    emit({
      ...current,
      preprocessedDerivative: derivative,
      status: 'recognizing',
    });

    const shouldRunOriginal =
      !derivative || options.alsoCompareWithOriginal || !current.originalOcr;

    const originalOcr = shouldRunOriginal
      ? await runOnDeviceMlkitOcr({
          imageUri: current.originalImageUri,
          imageWidth: current.originalWidth,
          imageHeight: current.originalHeight,
          languageScript: options.languageScript,
          variant: 'original',
          preprocessingProfile: 'none',
          operationsApplied: ['original_unmodified'],
        })
      : current.originalOcr;

    const preprocessedOcr = derivative
      ? await runOnDeviceMlkitOcr({
          imageUri: derivative.uri,
          imageWidth: derivative.width,
          imageHeight: derivative.height,
          languageScript: options.languageScript,
          variant: 'preprocessed',
          preprocessingProfile: derivative.profile,
          operationsApplied: derivative.operationsApplied,
        })
      : undefined;

    const activeVariant: 'original' | 'preprocessed' = preprocessedOcr
      ? 'preprocessed'
      : 'original';

    emit({
      ...current,
      preprocessedDerivative: derivative,
      originalOcr,
      preprocessedOcr,
      activeVariant,
      status: 'success',
      executedAt: new Date().toISOString(),
      errorInfo: null,
    });
    return current;
  } catch (err) {
    emit({
      ...current,
      status: 'error',
      executedAt: new Date().toISOString(),
      errorInfo: makeErrorInfo('mlkit_ocr', err),
    });
    return current;
  }
}

/**
 * Bounded-concurrency queue runner so batch OCR never freezes the UI thread
 * or exhausts device memory when importing many photos or multi-page PDFs.
 */
export async function runBoundedOcrQueue(
  records: OcrPageRecord[],
  options: BatchProcessOptions,
): Promise<OcrPageRecord[]> {
  const concurrency = Math.max(1, Math.min(3, options.maxConcurrency ?? 2));
  const queue = [...records];
  const results: OcrPageRecord[] = [];

  async function worker() {
    while (queue.length > 0) {
      const next = queue.shift();
      if (!next) break;
      // Yield briefly back to the JS event loop so touch & scroll animations remain smooth
      await new Promise((resolve) => setTimeout(resolve, 16));
      const updated = await processSingleOcrRecord(next, options);
      results.push(updated);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, records.length)) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}
