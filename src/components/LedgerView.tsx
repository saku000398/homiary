import React, { useEffect, useMemo, useState } from 'react';
import { Eye, FileText, Lock, Receipt, Users, X } from 'lucide-react';
import {
  api,
  fetchAuthenticatedFileUrl,
  formatQuantity,
  formatYen,
} from '../api';
import type {
  InventoryLot,
  ReceiptFileRef,
  ReceiptRecord,
  UserProfile,
} from '../types';

interface LedgerViewProps {
  user: UserProfile;
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  onRefresh: () => Promise<void>;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  user,
  items,
  receipts,
  onRefresh,
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [scopeFilter, setScopeFilter] = useState<'all' | 'shared' | 'personal'>('all');
  const [previewFile, setPreviewFile] = useState<{
    file: ReceiptFileRef;
    objectUrl: string;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [monthItems]);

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

  return (
    <div className="space-y-6">
      {/* Month & Visibility Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium text-slate-700">対象月</label>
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
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
          {(
            [
              { id: 'all', label: 'すべて' },
              { id: 'shared', label: '家族共有' },
              { id: 'personal', label: '本人用' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setScopeFilter(t.id)}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                scopeFilter === t.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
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
          <div className="text-xs text-slate-500">月間購入合計</div>
          <div className="mt-1 text-3xl font-bold text-slate-900 tabular-nums font-mono">
            {formatYen(totalSpend)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {monthItems.length}品目の記録
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs text-slate-500">家族共有の支出</div>
          <div className="mt-1 text-2xl font-bold text-teal-800 tabular-nums font-mono">
            {formatYen(sharedSpend)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs text-slate-500">本人用の支出</div>
          <div className="mt-1 text-2xl font-bold text-slate-800 tabular-nums font-mono">
            {formatYen(personalSpend)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Category Breakdown */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">カテゴリ別支出</h3>
          {categoryBreakdown.length === 0 ? (
            <p className="text-sm text-slate-500">この月の購入データはありません。</p>
          ) : (
            <div className="space-y-3.5">
              {categoryBreakdown.map((cat) => {
                const pct =
                  totalSpend > 0 ? Math.round((cat.total / totalSpend) * 100) : 0;
                return (
                  <div key={cat.name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-800">
                        {cat.name}{' '}
                        <span className="text-xs text-slate-400 font-normal">
                          · {cat.count}件
                        </span>
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatYen(cat.total)}{' '}
                        <span className="text-xs text-slate-500 font-normal">
                          ({pct}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-600 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Saved Receipts */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <h4 className="text-sm font-semibold text-slate-900">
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
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 shrink-0">
                        {formatYen(r.totalAmount)}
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
        </div>

        {/* Purchase Item Ledger Table */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">
            購入記録一覧（家計簿）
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
                        {item.unitPrice > 0 && ` (@${formatYen(item.unitPrice)})`}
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
                  <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 shrink-0">
                    {formatYen(item.totalPrice)}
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
    </div>
  );
};
