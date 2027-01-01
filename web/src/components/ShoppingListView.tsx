import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Lock,
  PackagePlus,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { api, formatMoney, formatQuantity } from '../api';
import { getMessages } from '../i18n';
import type {
  AppLanguage,
  CategoryKind,
  CurrencyCode,
  FamilyGroup,
  InventoryLot,
  LearnedPurchasePattern,
  ReceiptRecord,
  ShoppingListItem,
  ShoppingSuggestion,
  UserProfile,
  Visibility,
} from '../../../core/types';
import { estimatePriceFromHistoryLots } from '../../../core/utils/priceHistoryMatcher';
import { ItemIcon } from './ItemIcon';

interface ShoppingListViewProps {
  appLanguage?: AppLanguage;
  user: UserProfile;
  group: FamilyGroup | null;
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  shoppingList: ShoppingListItem[];
  shoppingSuggestions: ShoppingSuggestion[];
  learnedPatterns: LearnedPurchasePattern[];
  addModalOpen?: boolean;
  onOpenAddModal?: () => void;
  onCloseAddModal?: () => void;
  onRefresh: () => Promise<void>;
  onOpenFriendsSettings: () => void;
  onOpenDashboard?: () => void;
}

type OfflineShoppingItem = ShoppingListItem & {
  pendingOfflineSync?: boolean;
};

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    return /failed to fetch|networkerror|network request failed|load failed/i.test(
      err.message,
    );
  }
  return false;
}

function getShortPriceSourceLabel(item: ShoppingListItem): string {
  if (item.priceSource === 'history') return '過去データ';
  if (item.priceSource === 'web') return 'ネット検索';
  if (item.priceSource === 'manual') return '手動設定';
  if (item.priceSource === 'unavailable') return '未取得';
  return '';
}

function getLocalizedUnavailableLabel(lang?: FamilyGroup['language']): string {
  if (lang === 'en') return 'Unavailable';
  if (lang === 'zh') return '未获取';
  if (lang === 'ko') return '미확인';
  return '未取得';
}

