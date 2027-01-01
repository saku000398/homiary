import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { BenchmarkScreen } from './src/components/BenchmarkScreen';
import { ReceiptCameraModal } from './src/components/ReceiptCameraModal';
import { ReviewEditScreen } from './src/components/ReviewEditScreen';
import {
  createConsentedCorrectionSample,
  DEFAULT_TRAINING_CONSENT,
} from './src/services/evaluation';
import { OCR_LANGUAGE_OPTIONS } from './src/services/ocrLanguages';
import { createPreviewReceipt } from './src/services/previewReceipt';
import {
  expandBatchInputsToRecords,
  processSingleOcrRecord,
  runBoundedOcrQueue,
} from './src/services/ocrQueue';
import {
  appendConsentedSample,
  loadConsentedSamples,
  loadOcrRecords,
  loadPurchaseRecords,
  loadTrainingConsent,
  saveOcrRecords,
  savePurchaseRecords,
  saveTrainingConsent,
} from './src/services/storage';
import type {
  BatchSourceInput,
  ConsentedCorrectionSample,
  ImagePreprocessingProfile,
  OcrPageRecord,
  OcrScriptLanguage,
  PurchaseRecord,
  TrainingConsentConfig,
} from './src/types/ocr';

type MainTab = 'intake' | 'review' | 'benchmark';

