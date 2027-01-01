import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { classifyReceiptItemLocally } from '../services/categoryClassifier';
import { compareOcrVariants } from '../services/evaluation';
import { extractReceiptFields } from '../services/receiptExtractor';
import type {
  CategorizedPurchaseItem,
  CurrencyCode,
  OcrLineNode,
  OcrPageRecord,
  ParsedReceiptFields,
  PurchaseRecord,
  TrainingConsentConfig,
} from '../types/ocr';
import { ReceiptOverlayViewer } from './ReceiptOverlayViewer';

interface Props {
  records: OcrPageRecord[];
  selectedRecordId: string | null;
  consent: TrainingConsentConfig;
  onSelectRecord: (recordId: string) => void;
  onUpdateRecord: (next: OcrPageRecord) => void;
  onRetryRecord: (record: OcrPageRecord) => void;
  onToggleConsent: (enabled: boolean) => void;
  onSavePurchase: (params: {
    record: OcrPageRecord;
    purchase: PurchaseRecord;
  }) => void;
}

type ViewLayoutMode = 'split' | 'tabs';
type SingleTab = 'image' | 'text' | 'fields';

export const ReviewEditScreen: React.FC<Props> = ({
  records,
  selectedRecordId,
  consent,
  onSelectRecord,
  onUpdateRecord,
  onRetryRecord,
  onToggleConsent,
  onSavePurchase,
}) => {
  const record = useMemo(
    () =>
      records.find((r) => r.recordId === selectedRecordId) || records[0] || null,
    [records, selectedRecordId],
  );

  const [layoutMode, setLayoutMode] = useState<ViewLayoutMode>('split');
  const [activeTab, setActiveTab] = useState<SingleTab>('image');
  const [showOverlayBoxes, setShowOverlayBoxes] = useState(true);
  const [imagePreviewSource, setImagePreviewSource] = useState<
    'active' | 'original' | 'preprocessed'
  >('active');
  const [selectedLineNote, setSelectedLineNote] = useState<string | null>(null);

  const activeSnapshot = useMemo(() => {
    if (!record) return undefined;
    return record.activeVariant === 'preprocessed'
      ? record.preprocessedOcr || record.originalOcr
      : record.originalOcr;
  }, [record]);

  const effectiveText =
    record?.userCorrectedText ?? activeSnapshot?.recognizedText ?? '';

  const [storeName, setStoreName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [currency, setCurrency] = useState<CurrencyCode>('JPY');
  const [subtotalText, setSubtotalText] = useState('');
  const [taxText, setTaxText] = useState('');
  const [totalText, setTotalText] = useState('');
  const [items, setItems] = useState<CategorizedPurchaseItem[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const runFieldExtraction = (
    targetRecord: OcrPageRecord,
    textOverride?: string,
  ) => {
    const snap =
      targetRecord.activeVariant === 'preprocessed'
        ? targetRecord.preprocessedOcr || targetRecord.originalOcr
        : targetRecord.originalOcr;

    const textToParse =
      textOverride ??
      targetRecord.userCorrectedText ??
      snap?.recognizedText ??
      '';

    if (!textToParse.trim()) {
      setStoreName('');
      setPurchaseDate(new Date().toISOString().slice(0, 10));
      setCurrency('JPY');
      setSubtotalText('');
      setTaxText('');
      setTotalText('');
      setItems([]);
      setWarnings(
        targetRecord.status === 'error'
          ? ['OCR失敗のため、画像を確認しながら手入力で登録してください。']
          : [],
      );
      return;
    }

    const parsed: ParsedReceiptFields = extractReceiptFields({
      text: textToParse,
      blocks:
        targetRecord.userCorrectedText !== null ? undefined : snap?.blocks,
      sourceVariant:
        targetRecord.userCorrectedText !== null
          ? 'user_corrected'
          : targetRecord.activeVariant,
    });

    setStoreName(parsed.storeName);
    setPurchaseDate(parsed.purchaseDate);
    setCurrency(parsed.currency);
    setSubtotalText(parsed.subtotal !== null ? String(parsed.subtotal) : '');
    setTaxText(parsed.taxAmount !== null ? String(parsed.taxAmount) : '');
    setTotalText(parsed.totalAmount !== null ? String(parsed.totalAmount) : '');
    setItems(
      parsed.items.map((it) => ({
        ...it,
        category: classifyReceiptItemLocally(it.name, parsed.storeName),
      })),
    );
    setWarnings(parsed.warnings);
  };

  useEffect(() => {
    setSavedBanner(null);
    setSelectedLineNote(null);
    if (record) {
      runFieldExtraction(record);
    }
  }, [record?.recordId, record?.activeVariant, record?.executedAt]);

  if (!record) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyTitle}>確認対象のファイルがありません</Text>
        <Text style={styles.emptySub}>
          「取り込み」タブからカメラ撮影・写真ライブラリ・PDFを選択してください。
        </Text>
      </View>
    );
  }

  const displayedUri =
    imagePreviewSource === 'original'
      ? record.originalImageUri
      : imagePreviewSource === 'preprocessed' && record.preprocessedDerivative
        ? record.preprocessedDerivative.uri
        : activeSnapshot?.imageUri || record.originalImageUri;

  const displayedWidth =
    imagePreviewSource === 'preprocessed' && record.preprocessedDerivative
      ? record.preprocessedDerivative.width
      : activeSnapshot?.imageWidth || record.originalWidth || 1000;

  const displayedHeight =
    imagePreviewSource === 'preprocessed' && record.preprocessedDerivative
      ? record.preprocessedDerivative.height
      : activeSnapshot?.imageHeight || record.originalHeight || 1400;

  const variantCompare = compareOcrVariants({
    original: record.originalOcr,
    preprocessed: record.preprocessedOcr,
    groundTruthText: null,
  });

  const handleTextChange = (nextText: string) => {
    onUpdateRecord({
      ...record,
      userCorrectedText: nextText,
    });
  };

  const handleSelectLine = (line: OcrLineNode) => {
    const confStr =
      line.confidence !== null && line.confidence !== undefined
        ? `信頼度 ${Math.round(line.confidence * 100)}%`
        : 'API信頼度なし';
    const warnEl = line.elements.find((e) => e.isLowConfidenceSuspect);
    const reasonStr = warnEl ? ` / ${warnEl.suspectReasons.join(', ')}` : '';
    setSelectedLineNote(`選択行: 「${line.text}」(${confStr}${reasonStr})`);
  };

  const handleAddEmptyItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `manual_${Date.now()}`,
        name: '',
        quantity: 1,
        unit: '個',
        unitPrice: 0,
        totalPrice: 0,
        isDiscount: false,
        category: classifyReceiptItemLocally('', storeName),
      },
    ]);
  };

  const handleUpdateItem = (
    id: string,
    patch: Partial<CategorizedPurchaseItem>,
  ) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const next = { ...it, ...patch };
        if (patch.name !== undefined) {
          next.category = classifyReceiptItemLocally(patch.name, storeName);
        }
        return next;
      }),
    );
  };

  const handleSave = () => {
    const parsedTotal = Number(totalText) || 0;
    const purchase: PurchaseRecord = {
      id: `pur_${Date.now()}`,
      sourceFileIds: [record.fileId],
      sourcePageRecordIds: [record.recordId],
      originalImageUris: [record.originalImageUri],
      storeName: storeName.trim() || '店舗名未入力',
      purchaseDate: purchaseDate.trim() || new Date().toISOString().slice(0, 10),
      currency,
      subtotal: subtotalText ? Number(subtotalText) || null : null,
      taxAmount: taxText ? Number(taxText) || null : null,
      totalAmount: parsedTotal,
      items: items.filter((it) => it.name.trim().length > 0 || it.totalPrice > 0),
      rawOcrTextSnapshot: activeSnapshot?.recognizedText || '',
      correctedTextSnapshot: effectiveText,
      manualFallbackEntry: record.status === 'error',
      savedAt: new Date().toISOString(),
    };
    onSavePurchase({ record, purchase });
    setSavedBanner('購入記録を端末内に保存しました。');
  };

  const renderImageSection = () => (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>元画像 / 認識領域</Text>
        <Pressable
          onPress={() => setShowOverlayBoxes((v) => !v)}
          style={styles.smallChip}
        >
          <Text style={styles.smallChipText}>
            {showOverlayBoxes ? '枠表示 ON' : '枠表示 OFF'}
          </Text>
        </Pressable>
      </View>

      {record.preprocessedDerivative ? (
        <View style={styles.segmentRow}>
          {(['active', 'original', 'preprocessed'] as const).map((mode) => (
            <Pressable
              key={mode}
              onPress={() => setImagePreviewSource(mode)}
              style={[
                styles.segmentBtn,
                imagePreviewSource === mode && styles.segmentBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  imagePreviewSource === mode && styles.segmentTextActive,
                ]}
              >
                {mode === 'active'
                  ? '採用中'
                  : mode === 'original'
                    ? '元画像(無変更)'
                    : '補正画像'}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {displayedUri ? (
        <ReceiptOverlayViewer
          imageUri={displayedUri}
          imageWidth={displayedWidth}
          imageHeight={displayedHeight}
          blocks={activeSnapshot?.blocks || []}
          showBoxes={showOverlayBoxes}
          onSelectLine={handleSelectLine}
          height={layoutMode === 'split' ? 235 : 360}
        />
      ) : null}

      {selectedLineNote ? (
        <Text style={styles.selectedLineNote}>{selectedLineNote}</Text>
      ) : null}
    </View>
  );

  const renderOcrTextSection = () => (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>OCR原文（手動修正可）</Text>
        <Pressable
          onPress={() => runFieldExtraction(record, effectiveText)}
          style={styles.actionChip}
        >
          <Text style={styles.actionChipText}>テキストから明細を再抽出</Text>
        </Pressable>
      </View>

      {record.status === 'error' && record.errorInfo ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorTitle}>
            OCR失敗 ({record.errorInfo.stage})
          </Text>
          <Text style={styles.errorMsg}>{record.errorInfo.message}</Text>
          <Pressable
            onPress={() => onRetryRecord(record)}
            style={styles.retryBtn}
          >
            <Text style={styles.retryBtnText}>このページを再実行</Text>
          </Pressable>
        </View>
      ) : null}

      {record.originalOcr && record.preprocessedOcr ? (
        <View style={styles.compareBox}>
          <Text style={styles.compareTitle}>元画像 vs 画像補正版 の比較</Text>
          <View style={styles.segmentRow}>
            <Pressable
              onPress={() =>
                onUpdateRecord({ ...record, activeVariant: 'original' })
              }
              style={[
                styles.segmentBtn,
                record.activeVariant === 'original' && styles.segmentBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  record.activeVariant === 'original' &&
                    styles.segmentTextActive,
                ]}
              >
                元画像 ({record.originalOcr.recognizedText.length}文字)
              </Text>
            </Pressable>
            <Pressable
              onPress={() =>
                onUpdateRecord({ ...record, activeVariant: 'preprocessed' })
              }
              style={[
                styles.segmentBtn,
                record.activeVariant === 'preprocessed' &&
                  styles.segmentBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  record.activeVariant === 'preprocessed' &&
                    styles.segmentTextActive,
                ]}
              >
                補正版 ({record.preprocessedOcr.recognizedText.length}文字)
              </Text>
            </Pressable>
          </View>
          <Text style={styles.compareHint}>{variantCompare.summaryText}</Text>
        </View>
      ) : null}

      {activeSnapshot ? (
        <View style={styles.confidenceBox}>
          <Text style={styles.confidenceTitle}>
            信頼度・要確認箇所 ({activeSnapshot.confidenceSummary.suspectLineCount}
            行 / {activeSnapshot.confidenceSummary.suspectTokenCount}語)
          </Text>
          <Text style={styles.confidenceSub}>
            {activeSnapshot.confidenceSummary.disclaimer}
          </Text>
          {activeSnapshot.confidenceSummary.meanConfidence !== null ? (
            <Text style={styles.confidenceSub}>
              API平均信頼度:{' '}
              {Math.round(activeSnapshot.confidenceSummary.meanConfidence * 100)}
              % / 最小:{' '}
              {Math.round(
                (activeSnapshot.confidenceSummary.minConfidence ?? 0) * 100,
              )}
              %
            </Text>
          ) : null}
        </View>
      ) : null}

      <TextInput
        multiline
        value={effectiveText}
        onChangeText={handleTextChange}
        placeholder="OCR結果がここに表示されます（失敗時も元画像を見ながら手入力できます）"
        style={styles.textEditor}
        textAlignVertical="top"
      />
    </View>
  );

  const renderFieldsSection = () => (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>購入記録へ保存する構造化明細（非AI抽出）</Text>
      <Text style={styles.helperSub}>
        OCR処理とは分離されたルールベース抽出＆カテゴリ分類です（生成AI不使用）。
      </Text>

      {warnings.map((w, idx) => (
        <Text key={`w_${idx}`} style={styles.warningText}>
          • {w}
        </Text>
      ))}

      <View style={styles.formGrid}>
        <View style={styles.fieldColWide}>
          <Text style={styles.fieldLabel}>店舗名</Text>
          <TextInput
            value={storeName}
            onChangeText={setStoreName}
            style={styles.input}
            placeholder="店舗名"
          />
        </View>
        <View style={styles.fieldRow}>
          <View style={styles.fieldHalf}>
            <Text style={styles.fieldLabel}>購入日</Text>
            <TextInput
              value={purchaseDate}
              onChangeText={setPurchaseDate}
              style={styles.input}
              placeholder="YYYY-MM-DD"
            />
          </View>
          <View style={styles.fieldHalf}>
            <Text style={styles.fieldLabel}>通貨</Text>
            <TextInput
              value={currency}
              onChangeText={(t) => setCurrency((t.toUpperCase() || 'JPY') as CurrencyCode)}
              style={styles.input}
              placeholder="JPY / MYR / USD"
            />
          </View>
        </View>
        <View style={styles.fieldRow}>
          <View style={styles.fieldThird}>
            <Text style={styles.fieldLabel}>小計</Text>
            <TextInput
              value={subtotalText}
              onChangeText={setSubtotalText}
              keyboardType="numeric"
              style={styles.input}
              placeholder="-"
            />
          </View>
          <View style={styles.fieldThird}>
            <Text style={styles.fieldLabel}>税額</Text>
            <TextInput
              value={taxText}
              onChangeText={setTaxText}
              keyboardType="numeric"
              style={styles.input}
              placeholder="-"
            />
          </View>
          <View style={styles.fieldThird}>
            <Text style={styles.fieldLabel}>合計金額</Text>
            <TextInput
              value={totalText}
              onChangeText={setTotalText}
              keyboardType="numeric"
              style={styles.input}
              placeholder="0"
            />
          </View>
        </View>
      </View>

      <View style={styles.rowBetween}>
        <Text style={styles.subHeader}>明細行 ({items.length})</Text>
        <Pressable onPress={handleAddEmptyItem} style={styles.smallChip}>
          <Text style={styles.smallChipText}>+ 行を追加</Text>
        </Pressable>
      </View>

      {items.map((item) => (
        <View key={item.id} style={styles.itemRowCard}>
          <TextInput
            value={item.name}
            onChangeText={(name) => handleUpdateItem(item.id, { name })}
            style={styles.itemNameInput}
            placeholder="商品名"
          />
          <View style={styles.fieldRow}>
            <TextInput
              value={String(item.quantity)}
              onChangeText={(q) =>
                handleUpdateItem(item.id, { quantity: Number(q) || 1 })
              }
              keyboardType="numeric"
              style={[styles.input, { flex: 1 }]}
              placeholder="数量"
            />
            <TextInput
              value={String(item.unitPrice)}
              onChangeText={(up) =>
                handleUpdateItem(item.id, { unitPrice: Number(up) || 0 })
              }
              keyboardType="numeric"
              style={[styles.input, { flex: 1.4 }]}
              placeholder="単価"
            />
            <TextInput
              value={String(item.totalPrice)}
              onChangeText={(tp) =>
                handleUpdateItem(item.id, { totalPrice: Number(tp) || 0 })
              }
              keyboardType="numeric"
              style={[styles.input, { flex: 1.5 }]}
              placeholder="金額"
            />
          </View>
          <Text style={styles.catBadge}>
            分類（非AIルール）: {item.category.categoryName} /{' '}
            {item.category.subcategory}
          </Text>
        </View>
      ))}

      <View style={styles.consentBox}>
        <View style={styles.rowBetween}>
          <Text style={styles.consentTitle}>
            修正結果を将来の精度改善用データとして端末内に保存（任意・同意）
          </Text>
          <Switch value={consent.optInEnabled} onValueChange={onToggleConsent} />
        </View>
        <Text style={styles.consentDesc}>
          初期設定はOFFです。ONにした場合のみ、手動修正テキストを評価用ペアとして端末内ストレージに記録します（外部送信なし）。
        </Text>
      </View>

      {savedBanner ? (
        <View style={styles.savedPill}>
          <Text style={styles.savedText}>{savedBanner}</Text>
        </View>
      ) : null}

      <Pressable onPress={handleSave} style={styles.saveBtn}>
        <Text style={styles.saveBtnText}>購入記録として保存</Text>
      </Pressable>
    </View>
  );

  return (
    <ScrollView contentContainerStyle={styles.scrollContent}>
      {/* Horizontal file/page switcher */}
      {records.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.recordTabs}
        >
          {records.map((r) => (
            <Pressable
              key={r.recordId}
              onPress={() => onSelectRecord(r.recordId)}
              style={[
                styles.recordPill,
                r.recordId === record.recordId && styles.recordPillActive,
              ]}
            >
              <Text
                style={[
                  styles.recordPillText,
                  r.recordId === record.recordId && styles.recordPillTextActive,
                ]}
              >
                {r.fileName}
                {r.pageNumber ? ` (p.${r.pageNumber})` : ''}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {/* Metadata & Layout Toggle Header */}
      <View style={styles.metaBar}>
        <View style={{ flex: 1 }}>
          <Text style={styles.metaFileName}>
            {record.fileName}
            {record.pageNumber
              ? ` — ページ ${record.pageNumber}${record.totalPages ? `/${record.totalPages}` : ''}`
              : ''}
          </Text>
          <Text style={styles.metaSub}>
            ID: {record.fileId} | 言語: {record.languageScript} | 画像補正:{' '}
            {record.preprocessingApplied ? 'あり' : 'なし'}
          </Text>
        </View>
        <Pressable
          onPress={() => {
            if (!displayedUri && activeTab === 'image') setActiveTab('fields');
            setLayoutMode((m) => (m === 'split' ? 'tabs' : 'split'));
          }}
          style={styles.layoutToggleBtn}
        >
          <Text style={styles.layoutToggleText}>
            {layoutMode === 'split' ? 'タブ表示へ' : '分割表示へ'}
          </Text>
        </Pressable>
      </View>

      {layoutMode === 'tabs' ? (
        <>
          <View style={styles.segmentRow}>
            {(
              [
                ['image', '元画像'],
                ['text', 'OCR原文'],
                ['fields', '明細編集・保存'],
              ] as const
            ).filter(([key]) => displayedUri || key !== 'image').map(([key, label]) => (
              <Pressable
                key={key}
                onPress={() => setActiveTab(key)}
                style={[
                  styles.segmentBtn,
                  activeTab === key && styles.segmentBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    activeTab === key && styles.segmentTextActive,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          {activeTab === 'image' ? renderImageSection() : null}
          {activeTab === 'text' ? renderOcrTextSection() : null}
          {activeTab === 'fields' ? renderFieldsSection() : null}
        </>
      ) : (
        <>
          {displayedUri ? renderImageSection() : null}
          {renderOcrTextSection()}
          {renderFieldsSection()}
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scrollContent: { padding: 12, paddingBottom: 32, gap: 12 },
  emptyBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginBottom: 6 },
  emptySub: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 19 },
  recordTabs: { gap: 8, paddingVertical: 2 },
  recordPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#e2e8f0',
  },
  recordPillActive: { backgroundColor: '#0f172a' },
  recordPillText: { fontSize: 12, color: '#334155', fontWeight: '600' },
  recordPillTextActive: { color: '#ffffff' },
  metaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  metaFileName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  metaSub: { fontSize: 11, color: '#475569', marginTop: 2 },
  layoutToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#e0f2fe',
  },
  layoutToggleText: { fontSize: 11.5, fontWeight: '700', color: '#0369a1' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  subHeader: { fontSize: 13, fontWeight: '700', color: '#1e293b', marginTop: 4 },
  helperSub: { fontSize: 11.5, color: '#64748b' },
  smallChip: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },
  smallChipText: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  actionChip: {
    backgroundColor: '#0ea5e9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
  },
  actionChipText: { fontSize: 11.5, fontWeight: '700', color: '#ffffff' },
  segmentRow: { flexDirection: 'row', gap: 6 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  segmentBtnActive: { backgroundColor: '#0f172a' },
  segmentText: { fontSize: 11.5, fontWeight: '600', color: '#475569' },
  segmentTextActive: { color: '#ffffff' },
  selectedLineNote: {
    fontSize: 11.5,
    color: '#0f172a',
    backgroundColor: '#f0f9ff',
    padding: 8,
    borderRadius: 7,
  },
  errorBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  errorTitle: { fontSize: 12.5, fontWeight: '700', color: '#991b1b' },
  errorMsg: { fontSize: 12, color: '#7f1d1d', lineHeight: 17 },
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: '#dc2626',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  retryBtnText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  compareBox: {
    backgroundColor: '#f8fafc',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  compareTitle: { fontSize: 12, fontWeight: '700', color: '#334155' },
  compareHint: { fontSize: 11, color: '#64748b' },
  confidenceBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    padding: 8,
    borderRadius: 8,
    gap: 2,
  },
  confidenceTitle: { fontSize: 12, fontWeight: '700', color: '#92400e' },
  confidenceSub: { fontSize: 11, color: '#78350f', lineHeight: 15 },
  textEditor: {
    minHeight: 145,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 10,
    fontSize: 12.5,
    color: '#0f172a',
    backgroundColor: '#fcfcfd',
  },
  warningText: { fontSize: 11.5, color: '#b45309' },
  formGrid: { gap: 8 },
  fieldColWide: { gap: 3 },
  fieldRow: { flexDirection: 'row', gap: 8 },
  fieldHalf: { flex: 1, gap: 3 },
  fieldThird: { flex: 1, gap: 3 },
  fieldLabel: { fontSize: 11, fontWeight: '700', color: '#475569' },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12.5,
    color: '#0f172a',
    backgroundColor: '#ffffff',
  },
  itemRowCard: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    padding: 8,
    gap: 6,
    backgroundColor: '#f8fafc',
  },
  itemNameInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12.5,
    backgroundColor: '#fff',
    color: '#0f172a',
  },
  catBadge: { fontSize: 11, color: '#0369a1', fontWeight: '600' },
  consentBox: {
    marginTop: 6,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  consentTitle: { flex: 1, fontSize: 12, fontWeight: '700', color: '#1e293b' },
  consentDesc: { fontSize: 11, color: '#64748b', lineHeight: 16 },
  savedPill: {
    backgroundColor: '#dcfce7',
    padding: 8,
    borderRadius: 8,
  },
  savedText: { color: '#166534', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  saveBtn: {
    backgroundColor: '#0f172a',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  saveBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
});
