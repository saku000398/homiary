import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_TRAINING_CONSENT } from './evaluation';
import type {
  ConsentedCorrectionSample,
  OcrPageRecord,
  PurchaseRecord,
  TrainingConsentConfig,
} from '../types/ocr';

const KEY_OCR_RECORDS = '@kurashiko_ocr_records_v1';
const KEY_PURCHASE_RECORDS = '@kurashiko_purchase_records_v1';
const KEY_TRAINING_CONSENT = '@kurashiko_training_consent_v1';
const KEY_CONSENTED_SAMPLES = '@kurashiko_consented_samples_v1';

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJson<T>(key: string, value: T): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function loadOcrRecords(): Promise<OcrPageRecord[]> {
  return readJson<OcrPageRecord[]>(KEY_OCR_RECORDS, []);
}

export async function saveOcrRecords(records: OcrPageRecord[]): Promise<void> {
  await writeJson(KEY_OCR_RECORDS, records);
}

export async function loadPurchaseRecords(): Promise<PurchaseRecord[]> {
  return readJson<PurchaseRecord[]>(KEY_PURCHASE_RECORDS, []);
}

export async function savePurchaseRecords(records: PurchaseRecord[]): Promise<void> {
  await writeJson(KEY_PURCHASE_RECORDS, records);
}

export async function loadTrainingConsent(): Promise<TrainingConsentConfig> {
  return readJson<TrainingConsentConfig>(
    KEY_TRAINING_CONSENT,
    DEFAULT_TRAINING_CONSENT,
  );
}

export async function saveTrainingConsent(
  config: TrainingConsentConfig,
): Promise<void> {
  await writeJson(KEY_TRAINING_CONSENT, config);
}

export async function loadConsentedSamples(): Promise<ConsentedCorrectionSample[]> {
  return readJson<ConsentedCorrectionSample[]>(KEY_CONSENTED_SAMPLES, []);
}

export async function appendConsentedSample(
  sample: ConsentedCorrectionSample,
): Promise<ConsentedCorrectionSample[]> {
  const existing = await loadConsentedSamples();
  const next = [sample, ...existing].slice(0, 200);
  await writeJson(KEY_CONSENTED_SAMPLES, next);
  return next;
}
