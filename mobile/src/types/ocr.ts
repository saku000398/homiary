export type CurrencyCode =
  | 'JPY'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'KRW'
  | 'TWD'
  | 'THB'
  | 'AUD'
  | 'SGD'
  | 'CNY'
  | 'MYR';

/**
 * Explicit script options supported by Google ML Kit Text Recognition v2
 * (@react-native-ml-kit/text-recognition).
 */
export type OcrScriptLanguage =
  | 'japanese'
  | 'latin'
  | 'chinese'
  | 'korean'
  | 'devanagari';

export interface BoundingFrame {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CornerPoint {
  x: number;
  y: number;
}

export interface OcrElementNode {
  text: string;
  frame?: BoundingFrame;
  cornerPoints?: CornerPoint[];
  /** Raw confidence from ML Kit when the underlying native API provides it; null if unavailable. */
  confidence?: number | null;
  recognizedLanguages: string[];
  /** UI heuristic flag highlighting tokens with low API confidence or ambiguous characters (not OCR accuracy). */
  isLowConfidenceSuspect: boolean;
  suspectReasons: string[];
}

export interface OcrLineNode {
  text: string;
  frame?: BoundingFrame;
  cornerPoints?: CornerPoint[];
  confidence?: number | null;
  recognizedLanguages: string[];
  elements: OcrElementNode[];
  isLowConfidenceSuspect: boolean;
}

export interface OcrBlockNode {
  text: string;
  frame?: BoundingFrame;
  cornerPoints?: CornerPoint[];
  confidence?: number | null;
  recognizedLanguages: string[];
  lines: OcrLineNode[];
}

export interface OcrConfidenceSummary {
  apiConfidenceProvided: boolean;
  meanConfidence: number | null;
  minConfidence: number | null;
  suspectTokenCount: number;
  suspectLineCount: number;
  /** Clarification that confidence !== accuracy (CER/ground-truth benchmark is required). */
  disclaimer: string;
}

export type ImagePreprocessingProfile =
  | 'none'
  | 'exif_normalized'
  | 'receipt_crop_and_normalize';

export interface ImageCropRect {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

export interface PreprocessingOptions {
  profile: ImagePreprocessingProfile;
  /** Rotate degrees applied on top of EXIF orientation normalization (0, 90, 180, 270). */
  manualRotationDeg?: 0 | 90 | 180 | 270;
  /** Optional safe border crop rectangle in normalized pixels. */
  cropRect?: ImageCropRect;
  /**
   * Optional upscaling cap for tiny images while avoiding aggressive thresholding
   * that would erase thin/faint thermal print strokes.
   */
  targetMinWidthPx?: number;
}

export interface PreprocessedImageDerivative {
  uri: string;
  width: number;
  height: number;
  profile: ImagePreprocessingProfile;
  operationsApplied: string[];
  rotationAppliedDeg: number;
  createdAt: string;
}

export interface OcrExecutionSnapshot {
  variant: 'original' | 'preprocessed';
  imageUri: string;
  imageWidth: number;
  imageHeight: number;
  preprocessingProfile: ImagePreprocessingProfile;
  operationsApplied: string[];
  languageScript: OcrScriptLanguage;
  recognizedText: string;
  blocks: OcrBlockNode[];
  recognizedLanguages: string[];
  confidenceSummary: OcrConfidenceSummary;
  executedAt: string;
  durationMs: number;
}

export type OcrJobStatus =
  | 'pending'
  | 'rendering_pdf'
  | 'preprocessing'
  | 'recognizing'
  | 'success'
  | 'error';

export interface OcrErrorInfo {
  code: string;
  message: string;
  stage: 'pdf_render' | 'preprocess' | 'mlkit_ocr' | 'parse';
  recoverable: boolean;
  occurredAt: string;
}

export type SourceInputKind = 'camera' | 'gallery' | 'file_image' | 'pdf_page';

export interface OcrPageRecord {
  recordId: string;
  fileId: string;
  fileName: string;
  mimeType: string;
  sourceType: SourceInputKind;
  /** 1-indexed page number when sourced from PDF; null for standalone image files. */
  pageNumber: number | null;
  totalPages: number | null;
  /** Original immutable URI preserved even if OCR fails or preprocessing is enabled. */
  originalImageUri: string;
  originalWidth: number;
  originalHeight: number;
  languageScript: OcrScriptLanguage;
  preprocessingApplied: boolean;
  preprocessedDerivative?: PreprocessedImageDerivative;
  activeVariant: 'original' | 'preprocessed';
  originalOcr?: OcrExecutionSnapshot;
  preprocessedOcr?: OcrExecutionSnapshot;
  userCorrectedText: string | null;
  status: OcrJobStatus;
  retryCount: number;
  executedAt: string | null;
  errorInfo: OcrErrorInfo | null;
}

export interface BatchSourceInput {
  fileId: string;
  fileName: string;
  mimeType: string;
  uri: string;
  width?: number;
  height?: number;
  sourceType: 'camera' | 'gallery' | 'file_image' | 'pdf_document';
}

export interface ParsedReceiptLineItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  isDiscount: boolean;
}

/**
 * Receipt structure extraction result.
 * Strictly separated from OCR execution and from category classification.
 */
export interface ParsedReceiptFields {
  storeName: string;
  purchaseDate: string;
  currency: CurrencyCode;
  subtotal: number | null;
  taxAmount: number | null;
  totalAmount: number | null;
  items: ParsedReceiptLineItem[];
  warnings: string[];
  extractedFromVariant: 'original' | 'preprocessed' | 'user_corrected';
}

/**
 * Separated non-AI rule-based category assignment.
 */
export interface ItemCategoryClassification {
  categoryId: string;
  categoryName: string;
  categoryKind: 'food' | 'daily' | 'clothing' | 'other';
  subcategory: string;
  matchedByRule: boolean;
}

export interface CategorizedPurchaseItem extends ParsedReceiptLineItem {
  category: ItemCategoryClassification;
}

export interface PurchaseRecord {
  id: string;
  sourceFileIds: string[];
  sourcePageRecordIds: string[];
  originalImageUris: string[];
  storeName: string;
  purchaseDate: string;
  currency: CurrencyCode;
  subtotal: number | null;
  taxAmount: number | null;
  totalAmount: number;
  items: CategorizedPurchaseItem[];
  rawOcrTextSnapshot: string;
  correctedTextSnapshot: string;
  manualFallbackEntry: boolean;
  savedAt: string;
}

/**
 * Explicit opt-in consent for retaining user corrections as local improvement samples.
 * Must default to optInEnabled = false.
 */
export interface TrainingConsentConfig {
  optInEnabled: boolean;
  consentedAt: string | null;
  policyVersion: string;
  retainOriginalImageWithCorrection: boolean;
}

export interface ConsentedCorrectionSample {
  sampleId: string;
  recordId: string;
  fileName: string;
  languageScript: OcrScriptLanguage;
  preprocessingProfile: ImagePreprocessingProfile;
  rawOcrText: string;
  userCorrectedText: string;
  cerBetweenRawAndCorrected: number;
  capturedAt: string;
}
