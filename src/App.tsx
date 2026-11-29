import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Settings,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { api, setAuthToken } from './api';
import { AlertsAndSettingsView } from './components/AlertsAndSettingsView';
import { AuthScreen } from './components/AuthScreen';
import { InventoryView } from './components/InventoryView';
import { LedgerView } from './components/LedgerView';
import { ScannerModal } from './components/ScannerModal';
import { SplitBillView } from './components/SplitBillView';
import { getMessages } from './i18n';
import type { AppStatePayload, UserProfile } from './types';

type NavTab = 'inventory' | 'ledger' | 'split' | 'alerts' | 'settings';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [appState, setAppState] = useState<AppStatePayload | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('inventory');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [loadingState, setLoadingState] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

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
    }, 10000);
    return () => clearInterval(timer);
  }, [user?.id, refreshState]);

  const handleAuthenticated = (authedUser: UserProfile) => {
    setAppState(null);
    setUser(authedUser);
    setActiveTab('inventory');
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setAppState(null);
  };

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const alertCount = appState?.notifications.length ?? 0;
  const t = getMessages(appState?.group?.language);
  const showFab = activeTab === 'inventory' || activeTab === 'ledger';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24 md:pb-12">
      {/* Desktop Top Bar (3-zone contract) */}
      <header className="hidden md:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Kurashiko
          </button>

          {/* Zone 2: Single-line Nav Links */}
          <nav className="flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'inventory', label: t.navInventory },
                { id: 'ledger', label: t.navLedger },
                { id: 'split', label: t.navSplit },
                {
                  id: 'alerts',
                  label:
                    alertCount > 0 ? `${t.navAlerts} (${alertCount})` : t.navAlerts,
                },
                { id: 'settings', label: t.navSettings },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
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
        <div className="h-[52px] px-4 flex items-center justify-between gap-3">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Kurashiko
          </span>
          <span className="text-xs text-slate-500 truncate">
            {appState?.group?.name ? `${appState.group.name} · ` : ''}
            {user.name}
          </span>
          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            aria-label={t.syncNow}
            className="min-h-[38px] min-w-[38px] p-2 bg-slate-100 text-slate-700 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Quiet Account Context Bar below header on desktop */}
        <div className="hidden md:flex items-center justify-between text-xs text-slate-500 border-b border-slate-200/80 pb-3">
          <div>
            <span>{appState?.group?.name || t.noGroup}</span>
            <span className="mx-2">·</span>
            <span>
              {t.loggedInAs}: {user.name}
            </span>
            {appState?.group?.baseCurrency && (
              <>
                <span className="mx-2">·</span>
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
            家族の在庫データを読み込み中...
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
                  categories={appState.categories}
                  items={appState.items}
                  receipts={appState.receipts}
                  notifications={appState.notifications}
                  syncedAt={appState.syncedAt}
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
        <div className="grid grid-cols-5 items-center h-14">
          {(
            [
              { id: 'inventory', label: t.navInventory, Icon: Package },
              { id: 'ledger', label: t.navLedger, Icon: Wallet },
              { id: 'split', label: t.navSplit, Icon: UtensilsCrossed },
              {
                id: 'alerts',
                label:
                  alertCount > 0 ? `${t.navAlerts}(${alertCount})` : t.navAlerts,
                Icon: Bell,
              },
              { id: 'settings', label: t.navSettings, Icon: Settings },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`min-h-[44px] flex flex-col items-center justify-center cursor-pointer ${
                  active ? 'text-teal-700' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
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
