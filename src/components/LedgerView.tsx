import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  List,
  Lock,
  Loader2,
  PieChart,
  Receipt,
  Table2,
  Users,
  X,
} from 'lucide-react';
import {
  api,
  fetchAuthenticatedFileUrl,
  formatMoney,
  formatQuantity,
} from '../api';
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
import { getMessages } from '../i18n';
import type {
  CurrencyCode,
  FamilyGroup,
  InventoryLot,
  ReceiptFileRef,
  ReceiptRecord,
  UserProfile,
} from '../types';
import { ItemIcon } from './ItemIcon';

interface LedgerViewProps {
  user: UserProfile;
  group: FamilyGroup | null;
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  onRefresh: () => Promise<void>;
}

const CHART_COLORS = [
  '#0F766E',
  '#0369A1',
  '#D97706',
  '#4F46E5',
  '#BE185D',
  '#047857',
  '#475569',
];

function getWeekStartStr(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  const day = d.getDay();
  const diffToMon = (day + 6) % 7;
  d.setDate(d.getDate() - diffToMon);
  return d.toISOString().slice(0, 10);
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  user,
  group,
  items,
  receipts,
  onRefresh,
}) => {
  const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
  const t = getMessages(group?.language);

  const [selectedMonth, setSelectedMonth] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [scopeFilter, setScopeFilter] = useState<'all' | 'shared' | 'personal'>(
    'all',
  );
  const [categoryView, setCategoryView] = useState<'pie' | 'table' | 'list'>(
    'pie',
  );
  const [trendMode, setTrendMode] = useState<'weekly' | 'monthly'>('weekly');
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  const [previewFile, setPreviewFile] = useState<{
    file: ReceiptFileRef;
    objectUrl: string;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Google Sheets export state
  const [sheetsModalOpen, setSheetsModalOpen] = useState(false);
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

  useEffect(() => {
    return () => {
      if (previewFile?.objectUrl) {
        URL.revokeObjectURL(previewFile.objectUrl);
      }
    };
  }, [previewFile]);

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

  const scopedItems = useMemo(() => {
    return items.filter((item) => {
      if (scopeFilter !== 'all' && item.visibility !== scopeFilter) return false;
      return true;
    });
  }, [items, scopeFilter]);

  const monthItems = useMemo(() => {
    return scopedItems
      .filter((item) => item.purchaseDate.startsWith(selectedMonth))
      .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  }, [scopedItems, selectedMonth]);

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
      .map((entry, idx) => ({
        ...entry,
        color: CHART_COLORS[idx % CHART_COLORS.length],
        pct: totalSpend > 0 ? (entry.total / totalSpend) * 100 : 0,
      }));
  }, [monthItems, totalSpend]);

  // Weekly & Monthly Trend Data
  const trendData = useMemo(() => {
    if (trendMode === 'weekly') {
      const weeks: { key: string; label: string; total: number }[] = [];
      const today = new Date();
      for (let i = 7; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i * 7);
        const startStr = getWeekStartStr(d.toISOString().slice(0, 10));
        if (!weeks.some((w) => w.key === startStr)) {
          weeks.push({
            key: startStr,
            label: `${startStr.slice(5).replace('-', '/')}`,
            total: 0,
          });
        }
      }
      for (const item of scopedItems) {
        if (!item.purchaseDate) continue;
        const wk = getWeekStartStr(item.purchaseDate);
        const bucket = weeks.find((w) => w.key === wk);
        if (bucket) {
          bucket.total += item.totalPrice;
        }
      }
      return weeks;
    }

    // Monthly (last 6 months ending at selectedMonth)
    const [yStr, mStr] = selectedMonth.split('-');
    const baseY = Number(yStr) || new Date().getFullYear();
    const baseM = Number(mStr) || new Date().getMonth() + 1;
    const months: { key: string; label: string; total: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(baseY, baseM - 1 - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({
        key: ym,
        label: `${d.getMonth() + 1}月`,
        total: 0,
      });
    }
    for (const item of scopedItems) {
      if (!item.purchaseDate) continue;
      const ym = item.purchaseDate.slice(0, 7);
      const bucket = months.find((m) => m.key === ym);
      if (bucket) {
        bucket.total += item.totalPrice;
      }
    }
    return months;
  }, [scopedItems, trendMode, selectedMonth]);

  const maxTrendValue = useMemo(
    () => Math.max(1, ...trendData.map((d) => d.total)),
    [trendData],
  );

  const handleOpenFile = async (file: ReceiptFileRef) => {
    setError(null);
    setPreviewLoading(true);
    try {
      const objectUrl = await fetchAuthenticatedFileUrl(file.id);
      setPreviewFile({ file, objectUrl });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'レシート画像の読み込みに失敗しました',
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleToggleReceiptVisibility = async (r: ReceiptRecord) => {
    setError(null);
    try {
      await api.updateReceiptVisibility(
        r.id,
        r.visibility === 'shared' ? 'personal' : 'shared',
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '変更に失敗しました');
    }
  };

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
    categoryBreakdown: categoryBreakdown.map((c) => ({
      name: c.name,
      count: c.count,
      pct: c.pct,
      total: c.total,
    })),
    items: monthItems,
    receipts: monthReceipts,
  });

  const handleOpenSheetsModal = () => {
    setSheetsError(null);
    setExportResult(null);
    setConfirmReady(false);
    setExistingSheetTitle(null);
    setGoogleToken(getGoogleSheetsAccessToken());
    setGoogleEmail(getCurrentGoogleUser()?.email ?? null);
    setSheetsModalOpen(true);
  };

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
    if (!googleToken) {
      setSheetsError('先に Google アカウントでログインしてください。');
      return;
    }
    if (exportTarget === 'existing') {
      const id = extractSpreadsheetId(existingSheetInput);
      if (!id) {
        setSheetsError('有効な Google スプレッドシートの URL または ID を入力してください。');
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
          err instanceof Error ? err.message : 'スプレッドシート情報の取得に失敗しました',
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
        err instanceof Error ? err.message : 'スプレッドシートへの出力に失敗しました',
      );
    } finally {
      setExportingSheets(false);
    }
  };

  const handleDownloadCsv = () => {
    const header = [
      '購入日',
      '品目名',
      'カテゴリ',
      'サブカテゴリ',
      '数量',
      '単位',
      `合計(${baseCurrency})`,
      '元通貨',
      '元通貨金額',
      '共有設定',
      '登録者',
    ];
    const rows = monthItems.map((i) => [
      i.purchaseDate,
      `"${i.itemName.replace(/"/g, '""')}"`,
      `"${i.categoryName.replace(/"/g, '""')}"`,
      `"${i.subcategory.replace(/"/g, '""')}"`,
      String(i.initialQuantity),
      `"${i.unit.replace(/"/g, '""')}"`,
      String(i.totalPrice),
      i.currency || baseCurrency,
      String(i.originalTotalPrice ?? i.totalPrice),
      i.visibility === 'shared' ? '家族共有' : '本人用',
      `"${i.ownerName.replace(/"/g, '""')}"`,
    ]);
    const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kurashiko_${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Donut Chart geometry (circumference of r=72 is ~452.39)
  const radius = 72;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="space-y-6 pb-16 md:pb-6">
      {/* Month & Visibility Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="min-h-[42px] px-3.5 py-1.5 bg-white border border-slate-200 rounded-xl text-sm font-mono tabular-nums"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m.replace('-', '年')}月
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">
            {t.mainCurrencyLabel}: <strong className="text-slate-800">{baseCurrency}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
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
                onClick={() => setScopeFilter(tab.id)}
                className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                  scopeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleDownloadCsv}
            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 hover:border-teal-700 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-teal-700" />
            <span>CSV出力</span>
          </button>

          <button
            type="button"
            onClick={handleOpenSheetsModal}
            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 hover:border-teal-700 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>スプレッドシート出力</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Monthly Total KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs text-slate-500">
            {t.monthlyTotal} ({baseCurrency})
          </div>
          <div className="mt-1 text-3xl font-bold text-slate-900 tabular-nums font-mono">
            {formatMoney(totalSpend, baseCurrency)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {monthItems.length} {t.itemsCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs text-slate-500">{t.sharedSpend}</div>
          <div className="mt-1 text-2xl font-bold text-teal-800 tabular-nums font-mono">
            {formatMoney(sharedSpend, baseCurrency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs text-slate-500">{t.personalSpend}</div>
          <div className="mt-1 text-2xl font-bold text-slate-800 tabular-nums font-mono">
            {formatMoney(personalSpend, baseCurrency)}
          </div>
        </div>
      </div>

      {/* Category Analytics (Pie / Table / List) + Weekly/Monthly Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Category Breakdown Card */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              {t.categoryBreakdown}
            </h3>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  { id: 'pie', label: t.viewPie, Icon: PieChart },
                  { id: 'table', label: t.viewTable, Icon: Table2 },
                  { id: 'list', label: t.viewList, Icon: List },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategoryView(id)}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                    categoryView === id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {categoryBreakdown.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              この月の購入データはありません。
            </div>
          ) : categoryView === 'pie' ? (
            <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
              <div className="relative w-48 h-48 shrink-0">
                <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90">
                  {(() => {
                    let offset = 0;
                    return categoryBreakdown.map((cat) => {
                      const dash = (cat.pct / 100) * circumference;
                      const currentOffset = offset;
                      offset += dash;
                      const isHovered = hoveredSlice === cat.name;
                      return (
                        <circle
                          key={cat.name}
                          cx="100"
                          cy="100"
                          r={radius}
                          fill="transparent"
                          stroke={cat.color}
                          strokeWidth={isHovered ? 30 : 24}
                          strokeDasharray={`${dash} ${circumference}`}
                          strokeDashoffset={-currentOffset}
                          className="transition-all duration-150 cursor-pointer"
                          onMouseEnter={() => setHoveredSlice(cat.name)}
                          onMouseLeave={() => setHoveredSlice(null)}
                          onClick={() =>
                            setHoveredSlice(
                              hoveredSlice === cat.name ? null : cat.name,
                            )
                          }
                        />
                      );
                    });
                  })()}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                  <span className="text-[11px] text-slate-500 truncate max-w-full">
                    {hoveredSlice || '合計'}
                  </span>
                  <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                    {hoveredSlice
                      ? formatMoney(
                          categoryBreakdown.find((c) => c.name === hoveredSlice)
                            ?.total || 0,
                          baseCurrency,
                        )
                      : formatMoney(totalSpend, baseCurrency)}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2">
                {categoryBreakdown.map((cat) => (
                  <div
                    key={cat.name}
                    onMouseEnter={() => setHoveredSlice(cat.name)}
                    onMouseLeave={() => setHoveredSlice(null)}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors ${
                      hoveredSlice === cat.name ? 'bg-slate-50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="font-medium text-slate-800 truncate">
                        {cat.name}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-700 shrink-0">
                      {formatMoney(cat.total, baseCurrency)}{' '}
                      <span className="text-slate-400">
                        ({Math.round(cat.pct)}%)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : categoryView === 'table' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3 font-medium">カテゴリ</th>
                    <th className="py-2 px-3 font-medium text-right">件数</th>
                    <th className="py-2 px-3 font-medium text-right">割合</th>
                    <th className="py-2 pl-3 font-medium text-right">
                      合計 ({baseCurrency})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categoryBreakdown.map((cat) => (
                    <tr key={cat.name}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">
                        {cat.name}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {cat.count}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {cat.pct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatMoney(cat.total, baseCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3.5">
              {categoryBreakdown.map((cat) => (
                <div key={cat.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-800">
                      {cat.name}{' '}
                      <span className="text-xs text-slate-400 font-normal">
                        · {cat.count}件
                      </span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatMoney(cat.total, baseCurrency)}{' '}
                      <span className="text-xs text-slate-500 font-normal">
                        ({Math.round(cat.pct)}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round(cat.pct)}%`,
                        backgroundColor: cat.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Weekly / Monthly Spending Trend Card */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900 inline-flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-teal-700" />
                <span>{t.trendTitle}</span>
              </h3>
              <p className="text-xs text-slate-500">
                {hoveredTrendIdx !== null && trendData[hoveredTrendIdx]
                  ? `${trendData[hoveredTrendIdx].label}: ${formatMoney(trendData[hoveredTrendIdx].total, baseCurrency)}`
                  : `${trendMode === 'weekly' ? '直近8週間' : '直近6ヶ月間'}の推移 (${baseCurrency})`}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setTrendMode('weekly')}
                className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                  trendMode === 'weekly'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                {t.weeklyTrend}
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('monthly')}
                className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                  trendMode === 'monthly'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                {t.monthlyTrend}
              </button>
            </div>
          </div>

          <div className="flex-1 flex items-end gap-2 sm:gap-3 pt-6 pb-2 min-h-[210px] border-b border-slate-100">
            {trendData.map((bar, idx) => {
              const heightPct = Math.max(
                4,
                Math.round((bar.total / maxTrendValue) * 100),
              );
              const isHighlighted =
                hoveredTrendIdx === idx ||
                (trendMode === 'monthly' && bar.key === selectedMonth);
              return (
                <div
                  key={bar.key}
                  onMouseEnter={() => setHoveredTrendIdx(idx)}
                  onMouseLeave={() => setHoveredTrendIdx(null)}
                  onClick={() => {
                    if (trendMode === 'monthly') setSelectedMonth(bar.key);
                  }}
                  className="flex-1 flex flex-col items-center gap-2 h-full justify-end cursor-pointer group"
                >
                  <span className="text-[10px] font-mono tabular-nums text-slate-500 opacity-90 truncate max-w-full">
                    {bar.total > 0 ? formatMoney(bar.total, baseCurrency) : ''}
                  </span>
                  <div className="w-full max-w-[44px] h-36 flex items-end justify-center">
                    <div
                      className={`w-full rounded-t-lg transition-all duration-150 ${
                        bar.total === 0
                          ? 'bg-slate-100'
                          : isHighlighted
                            ? 'bg-teal-700'
                            : 'bg-teal-500/80 group-hover:bg-teal-700'
                      }`}
                      style={{ height: `${bar.total === 0 ? 4 : heightPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-slate-600 whitespace-nowrap">
                    {bar.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Purchase Ledger & Saved Receipts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Saved Receipts */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <h4 className="text-base font-semibold text-slate-900">
            保存されたレシート ({monthReceipts.length}件)
          </h4>
          {monthReceipts.length === 0 ? (
            <p className="text-xs text-slate-500">保存されたレシートはありません。</p>
          ) : (
            <div className="space-y-2.5">
              {monthReceipts.map((r) => (
                <div
                  key={r.id}
                  className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                        <Receipt className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span className="truncate">{r.storeName}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {r.purchaseDate} · {r.ownerName} · {r.itemIds.length}品目
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-bold text-slate-900">
                        {formatMoney(r.totalAmount, baseCurrency)}
                      </div>
                      {r.currency !== baseCurrency && (
                        <div className="text-[11px] text-slate-500">
                          元額 {formatMoney(r.originalTotalAmount, r.currency)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {r.files.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {r.files.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            disabled={previewLoading}
                            onClick={() => handleOpenFile(f)}
                            className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-300 hover:border-teal-600 rounded-lg text-xs text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            {f.mimeType === 'application/pdf' ? (
                              <FileText className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                            <span className="truncate max-w-[120px]">{f.fileName}</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">画像添付なし</span>
                    )}

                    {r.ownerId === user.id && (
                      <button
                        type="button"
                        onClick={() => handleToggleReceiptVisibility(r)}
                        className="min-h-[34px] px-2.5 py-1 text-xs text-slate-600 hover:bg-white border border-transparent hover:border-slate-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        {r.visibility === 'shared' ? (
                          <>
                            <Users className="w-3.5 h-3.5 text-teal-700" />
                            <span>共有</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            <span>本人用</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Purchase Item Ledger List */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">
            購入・支出記録一覧
          </h3>
          {monthItems.length === 0 ? (
            <p className="text-sm text-slate-500">購入記録がありません。</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {monthItems.map((item) => (
                <div
                  key={item.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ItemIcon
                      name={item.itemName}
                      categoryName={item.categoryName}
                      categoryKind={item.categoryKind}
                      subcategory={item.subcategory}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {item.itemName}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                        <span className="tabular-nums">{item.purchaseDate}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.categoryName} / {item.subcategory}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatQuantity(item.initialQuantity, item.unit)}
                        </span>
                        {!item.trackInventory && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-400">家計簿のみ</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{item.visibility === 'shared' ? '共有' : '本人用'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {formatMoney(item.totalPrice, baseCurrency)}
                    </div>
                    {item.currency !== baseCurrency && (
                      <div className="text-[11px] text-slate-500">
                        {formatMoney(item.originalTotalPrice, item.currency)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Authenticated File Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <span className="text-sm font-semibold text-slate-900 truncate">
                {previewFile.file.fileName}
              </span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewFile.objectUrl);
                  setPreviewFile(null);
                }}
                className="min-h-[40px] min-w-[40px] p-2 text-slate-500 hover:text-slate-900 rounded-xl inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 flex-1 overflow-auto bg-slate-50 flex items-center justify-center">
              {previewFile.file.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewFile.objectUrl}
                  title={previewFile.file.fileName}
                  className="w-full h-[70vh] rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewFile.objectUrl}
                  alt={previewFile.file.fileName}
                  className="max-h-[70vh] object-contain rounded-xl"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Google Sheets Monthly Export Modal */}
      {sheetsModalOpen && (
        <div
          onClick={() => setSheetsModalOpen(false)}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                <h3 className="text-base font-semibold text-slate-900">
                  月間データを Google スプレッドシートへ出力
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSheetsModalOpen(false)}
                aria-label="閉じる"
                className="min-h-[40px] min-w-[40px] p-2 text-slate-500 hover:text-slate-900 rounded-xl inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Target Summary */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 text-xs">
                <div className="font-semibold text-slate-900">
                  出力対象: {selectedMonth.replace('-', '年')}月（
                  {scopeFilter === 'all'
                    ? 'すべて'
                    : scopeFilter === 'shared'
                      ? '家族共有のみ'
                      : '本人用のみ'}
                  ）
                </div>
                <div className="text-slate-600 tabular-nums">
                  合計 {formatMoney(totalSpend, baseCurrency)} · 購入明細{' '}
                  {monthItems.length}件 · レシート {monthReceipts.length}件
                </div>
                <div className="text-slate-500">
                  作成されるシート: サマリー / 購入明細 / レシート一覧 の3タブ
                </div>
              </div>

              {sheetsError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
                  {sheetsError}
                </div>
              )}

              {/* Export Success View */}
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

              {/* Step 1: Google Sign-In */}
              {!googleToken ? (
                <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3 text-center">
                  <p className="text-xs text-slate-600">
                    出力先の Google アカウントでサインインしてください（トークンはブラウザのメモリ内のみに保持され保存されません）。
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

                  {/* Step 2: Target Choice */}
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

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSheetsModalOpen(false)}
                          className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          disabled={checkingExisting}
                          onClick={handlePrepareConfirm}
                          className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {checkingExisting && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>確認画面へ進む</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* MANDATORY Explicit User Confirmation Dialog Step */
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
                      <div className="text-sm font-semibold text-amber-950">
                        {exportTarget === 'new'
                          ? '新しい Google スプレッドシートを作成して出力しますか？'
                          : `既存のスプレッドシート「${existingSheetTitle}」を更新しますか？`}
                      </div>
                      <p className="text-xs text-amber-900 leading-relaxed">
                        {exportTarget === 'new'
                          ? `「Kurashiko 家計簿 ${selectedMonth} (${group?.name || '家族'})」を新規作成し、${monthItems.length}件の購入明細と${monthReceipts.length}件のレシート情報を書き込みます。`
                          : `対象シート内の「サマリー_${selectedMonth}」「購入明細_${selectedMonth}」「レシート_${selectedMonth}」タブを作成または上書き更新します（既存タブに同名がある場合は内容が置き換わります）。`}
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

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>手元用バックアップが必要な場合:</span>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="text-teal-700 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSVダウンロード</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
