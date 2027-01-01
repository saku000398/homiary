import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  Loader2,
  Plus,
  Receipt,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Users,
} from 'lucide-react';
import {
  api,
  CURRENCY_LIST,
  formatMoney,
  generateSampleRestaurantBillDataUrl,
  readFileAsDataUrl,
} from '../api';
import { getMessages } from '../i18n';
import type {
  AppLanguage,
  CurrencyCode,
  DatasetReceiptSample,
  FamilyGroup,
  OcrLanguage,
  OcrMode,
  SplitBillRecord,
  SplitParticipant,
  SplitParticipantSummary,
  SplitPersonalItem,
  SplitSharedItem,
  UserProfile,
  Visibility,
} from '../../../core/types';

interface SplitBillViewProps {
  appLanguage?: AppLanguage;
  user: UserProfile;
  group: FamilyGroup | null;
  fxRates: Record<CurrencyCode, number>;
  splitBills: SplitBillRecord[];
  showDemoSamples?: boolean;
  onRefresh: () => Promise<void>;
}

interface PendingOcrLine {
  tempId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  suggestedSplitType: 'shared' | 'personal';
}

type DragSource =
  | { kind: 'ocr'; tempId: string }
  | { kind: 'shared'; id: string }
  | { kind: 'personal'; id: string; fromParticipantId: string };

interface UndoSnapshot {
  label: string;
  sharedItems: SplitSharedItem[];
  personalItems: SplitPersonalItem[];
  ocrTray: PendingOcrLine[];
}

