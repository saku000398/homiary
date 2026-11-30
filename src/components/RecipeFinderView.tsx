import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChefHat,
  Clock,
  ExternalLink,
  Globe,
  Lock,
  Plus,
  Search,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  FamilyGroup,
  InventoryLot,
  NotificationItem,
  RecipeCuisineCode,
  RecipeIngredientStatus,
  RecipeResult,
  Visibility,
} from '../types';

interface RecipeFinderViewProps {
  group: FamilyGroup | null;
  items: InventoryLot[];
  notifications: NotificationItem[];
  preselectedIngredients?: string[];
  onRefresh: () => Promise<void>;
  onOpenShopping?: () => void;
}

const CUISINE_FILTERS: { code: RecipeCuisineCode; label: string }[] = [
  { code: 'all', label: 'すべて（日本＋世界）' },
  { code: 'Japanese', label: '日本（クラシル）' },
  { code: 'Italian', label: 'イタリア' },
  { code: 'French', label: 'フランス' },
  { code: 'Chinese', label: '中華' },
  { code: 'Thai', label: 'タイ' },
  { code: 'Indian', label: 'インド' },
  { code: 'Mexican', label: 'メキシコ' },
  { code: 'Spanish', label: 'スペイン' },
  { code: 'Vietnamese', label: 'ベトナム' },
  { code: 'Greek', label: 'ギリシャ' },
  { code: 'American', label: 'アメリカ' },
  { code: 'British', label: 'イギリス' },
];

function getDaysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export const RecipeFinderView: React.FC<RecipeFinderViewProps> = ({
  group,
  items,
  notifications,
  preselectedIngredients,
  onRefresh,
  onOpenShopping,
}) => {
  const activeFoodLots = useMemo(() => {
    const expiringIdSet = new Set(
      notifications
        .filter((n) => n.type === 'expiry')
        .map((n) => n.itemId),
    );

    const byName = new Map<
      string,
      {
        itemName: string;
        soonestDays: number | null;
        isExpiring: boolean;
      }
    >();

    for (const lot of items) {
      if (!lot.trackInventory || lot.categoryKind !== 'food' || lot.remainingQuantity <= 0) {
        continue;
      }
      const d = getDaysUntil(lot.expirationDate);
      const isExp =
        expiringIdSet.has(lot.id) || (d !== null && d <= (group?.defaultAlerts.foodExpiryDays ?? 3));
      const existing = byName.get(lot.itemName);
      if (!existing) {
        byName.set(lot.itemName, {
          itemName: lot.itemName,
          soonestDays: d,
          isExpiring: isExp,
        });
      } else {
        existing.isExpiring = existing.isExpiring || isExp;
        if (d !== null && (existing.soonestDays === null || d < existing.soonestDays)) {
          existing.soonestDays = d;
        }
      }
    }

    return Array.from(byName.values()).sort((a, b) => {
      if (a.isExpiring !== b.isExpiring) return a.isExpiring ? -1 : 1;
      if (a.soonestDays !== null && b.soonestDays !== null) {
        return a.soonestDays - b.soonestDays;
      }
      if (a.soonestDays !== null) return -1;
      if (b.soonestDays !== null) return 1;
      return a.itemName.localeCompare(b.itemName, 'ja');
    });
  }, [items, notifications, group]);

  const [selectedIngredients, setSelectedIngredients] = useState<string[]>(() => {
    if (preselectedIngredients && preselectedIngredients.length > 0) {
      return preselectedIngredients.slice(0, 4);
    }
    const exp = activeFoodLots.filter((i) => i.isExpiring).slice(0, 2);
    if (exp.length > 0) return exp.map((i) => i.itemName);
    return activeFoodLots.slice(0, 2).map((i) => i.itemName);
  });

  useEffect(() => {
    if (preselectedIngredients && preselectedIngredients.length > 0) {
      setSelectedIngredients(preselectedIngredients.slice(0, 4));
    }
  }, [preselectedIngredients]);

  const [cuisine, setCuisine] = useState<RecipeCuisineCode>('all');
  const [keyword, setKeyword] = useState('');
  const [recipes, setRecipes] = useState<RecipeResult[]>([]);
  const [sourcesUsed, setSourcesUsed] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeResult | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [shoppingVisibility, setShoppingVisibility] = useState<Visibility>(
    group ? 'shared' : 'personal',
  );
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [addedIngredients, setAddedIngredients] = useState<Record<string, boolean>>({});

  const runSearch = useCallback(
    async (nextCuisine: RecipeCuisineCode, nextIngredients: string[], nextKeyword: string) => {
      setLoading(true);
      setErrorMsg(null);
      setHasSearched(true);
      try {
        const res = await api.searchRecipes({
          ingredients: nextIngredients,
          cuisine: nextCuisine,
          keyword: nextKeyword.trim() || undefined,
        });
        setRecipes(res.recipes);
        setSourcesUsed(res.sourcesUsed);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'レシピの取得に失敗しました',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Run initial search cleanly when mounted
  useEffect(() => {
    if (activeFoodLots.length > 0 && !hasSearched) {
      const initIng =
        selectedIngredients.length > 0
          ? selectedIngredients
          : activeFoodLots.slice(0, 2).map((i) => i.itemName);
      setSelectedIngredients(initIng);
      runSearch(cuisine, initIng, keyword);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFoodLots.length]);

  const toggleIngredient = (name: string) => {
    setSelectedIngredients((prev) => {
      if (prev.includes(name)) {
        return prev.filter((x) => x !== name);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), name];
      }
      return [...prev, name];
    });
  };

  const handleCuisineChange = (next: RecipeCuisineCode) => {
    setCuisine(next);
    runSearch(next, selectedIngredients, keyword);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(cuisine, selectedIngredients, keyword);
  };

  const handleAddSingleIngredient = async (
    recipeTitle: string,
    ing: RecipeIngredientStatus,
  ) => {
    const cleanName = ing.displayName.replace(/\s*\([^)]*\)\s*$/, '').trim() || ing.displayName;
    const key = `${recipeTitle}::${ing.raw}`;
    setAddingKey(key);
    setErrorMsg(null);
    try {
      const effectiveVis: Visibility =
        shoppingVisibility === 'shared' && group ? 'shared' : 'personal';
      await api.addShoppingItem({
        itemName: cleanName,
        quantity: 1,
        unit: '個',
        categoryKind: 'food',
        note: `レシピ「${recipeTitle}」用 (${ing.raw})`,
        visibility: effectiveVis,
      });
      setAddedIngredients((prev) => ({ ...prev, [key]: true }));
      setStatusMsg(`「${cleanName}」を買い物リストに追加しました。`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '買い物リストへの追加に失敗しました',
      );
    } finally {
      setAddingKey(null);
    }
  };

  const handleAddAllMissing = async (recipe: RecipeResult) => {
    const missing = recipe.ingredients.filter(
      (i) => !i.inStock && !i.isPantryStaple,
    );
    if (missing.length === 0) return;

    setAddingKey(`all::${recipe.id}`);
    setErrorMsg(null);
    try {
      const effectiveVis: Visibility =
        shoppingVisibility === 'shared' && group ? 'shared' : 'personal';
      let count = 0;
      for (const ing of missing.slice(0, 8)) {
        const cleanName = ing.displayName.replace(/\s*\([^)]*\)\s*$/, '').trim() || ing.displayName;
        const key = `${recipe.title}::${ing.raw}`;
        if (addedIngredients[key]) continue;
        await api.addShoppingItem({
          itemName: cleanName,
          quantity: 1,
          unit: '個',
          categoryKind: 'food',
          note: `レシピ「${recipe.title}」用 (${ing.raw})`,
          visibility: effectiveVis,
        });
        setAddedIngredients((prev) => ({ ...prev, [key]: true }));
        count += 1;
      }
      await onRefresh();
      setStatusMsg(
        count > 0
          ? `「${recipe.title}」の不足食材 ${count}品 を買い物リストに追加しました。`
          : '不足食材はすべて追加済みです。',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '買い物リストへの一括追加に失敗しました',
      );
    } finally {
      setAddingKey(null);
    }
  };

  return (
    <div className="space-y-6 pb-20 md:pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            使い切りレシピ検索（日本・世界各国）
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            期限が近い冷蔵庫の食材をもとに、クラシル（日本料理）や世界各国の公開レシピを実検索し、家にある材料・足りない材料を照合します。
          </p>
        </div>
        {onOpenShopping && (
          <button
            type="button"
            onClick={onOpenShopping}
            className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-200 hover:border-teal-600 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <ShoppingCart className="w-3.5 h-3.5 text-teal-700" />
            <span>買い物リストを見る</span>
          </button>
        )}
      </div>

      {/* Ingredient Picker & Cuisine Filter Card */}
      <form
        onSubmit={handleFormSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              1. 使い切りたい冷蔵庫の食材を選択（最大4つ · 期限が近い順）
            </span>
            {activeFoodLots.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const topExp = activeFoodLots
                    .filter((i) => i.isExpiring)
                    .slice(0, 3)
                    .map((i) => i.itemName);
                  const next =
                    topExp.length > 0
                      ? topExp
                      : activeFoodLots.slice(0, 2).map((i) => i.itemName);
                  setSelectedIngredients(next);
                  runSearch(cuisine, next, keyword);
                }}
                className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
              >
                期限間近の食材を自動選択
              </button>
            )}
          </div>

          {activeFoodLots.length === 0 ? (
            <p className="text-xs text-slate-500">
              冷蔵庫に追跡中の食材がありません。下のキーワード欄に材料名を入力してレシピを検索できます。
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {activeFoodLots.map((lot) => {
                const selected = selectedIngredients.includes(lot.itemName);
                const dayText =
                  lot.soonestDays === null
                    ? ''
                    : lot.soonestDays < 0
                      ? '期限切れ'
                      : lot.soonestDays === 0
                        ? '今日まで'
                        : `残${lot.soonestDays}日`;

                return (
                  <button
                    key={lot.itemName}
                    type="button"
                    onClick={() => toggleIngredient(lot.itemName)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : lot.isExpiring
                          ? 'bg-amber-50/80 border-amber-300 text-amber-900 hover:border-amber-500'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{lot.itemName}</span>
                    {dayText && (
                      <span
                        className={`text-[11px] tabular-nums ${
                          selected
                            ? 'text-teal-100'
                            : lot.isExpiring
                              ? 'text-rose-700 font-semibold'
                              : 'text-slate-500'
                        }`}
                      >
                        · {dayText}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Country / Cuisine Filter Bar */}
        <div className="space-y-2 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Globe className="w-3.5 h-3.5 text-teal-700" />
            <span>2. 料理の国・ジャンル</span>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CUISINE_FILTERS.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => handleCuisineChange(c.code)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  cuisine === c.code
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        {/* Keyword + Search Trigger */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="追加キーワード（例: 時短、スープ、炒め物、パスタ）"
              className="w-full min-h-[44px] pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>{loading ? 'レシピを検索中...' : 'レシピを探す'}</span>
          </button>
        </div>
      </form>

      {statusMsg && (
        <div className="p-3.5 bg-teal-50 border border-teal-200 rounded-xl text-sm text-teal-900 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label="閉じる"
            className="p-1 text-teal-700 hover:text-teal-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Results Header Meta */}
      {!loading && recipes.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
          <span>
            {recipes.length}件のレシピが見つかりました
            {sourcesUsed.length > 0 ? ` · 取得元: ${sourcesUsed.join(' / ')}` : ''}
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">不足分の追加先:</span>
            <button
              type="button"
              disabled={!group}
              onClick={() => setShoppingVisibility('shared')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                shoppingVisibility === 'shared' && group
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              <Users className="w-3 h-3" />
              <span>{group ? `${group.name}共有` : '共有'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShoppingVisibility('personal')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                shoppingVisibility === 'personal' || !group
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>自分用</span>
            </button>
          </div>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-slate-200" />
              <div className="p-4 space-y-2.5">
                <div className="h-3 w-1/2 bg-slate-200 rounded" />
                <div className="h-5 w-4/5 bg-slate-200 rounded" />
                <div className="h-3 w-full bg-slate-100 rounded" />
                <div className="h-10 w-full bg-slate-100 rounded-xl mt-3" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && hasSearched && recipes.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <ChefHat className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-base font-medium text-slate-800">
            条件に一致するレシピが見つかりませんでした
          </p>
          <p className="text-sm text-slate-500">
            食材の選択を1つに絞るか、「すべて（日本＋世界）」に切り替えて再検索してみてください。
          </p>
        </div>
      )}

      {/* Recipe Cards Grid */}
      {!loading && recipes.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {recipes.map((recipe) => {
            const missingCore = recipe.ingredients.filter(
              (i) => !i.inStock && !i.isPantryStaple,
            );
            const showFallback = !recipe.imageUrl || brokenImages[recipe.id];
            const isBulkBusy = addingKey === `all::${recipe.id}`;

            return (
              <article
                key={recipe.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col"
              >
                {/* 4:3 Image with fallback */}
                <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                  {showFallback ? (
                    <div className="w-full h-full bg-gradient-to-br from-slate-100 to-slate-200 flex flex-col items-center justify-center p-4 text-center">
                      <ChefHat className="w-8 h-8 text-slate-400 mb-2" />
                      <span className="text-xs font-medium text-slate-600 line-clamp-2">
                        {recipe.title}
                      </span>
                    </div>
                  ) : (
                    <img
                      src={recipe.imageUrl!}
                      alt={recipe.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [recipe.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                {/* Card Body */}
                <div className="p-4 flex-1 flex flex-col gap-2.5">
                  {/* Unboxed 1-line metadata */}
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                    <span className="font-semibold text-teal-800">
                      {recipe.sourceName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{recipe.cuisineLabel}</span>
                    {recipe.cookMinutes && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>約{recipe.cookMinutes}分</span>
                        </span>
                      </>
                    )}
                    {recipe.servings && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{recipe.servings}</span>
                      </>
                    )}
                  </div>

                  <h3 className="text-base font-bold text-slate-900 leading-snug line-clamp-2">
                    {recipe.title}
                  </h3>

                  {/* Inventory & Missing Ingredient Summary */}
                  <div className="space-y-1 text-xs tabular-nums">
                    {recipe.matchedInventoryCount > 0 ? (
                      <div className="text-emerald-700 font-medium">
                        在庫で使える ({recipe.matchedInventoryCount}品
                        {recipe.expiringMatchedCount > 0
                          ? ` · うち期限間近 ${recipe.expiringMatchedCount}品`
                          : ''}
                        ): {recipe.matchedIngredientNames.slice(0, 3).join('、')}
                        {recipe.matchedIngredientNames.length > 3 ? ' 他' : ''}
                      </div>
                    ) : (
                      <div className="text-slate-500">
                        選択国の人気メニュー（基本調味料・買い足しで作れます）
                      </div>
                    )}

                    {missingCore.length > 0 ? (
                      <div className="text-slate-600 line-clamp-2">
                        不足食材 ({missingCore.length}品):{' '}
                        {missingCore
                          .slice(0, 3)
                          .map((m) => m.displayName)
                          .join('、')}
                        {missingCore.length > 3 ? ' 他' : ''}
                      </div>
                    ) : (
                      <div className="text-teal-700 font-medium">
                        主な材料が冷蔵庫に揃っています
                      </div>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRecipe(recipe)}
                      className="min-h-[40px] flex-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      作り方・材料を見る
                    </button>

                    {missingCore.length > 0 && (
                      <button
                        type="button"
                        disabled={isBulkBusy}
                        onClick={() => handleAddAllMissing(recipe)}
                        className="min-h-[40px] px-3 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>不足追加</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recipe Detail Modal */}
      {selectedRecipe && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedRecipe.title}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-2xl max-h-[90vh] rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                  <span className="font-semibold text-teal-800">
                    {selectedRecipe.sourceName}
                  </span>
                  <span>·</span>
                  <span>{selectedRecipe.cuisineLabel}</span>
                  {selectedRecipe.cookMinutes && (
                    <>
                      <span>·</span>
                      <span>約{selectedRecipe.cookMinutes}分</span>
                    </>
                  )}
                  {selectedRecipe.servings && (
                    <>
                      <span>·</span>
                      <span>{selectedRecipe.servings}</span>
                    </>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-0.5">
                  {selectedRecipe.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecipe(null)}
                aria-label="閉じる"
                className="min-h-[40px] min-w-[40px] p-2 text-slate-500 hover:text-slate-900 rounded-xl cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scroll Body */}
            <div className="p-5 overflow-y-auto space-y-5">
              {selectedRecipe.imageUrl && !brokenImages[selectedRecipe.id] && (
                <div className="aspect-[16/9] rounded-xl overflow-hidden bg-slate-100">
                  <img
                    src={selectedRecipe.imageUrl}
                    alt={selectedRecipe.title}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenImages((prev) => ({
                        ...prev,
                        [selectedRecipe.id]: true,
                      }))
                    }
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              {/* Ingredients Breakdown */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    材料と冷蔵庫の照合 ({selectedRecipe.ingredients.length}品)
                  </h4>
                  {selectedRecipe.ingredients.some(
                    (i) => !i.inStock && !i.isPantryStaple,
                  ) && (
                    <button
                      type="button"
                      disabled={addingKey === `all::${selectedRecipe.id}`}
                      onClick={() => handleAddAllMissing(selectedRecipe)}
                      className="min-h-[36px] px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>足りない材料をまとめて追加</span>
                    </button>
                  )}
                </div>

                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {selectedRecipe.ingredients.map((ing, idx) => {
                    const key = `${selectedRecipe.title}::${ing.raw}`;
                    const alreadyAdded = Boolean(addedIngredients[key]);
                    const isBusy = addingKey === key;
                    return (
                      <li
                        key={`${idx}-${ing.raw}`}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-medium text-slate-900">
                            {ing.raw}
                          </div>
                          {ing.inStock ? (
                            <div className="text-emerald-700">
                              在庫あり: {ing.matchedInventoryName}
                              {ing.isExpiringMatch ? '（期限間近）' : ''}
                            </div>
                          ) : ing.isPantryStaple ? (
                            <div className="text-slate-400">常備調味料</div>
                          ) : (
                            <div className="text-amber-700">
                              在庫なし · 買い物候補（{ing.displayName}）
                            </div>
                          )}
                        </div>

                        {!ing.inStock && !ing.isPantryStaple && (
                          <button
                            type="button"
                            disabled={isBusy || alreadyAdded}
                            onClick={() =>
                              handleAddSingleIngredient(selectedRecipe.title, ing)
                            }
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                              alreadyAdded
                                ? 'bg-teal-50 text-teal-800'
                                : 'bg-slate-100 hover:bg-teal-700 hover:text-white text-slate-700'
                            }`}
                          >
                            {alreadyAdded ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>追加済み</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>リスト追加</span>
                              </>
                            )}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Steps */}
              {selectedRecipe.steps.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-sm font-bold text-slate-900">作り方</h4>
                  <ol className="space-y-2.5">
                    {selectedRecipe.steps.map((step, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-3 text-xs sm:text-sm text-slate-700 leading-relaxed"
                      >
                        <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-700 font-mono tabular-nums font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
              <a
                href={selectedRecipe.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-4 py-2 bg-white border border-slate-300 hover:border-slate-500 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{selectedRecipe.sourceName} で元のレシピを見る</span>
              </a>
              <button
                type="button"
                onClick={() => setSelectedRecipe(null)}
                className="min-h-[40px] px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
