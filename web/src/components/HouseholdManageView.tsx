import React, { useMemo } from 'react';
import {
  Package,
  ShoppingCart,
  UtensilsCrossed,
} from 'lucide-react';
import { getMessages } from '../i18n';
import type {
  AppLanguage,
  CategoryDef,
  CurrencyCode,
  FamilyGroup,
  InventoryLot,
  LearnedPurchasePattern,
  NotificationItem,
  ReceiptRecord,
  ShoppingListItem,
  ShoppingSuggestion,
  SplitBillRecord,
  UserProfile,
} from '../../../core/types';
import { InventoryView } from './InventoryView';
import { ShoppingListView } from './ShoppingListView';
import { SplitBillView } from './SplitBillView';

export type ManageSubTab = 'inventory' | 'shopping' | 'split';

interface HouseholdManageViewProps {
  appLanguage: AppLanguage;
  subTab: ManageSubTab;
  onSubTabChange: (next: ManageSubTab) => void;
  user: UserProfile;
  group: FamilyGroup | null;
  categories: CategoryDef[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  notifications: NotificationItem[];
  shoppingList: ShoppingListItem[];
  shoppingSuggestions: ShoppingSuggestion[];
  learnedPatterns: LearnedPurchasePattern[];
  fxRates: Record<CurrencyCode, number>;
  splitBills: SplitBillRecord[];
  showDemoSamples?: boolean;
  onRefresh: () => Promise<void>;
  onOpenScanner: () => void;
  shoppingAddOpen?: boolean;
  onOpenShoppingAdd?: () => void;
  onCloseShoppingAdd?: () => void;
  onOpenRecipes: (preselectedNames?: string[]) => void;
  onOpenFriendsSettings: () => void;
  onOpenDashboard: () => void;
}

export const HouseholdManageView: React.FC<HouseholdManageViewProps> = ({
  appLanguage,
  subTab,
  onSubTabChange,
  user,
  group,
  categories,
  items,
  receipts,
  notifications,
  shoppingList,
  shoppingSuggestions,
  learnedPatterns,
  fxRates,
  splitBills,
  showDemoSamples = false,
  onRefresh,
  onOpenScanner,
  shoppingAddOpen,
  onOpenShoppingAdd,
  onCloseShoppingAdd,
  onOpenRecipes,
  onOpenFriendsSettings,
  onOpenDashboard,
}) => {
  const t = getMessages(appLanguage);

  const activeInventoryCount = useMemo(
    () => items.filter((i) => i.trackInventory && i.remainingQuantity > 0).length,
    [items],
  );
  const uncheckedShoppingCount = useMemo(
    () => shoppingList.filter((s) => !s.checked).length,
    [shoppingList],
  );

  const tabs: {
    id: ManageSubTab;
    label: string;
    count?: number;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'inventory',
      label: t.subInventory,
      count: activeInventoryCount,
      Icon: Package,
    },
    {
      id: 'shopping',
      label: t.subShopping,
      count: uncheckedShoppingCount,
      Icon: ShoppingCart,
    },
    {
      id: 'split',
      label: t.subSplit,
      Icon: UtensilsCrossed,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Unified Workspace Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            {t.navManage}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {t.manageSubtitle}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="くらし管理セクション"
          className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto max-w-full self-start sm:self-auto"
        >
          {tabs.map(({ id, label, count, Icon }) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSubTabChange(id)}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-teal-700' : ''}`} />
                <span>{label}</span>
                {typeof count === 'number' && count > 0 && (
                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                    ({count})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Sub-View */}
      {subTab === 'inventory' && (
        <InventoryView
          appLanguage={appLanguage}
          user={user}
          group={group}
          categories={categories}
          items={items}
          notifications={notifications}
          onRefresh={onRefresh}
          onOpenScanner={onOpenScanner}
          onOpenRecipes={onOpenRecipes}
        />
      )}

      {subTab === 'shopping' && (
        <ShoppingListView
          appLanguage={appLanguage}
          user={user}
          group={group}
          items={items}
          receipts={receipts}
          shoppingList={shoppingList}
          shoppingSuggestions={shoppingSuggestions}
          learnedPatterns={learnedPatterns}
          addModalOpen={shoppingAddOpen}
          onOpenAddModal={onOpenShoppingAdd}
          onCloseAddModal={onCloseShoppingAdd}
          onRefresh={onRefresh}
          onOpenFriendsSettings={onOpenFriendsSettings}
          onOpenDashboard={onOpenDashboard}
        />
      )}

      {subTab === 'split' && (
        <SplitBillView
          appLanguage={appLanguage}
          user={user}
          group={group}
          fxRates={fxRates}
          splitBills={splitBills}
          showDemoSamples={showDemoSamples}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
};