const STATUS_LABELS: Record<OcrPageRecord['status'], string> = {
  pending: '待機中',
  rendering_pdf: 'PDF展開中',
  preprocessing: '画像補正中',
  recognizing: 'ML Kit OCR中',
  success: '完了',
  error: '失敗（元画像保持・手入力可）',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('intake');
  const [languageScript, setLanguageScript] =
    useState<OcrScriptLanguage>('japanese');
  const [preprocessingProfile, setPreprocessingProfile] =
    useState<ImagePreprocessingProfile>('exif_normalized');
  const [compareWithOriginal, setCompareWithOriginal] = useState(true);
  const [cameraVisible, setCameraVisible] = useState(false);

  const [records, setRecords] = useState<OcrPageRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [consent, setConsent] = useState<TrainingConsentConfig>(
    DEFAULT_TRAINING_CONSENT,
  );
  const [consentedSamples, setConsentedSamples] = useState<
    ConsentedCorrectionSample[]
  >([]);
  const [isQueueRunning, setIsQueueRunning] = useState(false);
  const [intakeNotice, setIntakeNotice] = useState<string | null>(null);

  const isWebPreview = Platform.OS === 'web';
  const isExpoGo = !isWebPreview && Constants.appOwnership === 'expo';

  useEffect(() => {
    void (async () => {
      const [savedRecs, savedPurch, savedConsent, savedSamples] =
        await Promise.all([
          loadOcrRecords(),
          loadPurchaseRecords(),
          loadTrainingConsent(),
          loadConsentedSamples(),
        ]);
      setRecords(savedRecs);
      if (savedRecs.length > 0) setSelectedRecordId(savedRecs[0].recordId);
      setPurchases(savedPurch);
      setConsent(savedConsent);
      setConsentedSamples(savedSamples);
    })();
  }, []);

  const upsertRecord = useCallback((next: OcrPageRecord) => {
    setRecords((prev) => {
      // Remove pdf rendering placeholder once concrete pages arrive
      const filtered =
        next.sourceType === 'pdf_page' && !next.recordId.endsWith('_pdf')
          ? prev.filter((r) => r.recordId !== `rec_${next.fileId}_pdf`)
          : prev;

      const idx = filtered.findIndex((r) => r.recordId === next.recordId);
      const updated =
        idx >= 0
          ? filtered.map((r, i) => (i === idx ? next : r))
          : [next, ...filtered];
      void saveOcrRecords(updated);
      return updated;
    });
  }, []);

  const enqueueAndRun = async (inputs: BatchSourceInput[]) => {
    if (inputs.length === 0) return;
    setIntakeNotice(null);
    setIsQueueRunning(true);
    try {
      const expanded = await expandBatchInputsToRecords({
        inputs,
        languageScript,
        preprocessing: { profile: preprocessingProfile },
        onRecordCreated: (rec) => {
          upsertRecord(rec);
          setSelectedRecordId((prev) => prev || rec.recordId);
        },
      });

      const runnable = expanded.filter((r) => r.status === 'pending');
      if (runnable.length > 0) {
        setSelectedRecordId(runnable[0].recordId);
        await runBoundedOcrQueue(runnable, {
          languageScript,
          preprocessing: { profile: preprocessingProfile },
          alsoCompareWithOriginal:
            preprocessingProfile !== 'none' && compareWithOriginal,
          maxConcurrency: 2,
          onRecordUpdated: upsertRecord,
        });
      }
    } finally {
      setIsQueueRunning(false);
    }
  };

  const handlePickFromGallery = async () => {
    setIntakeNotice(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setIntakeNotice('写真ライブラリへのアクセスが許可されていません。');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 1, // Keep original full resolution (avoid downscaling/recompression loss)
      exif: true,
    });

    if (result.canceled || !result.assets?.length) return;
    const now = Date.now();
    const inputs: BatchSourceInput[] = result.assets.map((asset, idx) => ({
      fileId: `gal_${now}_${idx}`,
      fileName: asset.fileName || `photo_${idx + 1}.jpg`,
      mimeType: asset.mimeType || 'image/jpeg',
      uri: asset.uri,
      width: asset.width,
      height: asset.height,
      sourceType: 'gallery',
    }));
    await enqueueAndRun(inputs);
  };

  const handlePickDocuments = async () => {
    setIntakeNotice(null);
    const res = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.length) return;

    const now = Date.now();
    const inputs: BatchSourceInput[] = res.assets.map((asset, idx) => {
      const isPdf =
        (asset.mimeType || '').toLowerCase().includes('pdf') ||
        asset.name.toLowerCase().endsWith('.pdf');
      return {
        fileId: `doc_${now}_${idx}`,
        fileName: asset.name || `document_${idx + 1}`,
        mimeType: asset.mimeType || (isPdf ? 'application/pdf' : 'image/jpeg'),
        uri: asset.uri,
        sourceType: isPdf ? 'pdf_document' : 'file_image',
      };
    });
    await enqueueAndRun(inputs);
  };

  const handleRetryRecord = async (rec: OcrPageRecord) => {
    if (isWebPreview) return;
    setIsQueueRunning(true);
    try {
      await processSingleOcrRecord(
        { ...rec, retryCount: rec.retryCount + 1, status: 'pending' },
        {
          languageScript,
          preprocessing: { profile: preprocessingProfile },
          alsoCompareWithOriginal:
            preprocessingProfile !== 'none' && compareWithOriginal,
          onRecordUpdated: upsertRecord,
        },
      );
    } finally {
      setIsQueueRunning(false);
    }
  };

  const handleToggleConsent = async (enabled: boolean) => {
    const next: TrainingConsentConfig = {
      ...consent,
      optInEnabled: enabled,
      consentedAt: enabled ? new Date().toISOString() : null,
    };
    setConsent(next);
    await saveTrainingConsent(next);
  };

  const handleSavePurchase = async ({
    record,
    purchase,
  }: {
    record: OcrPageRecord;
    purchase: PurchaseRecord;
  }) => {
    const nextPurchases = [purchase, ...purchases];
    setPurchases(nextPurchases);
    await savePurchaseRecords(nextPurchases);

    if (consent.optInEnabled) {
      const sample = createConsentedCorrectionSample(record, consent);
      if (sample) {
        const nextSamples = await appendConsentedSample(sample);
        setConsentedSamples(nextSamples);
      }
    }
  };

  const renderIntakeTab = () => (
    <ScrollView contentContainerStyle={styles.scrollPad}>
      {isExpoGo ? (
        <View style={styles.expoGoWarning}>
          <Text style={styles.expoGoTitle}>
            Expo Go 非対応（Development Build 必須）
          </Text>
          <Text style={styles.expoGoBody}>
            Google ML Kit Text Recognition と PDF ページ展開はネイティブモジュールのため Expo Go では動作しません。`npx expo prebuild` + `expo run:ios` / `expo run:android` または EAS Development Build を使用してください。
          </Text>
        </View>
      ) : null}

      {isWebPreview ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>レシートを試す</Text>
          <Text style={styles.cardSub}>
            サンプルを使って、明細の確認・修正・保存を試せます。
            カメラ・写真・PDFの読み取りは iPhone の開発ビルドで使えます。
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              const sample = createPreviewReceipt();
              upsertRecord(sample);
              setSelectedRecordId(sample.recordId);
              setActiveTab('review');
            }}
            style={styles.primaryAction}
          >
            <Text style={styles.primaryActionText}>サンプルレシートを開く</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>1. 認識言語スクリプト選択（端末内ML Kit）</Text>
            <Text style={styles.cardSub}>
              外部AI・LLM・クラウドOCRへ画像は送信しません。言語を明示選択して処理します。
            </Text>
            <View style={styles.chipWrap}>
              {OCR_LANGUAGE_OPTIONS.map((opt) => {
                const active = languageScript === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setLanguageScript(opt.id)}
                    style={[styles.langChip, active && styles.langChipActive]}
                  >
                    <Text
                      style={[
                        styles.langChipText,
                        active && styles.langChipTextActive,
                      ]}
                    >
                      {opt.shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.selectedNote}>
              選択中:{' '}
              {OCR_LANGUAGE_OPTIONS.find((o) => o.id === languageScript)?.label}
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>2. 画像補正（非破壊・派生画像方式）</Text>
            <Text style={styles.cardSub}>
              元画像は無変更で保持します。補正によって小さい印字が消えないよう過激な二値化は行いません。
            </Text>
            <View style={styles.chipWrap}>
              {(
                [
                  ['none', '補正なし（元画像のみ）'],
                  ['exif_normalized', 'EXIF回転正規化'],
                  ['receipt_crop_and_normalize', '安全余白トリム＋正規化'],
                ] as const
              ).map(([id, label]) => {
                const active = preprocessingProfile === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setPreprocessingProfile(id)}
                    style={[styles.langChip, active && styles.langChipActive]}
                  >
                    <Text
                      style={[
                        styles.langChipText,
                        active && styles.langChipTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {preprocessingProfile !== 'none' ? (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  元画像と補正版の両方をOCRして比較する
                </Text>
                <Switch
                  value={compareWithOriginal}
                  onValueChange={setCompareWithOriginal}
                />
              </View>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>3. レシート・請求書PDFの取り込み</Text>
            <View style={styles.actionStack}>
              <Pressable
                onPress={() => setCameraVisible(true)}
                style={styles.primaryAction}
              >
                <Text style={styles.primaryActionText}>
                  カメラで撮影（ガイド枠・暗さ/傾き案内）
                </Text>
              </Pressable>
              <Pressable
                onPress={handlePickFromGallery}
                style={styles.secondaryAction}
              >
                <Text style={styles.secondaryActionText}>
                  写真ライブラリから複数選択（元解像度維持）
                </Text>
              </Pressable>
              <Pressable
                onPress={handlePickDocuments}
                style={styles.secondaryAction}
              >
                <Text style={styles.secondaryActionText}>
                  画像・PDFを複数まとめて選択（ページ毎OCR）
                </Text>
              </Pressable>
            </View>
            {intakeNotice ? (
              <Text style={styles.noticeText}>{intakeNotice}</Text>
            ) : null}
          </View>
        </>
      )}

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>処理キュー ({records.length})</Text>
          {isQueueRunning ? <ActivityIndicator size="small" color="#0284c7" /> : null}
        </View>
        <Text style={styles.cardSub}>
          同時実行数を最大2件に制限し、画面操作を妨げず順次処理します。
        </Text>

        {records.length === 0 ? (
          <Text style={styles.emptyQueue}>取り込み済みのファイルはまだありません。</Text>
        ) : (
          records.map((rec) => {
            const activeSnap =
              rec.activeVariant === 'preprocessed'
                ? rec.preprocessedOcr || rec.originalOcr
                : rec.originalOcr;

            return (
              <View key={rec.recordId} style={styles.queueItem}>
                <View style={styles.rowBetween}>
                  <Text style={styles.queueFileName} numberOfLines={1}>
                    {rec.fileName}
                    {rec.pageNumber
                      ? ` (p.${rec.pageNumber}/${rec.totalPages ?? '?'})`
                      : ''}
                  </Text>
                  <Text
                    style={[
                      styles.statusBadge,
                      rec.status === 'success' && styles.statusOk,
                      rec.status === 'error' && styles.statusErr,
                    ]}
                  >
                    {STATUS_LABELS[rec.status]}
                  </Text>
                </View>

                <Text style={styles.queueMeta}>
                  言語: {rec.languageScript} | 元ID: {rec.fileId}
                  {activeSnap
                    ? ` | 要確認: ${activeSnap.confidenceSummary.suspectLineCount}行`
                    : ''}
                </Text>

                {rec.errorInfo ? (
                  <Text style={styles.queueErrMsg}>{rec.errorInfo.message}</Text>
                ) : null}

                <View style={styles.queueActions}>
                  <Pressable
                    onPress={() => {
                      setSelectedRecordId(rec.recordId);
                      setActiveTab('review');
                    }}
                    style={styles.openBtn}
                  >
                    <Text style={styles.openBtnText}>
                      {rec.status === 'error' ? '元画像で手入力登録' : '確認・修正'}
                    </Text>
                  </Pressable>
                  {!isWebPreview ? (
                  <Pressable
                    onPress={() => handleRetryRecord(rec)}
                    style={styles.retrySmallBtn}
                  >
                    <Text style={styles.retrySmallText}>再実行</Text>
                  </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <StatusBar style="dark" />

        <View style={styles.header}>
          <Text style={styles.headerTitle}>Kurashiko 端末内OCR</Text>
          <Text style={styles.headerSub}>
            {isWebPreview ? 'React Native プレビュー' : 'Google ML Kit v2 / オフライン実行 / 非AI抽出'}
          </Text>
        </View>

        <View style={styles.body}>
          {activeTab === 'intake' ? renderIntakeTab() : null}
          {activeTab === 'review' ? (
            <ReviewEditScreen
              records={records}
              selectedRecordId={selectedRecordId}
              consent={consent}
              onSelectRecord={setSelectedRecordId}
              onUpdateRecord={upsertRecord}
              onRetryRecord={handleRetryRecord}
              onToggleConsent={handleToggleConsent}
              onSavePurchase={handleSavePurchase}
            />
          ) : null}
          {activeTab === 'benchmark' ? (
            <BenchmarkScreen
              records={records}
              purchases={purchases}
              consent={consent}
              consentedSamples={consentedSamples}
              onToggleConsent={handleToggleConsent}
            />
          ) : null}
        </View>

        <View style={styles.tabBar}>
          {(
            [
              ['intake', '取り込み・キュー'],
              ['review', '確認・修正・保存'],
              ['benchmark', 'CER評価・履歴'],
            ] as const
          ).map(([tabKey, label]) => {
            const active = activeTab === tabKey;
            return (
              <Pressable
                key={tabKey}
                onPress={() => setActiveTab(tabKey)}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
              >
                <Text
                  style={[styles.tabLabel, active && styles.tabLabelActive]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {!isWebPreview ? (
          <ReceiptCameraModal
            visible={cameraVisible}
            onClose={() => setCameraVisible(false)}
            onCaptured={enqueueAndRun}
          />
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f1f5f9' },
  header: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  headerSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  body: { flex: 1 },
  scrollPad: { padding: 12, paddingBottom: 28, gap: 12 },
  expoGoWarning: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  expoGoTitle: { fontSize: 12.5, fontWeight: '800', color: '#9a3412' },
  expoGoBody: { fontSize: 11.5, color: '#7c2d12', lineHeight: 17 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  cardSub: { fontSize: 11.5, color: '#64748b', lineHeight: 17 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  langChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  langChipActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  langChipText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  langChipTextActive: { color: '#ffffff' },
  selectedNote: { fontSize: 11.5, color: '#0369a1', fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  switchLabel: { flex: 1, fontSize: 12, color: '#1e293b', fontWeight: '600' },
  actionStack: { gap: 8 },
  primaryAction: {
    backgroundColor: '#0284c7',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryActionText: { color: '#ffffff', fontSize: 13.5, fontWeight: '800' },
  secondaryAction: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryActionText: { color: '#0f172a', fontSize: 13, fontWeight: '700' },
  noticeText: { fontSize: 12, color: '#b91c1c' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  emptyQueue: { fontSize: 12, color: '#94a3b8' },
  queueItem: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#f8fafc',
    gap: 5,
  },
  queueFileName: { flex: 1, fontSize: 13, fontWeight: '700', color: '#0f172a' },
  statusBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusOk: { backgroundColor: '#dcfce7', color: '#166534' },
  statusErr: { backgroundColor: '#fee2e2', color: '#991b1b' },
  queueMeta: { fontSize: 11, color: '#64748b' },
  queueErrMsg: { fontSize: 11.5, color: '#991b1b' },
  queueActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  openBtn: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
  },
  openBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  retrySmallBtn: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
  },
  retrySmallText: { color: '#334155', fontSize: 12, fontWeight: '700' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#cbd5e1',
    padding: 6,
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#0f172a' },
  tabLabel: { fontSize: 12, fontWeight: '700', color: '#475569' },
  tabLabelActive: { color: '#ffffff' },
});
