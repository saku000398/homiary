import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Package,
} from 'lucide-react';
import { formatMoney } from '../api';
import {
  createAndExportMonthlySpreadsheet,
  exportToExistingSpreadsheet,
  extractSpreadsheetId,
  fetchSpreadsheetMeta,
  getCurrentGoogleUser,
  getGoogleSheetsAccessToken,
  initGoogleSheetsAuth,
  signInGoogleSheets,
  signOutGoogleSheets,
  type ExportResult,
  type MonthlyExportPayload,
} from '../googleSheets';
import type {
  CurrencyCode,
  FamilyGroup,
  InventoryLot,
  ReceiptRecord,
} from '../../../core/types';

interface DataExportPanelProps {
  group: FamilyGroup | null;
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  initialMonth?: string;
  initialScope?: 'all' | 'shared' | 'personal';
}

export const DataExportPanel: React.FC<DataExportPanelProps> = ({
  group,
  items,
  receipts,
  initialMonth,
  initialScope = 'all',
}) => {
  const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';

  const [selectedMonth, setSelectedMonth] = useState(
    () => initialMonth || new Date().toISOString().slice(0, 7),
  );
  const [scopeFilter, setScopeFilter] = useState<'all' | 'shared' | 'personal'>(
    initialScope,
  );

  // Google Sheets state
  const [googleToken, setGoogleToken] = useState<string | null>(() =>
    getGoogleSheetsAccessToken(),
  );
  const [googleEmail, setGoogleEmail] = useState<string | null>(
    () => getCurrentGoogleUser()?.email ?? null,
  );
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [exportTarget, setExportTarget] = useState<'new' | 'existing'>('new');
  const [existingSheetInput, setExistingSheetInput] = useState('');
  const [existingSheetTitle, setExistingSheetTitle] = useState<string | null>(null);
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [confirmReady, setConfirmReady] = useState(false);
  const [exportingSheets, setExportingSheets] = useState(false);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [sheetsError, setSheetsError] = useState<string | null>(null);
  const [copiedSheetUrl, setCopiedSheetUrl] = useState(false);
  const [csvFeedback, setCsvFeedback] = useState<string | null>(null);

  useEffect(() => {
    const unsub = initGoogleSheetsAuth(
      (gUser, token) => {
        setGoogleToken(token);
        setGoogleEmail(gUser.email);
      },
      () => {
        setGoogleToken(getGoogleSheetsAccessToken());
        setGoogleEmail(getCurrentGoogleUser()?.email ?? null);
      },
    );
    return () => unsub();
  }, []);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([new Date().toISOString().slice(0, 7)]);
    for (const item of items) {
      if (item.purchaseDate) set.add(item.purchaseDate.slice(0, 7));
    }
    for (const r of receipts) {
      if (r.purchaseDate) set.add(r.purchaseDate.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items, receipts]);

  const monthItems = useMemo(() => {
    return items
      .filter((item) => {
        if (!item.purchaseDate.startsWith(selectedMonth)) return false;
        if (scopeFilter !== 'all' && item.visibility !== scopeFilter) return false;
        return true;
      })
      .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  }, [items, selectedMonth, scopeFilter]);

  const monthReceipts = useMemo(() => {
    return receipts.filter((r) => {
      if (!r.purchaseDate.startsWith(selectedMonth)) return false;
      if (scopeFilter !== 'all' && r.visibility !== scopeFilter) return false;
      return true;
    });
  }, [receipts, selectedMonth, scopeFilter]);

  const totalSpend = useMemo(
    () => monthItems.reduce((sum, i) => sum + i.totalPrice, 0),
    [monthItems],
  );
  const sharedSpend = useMemo(
    () =>
      monthItems
        .filter((i) => i.visibility === 'shared')
        .reduce((sum, i) => sum + i.totalPrice, 0),
    [monthItems],
  );
  const personalSpend = useMemo(
    () =>
      monthItems
        .filter((i) => i.visibility === 'personal')
        .reduce((sum, i) => sum + i.totalPrice, 0),
    [monthItems],
  );

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; total: number; count: number }>();
    for (const item of monthItems) {
      const prev = map.get(item.categoryName) || {
        name: item.categoryName,
        total: 0,
        count: 0,
      };
      prev.total += item.totalPrice;
      prev.count += 1;
      map.set(item.categoryName, prev);
    }
    return Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .map((c) => ({
        ...c,
        pct: totalSpend > 0 ? (c.total / totalSpend) * 100 : 0,
      }));
  }, [monthItems, totalSpend]);

  const trackedInventory = useMemo(
    () => items.filter((i) => i.trackInventory && i.remainingQuantity > 0),
    [items],
  );

  const buildExportPayload = (): MonthlyExportPayload => ({
    groupName: group?.name || 'マイ家計簿',
    month: selectedMonth,
    scopeLabel:
      scopeFilter === 'all'
        ? 'すべて'
        : scopeFilter === 'shared'
          ? '家族共有のみ'
          : '本人用のみ',
    baseCurrency,
    totalSpend,
    sharedSpend,
    personalSpend,
    categoryBreakdown,
    items: monthItems,
    receipts: monthReceipts,
  });

  const handleGoogleSignIn = async () => {
    setGoogleSigningIn(true);
    setSheetsError(null);
    try {
      const res = await signInGoogleSheets();
      setGoogleToken(res.accessToken);
      setGoogleEmail(res.user.email);
    } catch (err) {
      setSheetsError(
        err instanceof Error ? err.message : 'Google ログインに失敗しました',
      );
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleSheets();
    setGoogleToken(null);
    setGoogleEmail(null);
    setConfirmReady(false);
  };

  const handlePrepareConfirm = async () => {
    setSheetsError(null);
    setExportResult(null);
    if (!googleToken) {
      setSheetsError('先に Google アカウントでサインインしてください。');
      return;
    }
    if (exportTarget === 'existing') {
      const id = extractSpreadsheetId(existingSheetInput);
      if (!id) {
        setSheetsError(
          '有効な Google スプレッドシートの URL または ID を入力してください。',
        );
        return;
      }
      setCheckingExisting(true);
      try {
        const meta = await fetchSpreadsheetMeta(googleToken, id);
        setExistingSheetTitle(meta.title);
        setConfirmReady(true);
      } catch (err) {
        setGoogleToken(getGoogleSheetsAccessToken());
        setSheetsError(
          err instanceof Error
            ? err.message
            : 'スプレッドシート情報の取得に失敗しました',
        );
      } finally {
        setCheckingExisting(false);
      }
      return;
    }
    setConfirmReady(true);
  };

  const handleExecuteSheetsExport = async () => {
    if (!googleToken) return;
    setExportingSheets(true);
    setSheetsError(null);
    try {
      const payload = buildExportPayload();
      let res: ExportResult;
      if (exportTarget === 'existing') {
        const id = extractSpreadsheetId(existingSheetInput);
        if (!id) throw new Error('スプレッドシート ID が不正です。');
        res = await exportToExistingSpreadsheet(googleToken, id, payload);
      } else {
        res = await createAndExportMonthlySpreadsheet(googleToken, payload);
      }
      setExportResult(res);
      setConfirmReady(false);
    } catch (err) {
      setGoogleToken(getGoogleSheetsAccessToken());
      setSheetsError(
        err instanceof Error
          ? err.message
          : 'スプレッドシートへの出力に失敗しました',
      );
    } finally {
      setExportingSheets(false);
    }
  };

  const escapeCsv = (val: string | number) =>
    `"${String(val).replace(/"/g, '""')}"`;

  const triggerCsvDownload = (fileName: string, rows: (string | number)[][]) => {
    const csv =
      '\uFEFF' + rows.map((row) => row.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadMonthlyCsv = () => {
    const header = [
      '購入日',
      '品目名',
      'カテゴリ',
      'サブカテゴリ',
      '数量',
      '単位',
      `単価(${baseCurrency})`,
      `合計(${baseCurrency})`,
      '元通貨',
      '元通貨金額',
      '共有設定',
      '登録者',
      '在庫管理',
    ];
    const rows: (string | number)[][] = [
      header,
      ...monthItems.map((i) => [
        i.purchaseDate,
        i.itemName,
        i.categoryName,
        i.subcategory,
        i.initialQuantity,
        i.unit,
        i.unitPrice,
        i.totalPrice,
        i.currency || baseCurrency,
        i.originalTotalPrice ?? i.totalPrice,
        i.visibility === 'shared' ? '家族共有' : '本人用',
        i.ownerName,
        i.trackInventory ? 'あり' : '家計簿のみ',
      ]),
    ];
    triggerCsvDownload(`kurashiko_ledger_${selectedMonth}.csv`, rows);
    setCsvFeedback(
      `${selectedMonth.replace('-', '年')}月の購入明細 CSV（${monthItems.length}件）をダウンロードしました。`,
    );
  };

  const handleDownloadInventoryCsv = () => {
    const header = [
      '品目名',
      'カテゴリ',
      'サブカテゴリ',
      '残数',
      '購入時数量',
      '単位',
      '購入日',
      '賞味期限',
      '共有設定',
      '登録者',
    ];
    const rows: (string | number)[][] = [
      header,
      ...trackedInventory.map((i) => [
        i.itemName,
        i.categoryName,
        i.subcategory,
        i.remainingQuantity,
        i.initialQuantity,
        i.unit,
        i.purchaseDate,
        i.expirationDate || '',
        i.visibility === 'shared' ? '家族共有' : '本人用',
        i.ownerName,
      ]),
    ];
    triggerCsvDownload(
      `kurashiko_inventory_${new Date().toISOString().slice(0, 10)}.csv`,
      rows,
    );
    setCsvFeedback(
      `現在の在庫一覧 CSV（${trackedInventory.length}件）をダウンロードしました。`,
    );
  };

  return (
    <div className="space-y-5">
      {/* Month & Scope Filter */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              出力対象月・範囲の選択
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              対象合計: {formatMoney(totalSpend, baseCurrency)} · 購入明細{' '}
              {monthItems.length}件 · レシート {monthReceipts.length}件
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value);
                setConfirmReady(false);
                setExportResult(null);
              }}
              className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm font-mono tabular-nums"
            >
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m.replace('-', '年')}月
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  { id: 'all', label: 'すべて' },
                  { id: 'shared', label: '家族共有' },
                  { id: 'personal', label: '本人用' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setScopeFilter(tab.id);
                    setConfirmReady(false);
                  }}
                  className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                    scopeFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* CSV Export Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
            <Download className="w-4 h-4 text-teal-700" />
            <span>CSV ファイル出力</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Excel・Numbers 等で文字化けしない UTF-8（BOM付き）形式で即座にダウンロードします。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleDownloadMonthlyCsv}
            className="min-h-[48px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>
              {selectedMonth.replace('-', '年')}月の家計簿CSVを出力 ({monthItems.length}件)
            </span>
          </button>

          <button
            type="button"
            onClick={handleDownloadInventoryCsv}
            className="min-h-[48px] px-4 py-2.5 bg-white border border-slate-300 hover:border-teal-700 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Package className="w-4 h-4 text-teal-700" />
            <span>現在の在庫一覧CSVを出力 ({trackedInventory.length}件)</span>
          </button>
        </div>

        {csvFeedback && (
          <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900">
            {csvFeedback}
          </div>
        )}
      </div>

      {/* Google Sheets Export Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>Google スプレッドシートへ出力</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            対象月の「サマリー」「購入明細」「レシート一覧」の3タブを Google スプレッドシートへ直接書き出します。
          </p>
        </div>

        {sheetsError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
            {sheetsError}
          </div>
        )}

        {exportResult && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
              <Check className="w-4 h-4 shrink-0" />
              <span>
                {exportResult.mode === 'created'
                  ? 'Google スプレッドシートを作成しました'
                  : 'Google スプレッドシートを更新しました'}
              </span>
            </div>
            <div className="text-xs text-emerald-800">
              ファイル名: <strong>{exportResult.title}</strong>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={exportResult.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>スプレッドシートを開く</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard
                    ?.writeText(exportResult.spreadsheetUrl)
                    .catch(() => {});
                  setCopiedSheetUrl(true);
                  setTimeout(() => setCopiedSheetUrl(false), 1800);
                }}
                className="min-h-[40px] px-3 py-2 bg-white border border-emerald-300 text-emerald-900 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedSheetUrl ? 'コピー完了' : 'URLをコピー'}</span>
              </button>
            </div>
          </div>
        )}

        {!googleToken ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-center">
            <p className="text-xs text-slate-600">
              出力先の Google アカウントでサインインしてください（アクセストークンはメモリ内のみに保持され保存されません）。
            </p>
            <div className="flex justify-center">
              <button
                type="button"
                disabled={googleSigningIn}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center gap-3 min-h-[44px] px-4 py-2 bg-white hover:bg-slate-50 border border-[#747775] rounded-full text-[#1f1f1f] text-sm font-medium shadow-sm cursor-pointer disabled:opacity-60"
              >
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="w-5 h-5 shrink-0"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>
                  {googleSigningIn ? 'サインイン中...' : 'Sign in with Google'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-slate-700 truncate">
                連携中 Google: <strong>{googleEmail || '認証済み'}</strong>
              </span>
              <button
                type="button"
                onClick={handleGoogleSignOut}
                className="text-slate-500 hover:text-slate-900 shrink-0 ml-2 cursor-pointer"
              >
                アカウント切替
              </button>
            </div>

            {!confirmReady ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExportTarget('new');
                      setSheetsError(null);
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      exportTarget === 'new'
                        ? 'bg-teal-50 border-teal-700 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    新規スプレッドシート作成
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportTarget('existing');
                      setSheetsError(null);
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      exportTarget === 'existing'
                        ? 'bg-teal-50 border-teal-700 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    既存シートに追加・更新
                  </button>
                </div>

                {exportTarget === 'existing' && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-600">
                      スプレッドシートの URL または ID
                    </label>
                    <input
                      type="text"
                      value={existingSheetInput}
                      onChange={(e) => setExistingSheetInput(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-mono"
                    />
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={checkingExisting}
                    onClick={handlePrepareConfirm}
                    className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {checkingExisting && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>出力内容を確認する</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Mandatory User Confirmation Step */
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
                <div className="text-sm font-semibold text-amber-950">
                  {exportTarget === 'new'
                    ? '新しい Google スプレッドシートを作成して出力しますか？'
                    : `既存のスプレッドシート「${existingSheetTitle}」を更新しますか？`}
                </div>
                <p className="text-xs text-amber-900 leading-relaxed">
                  {exportTarget === 'new'
                    ? `「Kurashiko 家計簿 ${selectedMonth} (${group?.name || '家族'})」を新規作成し、${monthItems.length}件の購入明細と${monthReceipts.length}件のレシート情報を書き込みます。`
                    : `対象シート内の「サマリー_${selectedMonth}」「購入明細_${selectedMonth}」「レシート_${selectedMonth}」タブを作成または上書き更新します。`}
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={exportingSheets}
                    onClick={() => setConfirmReady(false)}
                    className="min-h-[40px] px-4 py-1.5 bg-white border border-slate-300 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    disabled={exportingSheets}
                    onClick={handleExecuteSheetsExport}
                    className="min-h-[40px] px-5 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {exportingSheets && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>
                      {exportingSheets ? '出力中...' : '確認して出力する'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
