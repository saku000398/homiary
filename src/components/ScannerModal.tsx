import React, { useEffect, useRef, useState } from 'react';
import {
  Barcode,
  Camera,
  FileText,
  Loader2,
  Lock,
  PenLine,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  api,
  CURRENCY_LIST,
  formatMoney,
  generateSampleReceiptDataUrl,
  generateSampleTravelReceiptDataUrl,
  readFileAsDataUrl,
} from '../api';
import type {
  CategoryDef,
  CurrencyCode,
  DatasetReceiptSample,
  FamilyGroup,
  OcrDraftItem,
  OcrLanguage,
  OcrMode,
  ReceiptFileRef,
  Visibility,
} from '../types';
import { ItemIcon } from './ItemIcon';

interface ScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: FamilyGroup | null;
  categories: CategoryDef[];
  fxRates: Record<CurrencyCode, number>;
  onRegistered: () => Promise<void>;
}

interface PendingUploadFile {
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

const UNIT_OPTIONS = ['個', '本', '玉', '袋', 'パック', 'g', 'ml', 'ロール', '着', '足'];

export const ScannerModal: React.FC<ScannerModalProps> = ({
  isOpen,
  onClose,
  group,
  categories,
  fxRates,
  onRegistered,
}) => {
  const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
  const [activeTab, setActiveTab] = useState<'receipt' | 'barcode' | 'manual'>('receipt');
  const [txCurrency, setTxCurrency] = useState<CurrencyCode>(baseCurrency);
  const [customRate, setCustomRate] = useState<string>('');

  const effectiveRate =
    txCurrency === baseCurrency
      ? 1
      : Number(customRate) > 0
        ? Number(customRate)
        : fxRates[txCurrency] || 1;

  // Receipt OCR state
  const [pendingFiles, setPendingFiles] = useState<PendingUploadFile[]>([]);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [savedFiles, setSavedFiles] = useState<ReceiptFileRef[]>([]);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrWarnings, setOcrWarnings] = useState<string[]>([]);
  const [ocrMode, setOcrMode] = useState<OcrMode>('local');
  const [ocrLang, setOcrLang] = useState<OcrLanguage>('ja');
  const [ocrEngineMeta, setOcrEngineMeta] = useState<string | null>(null);
  const [datasetSamples, setDatasetSamples] = useState<DatasetReceiptSample[]>([]);
  const [storeName, setStoreName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [receiptTotal, setReceiptTotal] = useState(0);
  const [receiptVisibility, setReceiptVisibility] = useState<Visibility>(
    group?.defaultSharing.receipt || 'shared',
  );
  const [draftItems, setDraftItems] = useState<OcrDraftItem[]>([]);

  // Camera capture state
  const [cameraMode, setCameraMode] = useState<'none' | 'receipt' | 'barcode'>('none');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Barcode state
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeLoading, setBarcodeLoading] = useState(false);
  const [barcodeMessage, setBarcodeMessage] = useState<string | null>(null);
  const [barcodeItem, setBarcodeItem] = useState<OcrDraftItem | null>(null);
  const [barcodeCode, setBarcodeCode] = useState<string | null>(null);
  const [expOcrLoading, setExpOcrLoading] = useState(false);
  const [expOcrNote, setExpOcrNote] = useState<string | null>(null);

