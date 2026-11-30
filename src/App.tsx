import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChefHat,
  LogOut,
  MessageCircle,
  Package,
  Plus,
  RefreshCw,
  ShoppingCart,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { api, getAuthToken, setAuthToken } from './api';
import {
  AlertsAndSettingsView,
  type SettingsSubPage,
} from './components/AlertsAndSettingsView';
import { AuthScreen } from './components/AuthScreen';
import { GroupChatView } from './components/GroupChatView';
import { InventoryView } from './components/InventoryView';
import { LedgerView } from './components/LedgerView';
import { RecipeFinderView } from './components/RecipeFinderView';
import { ScannerModal } from './components/ScannerModal';
import { ShoppingListView } from './components/ShoppingListView';
import { SplitBillView } from './components/SplitBillView';
import { getMessages } from './i18n';
import type {
  AppStatePayload,
  GroupChatMessage,
  NotificationItem,
  ShoppingListItem,
  UserProfile,
} from './types';

type NavTab =
  | 'inventory'
  | 'shopping'
  | 'recipes'
  | 'chat'
  | 'ledger'
  | 'split'
  | 'alerts'
  | 'settings';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [appState, setAppState] = useState<AppStatePayload | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('inventory');
  const [preselectedRecipeIngredients, setPreselectedRecipeIngredients] =
    useState<string[] | undefined>(undefined);
  const [settingsSubPage, setSettingsSubPage] =
    useState<SettingsSubPage>('menu');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [loadingState, setLoadingState] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    senderName: string;
    text: string;
    targetTab: NavTab;
    actionLabel: string;
  } | null>(null);

  const activeTabRef = useRef<NavTab>(activeTab);
  activeTabRef.current = activeTab;
  const userIdRef = useRef<string | null>(user?.id || null);
  userIdRef.current = user?.id || null;

  const refreshState = useCallback(async () => {
    try {
      const data = await api.getState();
      setAppState(data);
      setUser(data.user);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'データの読み込みに失敗しました',
      );
    }
  }, []);

  const handleManualSync = async () => {
    setSyncing(true);
    await refreshState().finally(() => setSyncing(false));
  };

  useEffect(() => {
    if (!user) return;
    setLoadingState(true);
    refreshState().finally(() => setLoadingState(false));

    const timer = setInterval(() => {
      refreshState();
    }, 30000);
    return () => clearInterval(timer);
  }, [user?.id, refreshState]);

  // Real-time WebSocket connection for group chat, fridge add/use alerts, shopping list & friend updates
  useEffect(() => {
    if (!user) return;
    const token = getAuthToken();
    if (!token) return;

    let closedIntentionally = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;
    let attempt = 0;

    const connect = () => {
      if (closedIntentionally) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      socket = new WebSocket(url);

      socket.onopen = () => {
        attempt = 0;
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            message?: GroupChatMessage;
            item?: ShoppingListItem;
            autoAdded?: boolean;
            notification?: NotificationItem;
          };

          if (payload.type === 'chat:message' && payload.message) {
            const incoming = payload.message;
            setAppState((prev) => {
              if (!prev || prev.group?.id !== incoming.groupId) return prev;
              if (prev.chatMessages.some((m) => m.id === incoming.id)) {
                return prev;
              }
              return {
                ...prev,
                chatMessages: [...prev.chatMessages, incoming],
              };
            });

            if (activeTabRef.current !== 'chat') {
              setUnreadChatCount((c) => c + 1);
            }

            if (
              (incoming.kind === 'inventory_add' ||
                incoming.kind === 'inventory_use' ||
                incoming.kind === 'shopping_update') &&
              incoming.senderId !== userIdRef.current
            ) {
              setLiveToast({
                id: incoming.id,
                senderName: incoming.senderName,
                text: incoming.text,
                targetTab: incoming.kind === 'shopping_update' ? 'shopping' : 'chat',
                actionLabel:
                  incoming.kind === 'shopping_update'
                    ? '買い物リストで確認する →'
                    : 'チャットで確認する →',
              });
              if (
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                new Notification(`Kurashiko · ${incoming.senderName}`, {
                  body: incoming.text,
                });
              }
            }
          } else if (payload.type === 'prediction:alert' && payload.notification) {
            const pred = payload.notification;
            setLiveToast({
              id: `${pred.id}-${Date.now()}`,
              senderName: '補充予測アラート',
              text: `${pred.itemName}: ${pred.message}`,
              targetTab: 'shopping',
              actionLabel: '買い物リストの提案を見る →',
            });
            if (
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              new Notification(`Kurashiko 補充予測 · ${pred.itemName}`, {
                body: pred.message,
              });
            }
            refreshState();
          } else if (payload.type === 'shopping:updated') {
            if (payload.autoAdded && payload.item && payload.item.visibility === 'personal') {
              setLiveToast({
                id: `auto-${payload.item.id}`,
                senderName: '自動補充',
                text: `${payload.item.itemName} を自分用の買い物リストに自動追加しました（${payload.item.autoAddedReason || '在庫少'}）`,
                targetTab: 'shopping',
                actionLabel: '買い物リストで確認する →',
              });
            }
            refreshState();
          } else if (
            payload.type === 'inventory:updated' ||
            payload.type === 'group:updated' ||
            payload.type === 'friend:updated'
          ) {
            refreshState();
          }
        } catch {
          // Ignore invalid socket frames
        }
      };

      socket.onclose = () => {
        if (closedIntentionally) return;
        const delay = Math.min(10000, 1200 * Math.pow(1.6, attempt));
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      closedIntentionally = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close();
      }
    };
  }, [user?.id, refreshState]);

  useEffect(() => {
    if (!liveToast) return;
    const t = setTimeout(() => setLiveToast(null), 6500);
    return () => clearTimeout(t);
  }, [liveToast?.id]);

  useEffect(() => {
    if (activeTab === 'chat') {
      setUnreadChatCount(0);
    }
  }, [activeTab]);

  const handleAuthenticated = (authedUser: UserProfile) => {
    setAppState(null);
    setUser(authedUser);
    setUnreadChatCount(0);
    setLiveToast(null);
    setActiveTab('inventory');
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setAppState(null);
    setUnreadChatCount(0);
    setLiveToast(null);
  };

  const openFriendsSettings = () => {
    setSettingsSubPage('family');
    setActiveTab('settings');
  };

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const alertCount = appState?.notifications.length ?? 0;
  const friendReqCount = appState?.incomingFriendRequests.length ?? 0;
  const t = getMessages(appState?.group?.language);
  const showFab = activeTab === 'inventory' || activeTab === 'ledger';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24 md:pb-12">
      {/* Desktop Top Bar (3-zone contract) */}
      <header className="hidden md:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Kurashiko
          </button>

          {/* Zone 2: Single-line Nav Links */}
          <nav className="flex items-center gap-5 text-sm font-medium overflow-x-auto">
            {(
              [
                { id: 'inventory', label: t.navInventory },
                { id: 'shopping', label: t.navShopping },
                { id: 'recipes', label: t.navRecipes },
                {
                  id: 'chat',
                  label:
                    unreadChatCount > 0
                      ? `${t.navChat} (${unreadChatCount})`
                      : t.navChat,
                },
                { id: 'ledger', label: t.navLedger },
                { id: 'split', label: t.navSplit },
                {
                  id: 'alerts',
                  label:
                    alertCount > 0 ? `${t.navAlerts} (${alertCount})` : t.navAlerts,
                },
                {
                  id: 'settings',
                  label:
                    friendReqCount > 0
                      ? `${t.navSettings} (${friendReqCount})`
                      : t.navSettings,
                },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => {
                  if (nav.id === 'settings') setSettingsSubPage('menu');
                  setActiveTab(nav.id);
                }}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === nav.id
                    ? 'border-teal-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary Utility Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              className="min-h-[40px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{t.syncNow}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Top Bar */}
      <header className="md:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="h-[52px] px-4 flex items-center justify-between gap-2">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Kurashiko
          </span>
          <span className="text-xs text-slate-500 truncate">
            {appState?.group?.name ? `${appState.group.name} · ` : ''}
            {user.name}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('alerts')}
              aria-label={t.navAlerts}
              className={`relative min-h-[38px] min-w-[38px] p-2 rounded-lg inline-flex items-center justify-center cursor-pointer ${
                activeTab === 'alerts'
                  ? 'bg-teal-50 text-teal-700'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              <Bell className="w-4 h-4" />
              {alertCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 bg-rose-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                  {alertCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              aria-label={t.syncNow}
              className="min-h-[38px] min-w-[38px] p-2 bg-slate-100 text-slate-700 rounded-lg inline-flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Real-time Fridge / Group / Auto-Replenish Toast Banner */}
      {liveToast && (
        <div className="fixed top-16 md:top-20 right-4 left-4 md:left-auto md:max-w-md z-40 bg-slate-900 text-white rounded-2xl shadow-lg p-3.5 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-teal-300">
              お知らせ · {liveToast.senderName}
            </div>
            <p className="text-xs text-slate-100 leading-snug">{liveToast.text}</p>
            <button
              type="button"
              onClick={() => {
                const nextTab = liveToast.targetTab;
                setLiveToast(null);
                setActiveTab(nextTab);
              }}
              className="mt-1 text-[11px] font-semibold text-teal-300 hover:underline cursor-pointer"
            >
              {liveToast.actionLabel}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="閉じる"
            className="p-1 text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Quiet Account Context Bar below header on desktop */}
        <div className="hidden md:flex items-center justify-between text-xs text-slate-500 border-b border-slate-200/80 pb-3">
          <div className="flex items-center gap-2">
            {appState && appState.groups.length > 1 ? (
              <select
                value={appState.group?.id || ''}
                onChange={async (e) => {
                  await api.switchGroup(e.target.value);
                  await refreshState();
                }}
                aria-label="グループ切替"
                className="px-2 py-0.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
              >
                {appState.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.members.length}人)
                  </option>
                ))}
              </select>
            ) : (
              <span>{appState?.group?.name || t.noGroup}</span>
            )}
            <span>·</span>
            <span>
              {t.loggedInAs}: {user.name}
            </span>
            {appState?.group?.baseCurrency && (
              <>
                <span>·</span>
                <span className="font-mono">{appState.group.baseCurrency}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t.logout}</span>
          </button>
        </div>

        {loadError && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
            {loadError}
          </div>
        )}

        {loadingState && !appState ? (
          <div className="py-16 text-center text-sm text-slate-500">
            データを読み込み中...
          </div>
        ) : appState ? (
          <>
            {activeTab === 'inventory' && (
              <InventoryView
                user={appState.user}
                group={appState.group}
                categories={appState.categories}
                items={appState.items}
                notifications={appState.notifications}
                onRefresh={refreshState}
                onOpenScanner={() => setScannerOpen(true)}
                onOpenRecipes={(preselected) => {
                  setPreselectedRecipeIngredients(preselected);
                  setActiveTab('recipes');
                }}
              />
            )}

            {activeTab === 'shopping' && (
              <ShoppingListView
                user={appState.user}
                group={appState.group}
                shoppingList={appState.shoppingList}
                shoppingSuggestions={appState.shoppingSuggestions || []}
                learnedPatterns={appState.learnedPatterns || []}
                onRefresh={refreshState}
                onOpenFriendsSettings={openFriendsSettings}
              />
            )}

            {activeTab === 'recipes' && (
              <RecipeFinderView
                group={appState.group}
                items={appState.items}
                notifications={appState.notifications}
                preselectedIngredients={preselectedRecipeIngredients}
                onRefresh={refreshState}
                onOpenShopping={() => setActiveTab('shopping')}
              />
            )}

            {activeTab === 'chat' && (
              <GroupChatView
                user={appState.user}
                group={appState.group}
                groups={appState.groups}
                messages={appState.chatMessages}
                onRefresh={refreshState}
                onOpenFriendsSettings={openFriendsSettings}
              />
            )}

            {activeTab === 'ledger' && (
              <LedgerView
                user={appState.user}
                group={appState.group}
                items={appState.items}
                receipts={appState.receipts}
                onRefresh={refreshState}
              />
            )}

            {activeTab === 'split' && (
              <SplitBillView
                user={appState.user}
                group={appState.group}
                fxRates={appState.fxRates}
                splitBills={appState.splitBills}
                onRefresh={refreshState}
              />
            )}

            {(activeTab === 'alerts' || activeTab === 'settings') && (
              <div className="space-y-6">
                <AlertsAndSettingsView
                  mode={activeTab}
                  user={appState.user}
                  group={appState.group}
                  groups={appState.groups}
                  friends={appState.friends}
                  incomingFriendRequests={appState.incomingFriendRequests}
                  outgoingFriendRequests={appState.outgoingFriendRequests}
                  categories={appState.categories}
                  items={appState.items}
                  receipts={appState.receipts}
                  notifications={appState.notifications}
                  syncedAt={appState.syncedAt}
                  initialSubPage={settingsSubPage}
                  onRefresh={refreshState}
                  onSwitchUser={handleAuthenticated}
                />
                {activeTab === 'settings' && (
                  <div className="md:hidden max-w-2xl mx-auto pt-2">
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full min-h-[44px] px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-700 inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{t.logout}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </main>

      {/* Floating Action Button (FAB) — Inventory & Ledger pages only */}
      {showFab && (
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          aria-label={t.registerFab}
          className="fixed bottom-20 right-4 md:bottom-8 md:right-8 z-30 min-h-[54px] px-5 rounded-full bg-teal-700 hover:bg-teal-800 active:scale-95 text-white shadow-lg shadow-teal-900/25 inline-flex items-center gap-2 text-sm font-semibold transition-all cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          <span>{t.registerFab}</span>
        </button>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-7 items-center h-14">
          {(
            [
              { id: 'inventory', label: t.navInventory, Icon: Package, badge: 0 },
              { id: 'recipes', label: t.navRecipes, Icon: ChefHat, badge: 0 },
              { id: 'shopping', label: t.navShopping, Icon: ShoppingCart, badge: 0 },
              {
                id: 'chat',
                label: t.navChat,
                Icon: MessageCircle,
                badge: unreadChatCount,
              },
              { id: 'ledger', label: t.navLedger, Icon: Wallet, badge: 0 },
              { id: 'split', label: t.navSplit, Icon: UtensilsCrossed, badge: 0 },
              {
                id: 'settings',
                label: '設定',
                Icon: Users,
                badge: friendReqCount,
              },
            ] as const
          ).map(({ id, label, Icon, badge }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'settings') setSettingsSubPage('menu');
                  setActiveTab(id);
                }}
                className={`relative min-h-[44px] flex flex-col items-center justify-center cursor-pointer ${
                  active ? 'text-teal-700' : 'text-slate-500'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {badge > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-1 bg-rose-600 text-white text-[9px] font-bold rounded-full flex items-center justify-center">
                      {badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium tracking-tight mt-0.5 whitespace-nowrap">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Scanner / Batch OCR / Barcode / Manual Entry Modal */}
      {appState && (
        <ScannerModal
          isOpen={scannerOpen}
          onClose={() => setScannerOpen(false)}
          group={appState.group}
          categories={appState.categories}
          fxRates={appState.fxRates}
          onRegistered={refreshState}
        />
      )}
    </div>
  );
}