export const ShoppingListView: React.FC<ShoppingListViewProps> = ({
  appLanguage,
  user,
  group,
  items,
  receipts,
  shoppingList,
  shoppingSuggestions,
  learnedPatterns,
  addModalOpen,
  onOpenAddModal,
  onCloseAddModal,
  onRefresh,
  onOpenFriendsSettings,
  onOpenDashboard,
}) => {
  const storageKey = `kurashiko_offline_shopping_v1_${user.id}`;
  const activeLanguage = appLanguage || group?.language || 'ja';
  const t = getMessages(activeLanguage);
  const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
  const unavailableLabel = getLocalizedUnavailableLabel(activeLanguage);

  const [localAddModalOpen, setLocalAddModalOpen] = useState(false);
  const isAddModalOpen = addModalOpen ?? localAddModalOpen;
  const openAddModal = () => {
    if (onOpenAddModal) onOpenAddModal();
    else setLocalAddModalOpen(true);
  };
  const closeAddModal = useCallback(() => {
    if (onCloseAddModal) onCloseAddModal();
    else setLocalAddModalOpen(false);
  }, [onCloseAddModal]);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const [scopeFilter, setScopeFilter] = useState<'all' | 'shared' | 'personal'>('all');
  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('個');
  const [categoryKind, setCategoryKind] = useState<CategoryKind>('food');
  const [note, setNote] = useState('');
  const [visibility, setVisibility] = useState<Visibility>(
    group ? 'shared' : 'personal',
  );
  const [busy, setBusy] = useState(false);
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isAddModalOpen) return;
    const timer = setTimeout(() => {
      nameInputRef.current?.focus();
    }, 60);
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        closeAddModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isAddModalOpen, closeAddModal]);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [offlineItems, setOfflineItems] = useState<OfflineShoppingItem[]>(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as OfflineShoppingItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(offlineItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [storageKey, offlineItems]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const flushingOfflineRef = useRef(false);

  // Automatically flush offline-created shopping items when network returns
  useEffect(() => {
    if (!isOnline || offlineItems.length === 0 || flushingOfflineRef.current) return;
    let cancelled = false;
    flushingOfflineRef.current = true;

    const flushOffline = async () => {
      const syncedIds = new Set<string>();
      for (const draft of offlineItems) {
        if (cancelled) break;
        try {
          await api.addShoppingItem({
            itemName: draft.itemName,
            quantity: draft.quantity,
            unit: draft.unit,
            categoryKind: draft.categoryKind,
            note: draft.note,
            visibility: draft.visibility === 'shared' && group ? 'shared' : 'personal',
            sourceItemId: draft.sourceItemId,
          });
          syncedIds.add(draft.id);
        } catch (err) {
          if (isNetworkFailure(err)) {
            setIsOnline(false);
            break;
          }
        }
      }
      flushingOfflineRef.current = false;
      if (!cancelled && syncedIds.size > 0) {
        setOfflineItems((prev) => prev.filter((item) => !syncedIds.has(item.id)));
        await onRefresh();
        setStatusMsg(
          `オンライン復帰に伴い ${syncedIds.size}品 を同期し、概算価格を取得しました。`,
        );
      }
    };

    flushOffline();
    return () => {
      cancelled = true;
      flushingOfflineRef.current = false;
    };
  }, [isOnline, offlineItems, group, onRefresh]);

  const autoPricedIdsRef = useRef<Set<string>>(new Set());

  // Populate initial price estimates for seeded/legacy items missing priceSource when online
  useEffect(() => {
    if (!isOnline) return;
    const unpricedIds = shoppingList
      .filter((s) => !s.priceSource && !autoPricedIdsRef.current.has(s.id))
      .map((s) => s.id);
    if (unpricedIds.length === 0) return;

    for (const id of unpricedIds) {
      autoPricedIdsRef.current.add(id);
    }

    let cancelled = false;
    api
      .estimateShoppingPrices({ ids: unpricedIds })
      .then((res) => {
        if (!cancelled && res.updatedItems.length > 0) {
          onRefresh();
        }
      })
      .catch(() => {
        // Ignore transient failures; user can retry via refresh button
      });

    return () => {
      cancelled = true;
    };
  }, [isOnline, shoppingList, onRefresh]);

  const combinedList: OfflineShoppingItem[] = useMemo(
    () => [...offlineItems, ...shoppingList],
    [offlineItems, shoppingList],
  );

  const sharedItems = useMemo(
    () => combinedList.filter((s) => s.visibility === 'shared'),
    [combinedList],
  );
  const personalItems = useMemo(
    () => combinedList.filter((s) => s.visibility === 'personal'),
    [combinedList],
  );

  const visibleItems = useMemo(() => {
    const base =
      scopeFilter === 'shared'
        ? sharedItems
        : scopeFilter === 'personal'
          ? personalItems
          : combinedList;
    return [...base].sort(
      (a, b) =>
        Number(a.checked) - Number(b.checked) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  }, [combinedList, sharedItems, personalItems, scopeFilter]);

  const visibleSuggestions = useMemo(() => {
    if (scopeFilter === 'shared') {
      return shoppingSuggestions.filter((s) => s.visibility === 'shared');
    }
    if (scopeFilter === 'personal') {
      return shoppingSuggestions.filter((s) => s.visibility === 'personal');
    }
    return shoppingSuggestions;
  }, [shoppingSuggestions, scopeFilter]);

  const checkedInScope = useMemo(
    () => visibleItems.filter((s) => s.checked && !s.pendingOfflineSync),
    [visibleItems],
  );

  const priceSummary = useMemo(() => {
    const unchecked = visibleItems.filter((item) => !item.checked);
    let total = 0;
    let historyCount = 0;
    let webCount = 0;
    let manualCount = 0;
    const unavailableIds: string[] = [];

    for (const item of unchecked) {
      if (
        typeof item.estimatedTotalPrice === 'number' &&
        Number.isFinite(item.estimatedTotalPrice) &&
        item.priceSource !== 'unavailable'
      ) {
        total += item.estimatedTotalPrice;
        if (item.priceSource === 'history') historyCount += 1;
        else if (item.priceSource === 'web') webCount += 1;
        else if (item.priceSource === 'manual') manualCount += 1;
      } else {
        if (!item.pendingOfflineSync) {
          unavailableIds.push(item.id);
        }
      }
    }

    const totalUnavailable = unchecked.filter(
      (item) =>
        item.priceSource === 'unavailable' ||
        item.estimatedTotalPrice == null,
    ).length;

    return {
      uncheckedCount: unchecked.length,
      total,
      historyCount,
      webCount,
      manualCount,
      unavailableCount: totalUnavailable,
      refreshableIds: unavailableIds,
    };
  }, [visibleItems]);

  // Live preview from uploaded/past user data while typing
  const draftHistoryPreview = useMemo(() => {
    const clean = itemName.trim();
    if (!clean) return null;
    const qtyNum = Number(quantity) > 0 ? Number(quantity) : 1;
    return estimatePriceFromHistoryLots({
      itemName: clean,
      quantity: qtyNum,
      unit: unit.trim() || '個',
      items,
      receipts,
      baseCurrency,
    });
  }, [itemName, quantity, unit, items, receipts, baseCurrency]);

  const createOfflineDraft = (params: {
    cleanName: string;
    qtyNum: number;
    cleanUnit: string;
    kind: CategoryKind;
    cleanNote: string;
    vis: Visibility;
    sourceItemId?: string | null;
  }) => {
    const hist = estimatePriceFromHistoryLots({
      itemName: params.cleanName,
      quantity: params.qtyNum,
      unit: params.cleanUnit,
      items,
      receipts,
      baseCurrency,
      sourceItemId: params.sourceItemId,
    });
    const nowIso = new Date().toISOString();
    const draft: OfflineShoppingItem = {
      id: `offline-shop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      groupId: group?.id || user.id,
      ownerId: user.id,
      ownerName: user.name,
      itemName: params.cleanName,
      quantity: params.qtyNum,
      unit: params.cleanUnit,
      categoryKind: params.kind,
      note: params.cleanNote,
      visibility: params.vis,
      checked: false,
      checkedByUserId: null,
      checkedByUserName: null,
      checkedAt: null,
      sourceItemId: params.sourceItemId || null,
      estimatedUnitPrice: hist?.estimatedUnitPrice ?? null,
      estimatedTotalPrice: hist?.estimatedTotalPrice ?? null,
      priceCurrency: baseCurrency,
      priceSource: hist ? 'history' : 'unavailable',
      priceBasisLabel: hist ? hist.priceBasisLabel : `${unavailableLabel}（オフライン）`,
      priceCheckedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      pendingOfflineSync: true,
    };
    setOfflineItems((prev) => [draft, ...prev]);
    return draft;
  };

  const handleAcceptSuggestion = async (sug: ShoppingSuggestion) => {
    setBusyId(sug.id);
    setErrorMsg(null);
    setStatusMsg(null);
    const effectiveVis: Visibility =
      sug.visibility === 'shared' && group ? 'shared' : 'personal';
    const noteText = `購入予測提案 · ${sug.cadenceLabel}`;

    if (!isOnline) {
      const draft = createOfflineDraft({
        cleanName: sug.itemName,
        qtyNum: sug.quantity,
        cleanUnit: sug.unit,
        kind: sug.categoryKind,
        cleanNote: noteText,
        vis: effectiveVis,
      });
      setStatusMsg(
        draft.estimatedTotalPrice != null
          ? `「${sug.itemName}」を追加しました（過去データより概算 ${formatMoney(draft.estimatedTotalPrice, baseCurrency)}）`
          : `「${sug.itemName}」を追加しました（オフラインのため価格${unavailableLabel}）`,
      );
      setBusyId(null);
      return;
    }

    try {
      await api.addShoppingItem({
        itemName: sug.itemName,
        quantity: sug.quantity,
        unit: sug.unit,
        categoryKind: sug.categoryKind,
        note: noteText,
        visibility: effectiveVis,
      });
      await onRefresh();
      setStatusMsg(`「${sug.itemName}」を買い物リストに追加しました。`);
    } catch (err) {
      if (isNetworkFailure(err)) {
        setIsOnline(false);
        createOfflineDraft({
          cleanName: sug.itemName,
          qtyNum: sug.quantity,
          cleanUnit: sug.unit,
          kind: sug.categoryKind,
          cleanNote: noteText,
          vis: effectiveVis,
        });
        setStatusMsg(
          `オフラインのため「${sug.itemName}」をローカル保存しました。オンライン復帰時に同期されます。`,
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : '追加に失敗しました');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissSuggestion = async (sug: ShoppingSuggestion) => {
    setBusyId(sug.id);
    setErrorMsg(null);
    try {
      await api.dismissShoppingSuggestion(sug.suggestionKey, sug.lastPurchasedAt);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '操作に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = itemName.trim();
    if (!clean) return;
    const qtyNum = Number(quantity) > 0 ? Number(quantity) : 1;
    const cleanUnit = unit.trim() || '個';
    const effectiveVis: Visibility =
      visibility === 'shared' && group ? 'shared' : 'personal';

    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);

    if (!isOnline) {
      const draft = createOfflineDraft({
        cleanName: clean,
        qtyNum,
        cleanUnit,
        kind: categoryKind,
        cleanNote: note.trim(),
        vis: effectiveVis,
      });
      setItemName('');
      setQuantity('1');
      setNote('');
      closeAddModal();
      setStatusMsg(
        draft.estimatedTotalPrice != null
          ? `「${clean}」を追加しました（過去データより概算 ${formatMoney(draft.estimatedTotalPrice, baseCurrency)} · オンライン復帰時に同期）`
          : `「${clean}」を追加しました（オフラインのため価格は${unavailableLabel}です）`,
      );
      setBusy(false);
      return;
    }

    try {
      const res = await api.addShoppingItem({
        itemName: clean,
        quantity: qtyNum,
        unit: cleanUnit,
        categoryKind,
        note: note.trim(),
        visibility: effectiveVis,
      });
      setItemName('');
      setQuantity('1');
      setNote('');
      closeAddModal();
      await onRefresh();
      if (res.item.priceSource === 'history' && res.item.estimatedTotalPrice != null) {
        setStatusMsg(
          `「${clean}」を追加しました（過去データより概算 ${formatMoney(res.item.estimatedTotalPrice, res.item.priceCurrency || baseCurrency)}）`,
        );
      } else if (res.item.priceSource === 'web' && res.item.estimatedTotalPrice != null) {
        setStatusMsg(
          `「${clean}」を追加しました（ネット検索より概算 ${formatMoney(res.item.estimatedTotalPrice, res.item.priceCurrency || baseCurrency)}）`,
        );
      } else {
        setStatusMsg(`「${clean}」を追加しました（価格: ${unavailableLabel}）`);
      }
    } catch (err) {
      if (isNetworkFailure(err)) {
        setIsOnline(false);
        const draft = createOfflineDraft({
          cleanName: clean,
          qtyNum,
          cleanUnit,
          kind: categoryKind,
          cleanNote: note.trim(),
          vis: effectiveVis,
        });
        setItemName('');
        setQuantity('1');
        setNote('');
        closeAddModal();
        setStatusMsg(
          draft.estimatedTotalPrice != null
            ? `オフラインのため「${clean}」をローカル保存しました（過去データより概算 ${formatMoney(draft.estimatedTotalPrice, baseCurrency)}）`
            : `オフラインのため「${clean}」をローカル保存しました（価格: ${unavailableLabel}）`,
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : '追加に失敗しました');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshPrices = async (targetIds?: string[]) => {
    if (!isOnline) {
      setErrorMsg('オフライン中のためネット検索による価格取得はできません。');
      return;
    }
    setRefreshingPrices(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.estimateShoppingPrices(
        targetIds && targetIds.length > 0 ? { ids: targetIds } : undefined,
      );
      await onRefresh();
      const fetchedCount = res.updatedItems.filter(
        (u) => u.priceSource === 'history' || u.priceSource === 'web',
      ).length;
      setStatusMsg(
        fetchedCount > 0
          ? `${fetchedCount}品の概算価格を取得しました。`
          : `価格を更新しましたが、一部${unavailableLabel}のままです。`,
      );
    } catch (err) {
      if (isNetworkFailure(err)) {
        setIsOnline(false);
      }
      setErrorMsg(
        err instanceof Error ? err.message : '価格の再取得に失敗しました',
      );
    } finally {
      setRefreshingPrices(false);
    }
  };

  const handleToggleCheck = async (item: OfflineShoppingItem) => {
    if (item.pendingOfflineSync) {
      setOfflineItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, checked: !x.checked } : x)),
      );
      return;
    }
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      await api.updateShoppingItem(item.id, { checked: !item.checked });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '更新に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleVisibility = async (item: OfflineShoppingItem) => {
    if (item.ownerId !== user.id) return;
    if (item.visibility === 'personal' && !group) {
      setErrorMsg('グループ共有に切り替えるには、先にグループを作成または参加してください。');
      return;
    }
    if (item.pendingOfflineSync) {
      setOfflineItems((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? { ...x, visibility: x.visibility === 'shared' ? 'personal' : 'shared' }
            : x,
        ),
      );
      return;
    }
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      await api.updateShoppingItem(item.id, {
        visibility: item.visibility === 'shared' ? 'personal' : 'shared',
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '共有設定の変更に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: OfflineShoppingItem) => {
    if (item.pendingOfflineSync) {
      setOfflineItems((prev) => prev.filter((x) => x.id !== item.id));
      return;
    }
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      await api.deleteShoppingItem(item.id);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '削除に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  const handleMoveCheckedToInventory = async () => {
    if (checkedInScope.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.moveCheckedShoppingToInventory(
        checkedInScope.map((s) => s.id),
      );
      await onRefresh();
      setStatusMsg(
        `${res.addedItems.length}品を在庫へ登録しました。共有アイテムはグループチャットへ通知されました。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '在庫への登録に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-4xl mx-auto pb-28 md:pb-12">
      {/* Header & Scope Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{t.shoppingTitle}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {group
              ? `${group.name}${t.shoppingSubtitleGroup}`
              : t.shoppingSubtitleSolo}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start sm:self-auto max-w-full overflow-x-auto">
          {(
            [
              { id: 'all', label: `${t.scopeAll} (${combinedList.length})` },
              {
                id: 'shared',
                label: `${group ? group.name : t.scopeGroupDefault} ${t.scopeSharedSuffix} (${sharedItems.length})`,
              },
              {
                id: 'personal',
                label: `${t.scopePersonal} (${personalItems.length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setScopeFilter(tab.id);
                if (tab.id === 'personal') setVisibility('personal');
                if (tab.id === 'shared' && group) setVisibility('shared');
              }}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                scopeFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!isOnline && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-2.5 text-xs text-amber-900">
          <WifiOff className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            現在オフラインです。アップロード済みの過去データがある品目は概算価格を計算し、過去データがない品目は「{unavailableLabel}」として保存します（オンライン復帰時に自動同期します）。
          </span>
        </div>
      )}

      {statusMsg && (
        <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs sm:text-sm text-teal-900 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label={t.closeLabel}
            className="p-1 text-teal-700 hover:text-teal-950 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs sm:text-sm text-rose-800 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label={t.closeLabel}
            className="p-1 text-rose-700 hover:text-rose-950 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Estimated Cost Summary Bar (compact, right above list) */}
      {visibleItems.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl px-3.5 sm:px-5 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-slate-700 truncate">
              {t.shoppingCostSummaryTitle}（{t.shoppingUncheckedPrefix} {priceSummary.uncheckedCount}）
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
              <span>過去データ算出 {priceSummary.historyCount}件</span>
              <span aria-hidden="true">·</span>
              <span>ネット検索 {priceSummary.webCount}件</span>
              {priceSummary.manualCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>手動 {priceSummary.manualCount}件</span>
                </>
              )}
              {priceSummary.unavailableCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-700">
                    {unavailableLabel} {priceSummary.unavailableCount}件
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {priceSummary.refreshableIds.length > 0 && isOnline && (
              <button
                type="button"
                disabled={refreshingPrices}
                onClick={() => handleRefreshPrices(priceSummary.refreshableIds)}
                className="min-h-[36px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-[11px] font-medium rounded-xl inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshingPrices ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">{unavailableLabel}の価格を取得</span>
              </button>
            )}
            <div className="text-right">
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900">
                {formatMoney(priceSummary.total, baseCurrency)}
              </div>
              {priceSummary.unavailableCount > 0 && (
                <div className="text-[10px] text-amber-700">
                  {unavailableLabel} {priceSummary.unavailableCount}品を除く
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Move Checked Items to Fridge/Inventory Banner */}
      {checkedInScope.length > 0 && (
        <div className="bg-teal-50 border border-teal-200 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-teal-950">
              チェック済み {checkedInScope.length}件 を冷蔵庫・在庫へまとめて追加できます
            </div>
            <div className="text-[11px] sm:text-xs text-teal-800">
              共有リストの品目はグループチャットへ自動通知されます。自分用の品目は非公開で在庫に追加されます。
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleMoveCheckedToInventory}
            className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
          >
            <PackagePlus className="w-4 h-4" />
            <span>購入済みを在庫へ登録 ({checkedInScope.length})</span>
          </button>
        </div>
      )}

      {/* PRIMARY VIEW: Shopping Items List */}
      {visibleItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <ShoppingCart className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-base font-medium text-slate-800">
            {t.shoppingEmptyTitle}
          </p>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            {t.shoppingEmptyDesc}
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.shoppingAddBtn}</span>
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
          {visibleItems.map((item) => {
            const isBusy = busyId === item.id;
            const itemCurrency = item.priceCurrency || baseCurrency;
            const hasPrice =
              typeof item.estimatedTotalPrice === 'number' &&
              Number.isFinite(item.estimatedTotalPrice) &&
              item.priceSource !== 'unavailable';
            const sourceLabel = getShortPriceSourceLabel(item);

            const priceView = hasPrice ? (
              <div className="text-right leading-tight">
                <div
                  className={`text-sm font-bold font-mono tabular-nums ${
                    item.checked ? 'text-slate-400' : 'text-slate-900'
                  }`}
                >
                  {formatMoney(item.estimatedTotalPrice!, itemCurrency)}
                </div>
                <div className="text-[10px] text-slate-500 tabular-nums whitespace-nowrap">
                  {item.quantity !== 1 && item.estimatedUnitPrice != null
                    ? `@${formatMoney(item.estimatedUnitPrice, itemCurrency)} · `
                    : ''}
                  {sourceLabel}
                </div>
              </div>
            ) : (
              <div className="text-right leading-tight">
                <div className="text-xs font-semibold text-amber-700 whitespace-nowrap">
                  {unavailableLabel}
                </div>
                {!item.pendingOfflineSync && isOnline ? (
                  <button
                    type="button"
                    disabled={refreshingPrices}
                    onClick={() => handleRefreshPrices([item.id])}
                    className="text-[10px] text-teal-700 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    再取得
                  </button>
                ) : (
                  <div className="text-[10px] text-slate-400 whitespace-nowrap">
                    {isOnline ? '相場情報なし' : 'オフライン'}
                  </div>
                )}
              </div>
            );

            const actionControls = (
              <div className="flex items-center gap-1 shrink-0">
                {item.ownerId === user.id && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleVisibility(item)}
                    title="共有 / 自分用を切り替え"
                    aria-label="共有 / 自分用を切り替え"
                    className="min-h-[38px] min-w-[38px] px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    {item.visibility === 'shared' ? (
                      <Users className="w-3.5 h-3.5 text-teal-700" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {item.visibility === 'shared' ? '共有' : '個人'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleDelete(item)}
                  aria-label="削除"
                  className="min-h-[38px] min-w-[38px] p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );

            return (
              <div
                key={item.id}
                className={`px-3.5 sm:px-5 py-3 sm:py-3.5 flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 first:rounded-t-2xl last:rounded-b-2xl transition-colors ${
                  item.checked ? 'bg-slate-50/80' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleCheck(item)}
                    aria-label={item.checked ? '未購入に戻す' : '購入済みにする'}
                    className="-ml-1 p-1.5 shrink-0 cursor-pointer flex items-center justify-center"
                  >
                    <span
                      className={`w-6 h-6 rounded-lg border flex items-center justify-center transition-colors ${
                        item.checked
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-300 hover:border-teal-600'
                      }`}
                    >
                      {item.checked && <Check className="w-4 h-4" />}
                    </span>
                  </button>

                  <ItemIcon
                    name={item.itemName}
                    categoryKind={item.categoryKind}
                    size="sm"
                    className="mt-0.5 sm:mt-0"
                  />

                  <div className="min-w-0 flex-1 space-y-1">
                    {/* Mobile top line: Title+Qty on left, Price on right (never clipped) */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                        <span
                          className={`text-sm font-semibold break-words ${
                            item.checked
                              ? 'line-through text-slate-400'
                              : 'text-slate-900'
                          }`}
                        >
                          {item.itemName}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                          {formatQuantity(item.quantity, item.unit)}
                        </span>
                      </div>

                      <div className="sm:hidden shrink-0">{priceView}</div>
                    </div>

                    {/* Metadata + Mobile action buttons */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 min-w-0">
                        <span className="inline-flex items-center gap-1">
                          {item.visibility === 'shared' ? (
                            <>
                              <Users className="w-3 h-3 text-teal-700 shrink-0" />
                              <span className="text-teal-800 font-medium">
                                {group?.name || t.scopeGroupDefault}{' '}
                                {t.scopeSharedSuffix}
                              </span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{t.scopePersonal}</span>
                            </>
                          )}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.pendingOfflineSync
                            ? 'オフライン保存（未同期）'
                            : item.autoAdded
                              ? '自動追加'
                              : item.ownerName}
                        </span>
                        {item.note && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`break-words ${
                                item.autoAdded
                                  ? 'text-amber-800 font-medium'
                                  : 'text-slate-600'
                              }`}
                            >
                              {item.note}
                            </span>
                          </>
                        )}
                        {item.checked && item.checkedByUserName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-teal-700">
                              {item.checkedByUserName} 購入済み
                            </span>
                          </>
                        )}
                      </div>

                      <div className="sm:hidden">{actionControls}</div>
                    </div>
                  </div>
                </div>

                {/* Desktop right column */}
                <div className="hidden sm:flex items-center gap-3 shrink-0">
                  {priceView}
                  {actionControls}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Secondary Helpers Below Primary Shopping List */}
      {!group && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-900">
            グループにまだ参加していないため、現在は「自分用（非公開）」のみ追加できます。
          </div>
          <button
            type="button"
            onClick={onOpenFriendsSettings}
            className="min-h-[38px] px-3.5 py-1.5 bg-amber-900 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer shrink-0"
          >
            フレンドとグループを作る
          </button>
        </div>
      )}

      {/* Learned Replenishment Suggestions (Frequent Purchase Predictions) */}
      {visibleSuggestions.length > 0 && (
        <section
          aria-label={t.shoppingSuggestionsTitle}
          className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <TrendingUp className="w-4 h-4 text-teal-700 shrink-0" />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">
                  {t.shoppingSuggestionsTitle} ({visibleSuggestions.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  {t.shoppingSuggestionsSubtitle}
                </p>
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {visibleSuggestions.map((sug) => {
              const isBusy = busyId === sug.id;
              return (
                <div
                  key={sug.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <ItemIcon
                      name={sug.itemName}
                      categoryKind={sug.categoryKind}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-slate-900">
                          {sug.itemName}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-600">
                          {formatQuantity(sug.quantity, sug.unit)}
                        </span>
                        {typeof sug.estimatedTotalPrice === 'number' && (
                          <span className="text-xs font-mono tabular-nums font-semibold text-slate-800">
                            · 概算{' '}
                            {formatMoney(
                              sug.estimatedTotalPrice,
                              sug.priceCurrency || baseCurrency,
                            )}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
                        <span className="font-medium text-teal-800">
                          {sug.avgIntervalDays}
                          {t.confidenceDaysUnit} · {t.confidenceAvgCycle}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-emerald-700">
                          {t.dashboardConfidenceLabel} {sug.confidenceScore}%
                        </span>
                        <span>·</span>
                        <span>
                          {t.confidencePurchaseCountPrefix}
                          {sug.purchaseCount}
                          {t.confidencePurchaseCountSuffix}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          {sug.visibility === 'shared' ? (
                            <>
                              <Users className="w-3 h-3 text-teal-700" />
                              <span>
                                {group?.name || t.scopeGroupDefault}{' '}
                                {t.scopeSharedSuffix}
                              </span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3 text-slate-400" />
                              <span>{t.scopePersonal}</span>
                            </>
                          )}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] text-amber-800 tabular-nums">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>{sug.reason}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDismissSuggestion(sug)}
                      className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{t.shoppingDismissBtn}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAcceptSuggestion(sug)}
                      className="min-h-[40px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t.shoppingAddBtn}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Link to Dedicated Replenishment Confidence Dashboard */}
      {onOpenDashboard && learnedPatterns.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="text-xs text-slate-600 tabular-nums">
            <span className="font-semibold text-slate-900">
              {t.shoppingDashboardLinkTitle}
            </span>
            <span className="mx-1.5">·</span>
            <span>
              ({learnedPatterns.length}) {t.shoppingDashboardLinkDesc}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenDashboard}
            className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl whitespace-nowrap cursor-pointer self-start sm:self-auto shrink-0"
          >
            {t.shoppingOpenDashboardBtn}
          </button>
        </div>
      )}

      {/* FAB-triggered Add Item Modal / Mobile Bottom Sheet */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAddModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.shoppingAddTitle}
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            {/* Mobile Sheet Handle */}
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-2.5 sm:hidden shrink-0" />

            {/* Modal Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <h3 className="text-base font-bold text-slate-900">
                {t.shoppingAddTitle}
              </h3>
              <button
                type="button"
                onClick={closeAddModal}
                aria-label={t.closeLabel}
                className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleAdd}
              className="p-4 sm:p-5 space-y-3.5 overflow-y-auto pb-safe"
            >
              {/* Sharing Scope Switch */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
                <button
                  type="button"
                  disabled={!group}
                  onClick={() => setVisibility('shared')}
                  className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                    visibility === 'shared' && group
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    {group ? `${group.name} ${t.scopeSharedSuffix}` : `${t.scopeGroupDefault} ${t.scopeSharedSuffix}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('personal')}
                  className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer ${
                    visibility === 'personal' || !group
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{t.scopePersonal}</span>
                </button>
              </div>

              <div className="space-y-2.5">
                <input
                  ref={nameInputRef}
                  type="text"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder={t.shoppingNamePlaceholder}
                  className="w-full min-h-[46px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {t.shoppingQtyLabel}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.1"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      aria-label={t.shoppingQtyLabel}
                      className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {t.shoppingUnitLabel}
                    </label>
                    <input
                      type="text"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      placeholder={t.shoppingUnitLabel}
                      aria-label={t.shoppingUnitLabel}
                      className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {t.shoppingCategoryLabel}
                    </label>
                    <select
                      value={categoryKind}
                      onChange={(e) => setCategoryKind(e.target.value as CategoryKind)}
                      aria-label={t.shoppingCategoryLabel}
                      className="w-full min-h-[44px] px-2.5 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                    >
                      <option value="food">{t.shoppingCatFood}</option>
                      <option value="daily">{t.shoppingCatDaily}</option>
                      <option value="clothing">{t.shoppingCatClothing}</option>
                      <option value="other">{t.shoppingCatOther}</option>
                    </select>
                  </div>
                </div>

                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t.shoppingNotePlaceholder}
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>

              {/* Live price source preview from uploaded data */}
              {itemName.trim().length > 0 && (
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums bg-slate-50 rounded-xl px-3 py-2">
                  {draftHistoryPreview ? (
                    <>
                      <span className="font-semibold text-teal-800">
                        {t.dashboardEstimatedLabel}{' '}
                        {formatMoney(
                          draftHistoryPreview.estimatedTotalPrice,
                          baseCurrency,
                        )}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        @
                        {formatMoney(
                          draftHistoryPreview.estimatedUnitPrice,
                          baseCurrency,
                        )}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{draftHistoryPreview.priceBasisLabel}</span>
                    </>
                  ) : isOnline ? (
                    <span className="text-slate-500">
                      過去データなし · 追加時にネット検索から概算価格を自動取得します
                    </span>
                  ) : (
                    <span className="text-amber-700">
                      過去データなし · オフラインのため価格は「{unavailableLabel}」として追加されます
                    </span>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !itemName.trim()}
                className="w-full min-h-[48px] px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {busy
                    ? draftHistoryPreview
                      ? '追加中...'
                      : 'ネット検索で価格を取得中...'
                    : t.shoppingAddBtn}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
