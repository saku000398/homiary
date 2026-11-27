import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  LogOut,
  Package,
  Plus,
  Settings,
  Wallet,
} from 'lucide-react';
import { api, setAuthToken } from './api';
import { AlertsAndSettingsView } from './components/AlertsAndSettingsView';
import { AuthScreen } from './components/AuthScreen';
import { InventoryView } from './components/InventoryView';
import { LedgerView } from './components/LedgerView';
import { ScannerModal } from './components/ScannerModal';
import type { AppStatePayload, UserProfile } from './types';

type NavTab = 'inventory' | 'ledger' | 'alerts' | 'settings';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [appState, setAppState] = useState<AppStatePayload | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('inventory');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [loadingState, setLoadingState] = useState(false);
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20 md:pb-10">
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
          <nav className="flex items-center gap-7 text-sm font-medium">
            {(
              [
                { id: 'inventory', label: '在庫' },
                { id: 'ledger', label: '家計簿' },
                {
                  id: 'alerts',
                  label: alertCount > 0 ? `お知らせ (${alertCount})` : 'お知らせ',
                },
                { id: 'settings', label: '家族・設定' },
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

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>読み取り・登録</span>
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
            onClick={() => setScannerOpen(true)}
            className="min-h-[38px] px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>登録</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Quiet Account Context Bar below header on desktop */}
        <div className="hidden md:flex items-center justify-between text-xs text-slate-500 border-b border-slate-200/80 pb-3">
          <div>
            <span>{appState?.group?.name || 'グループ未参加'}</span>
            <span className="mx-2">·</span>
            <span>ログイン中: {user.name}</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ログアウト</span>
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
                items={appState.items}
                receipts={appState.receipts}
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
                  notifications={appState.notifications}
                  syncedAt={appState.syncedAt}
                  onRefresh={refreshState}
                  onSwitchUser={handleAuthenticated}
                />
                {activeTab === 'settings' && (
                  <div className="md:hidden pt-2">
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full min-h-[44px] px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-700 inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>ログアウト</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-4 items-center h-14">
          {(
            [
              { id: 'inventory', label: '在庫', Icon: Package },
              { id: 'ledger', label: '家計簿', Icon: Wallet },
              {
                id: 'alerts',
                label: alertCount > 0 ? `通知(${alertCount})` : '通知',
                Icon: Bell,
              },
              { id: 'settings', label: '設定', Icon: Settings },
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
          onRegistered={refreshState}
        />
      )}
    </div>
  );
}
