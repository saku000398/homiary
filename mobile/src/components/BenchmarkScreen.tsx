import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  buildStoreDisjointSplit,
  compareOcrVariants,
  computeCharacterErrorRate,
} from '../services/evaluation';
import type {
  ConsentedCorrectionSample,
  OcrPageRecord,
  PurchaseRecord,
  TrainingConsentConfig,
} from '../types/ocr';

interface Props {
  records: OcrPageRecord[];
  purchases: PurchaseRecord[];
  consent: TrainingConsentConfig;
  consentedSamples: ConsentedCorrectionSample[];
  onToggleConsent: (enabled: boolean) => void;
}

export const BenchmarkScreen: React.FC<Props> = ({
  records,
  purchases,
  consent,
  consentedSamples,
  onToggleConsent,
}) => {
  const [groundTruthInput, setGroundTruthInput] = useState('');
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);

  const latestRecord = records[0] || null;
  const activeHyp = latestRecord
    ? latestRecord.activeVariant === 'preprocessed'
      ? latestRecord.preprocessedOcr?.recognizedText || ''
      : latestRecord.originalOcr?.recognizedText || ''
    : '';

  const cerResult = useMemo(() => {
    if (!groundTruthInput.trim()) return null;
    return computeCharacterErrorRate(groundTruthInput, activeHyp, {
      ignoreWhitespace,
    });
  }, [groundTruthInput, activeHyp, ignoreWhitespace]);

  const variantCmp = useMemo(() => {
    if (!latestRecord) return null;
    return compareOcrVariants({
      original: latestRecord.originalOcr,
      preprocessed: latestRecord.preprocessedOcr,
      groundTruthText: groundTruthInput,
    });
  }, [latestRecord, groundTruthInput]);

  // Demonstrate store-disjoint benchmark requirement summary
  const splitTemplateNote = useMemo(() => {
    return buildStoreDisjointSplit([
      {
        sampleId: 'jp_conv_01',
        countryCode: 'JP',
        language: 'ja',
        receiptType: 'convenience',
        storeKey: 'lawson',
        groundTruthText: '',
      },
      {
        sampleId: 'jp_super_01',
        countryCode: 'JP',
        language: 'ja',
        receiptType: 'supermarket',
        storeKey: 'aeon',
        groundTruthText: '',
      },
      {
        sampleId: 'my_retail_01',
        countryCode: 'MY',
        language: 'en',
        receiptType: 'retail_invoice',
        storeKey: 'speedmart',
        groundTruthText: '',
      },
    ]);
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>文字誤り率 (CER) 評価ツール</Text>
        <Text style={styles.sub}>
          API信頼度は正解率と一致しません。画像補正や設定変更の効果を判断するには、国・言語・業態ごとの代表的な正解テキストとのCER比較が必要です。
        </Text>

        <View style={styles.rowBetween}>
          <Text style={styles.label}>空白・改行差を無視して比較</Text>
          <Switch
            value={ignoreWhitespace}
            onValueChange={setIgnoreWhitespace}
          />
        </View>

        <Text style={styles.label}>正解テキスト（Ground Truth）を入力:</Text>
        <TextInput
          multiline
          value={groundTruthInput}
          onChangeText={setGroundTruthInput}
          placeholder="評価用レシートの正解テキストを貼り付けて、直近OCR結果と比較"
          style={styles.textArea}
          textAlignVertical="top"
        />

        {cerResult ? (
          <View style={styles.resultBox}>
            <Text style={styles.resultMetric}>
              CER: {(cerResult.cer * 100).toFixed(2)}% / 文字一致率:{' '}
              {(cerResult.accuracyRate * 100).toFixed(2)}%
            </Text>
            <Text style={styles.resultDetail}>
              編集距離: {cerResult.editDistance} 文字 / 正解文字数:{' '}
              {cerResult.referenceLength} 文字
            </Text>
            {variantCmp ? (
              <Text style={styles.resultDetail}>{variantCmp.summaryText}</Text>
            ) : null}
          </View>
        ) : (
          <Text style={styles.unverifiedNote}>
            未検証: 正解テキストが未入力のため、この端末環境での精度改善は未測定です。
          </Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>店舗非重複 (Store-Disjoint) 評価ポリシー</Text>
        <Text style={styles.sub}>
          • 学習・ルール調整用と評価用で同じチェーン・同一レシート様式が混ざらないよう店舗単位で分割します。{'\n'}
          • 必須カバレッジ例: 日本語サーマルレシート / 日本語A4請求書 / 英語・マレーシア(MYR) / 傾斜・低照度・折れ目サンプル。
        </Text>
        {splitTemplateNote.warnings.map((w, idx) => (
          <Text key={`sp_${idx}`} style={styles.warnText}>
            • {w}
          </Text>
        ))}
      </View>

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.title}>修正データの改善利用（明示的同意）</Text>
          <Switch value={consent.optInEnabled} onValueChange={onToggleConsent} />
        </View>
        <Text style={styles.sub}>
          状態: {consent.optInEnabled ? '同意済み（端末内のみ記録）' : 'OFF（保存しない・初期値）'} / 保存済みサンプル: {consentedSamples.length} 件
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>保存済み購入記録 ({purchases.length})</Text>
        {purchases.length === 0 ? (
          <Text style={styles.sub}>まだ保存された購入記録はありません。</Text>
        ) : (
          purchases.slice(0, 15).map((p) => (
            <View key={p.id} style={styles.purchaseRow}>
              <Text style={styles.purchaseTitle}>
                {p.storeName} — {p.currency} {p.totalAmount}
              </Text>
              <Text style={styles.purchaseSub}>
                {p.purchaseDate} | 品目 {p.items.length}件{' '}
                {p.manualFallbackEntry ? '| 手入力フォールバック' : '| ML Kit OCR'}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { padding: 12, paddingBottom: 32, gap: 12 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  title: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#475569', lineHeight: 18 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: { fontSize: 12, fontWeight: '700', color: '#334155' },
  textArea: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 10,
    fontSize: 12.5,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  resultBox: {
    backgroundColor: '#ecfeff',
    borderWidth: 1,
    borderColor: '#a5f3fc',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  resultMetric: { fontSize: 13.5, fontWeight: '800', color: '#0e7490' },
  resultDetail: { fontSize: 11.5, color: '#155e75' },
  unverifiedNote: { fontSize: 11.5, color: '#b45309' },
  warnText: { fontSize: 11.5, color: '#92400e' },
  purchaseRow: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 8,
  },
  purchaseTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  purchaseSub: { fontSize: 11.5, color: '#64748b', marginTop: 2 },
});
