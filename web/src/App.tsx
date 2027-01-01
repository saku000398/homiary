import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChefHat,
  Globe,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Package,
  Plus,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import {
  api,
  getAuthToken,
  getShowDemoSamples,
  getStoredAppLanguage,
  setAuthToken,
  setShowDemoSamples,
  setStoredAppLanguage,
} from './api';
import {
  AlertsAndSettingsView,
  type SettingsSubPage,
} from './components/AlertsAndSettingsView';
import { AuthScreen } from './components/AuthScreen';
import { CommsAndAlertsView } from './components/CommsAndAlertsView';
import { DashboardView } from './components/DashboardView';
import {
  HouseholdManageView,
  type ManageSubTab,
} from './components/HouseholdManageView';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';
import { RecipeFinderView } from './components/RecipeFinderView';
import { ScannerModal } from './components/ScannerModal';
import {
  getMessages,
  LANGUAGE_LABELS,
  LANGUAGE_SHORT_LABELS,
} from './i18n';
import type {
  AppLanguage,
  AppStatePayload,
  GroupChatMessage,
  NotificationItem,
  ShoppingListItem,
  UserProfile,
} from '../../core/types';

type NavTab = 'dashboard' | 'manage' | 'recipes' | 'comms' | 'settings';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [appState, setAppState] = useState<AppStatePayload | null>(null);
  const [appLanguage, setAppLanguage] = useState<AppLanguage>(
    () => getStoredAppLanguage() || 'ja',
  );
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [manageSubTab, setManageSubTab] = useState<ManageSubTab>('inventory');
  const [commsSubTab, setCommsSubTab] = useState<'chat' | 'alerts'>('chat');
  const [preselectedRecipeIngredients, setPreselectedRecipeIngredients] =
    useState<string[] | undefined>(undefined);
  const [settingsSubPage, setSettingsSubPage] =
    useState<SettingsSubPage>('menu');
  const [exportDefaults, setExportDefaults] = useState<{
    month?: string;
    scope?: 'all' | 'shared' | 'personal';
  }>({});
  const [showDemoSamples, setShowDemoSamplesState] = useState<boolean>(() =>
    getShowDemoSamples(),
  );
  const [scannerOpen, setScannerOpen] = useState(false);
  const [shoppingAddOpen, setShoppingAddOpen] = useState(false);
  const [chatInputFocused, setChatInputFocused] = useState(false);
  const [viewportMetrics, setViewportMetrics] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height:
      typeof window !== 'undefined'
        ? (window.visualViewport?.height ?? window.innerHeight)
        : 768,
    keyboardOpen: false,
  }));
  const baselineMobileHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 768,
  );
  const prevMobileWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1024,
  );
  const wasKeyboardOpenRef = useRef(false);
  const [loadingState, setLoadingState] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    senderName: string;
    text: string;
    targetTab: NavTab;
    targetManageSub?: ManageSubTab;
    targetCommsSub?: 'chat' | 'alerts';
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
      if (!getStoredAppLanguage()) {
        const fallback = data.user.preferredLanguage || data.group?.language;
        if (fallback) {
          setAppLanguage(fallback);
          setStoredAppLanguage(fallback);
        }
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'データの読み込みに失敗しました',
      );
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = appLanguage;
    }
  }, [appLanguage]);

  const handleChangeAppLanguage = useCallback(
    async (nextLang: AppLanguage) => {
      setAppLanguage(nextLang);
      setStoredAppLanguage(nextLang);
      setUser((prev) =>
        prev ? { ...prev, preferredLanguage: nextLang } : prev,
      );
      setAppState((prev) =>
        prev
          ? {
              ...prev,
              user: { ...prev.user, preferredLanguage: nextLang },
              group: prev.group ? { ...prev.group, language: nextLang } : null,
            }
          : prev,
      );
      if (getAuthToken()) {
        try {
          await api.updateUserLanguage(nextLang);
        } catch {
          // Local app preference stays active even if network is offline
        }
      }
    },
    [],
  );

  const handleToggleDemoSamples = useCallback((enabled: boolean) => {
    setShowDemoSamplesState(enabled);
    setShowDemoSamples(enabled);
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

            if (activeTabRef.current !== 'comms') {
              setUnreadChatCount((c) => c + 1);
            }

            if (
              (incoming.kind === 'inventory_add' ||
                incoming.kind === 'inventory_use' ||
                incoming.kind === 'shopping_update') &&
              incoming.senderId !== userIdRef.current
            ) {
              const isShop = incoming.kind === 'shopping_update';
              setLiveToast({
                id: incoming.id,
                senderName: incoming.senderName,
                text: incoming.text,
                targetTab: isShop ? 'manage' : 'comms',
                targetManageSub: isShop ? 'shopping' : undefined,
                targetCommsSub: isShop ? undefined : 'chat',
                actionLabel: isShop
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
              targetTab: 'manage',
              targetManageSub: 'shopping',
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
                targetTab: 'manage',
                targetManageSub: 'shopping',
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
    if (activeTab === 'comms') {
      setUnreadChatCount(0);
    } else {
      setChatInputFocused(false);
    }
  }, [activeTab]);

  useEffect(() => {
    if (commsSubTab !== 'chat') {
      setChatInputFocused(false);
    }
  }, [commsSubTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateViewport = () => {
      const vv = window.visualViewport;
      const width = window.innerWidth;
      const height = Math.round(vv?.height ?? window.innerHeight);
      const offsetTop = Math.round(vv?.offsetTop ?? 0);

      if (Math.abs(width - prevMobileWidthRef.current) > 40) {
        prevMobileWidthRef.current = width;
        baselineMobileHeightRef.current = height;
      } else if (height > baselineMobileHeightRef.current) {
        baselineMobileHeightRef.current = height;
      }

      const isMobile = width < 768;
      const keyboardOpen =
        isMobile && baselineMobileHeightRef.current - height > 110;

      document.documentElement.style.setProperty(
        '--app-vv-height',
        `${height}px`,
      );
      document.documentElement.style.setProperty(
        '--app-vv-offset-top',
        `${offsetTop}px`,
      );

      if (wasKeyboardOpenRef.current && !keyboardOpen) {
        setChatInputFocused(false);
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement.tagName === 'TEXTAREA'
        ) {
          document.activeElement.blur();
        }
      }
      wasKeyboardOpenRef.current = keyboardOpen;

      setViewportMetrics((prev) =>
        prev.width === width &&
        prev.height === height &&
        prev.keyboardOpen === keyboardOpen
          ? prev
          : { width, height, keyboardOpen },
      );
    };

    updateViewport();
    const vv = window.visualViewport;
    window.addEventListener('resize', updateViewport);
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'manage' || manageSubTab !== 'shopping') {
      setShoppingAddOpen(false);
    }
  }, [activeTab, manageSubTab]);

  const handleAuthenticated = (authedUser: UserProfile) => {
    setAppState(null);
    setUser(authedUser);
    const stored = getStoredAppLanguage();
    if (stored) {
      api.updateUserLanguage(stored).catch(() => {});
    } else if (authedUser.preferredLanguage) {
      setAppLanguage(authedUser.preferredLanguage);
      setStoredAppLanguage(authedUser.preferredLanguage);
    }
    setUnreadChatCount(0);
    setLiveToast(null);
    setActiveTab('dashboard');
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

  const navigateManage = (sub: ManageSubTab) => {
    setManageSubTab(sub);
    setActiveTab('manage');
  };

  const navigateComms = (sub: 'chat' | 'alerts') => {
    setCommsSubTab(sub);
    setActiveTab('comms');
  };

  if (!user) {
    return (
      <AuthScreen
        appLanguage={appLanguage}
        onChangeLanguage={handleChangeAppLanguage}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const alertCount = appState?.notifications.length ?? 0;
  const commsBadgeCount = unreadChatCount + alertCount;
  const friendReqCount = appState?.incomingFriendRequests.length ?? 0;
  const t = getMessages(appLanguage);
  const isShoppingTab = activeTab === 'manage' && manageSubTab === 'shopping';
  const isCommsView = activeTab === 'comms';
  const isCommsChat = isCommsView && commsSubTab === 'chat';
  const isMobileViewport = viewportMetrics.width < 768;
  const isMobileChatTyping =
    isCommsChat &&
    isMobileViewport &&
    (chatInputFocused || viewportMetrics.keyboardOpen);
  const showFab =
    activeTab === 'dashboard' ||
    (activeTab === 'manage' &&
      (manageSubTab === 'inventory' || manageSubTab === 'shopping'));

  return (
    <div
      className={
        isCommsView
          ? 'fixed inset-x-0 top-[var(--app-vv-offset-top,0px)] h-[var(--app-vv-height,100dvh)] md:static md:h-dvh flex flex-col overflow-hidden bg-slate-50 text-slate-900'
          : 'min-h-screen bg-slate-50 text-slate-900 pb-24 md:pb-12'
      }
    >
      {/* Desktop Top Bar (3-zone contract: Brand — 5 Nav Links — Single Primary Action) */}
      <header className="hidden md:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shrink-0">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Kurashiko
          </button>

          {/* Zone 2: 5 Clean Single-line Nav Links */}
          <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
            {(
              [
                { id: 'dashboard', label: t.navDashboard },
                { id: 'manage', label: t.navManage },
                { id: 'recipes', label: t.navRecipes },
                {
                  id: 'comms',
                  label:
                    commsBadgeCount > 0
                      ? `${t.navComms} (${commsBadgeCount})`
                      : t.navComms,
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

          {/* Zone 3: App Language Switcher, Install & Sync Action */}
          <div className="shrink-0 flex items-center gap-2">
            <PWAInstallButton appLanguage={appLanguage} variant="compact" />
            <div className="relative inline-flex items-center bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors">
              <Globe className="w-4 h-4 text-teal-700 absolute left-3 pointer-events-none" />
              <label htmlFor="desktop-app-language" className="sr-only">
                {t.languageLabel}
              </label>
              <select
                id="desktop-app-language"
                value={appLanguage}
                onChange={(e) =>
                  handleChangeAppLanguage(e.target.value as AppLanguage)
                }
                className="min-h-[40px] pl-8 pr-3 py-2 bg-transparent text-xs font-medium text-slate-800 rounded-xl focus:outline-none cursor-pointer"
              >
                {(Object.keys(LANGUAGE_LABELS) as AppLanguage[]).map((lang) => (
                  <option key={lang} value={lang}>
                    {LANGUAGE_LABELS[lang]}
                  </option>
                ))}
              </select>
            </div>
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

      {/* Mobile Compact Top Bar (hidden when packing chat upward during typing) */}
      {!isMobileChatTyping && (
      <header className="md:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shrink-0">
        <div className="h-[52px] px-3 sm:px-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Kurashiko
          </button>
          <span className="text-xs text-slate-500 truncate">
            {appState?.group?.name ? `${appState.group.name} · ` : ''}
            {user.name}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton appLanguage={appLanguage} variant="compact" />
            <div className="relative min-h-[38px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 text-[11px] font-semibold text-slate-800">
              <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span>{LANGUAGE_SHORT_LABELS[appLanguage]}</span>
              <label htmlFor="mobile-app-language" className="sr-only">
                {t.languageLabel}
              </label>
              <select
                id="mobile-app-language"
                value={appLanguage}
                onChange={(e) =>
                  handleChangeAppLanguage(e.target.value as AppLanguage)
                }
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              >
                {(Object.keys(LANGUAGE_LABELS) as AppLanguage[]).map((lang) => (
                  <option key={lang} value={lang}>
                    {LANGUAGE_LABELS[lang]}
                  </option>
                ))}
              </select>
            </div>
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
      )}

      {/* Real-time Fridge / Group / Auto-Replenish Toast Banner */}
      {liveToast && (
        <div className="fixed top-16 md:top-20 right-4 left-4 md:left-auto md:max-w-md z-40 bg-slate-900 text-white rounded-2xl shadow-lg p-3.5 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-teal-300">
              {t.toastNoticePrefix} · {liveToast.senderName}
            </div>
            <p className="text-xs text-slate-100 leading-snug">{liveToast.text}</p>
            <button
              type="button"
              onClick={() => {
                const nextTab = liveToast.targetTab;
                if (liveToast.targetManageSub) {
                  setManageSubTab(liveToast.targetManageSub);
                }
                if (liveToast.targetCommsSub) {
                  setCommsSubTab(liveToast.targetCommsSub);
                }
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
            aria-label={t.closeLabel}
            className="p-1 text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main
        className={
          isCommsView
            ? `flex-1 min-h-0 flex flex-col w-full ${
                isMobileChatTyping
                  ? 'pb-0'
                  : 'pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))] md:pb-0'
              }`
            : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6'
        }
      >
        {/* Quiet Account Context Bar below header on desktop */}
        {!isCommsView && (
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
        )}

        {loadError && (
          <div
            className={`p-3.5 bg-rose-50 border border-rose-200 text-sm text-rose-800 ${
              isCommsView ? 'mx-3 mt-2 rounded-xl shrink-0' : 'rounded-xl'
            }`}
          >
            {loadError}
          </div>
        )}

        {loadingState && !appState ? (
          <div className="py-16 text-center text-sm text-slate-500">
            {t.loadingData}
          </div>
        ) : appState ? (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                appLanguage={appLanguage}
                user={appState.user}
                group={appState.group}
                items={appState.items}
                receipts={appState.receipts}
                notifications={appState.notifications}
                shoppingList={appState.shoppingList}
                shoppingSuggestions={appState.shoppingSuggestions || []}
                learnedPatterns={appState.learnedPatterns || []}
                unreadChatCount={unreadChatCount}
                onRefresh={refreshState}
                onOpenScanner={() => setScannerOpen(true)}
                onNavigateManage={navigateManage}
                onNavigateComms={navigateComms}
                onOpenExport={(month, scope) => {
                  setExportDefaults({ month, scope });
                  setSettingsSubPage('export');
                  setActiveTab('settings');
                }}
              />
            )}

            {activeTab === 'manage' && (
              <HouseholdManageView
                appLanguage={appLanguage}
                subTab={manageSubTab}
                onSubTabChange={setManageSubTab}
                user={appState.user}
                group={appState.group}
                categories={appState.categories}
                items={appState.items}
                receipts={appState.receipts}
                notifications={appState.notifications}
                shoppingList={appState.shoppingList}
                shoppingSuggestions={appState.shoppingSuggestions || []}
                learnedPatterns={appState.learnedPatterns || []}
                fxRates={appState.fxRates}
                splitBills={appState.splitBills}
                showDemoSamples={showDemoSamples}
                onRefresh={refreshState}
                onOpenScanner={() => setScannerOpen(true)}
                shoppingAddOpen={shoppingAddOpen}
                onOpenShoppingAdd={() => setShoppingAddOpen(true)}
                onCloseShoppingAdd={() => setShoppingAddOpen(false)}
                onOpenRecipes={(preselected) => {
                  setPreselectedRecipeIngredients(preselected);
                  setActiveTab('recipes');
                }}
                onOpenFriendsSettings={openFriendsSettings}
                onOpenDashboard={() => setActiveTab('dashboard')}
              />
            )}

            {activeTab === 'recipes' && (
              <RecipeFinderView
                appLanguage={appLanguage}
                group={appState.group}
                items={appState.items}
                notifications={appState.notifications}
                preselectedIngredients={preselectedRecipeIngredients}
                onRefresh={refreshState}
                onOpenShopping={() => navigateManage('shopping')}
              />
            )}

            {activeTab === 'comms' && (
              <CommsAndAlertsView
                appLanguage={appLanguage}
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
                chatMessages={appState.chatMessages}
                unreadChatCount={unreadChatCount}
                syncedAt={appState.syncedAt}
                initialSubTab={commsSubTab}
                isMobileTyping={isMobileChatTyping}
                onChatComposerFocusChange={setChatInputFocused}
                onSubTabChange={setCommsSubTab}
                onRefresh={refreshState}
                onSwitchUser={handleAuthenticated}
                onOpenFriendsSettings={openFriendsSettings}
              />
            )}

            {activeTab === 'settings' && (
              <div className="space-y-6">
                <AlertsAndSettingsView
                  mode="settings"
                  appLanguage={appLanguage}
                  onChangeLanguage={handleChangeAppLanguage}
                  showDemoSamples={showDemoSamples}
                  onToggleDemoSamples={handleToggleDemoSamples}
                  initialExportMonth={exportDefaults.month}
                  initialExportScope={exportDefaults.scope}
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
              </div>
            )}
          </>
        ) : null}
      </main>

      {/* Floating Action Button (FAB) */}
      {showFab && (
        <button
          type="button"
          onClick={() => {
            if (isShoppingTab) {
              setShoppingAddOpen(true);
            } else {
              setScannerOpen(true);
            }
          }}
          aria-label={isShoppingTab ? t.shoppingAddTitle : t.registerFab}
          className="fixed bottom-20 right-4 md:bottom-8 md:right-8 z-30 min-h-[54px] px-5 rounded-full bg-teal-700 hover:bg-teal-800 active:scale-95 text-white shadow-lg shadow-teal-900/25 inline-flex items-center gap-2 text-sm font-semibold transition-all cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          <span>{isShoppingTab ? t.shoppingFabAdd : t.registerFab}</span>
        </button>
      )}

      {/* Mobile Bottom Tab Bar (hidden while typing in mobile chat so composer stays clear above keyboard) */}
      {!isMobileChatTyping && (
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-5 items-center h-14">
          {(
            [
              {
                id: 'dashboard',
                label: t.navDashboard,
                Icon: LayoutDashboard,
                badge: 0,
              },
              { id: 'manage', label: t.navManage, Icon: Package, badge: 0 },
              { id: 'recipes', label: t.navRecipes, Icon: ChefHat, badge: 0 },
              {
                id: 'comms',
                label: t.navComms,
                Icon: MessageCircle,
                badge: commsBadgeCount,
              },
              {
                id: 'settings',
                label: t.navSettingsMobile,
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
                <span className="text-[9.5px] sm:text-[10px] font-medium tracking-tighter mt-0.5 whitespace-nowrap max-w-full truncate px-0.5">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
      )}

      {/* Scanner / Batch OCR / Continuous Barcode / Manual Entry Modal */}
      {appState && (
        <ScannerModal
          isOpen={scannerOpen}
          onClose={() => setScannerOpen(false)}
          group={appState.group}
          categories={appState.categories}
          fxRates={appState.fxRates}
          showDemoSamples={showDemoSamples}
          onRegistered={refreshState}
        />
      )}

      <OfflineIndicator appLanguage={appLanguage} />
    </div>
  );
}
