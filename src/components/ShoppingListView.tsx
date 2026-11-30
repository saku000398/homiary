import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Lock,
  PackagePlus,
  Plus,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { api, formatQuantity } from '../api';
import type {
  CategoryKind,
  FamilyGroup,
  LearnedPurchasePattern,
  ShoppingListItem,
  ShoppingSuggestion,
  UserProfile,
  Visibility,
} from '../types';
import { ItemIcon } from './ItemIcon';
import { ShoppingConfidenceDashboard } from './ShoppingConfidenceDashboard';

interface ShoppingListViewProps {
  user: UserProfile;
  group: FamilyGroup | null;
  shoppingList: ShoppingListItem[];
  shoppingSuggestions: ShoppingSuggestion[];
  learnedPatterns: LearnedPurchasePattern[];
  onRefresh: () => Promise<void>;
  onOpenFriendsSettings: () => void;
}

export const ShoppingListView: React.FC<ShoppingListViewProps> = ({
  user,
  group,
  shoppingList,
  shoppingSuggestions,
  learnedPatterns,
  onRefresh,
  onOpenFriendsSettings,
}) => {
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
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sharedItems = useMemo(
    () => shoppingList.filter((s) => s.visibility === 'shared'),
    [shoppingList],
  );
  const personalItems = useMemo(
    () => shoppingList.filter((s) => s.visibility === 'personal'),
    [shoppingList],
  );

  const visibleItems = useMemo(() => {
    const base =
      scopeFilter === 'shared'
        ? sharedItems
        : scopeFilter === 'personal'
          ? personalItems
          : shoppingList;
    return [...base].sort(
      (a, b) =>
        Number(a.checked) - Number(b.checked) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  }, [shoppingList, sharedItems, personalItems, scopeFilter]);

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
    () => visibleItems.filter((s) => s.checked),
    [visibleItems],
  );

  const handleAcceptSuggestion = async (sug: ShoppingSuggestion) => {
    setBusyId(sug.id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const effectiveVis: Visibility =
        sug.visibility === 'shared' && group ? 'shared' : 'personal';
      await api.addShoppingItem({
        itemName: sug.itemName,
        quantity: sug.quantity,
        unit: sug.unit,
        categoryKind: sug.categoryKind,
        note: `購入予測提案 · ${sug.cadenceLabel}`,
        visibility: effectiveVis,
      });
      await onRefresh();
      setStatusMsg(`「${sug.itemName}」を買い物リストに追加しました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '追加に失敗しました');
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
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const effectiveVis: Visibility =
        visibility === 'shared' && group ? 'shared' : 'personal';
      await api.addShoppingItem({
        itemName: clean,
        quantity: Number(quantity) > 0 ? Number(quantity) : 1,
        unit: unit.trim() || '個',
        categoryKind,
        note: note.trim(),
        visibility: effectiveVis,
      });
      setItemName('');
      setQuantity('1');
      setNote('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '追加に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCheck = async (item: ShoppingListItem) => {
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

  const handleToggleVisibility = async (item: ShoppingListItem) => {
    if (item.ownerId !== user.id) return;
    if (item.visibility === 'personal' && !group) {
      setErrorMsg('グループ共有に切り替えるには、先にグループを作成または参加してください。');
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

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setErrorMsg(null);
    try {
      await api.deleteShoppingItem(id);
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
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      {/* Header & Scope Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">買い物リスト</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {group
              ? `「${group.name}」の共有リストと、自分専用の非公開リストを切り替えて管理できます。`
              : '個人用リストとして利用中です。フレンドとグループを作ると共有リストが使えます。'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start sm:self-auto overflow-x-auto">
          {(
            [
              { id: 'all', label: `すべて (${shoppingList.length})` },
              {
                id: 'shared',
                label: `${group ? group.name : 'グループ'}共有 (${sharedItems.length})`,
              },
              { id: 'personal', label: `自分用 (${personalItems.length})` },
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
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer transition-colors ${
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

      {/* Quick Add Form */}
      <form
        onSubmit={handleAdd}
        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900">
            買うものを追加
          </span>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              disabled={!group}
              onClick={() => setVisibility('shared')}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                visibility === 'shared' && group
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{group ? `${group.name}で共有` : 'グループ共有'}</span>
            </button>
            <button
              type="button"
              onClick={() => setVisibility('personal')}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer ${
                visibility === 'personal' || !group
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>自分用（非公開）</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            required
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="商品名（例: 牛乳、トイレットペーパー、卵）"
            className="sm:col-span-5 min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <input
            type="number"
            step="any"
            min="0.1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            aria-label="数量"
            className="sm:col-span-2 min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm tabular-nums"
          />
          <input
            type="text"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="単位"
            aria-label="単位"
            className="sm:col-span-2 min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
          />
          <select
            value={categoryKind}
            onChange={(e) => setCategoryKind(e.target.value as CategoryKind)}
            aria-label="種類"
            className="sm:col-span-3 min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
          >
            <option value="food">食材</option>
            <option value="daily">日用品</option>
            <option value="clothing">衣類</option>
            <option value="other">その他</option>
          </select>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="メモ（例: 特売なら2本、低脂肪ではなく普通の方）"
            className="flex-1 min-h-[42px] px-3.5 py-1.5 border border-slate-300 rounded-xl text-sm"
          />
          <button
            type="submit"
            disabled={busy || !itemName.trim()}
            className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>リストに追加</span>
          </button>
        </div>
      </form>

      {statusMsg && (
        <div className="p-3.5 bg-teal-50 border border-teal-200 rounded-xl text-sm text-teal-900">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Learned Replenishment Suggestions (Frequent Purchase Predictions) */}
      {visibleSuggestions.length > 0 && (
        <section
          aria-label="よく買うものの補充提案"
          className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <TrendingUp className="w-4 h-4 text-teal-700 shrink-0" />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900">
                  よく買うものの補充提案 ({visibleSuggestions.length}件)
                </h3>
                <p className="text-[11px] text-slate-500">
                  購入間隔と現在の在庫から、まもなく無くなりそうな定番品をピックアップしています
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
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
                        <span className="font-medium text-teal-800">
                          {sug.cadenceLabel}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-emerald-700">
                          信頼度 {sug.confidenceScore}%
                        </span>
                        <span>·</span>
                        <span>過去{sug.purchaseCount}回購入</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          {sug.visibility === 'shared' ? (
                            <>
                              <Users className="w-3 h-3 text-teal-700" />
                              <span>{group?.name || 'グループ'}共有</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3 text-slate-400" />
                              <span>自分用</span>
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
                      <span>見送る</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAcceptSuggestion(sug)}
                      className="min-h-[40px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>リストに追加</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Replenishment Prediction Confidence Dashboard */}
      <ShoppingConfidenceDashboard
        group={group}
        learnedPatterns={learnedPatterns}
        scopeFilter={scopeFilter}
        onRefresh={onRefresh}
        onStatusMessage={(msg) => setStatusMsg(msg || null)}
        onErrorMessage={(msg) => setErrorMsg(msg || null)}
      />

      {/* Move Checked Items to Fridge/Inventory Banner */}
      {checkedInScope.length > 0 && (
        <div className="bg-teal-50 border border-teal-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-teal-950">
              チェック済み {checkedInScope.length}件 を冷蔵庫・在庫へまとめて追加できます
            </div>
            <div className="text-xs text-teal-800">
              共有リストの品目はグループチャットへ自動通知されます。自分用の品目は非公開で在庫に追加されます。
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleMoveCheckedToInventory}
            className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
          >
            <PackagePlus className="w-4 h-4" />
            <span>購入済みを在庫へ登録 ({checkedInScope.length})</span>
          </button>
        </div>
      )}

      {/* Shopping Items List */}
      {visibleItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <ShoppingCart className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-base font-medium text-slate-800">
            買い物リストに項目がありません
          </p>
          <p className="text-sm text-slate-500">
            上のフォームから追加するか、在庫画面・グループチャットから補充したい品目を追加できます。
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          {visibleItems.map((item) => {
            const isBusy = busyId === item.id;
            return (
              <div
                key={item.id}
                className={`px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                  item.checked ? 'bg-slate-50/80' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleCheck(item)}
                    aria-label={item.checked ? '未購入に戻す' : '購入済みにする'}
                    className={`mt-0.5 w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      item.checked
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'bg-white border-slate-300 hover:border-teal-600'
                    }`}
                  >
                    {item.checked && <Check className="w-4 h-4" />}
                  </button>

                  <ItemIcon
                    name={item.itemName}
                    categoryKind={item.categoryKind}
                    size="sm"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-sm font-semibold ${
                          item.checked
                            ? 'line-through text-slate-400'
                            : 'text-slate-900'
                        }`}
                      >
                        {item.itemName}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-600">
                        {formatQuantity(item.quantity, item.unit)}
                      </span>
                    </div>

                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        {item.visibility === 'shared' ? (
                          <>
                            <Users className="w-3 h-3 text-teal-700" />
                            <span className="text-teal-800 font-medium">
                              {group?.name || 'グループ'}共有
                            </span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3 h-3 text-slate-400" />
                            <span>自分用</span>
                          </>
                        )}
                      </span>
                      <span>·</span>
                      <span>
                        {item.autoAdded ? '自動追加' : `追加: ${item.ownerName}`}
                      </span>
                      {item.note && (
                        <>
                          <span>·</span>
                          <span
                            className={
                              item.autoAdded
                                ? 'text-amber-800 font-medium'
                                : 'text-slate-600'
                            }
                          >
                            {item.note}
                          </span>
                        </>
                      )}
                      {item.checked && item.checkedByUserName && (
                        <>
                          <span>·</span>
                          <span className="text-teal-700">
                            {item.checkedByUserName} が購入済み
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.ownerId === user.id && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleVisibility(item)}
                      title="共有 / 自分用を切り替え"
                      className="min-h-[36px] px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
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
                    onClick={() => handleDelete(item.id)}
                    aria-label="削除"
                    className="min-h-[36px] min-w-[36px] p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
