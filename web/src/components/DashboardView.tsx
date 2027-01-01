import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Package,
  Plus,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { api, formatMoney, formatQuantity } from '../api';
import { getMessages } from '../i18n';
import type {
  AppLanguage,
  CurrencyCode,
  FamilyGroup,
  InventoryLot,
  LearnedPurchasePattern,
  NotificationItem,
  ReceiptRecord,
  ShoppingListItem,
  ShoppingSuggestion,
  UserProfile,
} from '../../../core/types';
import { ItemIcon } from './ItemIcon';
import { LedgerView } from './LedgerView';
import { ShoppingConfidenceDashboard } from './ShoppingConfidenceDashboard';

interface DashboardViewProps {
  appLanguage: AppLanguage;
  user: UserProfile;
  group: FamilyGroup | null;
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  notifications: NotificationItem[];
  shoppingList: ShoppingListItem[];
  shoppingSuggestions: ShoppingSuggestion[];
  learnedPatterns: LearnedPurchasePattern[];
  unreadChatCount: number;
  onRefresh: () => Promise<void>;
  onOpenScanner: () => void;
  onNavigateManage: (subTab: 'inventory' | 'shopping' | 'split') => void;
  onNavigateComms: (subTab: 'chat' | 'alerts') => void;
  onOpenExport?: (month: string, scope: 'all' | 'shared' | 'personal') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  appLanguage,
  user,
  group,
  items,
  receipts,
  notifications,
  shoppingList,
  shoppingSuggestions,
  learnedPatterns,
  unreadChatCount,
  onRefresh,
  onOpenScanner,
  onNavigateManage,
  onNavigateComms,
  onOpenExport,
}) => {
  const t = getMessages(appLanguage);
  const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
  const [scopeFilter, setScopeFilter] = useState<'all' | 'shared' | 'personal'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const trackedActive = items.filter(
      (i) => i.trackInventory && i.remainingQuantity > 0,
    );
    const foodCount = trackedActive.filter((i) => i.categoryKind === 'food').length;
    const dailyCount = trackedActive.filter((i) => i.categoryKind === 'daily').length;

    const uncheckedShopping = shoppingList.filter((s) => !s.checked);
    const shoppingEstimatedTotal = uncheckedShopping.reduce((sum, s) => {
      if (
        typeof s.estimatedTotalPrice === 'number' &&
        Number.isFinite(s.estimatedTotalPrice) &&
        s.priceSource !== 'unavailable'
      ) {
        return sum + s.estimatedTotalPrice;
      }
      return sum;
    }, 0);

    return {
      totalActive: trackedActive.length,
      foodCount,
      dailyCount,
      uncheckedShoppingCount: uncheckedShopping.length,
      shoppingEstimatedTotal,
      urgentAlertCount: notifications.filter((n) => n.severity === 'urgent').length,
    };
  }, [items, shoppingList, notifications]);

  const handleQuickAddSuggestion = async (sug: ShoppingSuggestion) => {
    setBusyId(sug.id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.addShoppingItem({
        itemName: sug.itemName,
        quantity: sug.quantity,
        unit: sug.unit,
        categoryKind: sug.categoryKind,
        note: `${t.confidenceAvgCycle} · ${sug.avgIntervalDays}${t.confidenceDaysUnit}`,
        visibility: sug.visibility === 'shared' && group ? 'shared' : 'personal',
      });
      await onRefresh();
      setStatusMsg(`${sug.itemName} · ${t.alertsAdded}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '追加に失敗しました');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-7 pb-16">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            {t.dashboardTitle}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {group ? `「${group.name}」` : user.name}
            {t.dashboardSubtitleSuffix}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={onOpenScanner}
            className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.dashboardBtnRegister}</span>
          </button>
        </div>
      </div>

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

      {/* Top Primary Section: Household Ledger (家計簿・支出分析) */}
      <LedgerView
        embedded
        appLanguage={appLanguage}
        user={user}
        group={group}
        items={items}
        receipts={receipts}
        onRefresh={onRefresh}
        onOpenExport={onOpenExport}
      />

      {/* 3-Column Operational Summary Strip (Inventory, Shopping Estimate, Alerts/Inbox) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateManage('inventory')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-4 transition-colors cursor-pointer space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.dashboardKpiStock}</span>
            <Package className="w-4 h-4 text-teal-700" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {metrics.totalActive}
            {t.dashboardKpiStockUnit && (
              <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                {t.dashboardKpiStockUnit}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {t.dashboardKpiFood} {metrics.foodCount} · {t.dashboardKpiDaily} {metrics.dailyCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateManage('shopping')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-4 transition-colors cursor-pointer space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.dashboardKpiShopping}</span>
            <ShoppingCart className="w-4 h-4 text-teal-700" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatMoney(metrics.shoppingEstimatedTotal, baseCurrency)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {t.dashboardKpiUnchecked} {metrics.uncheckedShoppingCount} · {t.dashboardKpiSuggestions}{' '}
            {shoppingSuggestions.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateComms(notifications.length > 0 ? 'alerts' : 'chat')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-4 transition-colors cursor-pointer space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.dashboardKpiComms}</span>
            <Bell className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {notifications.length}
            {t.dashboardKpiCountUnit && (
              <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                {t.dashboardKpiCountUnit}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {metrics.urgentAlertCount > 0
              ? `${t.dashboardKpiUrgent} ${metrics.urgentAlertCount}`
              : t.dashboardKpiNoUrgent}
            {' · '}
            {t.dashboardKpiUnreadChat} {unreadChatCount}
          </div>
        </button>
      </div>

      {/* 2-Column Action Overview: Urgent Alerts & Replenishment / Shopping */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Left: Alerts Highlight (no recipe search links on Dashboard) */}
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                {t.dashboardAlertsCardTitle} ({notifications.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateComms('alerts')}
              className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{t.dashboardSeeAll}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 flex-1 flex items-center justify-center">
              {t.dashboardNoAlerts}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 flex-1">
              {notifications.slice(0, 4).map((n) => (
                <div
                  key={n.id}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ItemIcon
                      name={n.itemName}
                      categoryKind={n.categoryKind}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {n.itemName}
                      </div>
                      <div
                        className={`text-xs truncate ${
                          n.severity === 'urgent' ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      >
                        {n.message}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateManage(n.type === 'expiry' ? 'inventory' : 'shopping')
                    }
                    className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer shrink-0"
                  >
                    {n.type === 'expiry' ? t.dashboardSeeRecipes : t.dashboardGoShopping}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: Replenishment Suggestions & Upcoming Shopping */}
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-700 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                {t.dashboardReplenishTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateManage('shopping')}
              className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{t.dashboardGoShoppingList}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {shoppingSuggestions.length === 0 && metrics.uncheckedShoppingCount === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 flex-1 flex items-center justify-center">
              {t.dashboardNoReplenish}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 flex-1">
              {shoppingSuggestions.slice(0, 3).map((sug) => (
                <div
                  key={sug.id}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ItemIcon
                      name={sug.itemName}
                      categoryKind={sug.categoryKind}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {sug.itemName}{' '}
                        <span className="text-xs font-mono font-normal text-slate-500">
                          {formatQuantity(sug.quantity, sug.unit)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate tabular-nums">
                        {sug.avgIntervalDays}
                        {t.confidenceDaysUnit} ({t.confidenceAvgCycle}) ·{' '}
                        {t.dashboardConfidenceLabel} {sug.confidenceScore}%
                        {typeof sug.estimatedTotalPrice === 'number'
                          ? ` · ${t.dashboardEstimatedLabel} ${formatMoney(sug.estimatedTotalPrice, sug.priceCurrency || baseCurrency)}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === sug.id}
                    onClick={() => handleQuickAddSuggestion(sug)}
                    className="min-h-[38px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.dashboardAddBtn}</span>
                  </button>
                </div>
              ))}

              {shoppingList
                .filter((s) => !s.checked)
                .slice(0, Math.max(1, 4 - Math.min(3, shoppingSuggestions.length)))
                .map((s) => (
                  <div
                    key={s.id}
                    className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 bg-slate-50/50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ItemIcon
                        name={s.itemName}
                        categoryKind={s.categoryKind}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {s.itemName}{' '}
                          <span className="text-xs font-mono text-slate-500">
                            {formatQuantity(s.quantity, s.unit)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {t.dashboardInListLabel} ·{' '}
                          {s.visibility === 'shared'
                            ? `${group?.name || t.scopeGroupDefault} ${t.scopeSharedSuffix}`
                            : t.scopePersonal}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-slate-800 shrink-0">
                      {typeof s.estimatedTotalPrice === 'number' &&
                      s.priceSource !== 'unavailable'
                        ? formatMoney(s.estimatedTotalPrice, s.priceCurrency || baseCurrency)
                        : '—'}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>

      {/* Auto-Replenish Rules (Default Collapsed) */}
      <ShoppingConfidenceDashboard
        defaultCollapsed
        appLanguage={appLanguage}
        group={group}
        learnedPatterns={learnedPatterns}
        scopeFilter={scopeFilter}
        onScopeChange={setScopeFilter}
        onRefresh={onRefresh}
        onStatusMessage={(msg) => setStatusMsg(msg || null)}
        onErrorMessage={(msg) => setErrorMsg(msg || null)}
      />
    </div>
  );
};