export const SplitBillView: React.FC<SplitBillViewProps> = ({
  appLanguage,
  user,
  group,
  fxRates,
  splitBills,
  showDemoSamples = false,
  onRefresh,
}) => {
  const t = getMessages(appLanguage || group?.language);
  const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [currency, setCurrency] = useState<CurrencyCode>(baseCurrency);
  const [customRate, setCustomRate] = useState<string>('');
  const [expectedTotalInput, setExpectedTotalInput] = useState<string>('');
  const [extraFeeInput, setExtraFeeInput] = useState<string>('0');
  const [roundingUnit, setRoundingUnit] = useState<1 | 10 | 100>(1);

  const [participants, setParticipants] = useState<SplitParticipant[]>([
    { id: 'p-1', name: user.name || '自分', isPayer: true },
    { id: 'p-2', name: '友人A', isPayer: false },
    { id: 'p-3', name: '友人B', isPayer: false },
  ]);

  const [sharedItems, setSharedItems] = useState<SplitSharedItem[]>([
    {
      id: 'sh-1',
      name: 'ワインボトル（例）',
      amount: 0,
      consumerIds: ['p-1', 'p-2'],
    },
  ]);

  const [personalItems, setPersonalItems] = useState<SplitPersonalItem[]>([]);

  // OCR tray & preview for restaurant bill
  const [ocrTray, setOcrTray] = useState<PendingOcrLine[]>([]);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrInfo, setOcrInfo] = useState<string | null>(null);
  const [ocrMode, setOcrMode] = useState<OcrMode>('local');
  const [ocrLang, setOcrLang] = useState<OcrLanguage>('ja');
  const [billPreviewUrl, setBillPreviewUrl] = useState<string | null>(null);
  const [showBillPreview, setShowBillPreview] = useState(false);
  const [datasetSamples, setDatasetSamples] = useState<DatasetReceiptSample[]>([]);

  useEffect(() => {
    if (!showDemoSamples || datasetSamples.length > 0) return;
    api
      .getOcrSamples()
      .then((res) => setDatasetSamples(res.samples || []))
      .catch(() => {});
  }, [showDemoSamples, datasetSamples.length]);

  // Undo & Drag-and-Drop state
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [draggingItem, setDraggingItem] = useState<DragSource | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);

  // Record to ledger options
  const [recordMode, setRecordMode] = useState<'my_share' | 'full_total' | 'none'>('my_share');
  const [myParticipantId, setMyParticipantId] = useState('p-1');
  const [ledgerVisibility, setLedgerVisibility] = useState<Visibility>(
    group?.defaultSharing.ledger || 'shared',
  );
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const pushUndo = (label: string) => {
    setUndoStack((prev) => [
      ...prev.slice(-19),
      {
        label,
        sharedItems: sharedItems.map((s) => ({ ...s, consumerIds: [...s.consumerIds] })),
        personalItems: personalItems.map((p) => ({ ...p })),
        ocrTray: ocrTray.map((o) => ({ ...o })),
      },
    ]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setSharedItems(last.sharedItems);
    setPersonalItems(last.personalItems);
    setOcrTray(last.ocrTray);
    setUndoStack((prev) => prev.slice(0, -1));
  };

  const effectiveRate = useMemo(() => {
    if (currency === baseCurrency) return 1;
    const parsed = Number(customRate);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    return fxRates[currency] || 1;
  }, [currency, baseCurrency, customRate, fxRates]);

  const roundAmount = (val: number): number => {
    if (currency !== 'JPY' && currency !== 'KRW' && roundingUnit === 1) {
      return Math.round(val * 100) / 100;
    }
    if (roundingUnit === 1) return Math.round(val);
    return Math.ceil(val / roundingUnit) * roundingUnit;
  };

  const handleSetCount = (nextCount: number) => {
    const count = Math.max(1, Math.min(20, nextCount));
    setParticipants((prev) => {
      if (count === prev.length) return prev;
      if (count < prev.length) {
        const kept = prev.slice(0, count);
        const keptIds = new Set(kept.map((p) => p.id));
        if (!kept.some((p) => p.isPayer) && kept[0]) {
          kept[0] = { ...kept[0], isPayer: true };
        }
        setSharedItems((sh) =>
          sh.map((item) => ({
            ...item,
            consumerIds: item.consumerIds.filter((id) => keptIds.has(id)),
          })),
        );
        setPersonalItems((pi) => pi.filter((item) => keptIds.has(item.participantId)));
        return kept;
      }
      const added: SplitParticipant[] = [];
      for (let i = prev.length; i < count; i++) {
        added.push({
          id: `p-${Date.now()}-${i + 1}`,
          name: `メンバー${i + 1}`,
          isPayer: false,
        });
      }
      return [...prev, ...added];
    });
  };

  const applySampleBillFallback = () => {
    const today = new Date().toISOString().slice(0, 10);
    setTitle('ビストロ・マルシェ 神楽坂');
    setDate(today);
    setCurrency('JPY');
    setCustomRate('');
    setExpectedTotalInput('11700');
    setOcrTray([
      {
        tempId: `ocr-sample-1-${Date.now()}`,
        name: 'お通しチャージ（4名）',
        quantity: 4,
        unitPrice: 500,
        totalPrice: 2000,
        suggestedSplitType: 'shared',
      },
      {
        tempId: `ocr-sample-2-${Date.now()}`,
        name: '赤ワイン ボトル',
        quantity: 1,
        unitPrice: 4500,
        totalPrice: 4500,
        suggestedSplitType: 'shared',
      },
      {
        tempId: `ocr-sample-3-${Date.now()}`,
        name: '生ハムとチーズ盛合せ',
        quantity: 1,
        unitPrice: 1800,
        totalPrice: 1800,
        suggestedSplitType: 'shared',
      },
      {
        tempId: `ocr-sample-4-${Date.now()}`,
        name: '特製ボロネーゼパスタ',
        quantity: 1,
        unitPrice: 1400,
        totalPrice: 1400,
        suggestedSplitType: 'personal',
      },
      {
        tempId: `ocr-sample-5-${Date.now()}`,
        name: 'マルゲリータピザ',
        quantity: 1,
        unitPrice: 1600,
        totalPrice: 1600,
        suggestedSplitType: 'shared',
      },
      {
        tempId: `ocr-sample-6-${Date.now()}`,
        name: 'ウーロン茶',
        quantity: 1,
        unitPrice: 400,
        totalPrice: 400,
        suggestedSplitType: 'personal',
      },
    ]);
  };

  const runRestaurantOcr = async (
    files: { fileName: string; mimeType: string; base64Data: string }[],
    isSample = false,
  ) => {
    setOcrLoading(true);
    setOcrError(null);
    setOcrInfo(null);
    if (files[0]?.mimeType.startsWith('image/')) {
      setBillPreviewUrl(files[0].base64Data);
    } else {
      setBillPreviewUrl(null);
    }
    try {
      const res = await api.ocrRestaurantBill(files, { ocrMode, ocrLang });
      if (res.storeName) setTitle(res.storeName);
      if (res.date) setDate(res.date);
      if (res.currency) setCurrency(res.currency);
      if (res.totalAmount > 0) setExpectedTotalInput(String(res.totalAmount));
      setOcrTray(
        res.items.map((item, idx) => ({
          tempId: `ocr-${Date.now()}-${idx}`,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          suggestedSplitType: item.suggestedSplitType,
        })),
      );
      const engineLabel =
        res.engineUsed === 'gemini-fallback'
          ? 'ローカルOCR + AI補助'
          : res.engineUsed === 'gemini'
            ? 'AI解析'
            : 'ローカルOCR (AI不使用)';
      setOcrInfo(
        `${engineLabel}で ${res.items.length}件の注文品目を読み取りました。下のボタンまたはドラッグ＆ドロップで割り当ててください。`,
      );
    } catch (err) {
      if (isSample) {
        applySampleBillFallback();
        setOcrInfo('居酒屋サンプル伝票（6品目・合計 ¥11,700）を読み込みました。ボタンまたはドラッグ＆ドロップで割り当ててください。');
      } else {
        setOcrError(
          err instanceof Error ? err.message : 'レシートOCRに失敗しました',
        );
      }
    } finally {
      setOcrLoading(false);
    }
  };

  const handleUploadBill = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    await runRestaurantOcr(
      [
        {
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
          base64Data: dataUrl,
        },
      ],
      false,
    );
    e.target.value = '';
  };

  const handleSampleBill = async () => {
    const dataUrl = generateSampleRestaurantBillDataUrl();
    setShowBillPreview(true);
    await runRestaurantOcr(
      [
        {
          fileName: 'sample-bistro-bill.png',
          mimeType: 'image/png',
          base64Data: dataUrl,
        },
      ],
      true,
    );
  };

  const handleDatasetSampleBill = async (sample: DatasetReceiptSample) => {
    setOcrLoading(true);
    setOcrError(null);
    setOcrInfo(null);
    setOcrLang(sample.language);
    try {
      const file = await api.getOcrSampleFile(sample.id);
      setShowBillPreview(true);
      setBillPreviewUrl(file.base64Data);
      const res = await api.ocrRestaurantBill(
        [
          {
            fileName: file.fileName,
            mimeType: file.mimeType,
            base64Data: file.base64Data,
          },
        ],
        { ocrMode, ocrLang: sample.language },
      );
      if (res.storeName) setTitle(res.storeName);
      if (res.date) setDate(res.date);
      if (res.currency) setCurrency(res.currency);
      if (res.totalAmount > 0) setExpectedTotalInput(String(res.totalAmount));
      setOcrTray(
        res.items.map((item, idx) => ({
          tempId: `ocr-ds-${Date.now()}-${idx}`,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          suggestedSplitType: item.suggestedSplitType,
        })),
      );
      const engineLabel =
        res.engineUsed === 'gemini-fallback'
          ? 'ローカルOCR + AI補助'
          : res.engineUsed === 'gemini'
            ? 'AI解析'
            : 'ローカルOCR (AI不使用)';
      setOcrInfo(
        `データセット「${sample.shortLabel}」を${engineLabel}で解析しました（${res.items.length}品目）。下のボタンまたはドラッグ＆ドロップで割り当ててください。`,
      );
    } catch (err) {
      setOcrError(
        err instanceof Error
          ? err.message
          : 'データセット伝票の読み込みに失敗しました。',
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const assignOcrLineToShared = (line: PendingOcrLine) => {
    pushUndo(`「${line.name}」をみんなで割るへ追加`);
    setSharedItems((prev) => [
      ...prev.filter((s) => !(s.id === 'sh-1' && s.amount === 0)),
      {
        id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: line.name,
        amount: line.totalPrice,
        consumerIds: participants.map((p) => p.id),
      },
    ]);
    setOcrTray((prev) => prev.filter((o) => o.tempId !== line.tempId));
  };

  const assignOcrLineToPerson = (line: PendingOcrLine, participantId: string) => {
    const targetName = participants.find((p) => p.id === participantId)?.name || 'メンバー';
    pushUndo(`「${line.name}」を${targetName}へ割り当て`);
    setPersonalItems((prev) => [
      ...prev,
      {
        id: `pi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        participantId,
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice || line.totalPrice,
        amount: line.totalPrice,
      },
    ]);
    setOcrTray((prev) => prev.filter((o) => o.tempId !== line.tempId));
  };

  // Return a shared item back to the unassigned OCR tray (cancel selection)
  const returnSharedToTray = (item: SplitSharedItem) => {
    pushUndo(`「${item.name || '共有品'}」を未割当へ戻す`);
    setSharedItems((prev) => prev.filter((s) => s.id !== item.id));
    setOcrTray((prev) => [
      ...prev,
      {
        tempId: `ocr-ret-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: item.name || '品目',
        quantity: 1,
        unitPrice: item.amount,
        totalPrice: item.amount,
        suggestedSplitType: 'shared',
      },
    ]);
  };

  // Return a personal item back to the unassigned OCR tray (cancel selection)
  const returnPersonalToTray = (item: SplitPersonalItem) => {
    pushUndo(`「${item.name || '注文品'}」を未割当へ戻す`);
    setPersonalItems((prev) => prev.filter((pi) => pi.id !== item.id));
    setOcrTray((prev) => [
      ...prev,
      {
        tempId: `ocr-ret-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: item.name || '品目',
        quantity: item.quantity || 1,
        unitPrice: item.unitPrice || item.amount,
        totalPrice: item.amount,
        suggestedSplitType: 'personal',
      },
    ]);
  };

  // Move a personal item to another participant or to shared
  const movePersonalItem = (item: SplitPersonalItem, destination: string) => {
    if (destination === item.participantId) return;
    if (destination === '__tray__') {
      returnPersonalToTray(item);
      return;
    }
    if (destination === '__shared__') {
      pushUndo(`「${item.name || '注文品'}」をみんなで割るへ移動`);
      setPersonalItems((prev) => prev.filter((pi) => pi.id !== item.id));
      setSharedItems((prev) => [
        ...prev.filter((s) => !(s.id === 'sh-1' && s.amount === 0)),
        {
          id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: item.name,
          amount: item.amount,
          consumerIds: participants.map((p) => p.id),
        },
      ]);
      return;
    }
    const targetName = participants.find((p) => p.id === destination)?.name || 'メンバー';
    pushUndo(`「${item.name || '注文品'}」を${targetName}へ移動`);
    setPersonalItems((prev) =>
      prev.map((pi) =>
        pi.id === item.id ? { ...pi, participantId: destination } : pi,
      ),
    );
  };

  // Move a shared item to a specific participant
  const moveSharedToPerson = (item: SplitSharedItem, participantId: string) => {
    const targetName = participants.find((p) => p.id === participantId)?.name || 'メンバー';
    pushUndo(`「${item.name || '共有品'}」を${targetName}へ移動`);
    setSharedItems((prev) => prev.filter((s) => s.id !== item.id));
    setPersonalItems((prev) => [
      ...prev,
      {
        id: `pi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        participantId,
        name: item.name,
        quantity: 1,
        unitPrice: item.amount,
        amount: item.amount,
      },
    ]);
  };

  // Drag & Drop handlers
  const startDrag = (e: React.DragEvent, source: DragSource) => {
    setDraggingItem(source);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify(source));
  };

  const endDrag = () => {
    setDraggingItem(null);
    setDropTarget(null);
  };

  const parseDragPayload = (e: React.DragEvent): DragSource | null => {
    if (draggingItem) return draggingItem;
    try {
      const raw = e.dataTransfer.getData('text/plain');
      if (raw) return JSON.parse(raw) as DragSource;
    } catch {
      // ignore
    }
    return null;
  };

  const handleDropOnParticipant = (e: React.DragEvent, targetParticipantId: string) => {
    e.preventDefault();
    const src = parseDragPayload(e);
    setDraggingItem(null);
    setDropTarget(null);
    if (!src) return;

    if (src.kind === 'ocr') {
      const line = ocrTray.find((o) => o.tempId === src.tempId);
      if (line) assignOcrLineToPerson(line, targetParticipantId);
    } else if (src.kind === 'personal') {
      if (src.fromParticipantId === targetParticipantId) return;
      const pi = personalItems.find((x) => x.id === src.id);
      if (pi) movePersonalItem(pi, targetParticipantId);
    } else if (src.kind === 'shared') {
      const sh = sharedItems.find((s) => s.id === src.id);
      if (sh) moveSharedToPerson(sh, targetParticipantId);
    }
  };

  const handleDropOnShared = (e: React.DragEvent) => {
    e.preventDefault();
    const src = parseDragPayload(e);
    setDraggingItem(null);
    setDropTarget(null);
    if (!src) return;

    if (src.kind === 'ocr') {
      const line = ocrTray.find((o) => o.tempId === src.tempId);
      if (line) assignOcrLineToShared(line);
    } else if (src.kind === 'personal') {
      const pi = personalItems.find((x) => x.id === src.id);
      if (pi) movePersonalItem(pi, '__shared__');
    }
  };

  const handleDropOnTray = (e: React.DragEvent) => {
    e.preventDefault();
    const src = parseDragPayload(e);
    setDraggingItem(null);
    setDropTarget(null);
    if (!src) return;

    if (src.kind === 'personal') {
      const pi = personalItems.find((x) => x.id === src.id);
      if (pi) returnPersonalToTray(pi);
    } else if (src.kind === 'shared') {
      const sh = sharedItems.find((s) => s.id === src.id);
      if (sh) returnSharedToTray(sh);
    }
  };

  const toggleConsumer = (itemId: string, participantId: string) => {
    setSharedItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const exists = item.consumerIds.includes(participantId);
        return {
          ...item,
          consumerIds: exists
            ? item.consumerIds.filter((id) => id !== participantId)
            : [...item.consumerIds, participantId],
        };
      }),
    );
  };

  const calculation = useMemo(() => {
    const extraFee = Number(extraFeeInput) || 0;
    const perPersonExtra =
      participants.length > 0 ? extraFee / participants.length : 0;

    const summaries: SplitParticipantSummary[] = participants.map((p) => {
      let sharedAmount = 0;
      for (const sh of sharedItems) {
        if (sh.amount > 0 && sh.consumerIds.includes(p.id) && sh.consumerIds.length > 0) {
          sharedAmount += sh.amount / sh.consumerIds.length;
        }
      }
      const personalAmount = personalItems
        .filter((pi) => pi.participantId === p.id)
        .reduce((sum, pi) => sum + (Number(pi.amount) || 0), 0);

      const rawTotal = sharedAmount + personalAmount + perPersonExtra;
      const roundedTotal = roundAmount(rawTotal);

      return {
        participantId: p.id,
        name: p.name,
        isPayer: p.isPayer,
        sharedAmount,
        personalAmount,
        extraAmount: perPersonExtra,
        rawTotal,
        roundedTotal,
      };
    });

    const itemsSubtotal =
      sharedItems.reduce((s, i) => s + (Number(i.amount) || 0), 0) +
      personalItems.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const rawGrandTotal = itemsSubtotal + extraFee;
    const roundedSum = summaries.reduce((s, sum) => s + sum.roundedTotal, 0);
    const expectedTotal =
      expectedTotalInput.trim() !== '' ? Number(expectedTotalInput) : null;
    const diffFromExpected =
      expectedTotal !== null && Number.isFinite(expectedTotal)
        ? roundedSum - expectedTotal
        : roundedSum - rawGrandTotal;

    return {
      summaries,
      itemsSubtotal,
      extraFee,
      rawGrandTotal,
      roundedSum,
      expectedTotal,
      diffFromExpected,
    };
  }, [participants, sharedItems, personalItems, extraFeeInput, expectedTotalInput, roundingUnit, currency]);

  const handleSaveSplit = async () => {
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      await api.saveSplitBill({
        title: title.trim() || '食事・割り勘',
        date,
        currency,
        exchangeRate: effectiveRate,
        receiptExpectedTotal: calculation.expectedTotal,
        extraFee: calculation.extraFee,
        roundingUnit,
        participants,
        sharedItems: sharedItems.filter((s) => s.amount > 0 || s.name.trim()),
        personalItems: personalItems.filter((p) => p.amount > 0 || p.name.trim()),
        summaries: calculation.summaries,
        calculatedTotal: calculation.roundedSum,
        recordMode,
        recordParticipantId: myParticipantId,
        visibility: ledgerVisibility,
      });
      await onRefresh();
      setSaveMessage(
        recordMode === 'none'
          ? '割り勘結果を履歴に保存しました。'
          : '割り勘結果を保存し、家計簿にも記録しました。',
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const showTraySection =
    ocrTray.length > 0 || (draggingItem !== null && draggingItem.kind !== 'ocr');

  return (
    <div className="space-y-6">
      {/* Header & OCR Import */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {t.splitTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.splitSubtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="OCR解析モード"
              value={ocrMode}
              onChange={(e) => setOcrMode(e.target.value as OcrMode)}
              className="min-h-[42px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-700"
            >
              <option value="local">ローカルOCR (AI不使用)</option>
              <option value="hybrid">ローカル＋AI補助</option>
            </select>
            <select
              aria-label="伝票の言語"
              value={ocrLang}
              onChange={(e) => setOcrLang(e.target.value as OcrLanguage)}
              className="min-h-[42px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-700"
            >
              <option value="ja">日・英</option>
              <option value="auto">多言語 (日英中韓)</option>
              <option value="en">英語・欧州</option>
              <option value="zh">中国語</option>
              <option value="ko">韓国語</option>
            </select>
            <label className="min-h-[42px] px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
              {ocrLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
              <span>レシートOCRで品目読込</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={handleUploadBill}
                className="hidden"
              />
            </label>
            {showDemoSamples && (
              <>
                <button
                  type="button"
                  disabled={ocrLoading}
                  onClick={handleSampleBill}
                  className="min-h-[42px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4 text-teal-700" />
                  <span>居酒屋サンプルを試す</span>
                </button>
                {datasetSamples
                  .filter(
                    (s) =>
                      s.kind === 'restaurant' ||
                      s.id === 'ds-my-sroie' ||
                      s.id === 'ds-jp-convenience',
                  )
                  .map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      disabled={ocrLoading}
                      onClick={() => handleDatasetSampleBill(sample)}
                      title={`${sample.dataset} (${sample.fileName})`}
                      className="min-h-[42px] px-3 py-2 bg-white border border-slate-200 hover:bg-teal-50 hover:border-teal-300 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Receipt className="w-3.5 h-3.5 text-teal-700" />
                      <span>{sample.shortLabel}</span>
                    </button>
                  ))}
              </>
            )}
            {billPreviewUrl && (
              <button
                type="button"
                onClick={() => setShowBillPreview((v) => !v)}
                className="min-h-[42px] px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {showBillPreview ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
                <span>{showBillPreview ? '伝票を隠す' : '伝票を見る'}</span>
              </button>
            )}
          </div>
        </div>

        {ocrError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
            {ocrError}
          </div>
        )}
        {ocrInfo && (
          <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900">
            {ocrInfo}
          </div>
        )}

        {billPreviewUrl && showBillPreview && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex justify-center">
            <img
              src={billPreviewUrl}
              alt="読み込み伝票プレビュー"
              className="max-h-64 object-contain rounded-lg border border-slate-200 bg-white"
            />
          </div>
        )}

        {/* Step 1: Metadata & Participants */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              お店・食事会名
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: ビストロ・マルシェ / 海外ディナー"
              className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              日付
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              支払い通貨
            </label>
            <select
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value as CurrencyCode);
                setCustomRate('');
              }}
              className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm bg-white"
            >
              {CURRENCY_LIST.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              レシート請求合計（検算用）
            </label>
            <input
              type="number"
              step="any"
              value={expectedTotalInput}
              onChange={(e) => setExpectedTotalInput(e.target.value)}
              placeholder="任意（例: 11700）"
              className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm tabular-nums"
            />
          </div>
        </div>

        {currency !== baseCurrency && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center gap-3 text-xs">
            <span className="text-slate-700 font-medium">
              換算レート: 1 {currency} =
            </span>
            <input
              type="number"
              step="any"
              value={customRate || String(fxRates[currency] || 1)}
              onChange={(e) => setCustomRate(e.target.value)}
              className="w-28 min-h-[36px] px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
            />
            <span className="text-slate-600">{baseCurrency}（自動取得・手修正可）</span>
          </div>
        )}

        {/* Participants Editor */}
        <div className="pt-2 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              参加人数とメンバー（{participants.length}人）
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSetCount(participants.length - 1)}
                className="min-h-[34px] min-w-[34px] px-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-sm font-semibold cursor-pointer"
              >
                -
              </button>
              <span className="text-sm font-mono tabular-nums px-2">
                {participants.length}人
              </span>
              <button
                type="button"
                onClick={() => handleSetCount(participants.length + 1)}
                className="min-h-[34px] min-w-[34px] px-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-sm font-semibold cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {participants.map((p) => (
              <div
                key={p.id}
                className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2"
              >
                <input
                  type="text"
                  value={p.name}
                  onChange={(e) =>
                    setParticipants((prev) =>
                      prev.map((m) =>
                        m.id === p.id ? { ...m, name: e.target.value } : m,
                      ),
                    )
                  }
                  className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    setParticipants((prev) =>
                      prev.map((m) => ({ ...m, isPayer: m.id === p.id })),
                    )
                  }
                  className={`min-h-[36px] px-2 py-1 text-[11px] font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                    p.isPayer
                      ? 'bg-teal-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {p.isPayer ? '立て替え' : '支払う'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Global Undo Bar when user has made assignments/moves/deletes */}
      {undoStack.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-600">
            直前の操作: <strong className="text-slate-900">{undoStack[undoStack.length - 1].label}</strong>
          </span>
          <button
            type="button"
            onClick={handleUndo}
            className="min-h-[38px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>操作を取り消す（元に戻す）</span>
          </button>
        </div>
      )}

      {/* OCR Unassigned Items Tray (also accepts drops to cancel assignment) */}
      {showTraySection && (
        <div
          onDragOver={(e) => {
            if (draggingItem && draggingItem.kind !== 'ocr') {
              e.preventDefault();
              setDropTarget('tray');
            }
          }}
          onDragLeave={() => {
            if (dropTarget === 'tray') setDropTarget(null);
          }}
          onDrop={handleDropOnTray}
          className={`bg-white border rounded-2xl p-5 space-y-3 transition-colors ${
            dropTarget === 'tray'
              ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/40'
              : 'border-teal-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-teal-700" />
              <span>
                未割当の品目（{ocrTray.length}件 · ボタン選択または下のメンバー欄へドラッグ＆ドロップ）
              </span>
            </h3>
            {ocrTray.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  pushUndo('未割当トレイを閉じる');
                  setOcrTray([]);
                }}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                すべて閉じる
              </button>
            )}
          </div>

          {draggingItem && draggingItem.kind !== 'ocr' && (
            <div className="p-3 border-2 border-dashed border-amber-400 bg-amber-50/60 rounded-xl text-xs font-medium text-amber-900 text-center">
              ここにドロップすると選択をキャンセルして未割当トレイへ戻します
            </div>
          )}

          <div className="space-y-2">
            {ocrTray.map((line) => (
              <div
                key={line.tempId}
                draggable
                onDragStart={(e) => startDrag(e, { kind: 'ocr', tempId: line.tempId })}
                onDragEnd={endDrag}
                className={`p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-2.5 transition-opacity cursor-grab active:cursor-grabbing ${
                  draggingItem?.kind === 'ocr' && draggingItem.tempId === line.tempId
                    ? 'opacity-40'
                    : ''
                }`}
              >
                <div className="flex items-center gap-2 text-sm min-w-0">
                  <GripVertical className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="font-semibold text-slate-900 truncate">{line.name}</span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap shrink-0">
                    {line.quantity}点 · {formatMoney(line.totalPrice, currency)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => assignOcrLineToShared(line)}
                    className="min-h-[34px] px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    みんなで割るへ追加
                  </button>
                  {participants.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => assignOcrLineToPerson(line, p.id)}
                      className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-300 hover:border-teal-600 text-xs text-slate-700 rounded-lg cursor-pointer"
                    >
                      {p.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-label="このOCR行を削除"
                    onClick={() => {
                      pushUndo(`未割当「${line.name}」を削除`);
                      setOcrTray((prev) => prev.filter((o) => o.tempId !== line.tempId));
                    }}
                    className="min-h-[34px] min-w-[34px] p-1.5 text-slate-400 hover:text-rose-600 rounded-lg inline-flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Step 2: Shared Items (Bottle / Platter / Cover Charge) — Also a Drop Target */}
        <div
          onDragOver={(e) => {
            if (draggingItem && draggingItem.kind !== 'shared') {
              e.preventDefault();
              setDropTarget('shared');
            }
          }}
          onDragLeave={() => {
            if (dropTarget === 'shared') setDropTarget(null);
          }}
          onDrop={handleDropOnShared}
          className={`lg:col-span-6 bg-white border rounded-2xl p-5 space-y-4 transition-colors ${
            dropTarget === 'shared'
              ? 'border-teal-600 bg-teal-50/40 ring-2 ring-teal-500/30'
              : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                1. みんなで割るもの（ボトル・大皿等）
              </h3>
              <p className="text-xs text-slate-500">
                飲んだ・食べた人を選ぶと「金額 ÷ 対象人数」で配分。別メンバーへドラッグ移動も可
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setSharedItems((prev) => [
                  ...prev,
                  {
                    id: `sh-${Date.now()}`,
                    name: '',
                    amount: 0,
                    consumerIds: participants.map((p) => p.id),
                  },
                ])
              }
              className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-xl inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>共有品を追加</span>
            </button>
          </div>

          {dropTarget === 'shared' && (
            <div className="p-2.5 border-2 border-dashed border-teal-500 bg-teal-50 rounded-xl text-xs font-semibold text-teal-900 text-center">
              ここにドロップして「みんなで割る」へ移動
            </div>
          )}

          <div className="space-y-3">
            {sharedItems.map((item) => {
              const count = item.consumerIds.length;
              const perPerson = count > 0 ? item.amount / count : 0;
              const isDraggingThis =
                draggingItem?.kind === 'shared' && draggingItem.id === item.id;
              return (
                <div
                  key={item.id}
                  draggable={focusedRowId !== item.id}
                  onDragStart={(e) => startDrag(e, { kind: 'shared', id: item.id })}
                  onDragEnd={endDrag}
                  className={`p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5 transition-opacity ${
                    isDraggingThis ? 'opacity-40' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      title="ドラッグしてメンバーへ移動"
                      className="text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing p-1 shrink-0"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      value={item.name}
                      onFocus={() => setFocusedRowId(item.id)}
                      onBlur={() => setFocusedRowId(null)}
                      onChange={(e) =>
                        setSharedItems((prev) =>
                          prev.map((s) =>
                            s.id === item.id ? { ...s, name: e.target.value } : s,
                          ),
                        )
                      }
                      placeholder="例: 日本酒ボトル / サラダ"
                      className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={item.amount || ''}
                      onFocus={() => setFocusedRowId(item.id)}
                      onBlur={() => setFocusedRowId(null)}
                      onChange={(e) =>
                        setSharedItems((prev) =>
                          prev.map((s) =>
                            s.id === item.id
                              ? { ...s, amount: Number(e.target.value) }
                              : s,
                          ),
                        )
                      }
                      placeholder="金額"
                      className="w-24 sm:w-28 min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm tabular-nums"
                    />
                    <button
                      type="button"
                      title="選択キャンセル（未割当へ戻す）"
                      onClick={() => returnSharedToTray(item)}
                      className="min-h-[40px] px-2 text-xs font-medium text-slate-600 hover:text-teal-800 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">戻す</span>
                    </button>
                    <button
                      type="button"
                      title="削除"
                      onClick={() => {
                        pushUndo(`共有品「${item.name || '品目'}」を削除`);
                        setSharedItems((prev) => prev.filter((s) => s.id !== item.id));
                      }}
                      className="min-h-[40px] min-w-[36px] p-1.5 text-slate-400 hover:text-rose-600 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSharedItems((prev) =>
                            prev.map((s) =>
                              s.id === item.id
                                ? { ...s, consumerIds: participants.map((p) => p.id) }
                                : s,
                            ),
                          )
                        }
                        className="min-h-[32px] px-2 py-1 text-[11px] font-medium bg-white border border-slate-300 rounded-lg text-slate-700 cursor-pointer"
                      >
                        全員
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSharedItems((prev) =>
                            prev.map((s) =>
                              s.id === item.id ? { ...s, consumerIds: [] } : s,
                            ),
                          )
                        }
                        className="min-h-[32px] px-2 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        解除
                      </button>
                      {participants.map((p) => {
                        const active = item.consumerIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => toggleConsumer(item.id, p.id)}
                            className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                              active
                                ? 'bg-teal-700 border-teal-700 text-white'
                                : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            {p.name}
                          </button>
                        );
                      })}
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      {count > 0
                        ? `${formatMoney(perPerson, currency)} / 人 (${count}人)`
                        : '対象者を選択してください'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Step 3: Personal Items per Participant (Drop Targets for Drag & Drop) */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              2. 各人の食事・ドリンク入力
            </h3>
            <p className="text-xs text-slate-500">
              商品を別の人のカードへドラッグ＆ドロップして移動できます。「戻す」で未割当トレイへキャンセルできます
            </p>
          </div>

          <div className="space-y-3">
            {participants.map((p) => {
              const pItems = personalItems.filter((pi) => pi.participantId === p.id);
              const pSum = pItems.reduce((s, i) => s + (Number(i.amount) || 0), 0);
              const isDropActive = dropTarget === p.id;
              return (
                <div
                  key={p.id}
                  onDragOver={(e) => {
                    if (
                      draggingItem &&
                      !(
                        draggingItem.kind === 'personal' &&
                        draggingItem.fromParticipantId === p.id
                      )
                    ) {
                      e.preventDefault();
                      setDropTarget(p.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dropTarget === p.id) setDropTarget(null);
                  }}
                  onDrop={(e) => handleDropOnParticipant(e, p.id)}
                  className={`p-3.5 border rounded-xl space-y-2.5 transition-colors ${
                    isDropActive
                      ? 'bg-teal-50/70 border-teal-600 ring-2 ring-teal-500/30'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900">
                      {p.name}
                      <span className="ml-2 text-xs font-mono font-normal text-slate-500 tabular-nums">
                        個人計 {formatMoney(pSum, currency)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPersonalItems((prev) => [
                          ...prev,
                          {
                            id: `pi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                            participantId: p.id,
                            name: '',
                            quantity: 1,
                            unitPrice: 0,
                            amount: 0,
                          },
                        ])
                      }
                      className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-300 hover:border-teal-600 rounded-lg text-xs font-medium text-teal-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>品目追加</span>
                    </button>
                  </div>

                  {isDropActive && (
                    <div className="p-2 border-2 border-dashed border-teal-500 bg-white/80 rounded-lg text-xs font-semibold text-teal-800 text-center">
                      ここにドロップして「{p.name}」へ移動
                    </div>
                  )}

                  {pItems.length === 0 && !isDropActive && (
                    <div className="text-[11px] text-slate-400 py-1">
                      商品を追加するか、他のメンバー・OCRトレイからここへドラッグ＆ドロップ
                    </div>
                  )}

                  {pItems.map((pi) => {
                    const isDraggingThis =
                      draggingItem?.kind === 'personal' && draggingItem.id === pi.id;
                    return (
                      <div
                        key={pi.id}
                        draggable={focusedRowId !== pi.id}
                        onDragStart={(e) =>
                          startDrag(e, {
                            kind: 'personal',
                            id: pi.id,
                            fromParticipantId: p.id,
                          })
                        }
                        onDragEnd={endDrag}
                        className={`flex flex-wrap sm:flex-nowrap items-center gap-1.5 p-1.5 rounded-lg bg-white border border-slate-200 transition-opacity ${
                          isDraggingThis ? 'opacity-40' : ''
                        }`}
                      >
                        <span
                          title="ドラッグして別の人へ移動"
                          className="text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing p-1 shrink-0"
                        >
                          <GripVertical className="w-4 h-4" />
                        </span>
                        <input
                          type="text"
                          value={pi.name}
                          onFocus={() => setFocusedRowId(pi.id)}
                          onBlur={() => setFocusedRowId(null)}
                          onChange={(e) =>
                            setPersonalItems((prev) =>
                              prev.map((x) =>
                                x.id === pi.id ? { ...x, name: e.target.value } : x,
                              ),
                            )
                          }
                          placeholder="例: パスタ / 生ビール"
                          className="flex-1 min-w-[110px] min-h-[36px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                        />
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={pi.amount || ''}
                          onFocus={() => setFocusedRowId(pi.id)}
                          onBlur={() => setFocusedRowId(null)}
                          onChange={(e) =>
                            setPersonalItems((prev) =>
                              prev.map((x) =>
                                x.id === pi.id
                                  ? { ...x, amount: Number(e.target.value) }
                                  : x,
                              ),
                            )
                          }
                          placeholder="金額"
                          className="w-20 min-h-[36px] px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs tabular-nums"
                        />
                        {/* Touch-friendly move selector + cancel button */}
                        <select
                          aria-label={`${pi.name || '品目'}の移動先`}
                          value={p.id}
                          onChange={(e) => movePersonalItem(pi, e.target.value)}
                          className="min-h-[36px] px-1.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 max-w-[92px] cursor-pointer"
                        >
                          <option value={p.id}>移動…</option>
                          <option value="__shared__">みんなで割る</option>
                          {participants
                            .filter((other) => other.id !== p.id)
                            .map((other) => (
                              <option key={other.id} value={other.id}>
                                → {other.name}
                              </option>
                            ))}
                          <option value="__tray__">未割当へ戻す</option>
                        </select>
                        <button
                          type="button"
                          title="選択キャンセル（未割当へ戻す）"
                          onClick={() => returnPersonalToTray(pi)}
                          className="min-h-[36px] min-w-[34px] p-1.5 text-slate-500 hover:text-teal-800 hover:bg-teal-50 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="削除"
                          onClick={() => {
                            pushUndo(`「${pi.name || '品目'}」を削除`);
                            setPersonalItems((prev) =>
                              prev.filter((x) => x.id !== pi.id),
                            );
                          }}
                          className="min-h-[36px] min-w-[34px] p-1.5 text-slate-400 hover:text-rose-600 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Step 4: Calculation Results & Verification Check */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900">
            3. 割り勘計算結果 & 最終合計チェック
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-600">サービス料・調整額:</span>
              <input
                type="number"
                step="any"
                value={extraFeeInput}
                onChange={(e) => setExtraFeeInput(e.target.value)}
                className="w-24 min-h-[36px] px-2.5 py-1 border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {([1, 10, 100] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setRoundingUnit(unit)}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    roundingUnit === unit
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {unit}円単位
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Participant Breakdown Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-3 font-medium">メンバー</th>
                <th className="py-2 px-3 font-medium text-right">共有割分</th>
                <th className="py-2 px-3 font-medium text-right">個人分</th>
                <th className="py-2 px-3 font-medium text-right">調整/サ料</th>
                <th className="py-2 pl-3 font-medium text-right">支払額</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {calculation.summaries.map((s) => (
                <tr key={s.participantId}>
                  <td className="py-3 pr-3 font-medium text-slate-900">
                    {s.name}
                    {s.isPayer && (
                      <span className="ml-2 text-xs text-teal-700 font-normal">
                        · 立て替え者
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                    {formatMoney(s.sharedAmount, currency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                    {formatMoney(s.personalAmount, currency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                    {formatMoney(s.extraAmount, currency)}
                  </td>
                  <td className="py-3 pl-3 text-right font-mono tabular-nums font-bold text-slate-900">
                    <div>{formatMoney(s.roundedTotal, currency)}</div>
                    {currency !== baseCurrency && (
                      <div className="text-[11px] font-normal text-slate-500">
                        ≈ {formatMoney(s.roundedTotal * effectiveRate, baseCurrency)}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Verification Panel */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          <div>
            <div className="text-xs text-slate-500">入力品目 + 調整額の小計</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {formatMoney(calculation.rawGrandTotal, currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">各人負担額の合計（端数処理後）</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {formatMoney(calculation.roundedSum, currency)}
              {currency !== baseCurrency && (
                <span className="ml-2 text-xs font-normal text-slate-500">
                  (≈ {formatMoney(calculation.roundedSum * effectiveRate, baseCurrency)})
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              検算ステータス
              {calculation.expectedTotal !== null &&
                `（請求書 ${formatMoney(calculation.expectedTotal, currency)} と比較）`}
            </div>
            <div
              className={`mt-0.5 text-sm font-semibold inline-flex items-center gap-1.5 font-mono tabular-nums ${
                Math.abs(calculation.diffFromExpected) < 0.01
                  ? 'text-teal-700'
                  : 'text-amber-700'
              }`}
            >
              {Math.abs(calculation.diffFromExpected) < 0.01 ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>計算一致（差額 0）</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>
                    差額 {calculation.diffFromExpected > 0 ? '+' : ''}
                    {formatMoney(calculation.diffFromExpected, currency)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Save & Record to Ledger */}
        <div className="pt-2 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-medium text-slate-700">家計簿への記録:</span>
            <select
              value={recordMode}
              onChange={(e) =>
                setRecordMode(e.target.value as 'my_share' | 'full_total' | 'none')
              }
              className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
            >
              <option value="my_share">自分の負担分のみ記録</option>
              <option value="full_total">立て替え全額を記録</option>
              <option value="none">割り勘メモのみ保存</option>
            </select>

            {recordMode === 'my_share' && (
              <select
                value={myParticipantId}
                onChange={(e) => setMyParticipantId(e.target.value)}
                className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
              >
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    自分: {p.name}
                  </option>
                ))}
              </select>
            )}

            {recordMode !== 'none' && (
              <button
                type="button"
                onClick={() =>
                  setLedgerVisibility((v) => (v === 'shared' ? 'personal' : 'shared'))
                }
                className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl inline-flex items-center gap-1.5 text-slate-700 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-teal-700" />
                <span>{ledgerVisibility === 'shared' ? '家族共有' : '本人用'}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveSplit}
            className="min-h-[46px] px-6 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer shrink-0"
          >
            {saving ? '保存中...' : '計算結果を保存・家計簿へ反映'}
          </button>
        </div>

        {saveMessage && (
          <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900">
            {saveMessage}
          </div>
        )}
        {saveError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
            {saveError}
          </div>
        )}
      </div>

      {/* Past Split Bills History */}
      {splitBills.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            過去の割り勘履歴 ({splitBills.length}件)
          </h3>
          <div className="divide-y divide-slate-100">
            {splitBills.map((sb) => (
              <div
                key={sb.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">{sb.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {sb.date} · {sb.participants.length}人 ·{' '}
                    {sb.summaries
                      .map(
                        (s) => `${s.name}: ${formatMoney(s.roundedTotal, sb.currency)}`,
                      )
                      .join(' / ')}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-sm font-bold text-slate-900">
                    {formatMoney(sb.calculatedTotal, sb.currency)}
                  </div>
                  {sb.currency !== baseCurrency && (
                    <div className="text-[11px] text-slate-500">
                      ≈ {formatMoney(sb.baseCurrencyTotal, baseCurrency)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