  // Manual entry state
  const [manualItems, setManualItems] = useState<OcrDraftItem[]>([]);
  const [manualStore, setManualStore] = useState('');
  const [manualDate, setManualDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const defaultCat = categories[0];

  const createEmptyDraft = (): OcrDraftItem => {
    const cat = defaultCat;
    const vis: Visibility =
      cat?.kind === 'food'
        ? group?.defaultSharing.food || 'shared'
        : cat?.kind === 'daily'
          ? group?.defaultSharing.daily || 'shared'
          : group?.defaultSharing.ledger || 'shared';
    return {
      tempId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: '',
      quantity: 1,
      unit: '個',
      unitPrice: 0,
      totalPrice: 0,
      categoryId: cat?.id || '',
      subcategory: cat?.subcategories[0] || '',
      trackInventory: cat?.trackInventory ?? true,
      expirationDate: '',
      visibility: vis,
    };
  };

  useEffect(() => {
    if (isOpen && manualItems.length === 0 && categories.length > 0) {
      setManualItems([createEmptyDraft()]);
    }
    if (isOpen && datasetSamples.length === 0) {
      api
        .getOcrSamples()
        .then((res) => setDatasetSamples(res.samples || []))
        .catch(() => {});
    }
    if (!isOpen) {
      stopCamera();
    }
  }, [isOpen, categories.length]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraMode('none');
  };

  const startCamera = async (mode: 'receipt' | 'barcode') => {
    setOcrError(null);
    setBarcodeMessage(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      streamRef.current = stream;
      setCameraMode(mode);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });

      if (mode === 'barcode' && 'BarcodeDetector' in window) {
        const Detector = (
          window as unknown as {
            BarcodeDetector: new (opts?: { formats?: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
            };
          }
        ).BarcodeDetector;
        const detector = new Detector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
        });
        const poll = async () => {
          if (!streamRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              const code = codes[0].rawValue;
              stopCamera();
              setBarcodeInput(code);
              await handleBarcodeLookup(code);
              return;
            }
          } catch {
            // Continue scanning
          }
          if (streamRef.current) {
            setTimeout(poll, 350);
          }
        };
        setTimeout(poll, 400);
      } else if (mode === 'barcode') {
        setBarcodeMessage(
          'このブラウザは自動バーコード検出（BarcodeDetector）未対応です。JANコードを手入力するかサンプルをお試しください。',
        );
      }
    } catch {
      setOcrError(
        'カメラにアクセスできませんでした。画像・PDFファイルのアップロードをご利用ください。',
      );
      setCameraMode('none');
    }
  };

  const capturePhotoFromCamera = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setPendingFiles((prev) => [
      ...prev,
      {
        fileName: `camera-${Date.now()}.jpg`,
        mimeType: 'image/jpeg',
        dataUrl,
      },
    ]);
    stopCamera();
  };

  if (!isOpen) return null;

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setOcrError(null);
    const loaded: PendingUploadFile[] = [];
    for (const file of Array.from(fileList)) {
      const dataUrl = await readFileAsDataUrl(file);
      loaded.push({
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        dataUrl,
      });
    }
    setPendingFiles((prev) => [...prev, ...loaded]);
    e.target.value = '';
  };

  const formatEngineLabel = (
    engineUsed?: string,
    confidence?: number,
  ): string => {
    const confStr =
      typeof confidence === 'number' && confidence > 0
        ? ` · 読取信頼度 ${confidence}%`
        : '';
    if (engineUsed === 'local-pdf') return `アプリ内ローカルPDF解析（AI不使用）${confStr}`;
    if (engineUsed === 'gemini-fallback') return `ローカルOCR + AI補助補完`;
    if (engineUsed === 'gemini') return `AI解析モード`;
    return `アプリ内ローカルOCR（AI不使用）${confStr}`;
  };

  const handleRunOcr = async (
    overrideFiles?: PendingUploadFile[],
    langOverride?: OcrLanguage,
  ) => {
    const targets = overrideFiles || pendingFiles;
    if (targets.length === 0) return;
    setOcrLoading(true);
    setOcrError(null);
    setOcrWarnings([]);
    setOcrEngineMeta(null);
    try {
      const res = await api.ocrReceiptBatch(
        targets.map((f) => ({
          fileName: f.fileName,
          mimeType: f.mimeType,
          base64Data: f.dataUrl,
        })),
        { ocrMode, ocrLang: langOverride || ocrLang },
      );
      setStoreName(res.storeName);
      setPurchaseDate(res.purchaseDate);
      if (res.currency) {
        setTxCurrency(res.currency);
        setCustomRate('');
      }
      setReceiptTotal(res.totalAmount);
      setSavedFiles(res.savedFiles);
      setDraftItems(res.items.length > 0 ? res.items : [createEmptyDraft()]);
      setOcrWarnings(res.warnings || []);
      setOcrEngineMeta(formatEngineLabel(res.engineUsed, res.ocrConfidence));
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'OCR読み取りに失敗しました');
      if (draftItems.length === 0) {
        setDraftItems([createEmptyDraft()]);
      }
    } finally {
      setOcrLoading(false);
    }
  };

  const buildSampleDraftFallback = (kind: 'supermarket' | 'travel_usd') => {
    const today = new Date().toISOString().slice(0, 10);
    const findCat = (match: string, fallbackKind: CategoryDef['kind']) =>
      categories.find((c) => c.name.includes(match)) ||
      categories.find((c) => c.kind === fallbackKind) ||
      defaultCat;

    const foodCat = findCat('食材', 'food');
    const dailyCat = findCat('日用品', 'daily');
    const clothCat = findCat('衣類', 'clothing');
    const travelCat = findCat('旅行', 'other');

    if (kind === 'travel_usd') {
      setStoreName('HONOLULU SOUVENIR & MART');
      setPurchaseDate(today);
      setTxCurrency('USD');
      setCustomRate('');
      setReceiptTotal(54.5);
      setDraftItems([
        {
          tempId: `sample-usd-1-${Date.now()}`,
          name: 'マカダミアナッツチョコ',
          quantity: 2,
          unit: '個',
          unitPrice: 9,
          totalPrice: 18,
          categoryId: travelCat?.id || '',
          subcategory: travelCat?.subcategories[0] || 'お土産',
          trackInventory: false,
          expirationDate: '',
          visibility: group?.defaultSharing.ledger || 'shared',
          confidence: 'high',
        },
        {
          tempId: `sample-usd-2-${Date.now()}`,
          name: 'コナコーヒー豆 250g',
          quantity: 1,
          unit: '袋',
          unitPrice: 14.5,
          totalPrice: 14.5,
          categoryId: foodCat?.id || '',
          subcategory: foodCat?.subcategories.includes('飲料')
            ? '飲料'
            : foodCat?.subcategories[0] || '',
          trackInventory: true,
          expirationDate: '',
          visibility: group?.defaultSharing.food || 'shared',
          confidence: 'high',
        },
        {
          tempId: `sample-usd-3-${Date.now()}`,
          name: 'キッズ アロハTシャツ',
          quantity: 1,
          unit: '着',
          unitPrice: 22,
          totalPrice: 22,
          categoryId: clothCat?.id || '',
          subcategory: clothCat?.subcategories[0] || 'トップス',
          trackInventory: false,
          expirationDate: '',
          visibility: group?.defaultSharing.ledger || 'shared',
          confidence: 'high',
        },
      ]);
      return;
    }

    setStoreName('スーパーまるよし 中央店');
    setPurchaseDate(today);
    setTxCurrency('JPY');
    setCustomRate('');
    setReceiptTotal(2432);
    setDraftItems([
      {
        tempId: `sample-jp-1-${Date.now()}`,
        name: '国産キャベツ',
        quantity: 1,
        unit: '玉',
        unitPrice: 198,
        totalPrice: 198,
        categoryId: foodCat?.id || '',
        subcategory: foodCat?.subcategories.includes('野菜')
          ? '野菜'
          : foodCat?.subcategories[0] || '',
        trackInventory: true,
        expirationDate: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10),
        visibility: group?.defaultSharing.food || 'shared',
        confidence: 'high',
      },
      {
        tempId: `sample-jp-2-${Date.now()}`,
        name: '北海道おいしい牛乳 1000ml',
        quantity: 2,
        unit: '本',
        unitPrice: 238,
        totalPrice: 476,
        categoryId: foodCat?.id || '',
        subcategory: foodCat?.subcategories.includes('乳製品・卵')
          ? '乳製品・卵'
          : foodCat?.subcategories[0] || '',
        trackInventory: true,
        expirationDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
        visibility: group?.defaultSharing.food || 'shared',
        confidence: 'high',
      },
      {
        tempId: `sample-jp-3-${Date.now()}`,
        name: '国産豚ロース薄切り 250g',
        quantity: 250,
        unit: 'g',
        unitPrice: 1.8,
        totalPrice: 450,
        categoryId: foodCat?.id || '',
        subcategory: foodCat?.subcategories.includes('肉・魚')
          ? '肉・魚'
          : foodCat?.subcategories[0] || '',
        trackInventory: true,
        expirationDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
        visibility: group?.defaultSharing.food || 'shared',
        confidence: 'high',
      },
      {
        tempId: `sample-jp-4-${Date.now()}`,
        name: 'キュキュット 詰替用',
        quantity: 1,
        unit: '本',
        unitPrice: 328,
        totalPrice: 328,
        categoryId: dailyCat?.id || '',
        subcategory: dailyCat?.subcategories.includes('洗剤・掃除')
          ? '洗剤・掃除'
          : dailyCat?.subcategories[0] || '',
        trackInventory: true,
        expirationDate: '',
        visibility: group?.defaultSharing.daily || 'shared',
        confidence: 'high',
      },
      {
        tempId: `sample-jp-5-${Date.now()}`,
        name: '綿混クルーソックス 3足組',
        quantity: 1,
        unit: '足',
        unitPrice: 980,
        totalPrice: 980,
        categoryId: clothCat?.id || '',
        subcategory: clothCat?.subcategories[0] || '靴下・小物',
        trackInventory: false,
        expirationDate: '',
        visibility: group?.defaultSharing.ledger || 'shared',
        confidence: 'high',
      },
    ]);
  };

  const handleUseSampleReceipt = async (kind: 'supermarket' | 'travel_usd' = 'supermarket') => {
    const dataUrl =
      kind === 'travel_usd'
        ? generateSampleTravelReceiptDataUrl()
        : generateSampleReceiptDataUrl();
    const sampleFile: PendingUploadFile = {
      fileName:
        kind === 'travel_usd'
          ? 'sample-receipt-honolulu-usd.png'
          : 'sample-receipt-maruyoshi.png',
      mimeType: 'image/png',
      dataUrl,
    };
    const targetLang: OcrLanguage = kind === 'travel_usd' ? 'en' : 'ja';
    if (kind === 'travel_usd') setOcrLang('en');
    setPendingFiles([sampleFile]);
    setActiveFileIdx(0);
    setOcrLoading(true);
    setOcrError(null);
    setOcrWarnings([]);
    setOcrEngineMeta(null);
    try {
      const res = await api.ocrReceiptBatch(
        [
          {
            fileName: sampleFile.fileName,
            mimeType: sampleFile.mimeType,
            base64Data: sampleFile.dataUrl,
          },
        ],
        { ocrMode, ocrLang: targetLang },
      );
      setStoreName(res.storeName);
      setPurchaseDate(res.purchaseDate);
      if (res.currency) {
        setTxCurrency(res.currency);
        setCustomRate('');
      }
      setReceiptTotal(res.totalAmount);
      setSavedFiles(res.savedFiles);
      setDraftItems(res.items.length > 0 ? res.items : [createEmptyDraft()]);
      setOcrWarnings(res.warnings || []);
      setOcrEngineMeta(formatEngineLabel(res.engineUsed, res.ocrConfidence));
    } catch {
      buildSampleDraftFallback(kind);
      setOcrWarnings([
        'サンプルレシートの品目を自動展開しました（内容を確認・修正してまとめて登録できます）。',
      ]);
    } finally {
      setOcrLoading(false);
    }
  };

  const handleUseDatasetSample = async (sample: DatasetReceiptSample) => {
    setOcrLoading(true);
    setOcrError(null);
    setOcrWarnings([]);
    setOcrEngineMeta(null);
    setOcrLang(sample.language);
    try {
      const file = await api.getOcrSampleFile(sample.id);
      const pending: PendingUploadFile = {
        fileName: file.fileName,
        mimeType: file.mimeType,
        dataUrl: file.base64Data,
      };
      setPendingFiles([pending]);
      setActiveFileIdx(0);
      const res = await api.ocrReceiptBatch(
        [
          {
            fileName: file.fileName,
            mimeType: file.mimeType,
            base64Data: file.base64Data,
          },
        ],
        { ocrMode, ocrLang: sample.language },
      );
      setStoreName(res.storeName);
      setPurchaseDate(res.purchaseDate);
      if (res.currency) {
        setTxCurrency(res.currency);
        setCustomRate('');
      }
      setReceiptTotal(res.totalAmount);
      setSavedFiles(res.savedFiles);
      setDraftItems(res.items.length > 0 ? res.items : [createEmptyDraft()]);
      setOcrWarnings(res.warnings || []);
      setOcrEngineMeta(formatEngineLabel(res.engineUsed, res.ocrConfidence));
    } catch (err) {
      setOcrError(
        err instanceof Error
          ? err.message
          : 'データセットサンプルの読み込みに失敗しました。',
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const handleFillManualSample = () => {
    const foodCat = categories.find((c) => c.kind === 'food') || defaultCat;
    const dailyCat = categories.find((c) => c.kind === 'daily') || defaultCat;
    setManualStore('近所のドラッグストア・スーパー');
    setManualDate(new Date().toISOString().slice(0, 10));
    setTxCurrency('JPY');
    setManualItems([
      {
        tempId: `man-sample-1-${Date.now()}`,
        name: '新鮮たまご 10個入',
        quantity: 1,
        unit: 'パック',
        unitPrice: 268,
        totalPrice: 268,
        categoryId: foodCat?.id || '',
        subcategory: foodCat?.subcategories.includes('乳製品・卵')
          ? '乳製品・卵'
          : foodCat?.subcategories[0] || '',
        trackInventory: true,
        expirationDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        visibility: group?.defaultSharing.food || 'shared',
      },
      {
        tempId: `man-sample-2-${Date.now()}`,
        name: 'キッチンペーパー 4ロール',
        quantity: 4,
        unit: 'ロール',
        unitPrice: 100,
        totalPrice: 400,
        categoryId: dailyCat?.id || '',
        subcategory: dailyCat?.subcategories.includes('キッチン消耗品')
          ? 'キッチン消耗品'
          : dailyCat?.subcategories[0] || '',
        trackInventory: true,
        expirationDate: '',
        visibility: group?.defaultSharing.daily || 'shared',
      },
    ]);
  };

  const handleBarcodeLookup = async (codeOverride?: string) => {
    const code = (codeOverride ?? barcodeInput).replace(/[^0-9]/g, '');
    if (!code) {
      setBarcodeMessage('8〜14桁のバーコード数字を入力してください。');
      return;
    }
    setBarcodeLoading(true);
    setBarcodeMessage(null);
    setExpOcrNote(null);
    try {
      const res = await api.lookupBarcode(code);
      setBarcodeCode(res.barcode);
      const cat = categories.find((c) => c.id === res.categoryId) || defaultCat;
      const vis: Visibility =
        cat?.kind === 'food'
          ? group?.defaultSharing.food || 'shared'
          : cat?.kind === 'daily'
            ? group?.defaultSharing.daily || 'shared'
            : group?.defaultSharing.ledger || 'shared';

      setBarcodeItem({
        tempId: `bc-${Date.now()}`,
        name: res.productName,
        quantity: res.quantity || 1,
        unit: res.unit || '個',
        unitPrice: 0,
        totalPrice: 0,
        categoryId: cat?.id || '',
        subcategory: res.subcategory || cat?.subcategories[0] || '',
        trackInventory: res.trackInventory,
        expirationDate: '',
        visibility: vis,
      });

      if (res.found) {
        setBarcodeMessage(`「${res.productName}」を取得しました（出典: ${res.source}）`);
      } else {
        setBarcodeMessage(
          `バーコード (${res.barcode}) の商品情報が外部データベースに見つかりませんでした。商品名を手入力して登録できます。`,
        );
      }
    } catch (err) {
      setBarcodeMessage(
        err instanceof Error ? err.message : 'バーコード検索に失敗しました',
      );
    } finally {
      setBarcodeLoading(false);
    }
  };

  const handlePackageExpirationUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file || !barcodeItem) return;
    setExpOcrLoading(true);
    setExpOcrNote(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api.ocrExpiration(
        {
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
          base64Data: dataUrl,
        },
        { ocrMode, ocrLang },
      );
      if (res.expirationDate) {
        setBarcodeItem({ ...barcodeItem, expirationDate: res.expirationDate });
        setExpOcrNote(
          `賞味期限「${res.expirationDate}」を読み取りました（印字: ${res.rawText || '検出'}）`,
        );
      } else {
        setExpOcrNote(
          '印字を読み取れませんでした。空欄のまま登録するか手動で日付を入力してください。',
        );
      }
    } catch (err) {
      setExpOcrNote(
        err instanceof Error ? err.message : '賞味期限の読み取りに失敗しました',
      );
    } finally {
      setExpOcrLoading(false);
      e.target.value = '';
    }
  };

  const updateDraftItem = (
    list: OcrDraftItem[],
    setList: React.Dispatch<React.SetStateAction<OcrDraftItem[]>>,
    tempId: string,
    patch: Partial<OcrDraftItem>,
  ) => {
    setList(
      list.map((item) => {
        if (item.tempId !== tempId) return item;
        const next = { ...item, ...patch };
        if (patch.categoryId) {
          const cat = categories.find((c) => c.id === patch.categoryId);
          if (cat) {
            next.subcategory = cat.subcategories[0] || '';
            next.trackInventory = cat.trackInventory;
          }
        }
        if (patch.quantity !== undefined || patch.unitPrice !== undefined) {
          if (patch.totalPrice === undefined && next.unitPrice > 0) {
            next.totalPrice = Math.round(next.quantity * next.unitPrice);
          }
        }
        return next;
      }),
    );
  };

  const handleAutoClassifyManual = async (tempId: string, name: string) => {
    if (!name.trim()) return;
    try {
      const res = await api.classifyItem(name);
      updateDraftItem(manualItems, setManualItems, tempId, {
        categoryId: res.categoryId,
        subcategory: res.subcategory,
        trackInventory: res.trackInventory,
      });
    } catch {
      // ignore
    }
  };

  const handleSubmitBatch = async (
    itemsToSave: OcrDraftItem[],
    meta: {
      storeName: string;
      purchaseDate: string;
      totalAmount: number;
      receiptVisibility: Visibility;
      files: ReceiptFileRef[];
      barcode?: string | null;
    },
  ) => {
    const valid = itemsToSave.filter((i) => i.name.trim());
    if (valid.length === 0) {
      setSubmitError('品目名を1件以上入力してください。');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await api.registerBatchItems({
        storeName: meta.storeName,
        purchaseDate: meta.purchaseDate,
        totalAmount: meta.totalAmount,
        currency: txCurrency,
        exchangeRate: effectiveRate,
        receiptVisibility: meta.receiptVisibility,
        savedFiles: meta.files,
        items: valid.map((i) => ({
          itemName: i.name,
          categoryId: i.categoryId,
          subcategory: i.subcategory,
          quantity: i.quantity,
          unit: i.unit,
          unitPrice: i.unitPrice,
          totalPrice: i.totalPrice,
          purchaseDate: meta.purchaseDate,
          expirationDate: i.expirationDate || undefined,
          visibility: i.visibility,
          trackInventory: i.trackInventory,
          barcode: meta.barcode || null,
        })),
      });
      await onRegistered();
      // Reset state and close
      setPendingFiles([]);
      setSavedFiles([]);
      setDraftItems([]);
      setBarcodeItem(null);
      setBarcodeInput('');
      setManualItems([createEmptyDraft()]);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '登録に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  const renderItemRowEditor = (
    item: OcrDraftItem,
    list: OcrDraftItem[],
    setList: React.Dispatch<React.SetStateAction<OcrDraftItem[]>>,
    autoClassifyOnBlur = false,
  ) => {
    const cat = categories.find((c) => c.id === item.categoryId);
    return (
      <div
        key={item.tempId}
        className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
      >
        <div className="flex items-start gap-2.5">
          <ItemIcon
            name={item.name}
            categoryName={cat?.name}
            categoryKind={cat?.kind}
            subcategory={item.subcategory}
            size="md"
            className="mt-5"
          />
          <div className="flex-1">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              品目名
            </label>
            <input
              type="text"
              value={item.name}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, { name: e.target.value })
              }
              onBlur={() => {
                if (autoClassifyOnBlur) {
                  handleAutoClassifyManual(item.tempId, item.name);
                }
              }}
              placeholder="例: キャベツ / 食器用洗剤"
              className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
            />
          </div>
          {list.length > 1 && (
            <button
              type="button"
              onClick={() => setList(list.filter((d) => d.tempId !== item.tempId))}
              aria-label="行を削除"
              className="mt-5 min-h-[40px] min-w-[40px] p-2 text-slate-400 hover:text-rose-600 rounded-lg inline-flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              数量
            </label>
            <input
              type="number"
              step="any"
              min="0.01"
              value={item.quantity}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, {
                  quantity: Number(e.target.value),
                })
              }
              className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              単位
            </label>
            <select
              value={UNIT_OPTIONS.includes(item.unit) ? item.unit : '個'}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, { unit: e.target.value })
              }
              className="w-full min-h-[40px] px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
            >
              {UNIT_OPTIONS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              単価 ({txCurrency})
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={item.unitPrice}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, {
                  unitPrice: Number(e.target.value),
                })
              }
              className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              合計 ({txCurrency})
            </label>
            <input
              type="number"
              min="0"
              value={item.totalPrice}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, {
                  totalPrice: Number(e.target.value),
                })
              }
              className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              カテゴリ
            </label>
            <select
              value={item.categoryId}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, {
                  categoryId: e.target.value,
                })
              }
              className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              サブカテゴリ
            </label>
            <select
              value={item.subcategory}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, {
                  subcategory: e.target.value,
                })
              }
              className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
            >
              {(cat?.subcategories || ['その他']).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              賞味期限（空欄可）
            </label>
            <input
              type="date"
              value={item.expirationDate}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, {
                  expirationDate: e.target.value,
                })
              }
              className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={item.trackInventory}
              onChange={(e) =>
                updateDraftItem(list, setList, item.tempId, {
                  trackInventory: e.target.checked,
                })
              }
              className="w-4 h-4 accent-teal-700"
            />
            <span>在庫管理する（OFFで家計簿のみ記録）</span>
          </label>

          <button
            type="button"
            onClick={() =>
              updateDraftItem(list, setList, item.tempId, {
                visibility: item.visibility === 'shared' ? 'personal' : 'shared',
              })
            }
            className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-300 rounded-lg inline-flex items-center gap-1.5 text-slate-700 cursor-pointer"
          >
            {item.visibility === 'shared' ? (
              <>
                <Users className="w-3.5 h-3.5 text-teal-700" />
                <span>家族共有</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>本人用</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  const activeFile = pendingFiles[activeFileIdx];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <h2 className="text-lg font-semibold text-slate-900">購入品を登録する</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-h-[44px] min-w-[44px] p-2 text-slate-500 hover:text-slate-900 rounded-xl inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setActiveTab('receipt');
              }}
              className={`flex-1 min-h-[42px] px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'receipt'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span>レシート・請求書OCR</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setActiveTab('barcode');
              }}
              className={`flex-1 min-h-[42px] px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'barcode'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Barcode className="w-4 h-4" />
              <span>バーコード・期限OCR</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setActiveTab('manual');
              }}
              className={`flex-1 min-h-[42px] px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'manual'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenLine className="w-4 h-4" />
              <span>手入力登録</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {submitError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
              {submitError}
            </div>
          )}

          {/* Currency Selector Bar (Multi-Currency / Travel Support) */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-700">支払い通貨:</span>
              <select
                value={txCurrency}
                onChange={(e) => {
                  setTxCurrency(e.target.value as CurrencyCode);
                  setCustomRate('');
                }}
                className="min-h-[36px] px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              {txCurrency !== baseCurrency && (
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">1 {txCurrency} =</span>
                  <input
                    type="number"
                    step="any"
                    value={customRate || String(fxRates[txCurrency] || 1)}
                    onChange={(e) => setCustomRate(e.target.value)}
                    className="w-24 min-h-[34px] px-2 py-1 bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
                  />
                  <span className="text-slate-600">{baseCurrency}</span>
                </div>
              )}
            </div>
            <span className="text-slate-500">
              メイン通貨（{baseCurrency}）へ自動換算して集計します
            </span>
          </div>

          {/* TAB 1: RECEIPT / PDF OCR */}
          {activeTab === 'receipt' && (
            <div className="space-y-5">
              {/* OCR Engine Mode & Multilingual Selector */}
              <div className="p-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-slate-600 whitespace-nowrap">
                      解析エンジン:
                    </span>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setOcrMode('local')}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                          ocrMode === 'local'
                            ? 'bg-white text-teal-800 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        ローカルOCR (AI不使用)
                      </button>
                      <button
                        type="button"
                        onClick={() => setOcrMode('hybrid')}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                          ocrMode === 'hybrid'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        ローカル＋AI補助
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="receipt-ocr-lang"
                      className="font-medium text-slate-600 whitespace-nowrap"
                    >
                      レシート言語:
                    </label>
                    <select
                      id="receipt-ocr-lang"
                      value={ocrLang}
                      onChange={(e) => setOcrLang(e.target.value as OcrLanguage)}
                      className="min-h-[36px] px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs text-slate-800"
                    >
                      <option value="ja">日本語・英語 (高速)</option>
                      <option value="auto">多言語自動 (日・英・中・韓)</option>
                      <option value="en">英語・マレー語・欧州</option>
                      <option value="zh">中国語 (簡体/繁体)</option>
                      <option value="ko">韓国語</option>
                    </select>
                  </div>
                </div>

                {ocrEngineMeta && (
                  <span className="text-slate-500 whitespace-nowrap">
                    {ocrEngineMeta}
                  </span>
                )}
              </div>

              {/* Upload / Camera Controls */}
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-4 h-4" />
                  <span>画像・PDFを選択（複数可）</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    multiple
                    onChange={handleFilesSelected}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() =>
                    cameraMode === 'receipt' ? stopCamera() : startCamera('receipt')
                  }
                  className="min-h-[44px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-xl inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  <span>{cameraMode === 'receipt' ? 'カメラ停止' : 'カメラで撮影'}</span>
                </button>

                <button
                  type="button"
                  disabled={ocrLoading}
                  onClick={() => handleUseSampleReceipt('supermarket')}
                  className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4 text-teal-700" />
                  <span>サンプル: スーパー(円)</span>
                </button>

                <button
                  type="button"
                  disabled={ocrLoading}
                  onClick={() => handleUseSampleReceipt('travel_usd')}
                  className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4 text-sky-700" />
                  <span>サンプル: 海外土産($)</span>
                </button>

                {pendingFiles.length > 0 && (
                  <button
                    type="button"
                    disabled={ocrLoading}
                    onClick={() => handleRunOcr()}
                    className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {ocrLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>
                      {ocrLoading
                        ? '読み取り中...'
                        : `${pendingFiles.length}件をまとめてOCR解析`}
                    </span>
                  </button>
                )}
              </div>

              {datasetSamples.length > 0 && (
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-600 whitespace-nowrap mr-1">
                    データセット実写サンプル:
                  </span>
                  {datasetSamples.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      disabled={ocrLoading}
                      onClick={() => handleUseDatasetSample(sample)}
                      title={`${sample.dataset} (${sample.fileName})`}
                      className="min-h-[34px] px-2.5 py-1 bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Receipt className="w-3.5 h-3.5 text-teal-700" />
                      <span>{sample.shortLabel}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Camera Live View */}
              {cameraMode === 'receipt' && (
                <div className="bg-slate-900 rounded-2xl p-4 space-y-3">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full max-h-72 object-contain rounded-xl bg-black"
                  />
                  <div className="flex justify-center gap-3">
                    <button
                      type="button"
                      onClick={capturePhotoFromCamera}
                      className="min-h-[44px] px-6 py-2 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                    >
                      撮影して追加
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="min-h-[44px] px-4 py-2 bg-slate-700 text-white text-sm rounded-xl cursor-pointer"
                    >
                      閉じる
                    </button>
                  </div>
                </div>
              )}

              {ocrError && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
                  {ocrError}（右側のフォームからそのまま手入力登録できます）
                </div>
              )}

              {ocrWarnings.length > 0 && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                  <div className="font-semibold">OCR読み取り時の確認メモ</div>
                  {ocrWarnings.map((w, idx) => (
                    <div key={idx}>・{w}</div>
                  ))}
                </div>
              )}

              {/* Side-by-Side Comparison: Original Document vs OCR Editable Results */}
              {(pendingFiles.length > 0 || draftItems.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left: Original Image / PDF Preview */}
                  <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        元画像・PDFプレビュー ({pendingFiles.length}件)
                      </span>
                      {pendingFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPendingFiles([]);
                            setSavedFiles([]);
                          }}
                          className="text-xs text-slate-500 hover:text-rose-600 cursor-pointer"
                        >
                          クリア
                        </button>
                      )}
                    </div>

                    {pendingFiles.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {pendingFiles.map((f, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setActiveFileIdx(idx)}
                            className={`px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap cursor-pointer ${
                              idx === activeFileIdx
                                ? 'bg-white border-teal-600 text-teal-800 font-semibold'
                                : 'bg-slate-100 border-slate-200 text-slate-600'
                            }`}
                          >
                            {idx + 1}. {f.fileName.slice(0, 14)}
                          </button>
                        ))}
                      </div>
                    )}

                    {activeFile ? (
                      activeFile.mimeType === 'application/pdf' ? (
                        <div className="space-y-2">
                          <iframe
                            src={activeFile.dataUrl}
                            title={activeFile.fileName}
                            className="w-full h-96 rounded-xl border border-slate-200 bg-white"
                          />
                          <div className="flex items-center gap-2 text-xs text-slate-600">
                            <FileText className="w-4 h-4" />
                            <span>{activeFile.fileName}</span>
                          </div>
                        </div>
                      ) : (
                        <img
                          src={activeFile.dataUrl}
                          alt={activeFile.fileName}
                          className="w-full max-h-[520px] object-contain rounded-xl border border-slate-200 bg-white"
                        />
                      )
                    ) : (
                      <div className="h-64 flex items-center justify-center text-xs text-slate-400">
                        画像やPDFを選択するとここに表示されます
                      </div>
                    )}
                  </div>

                  {/* Right: Editable OCR Results */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            店舗・請求元
                          </label>
                          <input
                            type="text"
                            value={storeName}
                            onChange={(e) => setStoreName(e.target.value)}
                            placeholder="例: スーパーまるよし"
                            className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            購入日
                          </label>
                          <input
                            type="date"
                            value={purchaseDate}
                            onChange={(e) => setPurchaseDate(e.target.value)}
                            className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            レシート合計 ({txCurrency})
                          </label>
                          <input
                            type="number"
                            value={receiptTotal}
                            onChange={(e) => setReceiptTotal(Number(e.target.value))}
                            className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                        <span className="text-slate-600">
                          レシート画像の保存設定:
                        </span>
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setReceiptVisibility('shared')}
                            className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                              receiptVisibility === 'shared'
                                ? 'bg-white text-teal-800 shadow-sm'
                                : 'text-slate-600'
                            }`}
                          >
                            家族で共有
                          </button>
                          <button
                            type="button"
                            onClick={() => setReceiptVisibility('personal')}
                            className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                              receiptVisibility === 'personal'
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600'
                            }`}
                          >
                            本人用（非公開）
                          </button>
                        </div>
                      </div>
                    </div>

                    {draftItems.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-slate-800">
                            抽出・編集品目 ({draftItems.length}件)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftItems([...draftItems, createEmptyDraft()])
                            }
                            className="min-h-[36px] px-3 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>品目を追加</span>
                          </button>
                        </div>

                        {draftItems.map((item) =>
                          renderItemRowEditor(item, draftItems, setDraftItems, false),
                        )}

                        <div className="flex items-center justify-between pt-2">
                          <span className="text-sm text-slate-600 tabular-nums">
                            品目合計:{' '}
                            <strong className="text-slate-900">
                              {formatMoney(
                                draftItems.reduce((s, i) => s + (i.totalPrice || 0), 0),
                                txCurrency,
                              )}
                            </strong>
                            {txCurrency !== baseCurrency && (
                              <span className="ml-2 text-xs text-slate-500">
                                (≈{' '}
                                {formatMoney(
                                  draftItems.reduce((s, i) => s + (i.totalPrice || 0), 0) *
                                    effectiveRate,
                                  baseCurrency,
                                )}
                                )
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              handleSubmitBatch(draftItems, {
                                storeName,
                                purchaseDate,
                                totalAmount: receiptTotal,
                                receiptVisibility,
                                files: savedFiles,
                              })
                            }
                            className="min-h-[48px] px-6 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
                          >
                            {submitting
                              ? '登録中...'
                              : `${draftItems.filter((i) => i.name.trim()).length}件をまとめて登録`}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: BARCODE + PACKAGE EXPIRATION OCR */}
          {activeTab === 'barcode' && (
            <div className="space-y-5 max-w-2xl mx-auto">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="JAN/EANバーコード番号 (例: 4902720118903)"
                    className="flex-1 min-w-[200px] min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm font-mono"
                  />
                  <button
                    type="button"
                    disabled={barcodeLoading}
                    onClick={() => handleBarcodeLookup()}
                    className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
                  >
                    {barcodeLoading ? '検索中...' : '商品検索'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      cameraMode === 'barcode' ? stopCamera() : startCamera('barcode')
                    }
                    className="min-h-[44px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{cameraMode === 'barcode' ? '停止' : 'カメラ読取'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>サンプルJAN:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBarcodeInput('4902720118903');
                      handleBarcodeLookup('4902720118903');
                    }}
                    className="px-2.5 py-1 bg-white border border-slate-200 hover:border-teal-500 rounded-lg font-mono cursor-pointer"
                  >
                    4902720118903 (牛乳)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBarcodeInput('3017620422003');
                      handleBarcodeLookup('3017620422003');
                    }}
                    className="px-2.5 py-1 bg-white border border-slate-200 hover:border-teal-500 rounded-lg font-mono cursor-pointer"
                  >
                    3017620422003 (OpenFoodFacts実検索)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBarcodeInput('4999999999999');
                      handleBarcodeLookup('4999999999999');
                    }}
                    className="px-2.5 py-1 bg-white border border-slate-200 hover:border-teal-500 rounded-lg font-mono cursor-pointer"
                  >
                    4999999999999 (未登録時の手入力)
                  </button>
                </div>
              </div>

              {cameraMode === 'barcode' && (
                <div className="bg-slate-900 rounded-2xl p-4 space-y-2">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full max-h-64 object-contain rounded-xl bg-black"
                  />
                  <p className="text-xs text-slate-300 text-center">
                    バーコードをカメラ枠内にかざしてください
                  </p>
                </div>
              )}

              {barcodeMessage && (
                <div className="p-3.5 bg-teal-50 border border-teal-200 rounded-xl text-sm text-teal-900">
                  {barcodeMessage}
                </div>
              )}

              {barcodeItem && (
                <div className="space-y-4">
                  {/* Package Expiration OCR Trigger */}
                  <div className="p-4 bg-white border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        商品パッケージから賞味期限を読み取る
                      </div>
                      <div className="text-xs text-slate-500">
                        パッケージ裏面の期限印字を撮影/選択すると日付を自動入力します
                      </div>
                    </div>
                    <label className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer shrink-0">
                      {expOcrLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4" />
                      )}
                      <span>{expOcrLoading ? '解析中...' : '期限印字を読み取る'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handlePackageExpirationUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {expOcrNote && (
                    <div className="p-3 bg-slate-100 rounded-xl text-xs text-slate-700">
                      {expOcrNote}
                    </div>
                  )}

                  {renderItemRowEditor(
                    barcodeItem,
                    [barcodeItem],
                    (updater) => {
                      const next =
                        typeof updater === 'function' ? updater([barcodeItem]) : updater;
                      setBarcodeItem(next[0] || null);
                    },
                    true,
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        handleSubmitBatch([barcodeItem], {
                          storeName: 'バーコード登録',
                          purchaseDate: new Date().toISOString().slice(0, 10),
                          totalAmount: barcodeItem.totalPrice,
                          receiptVisibility: group?.defaultSharing.receipt || 'shared',
                          files: [],
                          barcode: barcodeCode,
                        })
                      }
                      className="min-h-[48px] px-6 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
                    >
                      {submitting ? '登録中...' : 'この商品を登録する'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MANUAL ENTRY */}
          {activeTab === 'manual' && (
            <div className="space-y-4 max-w-3xl mx-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-white border border-slate-200 rounded-2xl">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    購入店舗（任意）
                  </label>
                  <input
                    type="text"
                    value={manualStore}
                    onChange={(e) => setManualStore(e.target.value)}
                    placeholder="例: ドラッグストア / 近所のスーパー"
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    購入日
                  </label>
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-800">
                  購入品リスト（品名入力で自動分類）
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFillManualSample}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                    <span>サンプル入力</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualItems([...manualItems, createEmptyDraft()])}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>行を追加</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {manualItems.map((item) =>
                  renderItemRowEditor(item, manualItems, setManualItems, true),
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-sm text-slate-600 tabular-nums">
                  合計:{' '}
                  <strong className="text-slate-900">
                    {formatMoney(
                      manualItems.reduce((s, i) => s + (i.totalPrice || 0), 0),
                      txCurrency,
                    )}
                  </strong>
                  {txCurrency !== baseCurrency && (
                    <span className="ml-2 text-xs text-slate-500">
                      (≈{' '}
                      {formatMoney(
                        manualItems.reduce((s, i) => s + (i.totalPrice || 0), 0) *
                          effectiveRate,
                        baseCurrency,
                      )}
                      )
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    handleSubmitBatch(manualItems, {
                      storeName: manualStore || '手入力購入',
                      purchaseDate: manualDate,
                      totalAmount: manualItems.reduce(
                        (s, i) => s + (i.totalPrice || 0),
                        0,
                      ),
                      receiptVisibility: group?.defaultSharing.receipt || 'shared',
                      files: [],
                    })
                  }
                  className="min-h-[48px] px-6 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {submitting ? '登録中...' : '購入品を登録する'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
