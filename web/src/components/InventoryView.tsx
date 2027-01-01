import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChefHat,
  ChevronRight,
  Clock,
  Edit3,
  History,
  Lock,
  Minus,
  Search,
  ShoppingCart,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api, formatMoney, formatQuantity } from '../api';
import { getMessages } from '../i18n';
import type {
  AppLanguage,
  CategoryDef,
  CurrencyCode,
  FamilyGroup,
  InventoryLot,
  NotificationItem,
  UserProfile,
} from '../../../core/types';
import {
  formatSimpleQuantity,
  getSimplifiedItemMetrics,
} from '../utils/itemDisplay';
import { ItemIcon } from './ItemIcon';

interface InventoryViewProps {
  appLanguage?: AppLanguage;
  user: UserProfile;
  group: FamilyGroup | null;
  categories: CategoryDef[];
  items: InventoryLot[];
  notifications: NotificationItem[];
  onRefresh: () => Promise<void>;
  onOpenScanner: () => void;
  onOpenRecipes?: (preselectedNames?: string[]) => void;
}

function getDaysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function formatRelativeTime(iso: string): string {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'たった今';
  if (diffMin < 60) return `${diffMin}分前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}時間前`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}日前`;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  appLanguage,
  user,
  group,
  categories,
  items,
  notifications,
  onRefresh,
  onOpenScanner,
  onOpenRecipes,
}) => {
  const [displayMode, setDisplayMode] = useState<'simple' | 'detailed'>('simple');
  const [filterKind, setFilterKind] = useState<
    'all' | 'food' | 'daily' | 'alerts' | 'empty'
  >('all');
  const [groupByItem, setGroupByItem] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<
    Record<string, boolean>
  >({});
  const [customUseLotId, setCustomUseLotId] = useState<string | null>(null);
  const [customUseAmount, setCustomUseAmount] = useState('0.5');
  const [customUseNote, setCustomUseNote] = useState('');
  const [editingLot, setEditingLot] = useState<InventoryLot | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [shoppingAddedId, setShoppingAddedId] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackInfo, setFeedbackInfo] = useState<string | null>(null);

  // Detail modal state (stores live lot IDs so refreshes update modal in place)
  const [detailTarget, setDetailTarget] = useState<{
    title: string;
    lotIds: string[];
  } | null>(null);

  const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
  const t = getMessages(appLanguage || group?.language);

  const trackedItems = useMemo(
    () => items.filter((item) => item.trackInventory),
    [items],
  );

  const alertItemIds = useMemo(
    () => new Set(notifications.map((n) => n.itemId)),
    [notifications],
  );

  const filteredLots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return trackedItems
      .filter((item) => {
        if (filterKind === 'empty') {
          if (item.remainingQuantity > 0) return false;
        } else {
          if (item.remainingQuantity <= 0) return false;
          if (filterKind === 'food' && item.categoryKind !== 'food') return false;
          if (filterKind === 'daily' && item.categoryKind !== 'daily') return false;
          if (filterKind === 'alerts' && !alertItemIds.has(item.id)) return false;
        }
        if (q) {
          const metrics = getSimplifiedItemMetrics(item);
          const hay =
            `${item.itemName} ${metrics.simpleName} ${item.categoryName} ${item.subcategory}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.expirationDate && b.expirationDate) {
          return a.expirationDate.localeCompare(b.expirationDate);
        }
        if (a.expirationDate) return -1;
        if (b.expirationDate) return 1;
        return a.purchaseDate.localeCompare(b.purchaseDate);
      });
  }, [trackedItems, filterKind, searchQuery, alertItemIds]);

  // Simple View groups: collapse brands/prefixes (e.g. 北海道おいしい牛乳 + 北海道ジャージー牛乳 -> 牛乳 2L)
  const simpleEntries = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        simpleName: string;
        displayUnit: string;
        totalDisplayQty: number;
        reduceStepDisplay: number;
        reduceStepLabel: string;
        lots: InventoryLot[];
      }
    >();

    for (const lot of filteredLots) {
      const m = getSimplifiedItemMetrics(lot);
      const key = `${m.simpleName}__${m.displayUnit}`;
      const existing = map.get(key);
      if (existing) {
        existing.totalDisplayQty =
          Math.round((existing.totalDisplayQty + m.displayQty) * 1000) / 1000;
        existing.lots.push(lot);
      } else {
        map.set(key, {
          key,
          simpleName: m.simpleName,
          displayUnit: m.displayUnit,
          totalDisplayQty: m.displayQty,
          reduceStepDisplay: m.reduceStepDisplay,
          reduceStepLabel: m.reduceStepLabel,
          lots: [lot],
        });
      }
    }
    return Array.from(map.values());
  }, [filteredLots]);

  // Detailed View groups by exact itemName + unit
  const groupedEntries = useMemo(() => {
    const map = new Map<string, InventoryLot[]>();
    for (const lot of filteredLots) {
      const key = `${lot.itemName}__${lot.unit}__${lot.categoryId}`;
      const list = map.get(key) || [];
      list.push(lot);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([key, lots]) => {
      const totalRemaining = lots.reduce((sum, l) => sum + l.remainingQuantity, 0);
      return {
        key,
        primary: lots[0],
        lots,
        totalRemaining,
      };
    });
  }, [filteredLots]);

  const activeFoodCount = trackedItems.filter(
    (i) => i.remainingQuantity > 0 && i.categoryKind === 'food',
  ).length;
  const activeDailyCount = trackedItems.filter(
    (i) => i.remainingQuantity > 0 && i.categoryKind === 'daily',
  ).length;

  const liveDetailLots = useMemo(() => {
    if (!detailTarget) return [];
    const idSet = new Set(detailTarget.lotIds);
    return items.filter((i) => idSet.has(i.id));
  }, [detailTarget, items]);

  const handleQuickUse = async (
    lot: InventoryLot,
    amount: number,
    note?: string,
  ) => {
    setFeedbackError(null);
    setBusyId(lot.id);
    try {
      const res = await api.useItem(lot.id, amount, note);
      if (res.autoAddedShoppingItem) {
        setFeedbackInfo(
          `「${res.autoAddedShoppingItem.itemName}」の在庫が少なくなったため、${
            res.autoAddedShoppingItem.visibility === 'shared' ? '共有' : '自分用'
          }の買い物リストへ自動追加しました。`,
        );
      } else if (res.triggeredPrediction) {
        setFeedbackInfo(
          `${res.triggeredPrediction.itemName}: ${res.triggeredPrediction.message}`,
        );
      }
      await onRefresh();
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '更新に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleSimpleReduce = async (
    e: React.MouseEvent,
    entry: (typeof simpleEntries)[number],
  ) => {
    e.stopPropagation();
    if (filterKind === 'empty') {
      const lot = entry.lots[0];
      if (!lot) return;
      await handleQuickUse(lot, -1, '1つ戻す');
      return;
    }

    const activeLot =
      entry.lots.find((l) => l.remainingQuantity > 0) || entry.lots[0];
    if (!activeLot) return;

    const metrics = getSimplifiedItemMetrics(activeLot);
    const deltaInLotUnit =
      metrics.lotUnitToDisplayFactor > 0
        ? entry.reduceStepDisplay / metrics.lotUnitToDisplayFactor
        : entry.reduceStepDisplay;
    const clampedDelta = Math.min(
      activeLot.remainingQuantity,
      Math.round(deltaInLotUnit * 1000) / 1000,
    );
    await handleQuickUse(
      activeLot,
      clampedDelta > 0 ? clampedDelta : activeLot.remainingQuantity,
      `簡易表示 (${entry.reduceStepLabel})`,
    );
  };

  const handleCustomUseSubmit = async (lot: InventoryLot) => {
    const val = Number(customUseAmount);
    if (!Number.isFinite(val) || val <= 0) {
      setFeedbackError('0より大きい数量を入力してください。');
      return;
    }
    await handleQuickUse(lot, val, customUseNote || `${val}${lot.unit}使用`);
    setCustomUseLotId(null);
    setCustomUseNote('');
  };

  const handleToggleVisibility = async (lot: InventoryLot) => {
    setFeedbackError(null);
    setBusyId(lot.id);
    try {
      await api.updateItem(lot.id, {
        visibility: lot.visibility === 'shared' ? 'personal' : 'shared',
      });
      await onRefresh();
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : '共有設定の変更に失敗しました',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLot) return;
    setFeedbackError(null);
    setBusyId(editingLot.id);
    try {
      const res = await api.updateItem(editingLot.id, {
        itemName: editingLot.itemName,
        categoryId: editingLot.categoryId,
        subcategory: editingLot.subcategory,
        remainingQuantity: editingLot.remainingQuantity,
        unit: editingLot.unit,
        expirationDate: editingLot.expirationDate || null,
        visibility: editingLot.visibility,
        alertThreshold: editingLot.alertThreshold,
      });
      if (res.autoAddedShoppingItem) {
        setFeedbackInfo(
          `「${res.autoAddedShoppingItem.itemName}」の在庫が少なくなったため、${
            res.autoAddedShoppingItem.visibility === 'shared' ? '共有' : '自分用'
          }の買い物リストへ自動追加しました。`,
        );
      }
      setEditingLot(null);
      await onRefresh();
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setFeedbackError(null);
    setBusyId(id);
    try {
      await api.deleteItem(id);
      setConfirmDeleteId(null);
      if (detailTarget && detailTarget.lotIds.length <= 1) {
        setDetailTarget(null);
      }
      await onRefresh();
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '削除に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddToShopping = async (lot: InventoryLot) => {
    setFeedbackError(null);
    setBusyId(lot.id);
    try {
      await api.addShoppingItem({
        itemName: lot.itemName,
        quantity: 1,
        unit: lot.unit === 'g' || lot.unit === 'ml' ? '個' : lot.unit,
        categoryKind: lot.categoryKind,
        note: '在庫から補充リストへ追加',
        visibility: lot.visibility === 'shared' && group ? 'shared' : 'personal',
        sourceItemId: lot.id,
      });
      setShoppingAddedId(lot.id);
      await onRefresh();
      setTimeout(() => setShoppingAddedId(null), 2000);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '買い物リスト追加に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const renderQuickButtons = (lot: InventoryLot) => {
    if (lot.remainingQuantity <= 0) {
      return (
        <button
          type="button"
          disabled={busyId === lot.id}
          onClick={() => handleQuickUse(lot, -1, '1つ戻す')}
          className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
        >
          +1戻す
        </button>
      );
    }

    const isWeight = lot.unit === 'g' || lot.unit === 'ml';
    const presets = isWeight
      ? [
          { label: `-50${lot.unit}`, amount: 50 },
          { label: `-100${lot.unit}`, amount: 100 },
          { label: `使い切り`, amount: lot.remainingQuantity },
        ]
      : lot.categoryKind === 'food'
        ? [
            { label: '1/4使用', amount: 0.25 },
            { label: '1/2使用', amount: 0.5 },
            { label: '1使用', amount: 1 },
          ]
        : [
            { label: '1使用', amount: 1 },
            { label: '使い切り', amount: lot.remainingQuantity },
          ];

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            disabled={busyId === lot.id}
            onClick={() =>
              handleQuickUse(
                lot,
                Math.min(p.amount, lot.remainingQuantity),
                p.label,
              )
            }
            className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setCustomUseLotId(customUseLotId === lot.id ? null : lot.id);
            setCustomUseAmount(isWeight ? '100' : '0.25');
          }}
          className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
        >
          指定量
        </button>
      </div>
    );
  };

  /**
   * Renders a lot inside either Detailed List (hideMeta=true so category/owner/sharing stay hidden)
   * or inside the Detail Modal (hideMeta=false so all metadata & history are visible).
   */
  const renderLotRow = (
    lot: InventoryLot,
    nested = false,
    hideMeta = true,
  ) => {
    const daysLeft = getDaysUntil(lot.expirationDate);
    const defaultFoodDays = group?.defaultAlerts.foodExpiryDays ?? 3;
    const defaultDailyMin = group?.defaultAlerts.dailyMinQty ?? 1;

    const isExpiring =
      lot.categoryKind === 'food' &&
      daysLeft !== null &&
      daysLeft <= (lot.alertThreshold ?? defaultFoodDays) &&
      lot.remainingQuantity > 0;

    const isLowStock =
      lot.categoryKind === 'daily' &&
      lot.remainingQuantity <= (lot.alertThreshold ?? defaultDailyMin) &&
      lot.remainingQuantity > 0;

    const showHistory = Boolean(expandedHistoryIds[lot.id]);

    return (
      <div
        key={lot.id}
        className={`${
          nested
            ? 'pt-3 mt-3 border-t border-slate-100'
            : 'bg-white border border-slate-200 rounded-2xl p-4 sm:p-5'
        } space-y-3`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {(!nested || !hideMeta) && (
              <ItemIcon
                name={lot.itemName}
                categoryName={lot.categoryName}
                categoryKind={lot.categoryKind}
                subcategory={lot.subcategory}
                size="md"
              />
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                {(!nested || !hideMeta) && (
                  <h3
                    onClick={() => {
                      if (hideMeta) {
                        setDetailTarget({ title: lot.itemName, lotIds: [lot.id] });
                      }
                    }}
                    className={`text-base font-semibold text-slate-900 truncate ${
                      hideMeta ? 'cursor-pointer hover:text-teal-700' : ''
                    }`}
                  >
                    {lot.itemName}
                  </h3>
                )}
                {nested && hideMeta && (
                  <span className="text-sm font-medium text-slate-800 tabular-nums">
                    購入日 {lot.purchaseDate}
                  </span>
                )}
              </div>

            {/* Category, Owner, Visibility are ONLY rendered inside the Detail Modal (hideMeta === false) */}
            {!hideMeta && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span>{lot.categoryName}</span>
                <span aria-hidden="true">·</span>
                <span>{lot.subcategory}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">購入 {lot.purchaseDate}</span>
                <span aria-hidden="true">·</span>
                <span>登録: {lot.ownerName}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  {lot.visibility === 'shared' ? (
                    <>
                      <Users className="w-3.5 h-3.5 text-teal-700" />
                      <span>グループ共有</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      <span>本人用</span>
                    </>
                  )}
                </span>
                {lot.totalPrice > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums font-mono">
                      {formatMoney(lot.totalPrice, baseCurrency)}
                      {lot.currency &&
                        lot.currency !== baseCurrency &&
                        lot.originalTotalPrice > 0 && (
                          <span className="text-slate-400 ml-1">
                            ({formatMoney(lot.originalTotalPrice, lot.currency)})
                          </span>
                        )}
                    </span>
                  </>
                )}
              </div>
            )}

            {/* Explicit Expiry / Low Stock State Label */}
            {(lot.expirationDate || isLowStock) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs font-medium">
                {lot.expirationDate && (
                  <span
                    className={`inline-flex items-center gap-1 tabular-nums ${
                      isExpiring
                        ? daysLeft !== null && daysLeft <= 1
                          ? 'text-rose-700'
                          : 'text-amber-700'
                        : 'text-slate-600'
                    }`}
                  >
                    {isExpiring ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    )}
                    <span>
                      賞味期限 {lot.expirationDate}
                      {daysLeft !== null &&
                        (daysLeft < 0
                          ? `（${Math.abs(daysLeft)}日超過）`
                          : daysLeft === 0
                            ? '（本日まで）'
                            : `（あと${daysLeft}日）`)}
                    </span>
                  </span>
                )}
                {isLowStock && (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>残少アラート対象</span>
                  </span>
                )}
              </div>
            )}
            </div>
          </div>

          <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
            <div className="text-xl font-bold text-slate-900 tabular-nums font-mono">
              {formatQuantity(lot.remainingQuantity, lot.unit)}
            </div>
            <div className="text-[11px] text-slate-400 tabular-nums">
              購入時 {formatQuantity(lot.initialQuantity, lot.unit)}
            </div>
          </div>
        </div>

        {/* Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
          {renderQuickButtons(lot)}

          <div className="flex items-center gap-1 self-end sm:self-auto">
            {hideMeta ? (
              <>
                <button
                  type="button"
                  disabled={busyId === lot.id}
                  onClick={() => handleAddToShopping(lot)}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>{shoppingAddedId === lot.id ? '追加済' : '買い物'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDetailTarget({ title: lot.itemName, lotIds: [lot.id] })
                  }
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>詳細</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyId === lot.id}
                  onClick={() => handleAddToShopping(lot)}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>{shoppingAddedId === lot.id ? '追加済' : '買い物'}</span>
                </button>
                {lot.ownerId === user.id && (
                  <button
                    type="button"
                    onClick={() => handleToggleVisibility(lot)}
                    title="共有設定を切り替え"
                    className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {lot.visibility === 'shared' ? (
                      <Users className="w-3.5 h-3.5 text-teal-700" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>{lot.visibility === 'shared' ? '共有中' : '本人用'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setExpandedHistoryIds((prev) => ({
                      ...prev,
                      [lot.id]: !prev[lot.id],
                    }))
                  }
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>履歴({lot.usageHistory.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setEditingLot(lot)}
                  aria-label="編集"
                  className="min-h-[38px] min-w-[38px] p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>

                {confirmDeleteId === lot.id ? (
                  <button
                    type="button"
                    onClick={() => handleDelete(lot.id)}
                    className="min-h-[38px] px-2.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>削除確定</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(lot.id)}
                    aria-label="削除"
                    className="min-h-[38px] min-w-[38px] p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Custom Usage Input Drawer */}
        {customUseLotId === lot.id && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center gap-2">
            <input
              type="number"
              step="any"
              min="0.01"
              value={customUseAmount}
              onChange={(e) => setCustomUseAmount(e.target.value)}
              className="w-24 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm tabular-nums"
              placeholder="使用量"
            />
            <span className="text-sm text-slate-600">{lot.unit}</span>
            <input
              type="text"
              value={customUseNote}
              onChange={(e) => setCustomUseNote(e.target.value)}
              placeholder="用途メモ（例: 夕飯のカレー）"
              className="flex-1 min-w-[160px] min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
            />
            <button
              type="button"
              onClick={() => handleCustomUseSubmit(lot)}
              className="min-h-[40px] px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              記録する
            </button>
          </div>
        )}

        {/* Usage History (only shown inside Detail Modal when expanded or single-lot detail) */}
        {!hideMeta && (showHistory || nested || lot.usageHistory.length > 0) && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              使用履歴 ({lot.usageHistory.length}件)
            </div>
            {lot.usageHistory.length === 0 ? (
              <p className="text-xs text-slate-400">まだ使用履歴がありません。</p>
            ) : (
              <ul className="space-y-1.5">
                {lot.usageHistory.map((log) => (
                  <li
                    key={log.id}
                    className="flex items-center justify-between gap-2 text-xs text-slate-600"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-medium text-slate-800">{log.userName}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span>{log.note}</span>
                    </div>
                    <div className="shrink-0 tabular-nums font-mono text-slate-500">
                      {log.delta > 0 ? `+${log.delta}` : log.delta}
                      {log.unit} → 残{formatQuantity(log.remainingAfter, log.unit)} ·{' '}
                      {formatRelativeTime(log.createdAt)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-20 md:pb-14">
      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{t.fridgeStock}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {activeFoodCount}
            <span className="ml-1 text-xs font-normal text-slate-500">品</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{t.dailyStock}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {activeDailyCount}
            <span className="ml-1 text-xs font-normal text-slate-500">品</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{t.alertCountLabel}</div>
          <div
            className={`mt-1 text-2xl font-bold tabular-nums ${
              notifications.length > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {notifications.length}
            <span className="ml-1 text-xs font-normal text-slate-500">件</span>
          </div>
        </div>
      </div>

      {/* Controls & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'すべて' },
              { id: 'food', label: '食材' },
              { id: 'daily', label: '日用品' },
              { id: 'alerts', label: `注意 (${notifications.length})` },
              { id: 'empty', label: '使い切り' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterKind(tab.id)}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filterKind === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenRecipes && (
            <button
              type="button"
              onClick={() => {
                const expNames = trackedItems
                  .filter(
                    (i) =>
                      i.categoryKind === 'food' &&
                      i.remainingQuantity > 0 &&
                      alertItemIds.has(i.id),
                  )
                  .slice(0, 3)
                  .map((i) => i.itemName);
                onOpenRecipes(expNames.length > 0 ? expNames : undefined);
              }}
              className="min-h-[42px] px-3.5 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ChefHat className="w-4 h-4 text-teal-700" />
              <span>期限間近からレシピを探す</span>
            </button>
          )}
          <div className="relative flex-1 min-w-[180px] md:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="品目名で検索"
              className="w-full min-h-[42px] pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {/* Simple vs Detailed Mode Toggle */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setDisplayMode('simple')}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                displayMode === 'simple'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              簡易表示
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('detailed')}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                displayMode === 'detailed'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              詳細表示
            </button>
          </div>

          {displayMode === 'detailed' && (
            <button
              type="button"
              onClick={() => setGroupByItem(!groupByItem)}
              className="min-h-[42px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {groupByItem ? '品目別表示' : 'ロット順'}
            </button>
          )}
        </div>
      </div>

      {feedbackInfo && (
        <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-sm text-teal-900 flex items-center justify-between gap-2">
          <span>{feedbackInfo}</span>
          <button
            type="button"
            onClick={() => setFeedbackInfo(null)}
            aria-label="閉じる"
            className="p-1 text-teal-700 hover:text-teal-950 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedbackError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
          {feedbackError}
        </div>
      )}

      {/* Inventory List */}
      {filteredLots.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <p className="text-base font-medium text-slate-800">
            該当する在庫アイテムがありません
          </p>
          <p className="text-sm text-slate-500">
            レシートやバーコードを読み取るか、手入力で購入品を登録してください。
          </p>
          <button
            type="button"
            onClick={onOpenScanner}
            className="mt-2 min-h-[44px] px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            購入品を登録する
          </button>
        </div>
      ) : displayMode === 'simple' ? (
        /* SIMPLE VIEW: Simplified Name + Aggregated Quantity + Quick Reduce Button only (tap row for full detail modal) */
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          {simpleEntries.map((entry) => {
            const busy = entry.lots.some((l) => l.id === busyId);
            return (
              <div
                key={entry.key}
                role="button"
                tabIndex={0}
                onClick={() =>
                  setDetailTarget({
                    title: entry.simpleName,
                    lotIds: entry.lots.map((l) => l.id),
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetailTarget({
                      title: entry.simpleName,
                      lotIds: entry.lots.map((l) => l.id),
                    });
                  }
                }}
                className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/90 active:bg-slate-100/80 transition-colors cursor-pointer"
              >
                <div className="min-w-0 flex-1 flex items-center gap-3">
                  <ItemIcon
                    name={entry.simpleName}
                    categoryName={entry.lots[0]?.categoryName}
                    categoryKind={entry.lots[0]?.categoryKind}
                    subcategory={entry.lots[0]?.subcategory}
                    size="md"
                  />
                  <span className="text-base font-semibold text-slate-900 truncate block">
                    {entry.simpleName}
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                    {formatSimpleQuantity(entry.totalDisplayQty, entry.displayUnit)}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) => handleSimpleReduce(e, entry)}
                    aria-label={`${entry.simpleName}を${filterKind === 'empty' ? '戻す' : '減らす'}`}
                    className="min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    {filterKind === 'empty' ? (
                      <span>+1戻す</span>
                    ) : (
                      <>
                        <Minus className="w-3.5 h-3.5" />
                        <span className="tabular-nums">
                          {entry.reduceStepLabel.replace(/^-/, '')}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : groupByItem ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {groupedEntries.map(({ key, primary, lots, totalRemaining }) => {
            if (lots.length === 1) {
              return renderLotRow(primary, false, true);
            }
            return (
              <div
                key={key}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ItemIcon
                      name={primary.itemName}
                      categoryName={primary.categoryName}
                      categoryKind={primary.categoryKind}
                      subcategory={primary.subcategory}
                      size="md"
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setDetailTarget({
                            title: primary.itemName,
                            lotIds: lots.map((l) => l.id),
                          })
                        }
                        className="text-base font-semibold text-slate-900 hover:text-teal-700 truncate text-left cursor-pointer"
                      >
                        {primary.itemName}
                      </button>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {lots.length}ロット（購入日/期限別に管理中）
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xl font-bold text-slate-900 tabular-nums font-mono">
                      合計 {formatQuantity(totalRemaining, primary.unit)}
                    </div>
                  </div>
                </div>
                {lots.map((lot) => renderLotRow(lot, true, true))}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {filteredLots.map((lot) => renderLotRow(lot, false, true))}
        </div>
      )}

      {/* Item Detail Modal (Opened on tap in Simple View or 詳細 in Detailed View) */}
      {detailTarget && liveDetailLots.length > 0 && (
        <div
          onClick={() => setDetailTarget(null)}
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <ItemIcon
                  name={detailTarget.title}
                  categoryName={liveDetailLots[0]?.categoryName}
                  categoryKind={liveDetailLots[0]?.categoryKind}
                  subcategory={liveDetailLots[0]?.subcategory}
                  size="md"
                />
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-slate-900 truncate">
                    {detailTarget.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    登録品目・カテゴリ・登録者・共有設定・使用履歴（{liveDetailLots.length}ロット）
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                aria-label="閉じる"
                className="min-h-[44px] min-w-[44px] p-2 text-slate-500 hover:text-slate-900 rounded-xl inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50">
              {liveDetailLots.map((lot) => renderLotRow(lot, false, false))}
            </div>
          </div>
        </div>
      )}

      {/* Edit Lot Modal */}
      {editingLot && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-slate-900">
              在庫アイテムを編集
            </h3>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  品目名
                </label>
                <input
                  type="text"
                  required
                  value={editingLot.itemName}
                  onChange={(e) =>
                    setEditingLot({ ...editingLot, itemName: e.target.value })
                  }
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    カテゴリ
                  </label>
                  <select
                    value={editingLot.categoryId}
                    onChange={(e) => {
                      const cat = categories.find((c) => c.id === e.target.value);
                      setEditingLot({
                        ...editingLot,
                        categoryId: e.target.value,
                        categoryName: cat?.name || editingLot.categoryName,
                        subcategory: cat?.subcategories[0] || '',
                      });
                    }}
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    サブカテゴリ
                  </label>
                  <select
                    value={editingLot.subcategory}
                    onChange={(e) =>
                      setEditingLot({
                        ...editingLot,
                        subcategory: e.target.value,
                      })
                    }
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {(
                      categories.find((c) => c.id === editingLot.categoryId)
                        ?.subcategories || [editingLot.subcategory]
                    ).map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    残数
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editingLot.remainingQuantity}
                    onChange={(e) =>
                      setEditingLot({
                        ...editingLot,
                        remainingQuantity: Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    単位
                  </label>
                  <input
                    type="text"
                    value={editingLot.unit}
                    onChange={(e) =>
                      setEditingLot({ ...editingLot, unit: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    賞味期限（空欄可）
                  </label>
                  <input
                    type="date"
                    value={editingLot.expirationDate || ''}
                    onChange={(e) =>
                      setEditingLot({
                        ...editingLot,
                        expirationDate: e.target.value || null,
                      })
                    }
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    通知基準（
                    {editingLot.categoryKind === 'food' ? '何日前' : '残数以下'}）
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="グループ初期値"
                    value={editingLot.alertThreshold ?? ''}
                    onChange={(e) =>
                      setEditingLot({
                        ...editingLot,
                        alertThreshold:
                          e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm tabular-nums"
                  />
                </div>
              </div>

              {editingLot.ownerId === user.id && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    共有設定
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingLot({ ...editingLot, visibility: 'shared' })
                      }
                      className={`flex-1 min-h-[42px] rounded-xl text-sm font-medium border cursor-pointer ${
                        editingLot.visibility === 'shared'
                          ? 'bg-teal-50 border-teal-600 text-teal-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      グループで共有
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingLot({ ...editingLot, visibility: 'personal' })
                      }
                      className={`flex-1 min-h-[42px] rounded-xl text-sm font-medium border cursor-pointer ${
                        editingLot.visibility === 'personal'
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      本人用（非公開）
                    </button>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingLot(null)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={busyId === editingLot.id}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  保存する
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
