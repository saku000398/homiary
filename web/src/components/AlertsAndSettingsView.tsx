import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  Copy,
  Edit3,
  FileSpreadsheet,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShoppingCart,
  Tags,
  Trash2,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, CURRENCY_LIST, setAuthToken } from '../api';
import { getMessages, LANGUAGE_LABELS } from '../i18n';
import type {
  AppLanguage,
  CategoryDef,
  CategoryKind,
  CurrencyCode,
  FamilyGroup,
  FriendRequest,
  FriendSummary,
  InventoryLot,
  NotificationItem,
  ReceiptRecord,
  UserProfile,
  Visibility,
} from '../../../core/types';
import { DataExportPanel } from './DataExportPanel';
import { ItemIcon } from './ItemIcon';
import { PWAInstallButton } from './PWAInstallButton';

export type SettingsSubPage =
  | 'menu'
  | 'general'
  | 'family'
  | 'sharing'
  | 'categories'
  | 'export';

interface AlertsAndSettingsViewProps {
  mode: 'alerts' | 'settings';
  appLanguage: AppLanguage;
  onChangeLanguage?: (lang: AppLanguage) => Promise<void> | void;
  showDemoSamples?: boolean;
  onToggleDemoSamples?: (enabled: boolean) => void;
  initialExportMonth?: string;
  initialExportScope?: 'all' | 'shared' | 'personal';
  user: UserProfile;
  group: FamilyGroup | null;
  groups: FamilyGroup[];
  friends: FriendSummary[];
  incomingFriendRequests: FriendRequest[];
  outgoingFriendRequests: FriendRequest[];
  categories: CategoryDef[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  notifications: NotificationItem[];
  syncedAt: string;
  initialSubPage?: SettingsSubPage;
  onRefresh: () => Promise<void>;
  onSwitchUser: (user: UserProfile) => void;
}

export const AlertsAndSettingsView: React.FC<AlertsAndSettingsViewProps> = ({
  mode,
  appLanguage,
  onChangeLanguage,
  showDemoSamples = false,
  onToggleDemoSamples,
  initialExportMonth,
  initialExportScope,
  user,
  group,
  groups,
  friends,
  incomingFriendRequests,
  outgoingFriendRequests,
  categories,
  items,
  receipts,
  notifications,
  syncedAt,
  initialSubPage,
  onRefresh,
  onSwitchUser,
}) => {
  const t = getMessages(appLanguage);
  const [subPage, setSubPage] = useState<SettingsSubPage>(initialSubPage || 'menu');
  const [copied, setCopied] = useState(false);
  const [copiedFriendCode, setCopiedFriendCode] = useState(false);
  const [friendTargetInput, setFriendTargetInput] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [editingGroupName, setEditingGroupName] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [alertAddedId, setAlertAddedId] = useState<string | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [newCatKind, setNewCatKind] = useState<CategoryKind>('other');
  const [newCatTrack, setNewCatTrack] = useState(true);
  const [newCatSubs, setNewCatSubs] = useState('');
  const [editingSubCatId, setEditingSubCatId] = useState<string | null>(null);
  const [newSubInput, setNewSubInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  useEffect(() => {
    if (mode !== 'settings') {
      setSubPage('menu');
    } else if (initialSubPage) {
      setSubPage(initialSubPage);
    }
  }, [mode, initialSubPage]);

  const navigateSubPage = (next: SettingsSubPage) => {
    setStatusMsg(null);
    setErrorMsg(null);
    setSubPage(next);
  };

  const handleRequestBrowserNotifications = async () => {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted' && notifications.length > 0) {
      new Notification('Kurashiko 在庫アラート', {
        body: `${notifications.length}件の期限・残数アラートがあります（例: ${notifications[0].itemName}）`,
      });
    }
  };

  const handleSendTestNotification = () => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const sample = notifications[0];
    new Notification('Kurashiko 家族共有通知テスト', {
      body: sample
        ? `${sample.itemName}: ${sample.message}`
        : '現在、期限間近・残数不足の品目はありません。',
    });
  };

  const handleCopyInvite = () => {
    if (!group) return;
    navigator.clipboard?.writeText(group.inviteCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleCopyFriendCode = () => {
    if (!user.friendCode) return;
    navigator.clipboard?.writeText(user.friendCode).catch(() => {});
    setCopiedFriendCode(true);
    setTimeout(() => setCopiedFriendCode(false), 1800);
  };

  const handleSendFriendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!friendTargetInput.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.sendFriendRequest(friendTargetInput.trim());
      setFriendTargetInput('');
      await onRefresh();
      setStatusMsg(
        res.autoAccepted
          ? `${res.friend?.name || '相手'}さんとフレンドになりました。`
          : 'フレンド申請を送信しました。',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '申請の送信に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleRespondFriendRequest = async (
    requestId: string,
    action: 'accept' | 'decline',
  ) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.respondFriendRequest(requestId, action);
      await onRefresh();
      setStatusMsg(
        action === 'accept'
          ? 'フレンド申請を承認しました。グループ作成や招待ができます。'
          : 'フレンド申請を拒否しました。',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '操作に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveFriend = async (friendId: string, friendName: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.removeFriend(friendId);
      setSelectedFriendIds((prev) => prev.filter((id) => id !== friendId));
      await onRefresh();
      setStatusMsg(`${friendName}さんをフレンドから解除しました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '解除に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleAddFriendToActiveGroup = async (friend: FriendSummary) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.addFriendToGroup(friend.id);
      await onRefresh();
      setStatusMsg(`${friend.name}さんを「${group?.name || 'グループ'}」に招待しました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '招待に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchGroup = async (groupId: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.switchGroup(groupId);
      await onRefresh();
      setStatusMsg(`表示グループを「${res.group.name}」に切り替えました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'グループ切替に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!group || !groupNameDraft.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.updateGroupSettings({ name: groupNameDraft.trim() });
      setEditingGroupName(false);
      await onRefresh();
      setStatusMsg(`グループ名を「${res.group.name}」に変更しました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'グループ名の変更に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.joinGroup(joinCode.trim());
      setJoinCode('');
      await onRefresh();
      setStatusMsg(`グループ「${res.group.name}」に参加しました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'グループ参加に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.createGroup(newGroupName.trim(), selectedFriendIds);
      setNewGroupName('');
      setSelectedFriendIds([]);
      await onRefresh();
      setStatusMsg(
        `共有グループ「${res.group.name}」（${res.group.members.length}人）を作成しました。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '作成に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleAddAlertToShopping = async (
    n: NotificationItem,
    linkedLot: InventoryLot | undefined,
  ) => {
    setErrorMsg(null);
    try {
      await api.addShoppingItem({
        itemName: n.itemName,
        quantity:
          linkedLot && linkedLot.initialQuantity >= 4 && linkedLot.unit === '個'
            ? linkedLot.initialQuantity
            : 1,
        unit:
          n.unit === 'g' || n.unit === 'ml'
            ? 'パック'
            : n.unit || '個',
        categoryKind: n.categoryKind || linkedLot?.categoryKind || 'food',
        note:
          n.type === 'replenish_prediction'
            ? `購入予測 · ${n.cadenceLabel || 'よく買う品'}`
            : n.type === 'expiry'
              ? '期限通知から補充追加'
              : '残少アラートから補充追加',
        visibility: n.visibility === 'shared' && group ? 'shared' : 'personal',
        sourceItemId: linkedLot?.id || null,
      });
      setAlertAddedId(n.id);
      await onRefresh();
      setTimeout(() => setAlertAddedId(null), 2000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '買い物リストへの追加に失敗しました');
    }
  };

  const handleUpdateDefaultSharing = async (
    key: keyof FamilyGroup['defaultSharing'],
    val: Visibility,
  ) => {
    if (!group) return;
    setErrorMsg(null);
    try {
      await api.updateGroupSettings({ defaultSharing: { [key]: val } });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '設定の更新に失敗しました');
    }
  };

  const handleUpdateDefaultAlerts = async (
    patch: Partial<FamilyGroup['defaultAlerts']>,
  ) => {
    if (!group) return;
    setErrorMsg(null);
    try {
      await api.updateGroupSettings({ defaultAlerts: patch });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '設定の更新に失敗しました');
    }
  };

  const handleUpdateMainCurrency = async (baseCurrency: CurrencyCode) => {
    if (!group) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.updateGroupSettings({ baseCurrency });
      await onRefresh();
      setStatusMsg(`メイン通貨を ${baseCurrency} に変更し、集計を再計算しました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '通貨設定の更新に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateLanguage = async (language: AppLanguage) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (onChangeLanguage) {
        await onChangeLanguage(language);
      } else {
        await api.updateUserLanguage(language);
        await onRefresh();
      }
      setStatusMsg(`${LANGUAGE_LABELS[language]} — ${getMessages(language).appLanguageUpdated}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '言語設定の更新に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.addCategory({
        name: newCatName.trim(),
        kind: newCatKind,
        trackInventory: newCatTrack,
        subcategories: newCatSubs
          .split(/[,、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setNewCatName('');
      setNewCatSubs('');
      await onRefresh();
      setStatusMsg('カスタムカテゴリを追加しました。');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'カテゴリ追加に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubcategory = async (cat: CategoryDef) => {
    const clean = newSubInput.trim();
    if (!clean) return;
    if (cat.subcategories.includes(clean)) return;
    await api.updateCategory(cat.id, {
      subcategories: [...cat.subcategories, clean],
    });
    setNewSubInput('');
    setEditingSubCatId(null);
    await onRefresh();
  };

  const handleSwitchDemoMember = async (targetUserId: string) => {
    try {
      const res = await api.loginDemo(targetUserId);
      setAuthToken(res.token);
      onSwitchUser(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '切り替えに失敗しました');
    }
  };

  if (mode === 'alerts') {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">
              {t.dashboardAlertsCardTitle} ({notifications.length})
            </h2>
            <p className="text-xs text-slate-500">
              {t.alertsConfigPrefix}
              {group?.defaultAlerts.foodExpiryDays ?? 3}
              {t.alertsConfigMid}
              {group?.defaultAlerts.dailyMinQty ?? 1}
              {t.alertsConfigSuffix}
            </p>
          </div>
          {notifPermission !== 'unsupported' && (
            <div className="flex items-center gap-2 shrink-0">
              {notifPermission !== 'granted' ? (
                <button
                  type="button"
                  onClick={handleRequestBrowserNotifications}
                  className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  <span>{t.alertsBrowserAllow}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSendTestNotification}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Bell className="w-4 h-4 text-teal-700" />
                  <span>{t.alertsBrowserTest}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <p className="text-base font-medium text-slate-800">
              {t.alertsEmptyTitle}
            </p>
            <p className="text-sm text-slate-500">
              {t.alertsEmptyDesc}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {notifications.map((n) => {
              const linkedLot = items.find((i) => i.id === n.itemId);
              return (
                <div
                  key={n.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex items-start justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <ItemIcon
                      name={n.itemName}
                      categoryName={linkedLot?.categoryName}
                      categoryKind={linkedLot?.categoryKind}
                      subcategory={linkedLot?.subcategory}
                      size="md"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="text-base font-semibold text-slate-900">
                        {n.itemName}
                      </div>
                      <div
                        className={`text-sm font-medium inline-flex items-center gap-1.5 ${
                          n.severity === 'urgent' ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      >
                        {n.type === 'replenish_prediction' ? (
                          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{n.message}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {n.type === 'expiry'
                          ? '賞味期限アラート'
                          : n.type === 'replenish_prediction'
                            ? `補充予測${n.cadenceLabel ? ` · ${n.cadenceLabel}` : ''}`
                            : '日用品残少アラート'}
                        <span className="mx-1.5">·</span>
                        {n.visibility === 'shared'
                          ? 'グループ全員に通知対象'
                          : '本人用の通知'}
                        {n.autoAddedToShopping && (
                          <>
                            <span className="mx-1.5">·</span>
                            <span className="text-teal-700 font-medium">
                              買い物リストに追加済み
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(n.autoAddedToShopping)}
                    onClick={() => handleAddAlertToShopping(n, linkedLot)}
                    className="min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-60 disabled:hover:bg-slate-100 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {n.autoAddedToShopping || alertAddedId === n.id ? (
                      <Check className="w-3.5 h-3.5 text-teal-700" />
                    ) : (
                      <ShoppingCart className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {n.autoAddedToShopping || alertAddedId === n.id
                        ? t.alertsAdded
                        : t.dashboardGoShoppingList}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const subPageMeta: Record<
    Exclude<SettingsSubPage, 'menu'>,
    { title: string; subtitle: string }
  > = {
    general: {
      title: t.settingsLanguageSubTitle,
      subtitle: t.settingsLanguageSubDesc,
    },
    family: {
      title: t.settingsFriendsSubTitle,
      subtitle: t.settingsFriendsSubDesc,
    },
    sharing: {
      title: t.settingsSharingSubTitle,
      subtitle: t.settingsSharingSubDesc,
    },
    categories: {
      title: t.settingsCategoriesSubTitle,
      subtitle: t.settingsCategoriesSubDesc,
    },
    export: {
      title: t.settingsExportSubTitle,
      subtitle: t.settingsExportSubDesc,
    },
  };

  const menuItems: {
    id: Exclude<SettingsSubPage, 'menu'>;
    title: string;
    summary: string;
    Icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    iconText: string;
  }[] = [
    {
      id: 'family',
      title: t.settingsFriendsSubTitle,
      summary: `${friends.length} · ${
        group ? `${group.name} (${group.members.length})` : t.noGroup
      }${
        incomingFriendRequests.length > 0
          ? ` (+${incomingFriendRequests.length})`
          : ''
      }`,
      Icon: Users,
      iconBg: 'bg-sky-50',
      iconText: 'text-sky-700',
    },
    {
      id: 'general',
      title: t.settingsLanguageSubTitle,
      summary: `${t.mainCurrencyLabel}: ${group?.baseCurrency || 'JPY'}`,
      Icon: Globe,
      iconBg: 'bg-teal-50',
      iconText: 'text-teal-700',
    },
    {
      id: 'sharing',
      title: t.settingsSharingSubTitle,
      summary: `${group?.defaultAlerts.foodExpiryDays ?? 3}d / ${group?.defaultAlerts.dailyMinQty ?? 1}`,
      Icon: Shield,
      iconBg: 'bg-amber-50',
      iconText: 'text-amber-700',
    },
    {
      id: 'categories',
      title: t.settingsCategoriesSubTitle,
      summary: `${categories.length}`,
      Icon: Tags,
      iconBg: 'bg-indigo-50',
      iconText: 'text-indigo-700',
    },
    {
      id: 'export',
      title: t.settingsExportSubTitle,
      summary: 'Google Sheets · CSV',
      Icon: FileSpreadsheet,
      iconBg: 'bg-emerald-50',
      iconText: 'text-emerald-700',
    },
  ];

  // Settings Hub Menu
  if (subPage === 'menu') {
    return (
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t.settingsTitle}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.settingsSubtitle}
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {t.settingsLastSync} {new Date(syncedAt).toLocaleTimeString()}
          </span>
        </div>

        {/* Direct App Language Switcher Card */}
        <section
          aria-label={t.appLanguageMenuTitle}
          className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900">
                  {t.appLanguageMenuTitle}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {t.appLanguageMenuHint}
                </div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(Object.keys(LANGUAGE_LABELS) as AppLanguage[]).map((lang) => {
              const active = appLanguage === lang;
              return (
                <button
                  key={lang}
                  type="button"
                  disabled={busy}
                  onClick={() => handleUpdateLanguage(lang)}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
                  }`}
                >
                  {LANGUAGE_LABELS[lang]}
                </button>
              );
            })}
          </div>
          {statusMsg && (
            <div className="p-2.5 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900">
              {statusMsg}
            </div>
          )}
        </section>

        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          {menuItems.map(({ id, title, summary, Icon, iconBg, iconText }) => (
            <button
              key={id}
              type="button"
              onClick={() => navigateSubPage(id)}
              className="w-full min-h-[72px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/90 active:bg-slate-100/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl ${iconBg} ${iconText} flex items-center justify-center shrink-0`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {title}
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                    {summary}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          ))}
        </div>

        {/* PWA Home Screen Installation */}
        <PWAInstallButton appLanguage={appLanguage} variant="card" />

        {/* Optional Developer / Demo Sample Toggle */}
        {onToggleDemoSamples && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900">
                デモ・テスト用サンプルボタンを表示
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                レシート読取や割り勘画面に、動作確認用のサンプル伝票・テストデータボタンを表示します
              </p>
            </div>
            <button
              type="button"
              onClick={() => onToggleDemoSamples(!showDemoSamples)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                showDemoSamples
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {showDemoSamples ? 'ON' : 'OFF'}
            </button>
          </div>
        )}
      </div>
    );
  }

  const activeMeta = subPageMeta[subPage];

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Subpage Navigation Header */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => navigateSubPage('menu')}
          className="min-h-[42px] px-3.5 py-1.5 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t.settingsBackToMenu}</span>
        </button>

        <div>
          <h2 className="text-lg font-bold text-slate-900">{activeMeta.title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{activeMeta.subtitle}</p>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-sm text-teal-900">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Subpage 1: Group Main Currency */}
      {subPage === 'general' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            {!group ? (
              <p className="text-sm text-slate-500">
                {t.settingsCurrencyNeedGroup}
              </p>
            ) : (
              <>
                <p className="text-xs text-slate-500 leading-relaxed">
                  海外旅行中の外貨レシートや外食費を登録しても、ここで選んだメイン通貨へ自動換算して合計を表示します。
                </p>
                <div className="max-w-sm">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    {t.mainCurrencyLabel}
                  </label>
                  <select
                    disabled={busy}
                    value={group.baseCurrency || 'JPY'}
                    onChange={(e) =>
                      handleUpdateMainCurrency(e.target.value as CurrencyCode)
                    }
                    className="w-full min-h-[44px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm"
                  >
                    {CURRENCY_LIST.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Subpage 2: Friends & Friend Share Groups */}
      {subPage === 'family' && (
        <div className="space-y-5">
          {/* 1. My Friend Code & Add Friend */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  あなたのフレンドコード
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  家族や友人にこのコードを共有すると、フレンド追加や共有グループ作成ができます。
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyFriendCode}
                className="min-h-[42px] px-3.5 py-2 bg-slate-50 border border-slate-300 hover:border-teal-600 rounded-xl text-sm font-mono font-bold text-slate-900 inline-flex items-center gap-2 cursor-pointer self-start sm:self-auto"
              >
                <span>{user.friendCode}</span>
                {copiedFriendCode ? (
                  <Check className="w-4 h-4 text-teal-700" />
                ) : (
                  <Copy className="w-4 h-4 text-slate-400" />
                )}
              </button>
            </div>

            <form onSubmit={handleSendFriendRequest} className="space-y-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-medium text-slate-600">
                フレンドを追加（フレンドコード または メールアドレス）
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={friendTargetInput}
                  onChange={(e) => setFriendTargetInput(e.target.value)}
                  placeholder="例: REN-303 または ren@kurashiko.demo"
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
                <button
                  type="submit"
                  disabled={busy || !friendTargetInput.trim()}
                  className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>申請を送る</span>
                </button>
              </div>
            </form>

            {/* Incoming Friend Requests */}
            {incomingFriendRequests.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="text-xs font-semibold text-amber-800">
                  届いているフレンド申請 ({incomingFriendRequests.length}件)
                </div>
                <div className="divide-y divide-slate-100 border border-amber-200 bg-amber-50/50 rounded-xl overflow-hidden">
                  {incomingFriendRequests.map((req) => (
                    <div
                      key={req.id}
                      className="px-3.5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-8 h-8 rounded-full text-white text-xs font-semibold flex items-center justify-center shrink-0"
                          style={{ backgroundColor: req.fromUserAvatarColor }}
                        >
                          {req.fromUserName.slice(0, 1)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {req.fromUserName}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {req.fromUserEmail}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRespondFriendRequest(req.id, 'accept')}
                          className="min-h-[36px] px-3 py-1 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          承認
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRespondFriendRequest(req.id, 'decline')}
                          className="min-h-[36px] px-3 py-1 bg-white border border-slate-300 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                        >
                          拒否
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Outgoing Pending Requests */}
            {outgoingFriendRequests.length > 0 && (
              <div className="pt-2 text-xs text-slate-500">
                承認待ちの申請:{' '}
                {outgoingFriendRequests.map((r) => r.toUserName).join('、')}
              </div>
            )}

            {/* Friends List */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                フレンド一覧 ({friends.length}人)
              </div>
              {friends.length === 0 ? (
                <p className="text-xs text-slate-500">
                  まだフレンドがいません。上の欄からフレンドコードで追加できます。
                </p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                  {friends.map((f) => {
                    const inActiveGroup = group?.members.some((m) => m.id === f.id);
                    return (
                      <div
                        key={f.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-8 h-8 rounded-full text-white text-xs font-semibold flex items-center justify-center shrink-0"
                            style={{ backgroundColor: f.avatarColor }}
                          >
                            {f.name.slice(0, 1)}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {f.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              <span className="font-mono">{f.friendCode}</span> · {f.email}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {group && !inActiveGroup && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAddFriendToActiveGroup(f)}
                              className="min-h-[34px] px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>「{group.name}」に招待</span>
                            </button>
                          )}
                          {f.isDemo && (
                            <button
                              type="button"
                              onClick={() => handleSwitchDemoMember(f.id)}
                              className="min-h-[34px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                            >
                              この人に切替
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRemoveFriend(f.id, f.name)}
                            aria-label={`${f.name}をフレンド解除`}
                            className="min-h-[34px] min-w-[34px] p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 2. Active Share Group & Group Switcher */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  参加中の共有グループ ({groups.length}件)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  最終同期: {new Date(syncedAt).toLocaleTimeString('ja-JP')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRefresh()}
                className="min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>今すぐ同期</span>
              </button>
            </div>

            {groups.length > 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {groups.map((g) => {
                  const isCurrent = g.id === group?.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={busy}
                      onClick={() => !isCurrent && handleSwitchGroup(g.id)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-teal-50 border-teal-600'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {g.name}
                        </span>
                        {isCurrent && (
                          <span className="text-[11px] font-semibold text-teal-700">
                            選択中
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {g.members.length}人 · {g.baseCurrency}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {group ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500">現在の共有グループ</div>
                    {editingGroupName ? (
                      <form onSubmit={handleRenameGroup} className="mt-1 flex items-center gap-1.5">
                        <input
                          type="text"
                          required
                          value={groupNameDraft}
                          onChange={(e) => setGroupNameDraft(e.target.value)}
                          placeholder="例: 家族"
                          className="min-h-[38px] px-3 py-1 bg-white border border-slate-300 rounded-lg text-sm"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="min-h-[38px] px-3 py-1 bg-teal-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingGroupName(false)}
                          className="min-h-[38px] px-2.5 py-1 text-xs text-slate-600 cursor-pointer"
                        >
                          取消
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className="text-lg font-bold text-slate-900">{group.name}</div>
                        <button
                          type="button"
                          onClick={() => {
                            setGroupNameDraft(group.name);
                            setEditingGroupName(true);
                          }}
                          aria-label="グループ名を変更"
                          className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 hover:border-teal-600 rounded-xl text-xs font-mono font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>招待: {group.inviteCode}</span>
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-teal-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="text-xs font-medium text-slate-600">
                    メンバー ({group.members.length}人)
                  </div>
                  <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl">
                    {group.members.map((m) => (
                      <div
                        key={m.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-full text-white text-xs font-semibold flex items-center justify-center shrink-0"
                            style={{ backgroundColor: m.avatarColor }}
                          >
                            {m.name.slice(0, 1)}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {m.name}
                              {m.id === user.id && '（あなた）'}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {m.email} · {m.provider}
                            </div>
                          </div>
                        </div>
                        {(m.id === 'user-kenta' ||
                          m.id === 'user-misaki' ||
                          m.id === 'user-ren') &&
                          m.id !== user.id && (
                            <button
                              type="button"
                              onClick={() => handleSwitchDemoMember(m.id)}
                              className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer shrink-0"
                            >
                              この人に切替
                            </button>
                          )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
                まだグループに所属していません。下のフォームからフレンドを選んでグループを作成するか、招待コードで参加してください。
              </div>
            )}
          </div>

          {/* 3. Create New Group from Friends / Join via Invite Code */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
            <form onSubmit={handleCreateGroup} className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  フレンドから新しい共有グループを作成
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  「家族」「ルームシェア」「実家」など用途に合わせて自由にグループ名を付けられます。
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['家族', 'ルームシェア', 'ふたり暮らし', '実家'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNewGroupName(preset)}
                    className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <input
                type="text"
                required
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="グループ名を入力（例: 家族）"
                className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
              />

              {friends.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-600">
                    一緒に参加させるフレンドを選択（あとからも追加できます）
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {friends.map((f) => {
                      const checked = selectedFriendIds.includes(f.id);
                      return (
                        <label
                          key={f.id}
                          className={`flex items-center gap-2.5 p-2.5 border rounded-xl cursor-pointer transition-colors ${
                            checked
                              ? 'bg-teal-50 border-teal-600'
                              : 'bg-white border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedFriendIds((prev) => [...prev, f.id]);
                              } else {
                                setSelectedFriendIds((prev) =>
                                  prev.filter((id) => id !== f.id),
                                );
                              }
                            }}
                            className="w-4 h-4 accent-teal-700"
                          />
                          <span
                            className="w-6 h-6 rounded-full text-white text-[11px] font-semibold flex items-center justify-center shrink-0"
                            style={{ backgroundColor: f.avatarColor }}
                          >
                            {f.name.slice(0, 1)}
                          </span>
                          <span className="text-sm font-medium text-slate-900 truncate">
                            {f.name}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !newGroupName.trim()}
                className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>
                  この内容でグループを作成
                  {selectedFriendIds.length > 0
                    ? ` (${selectedFriendIds.length + 1}人)`
                    : ''}
                </span>
              </button>
            </form>

            <form
              onSubmit={handleJoinGroup}
              className="pt-4 border-t border-slate-100 space-y-2"
            >
              <label className="block text-xs font-medium text-slate-600">
                または招待コードで既存グループに参加
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="例: SATO-2026"
                  className="flex-1 min-w-0 min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-mono uppercase"
                />
                <button
                  type="submit"
                  disabled={busy || !joinCode.trim()}
                  className="min-h-[42px] px-4 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-xl cursor-pointer shrink-0"
                >
                  参加
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subpage 3: Sharing & Alert Defaults */}
      {subPage === 'sharing' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          {!group ? (
            <p className="text-sm text-slate-500">
              家族グループを作成または参加すると、共有初期設定を変更できます。
            </p>
          ) : (
            <>
              <p className="text-xs text-slate-500">
                登録時の初期値です。個々の購入品やレシートごとに後から変更できます。
              </p>

              <div className="divide-y divide-slate-100">
                {(
                  [
                    { key: 'food', label: '冷蔵庫の在庫（食材）' },
                    { key: 'daily', label: '日用品の在庫' },
                    { key: 'ledger', label: '家計簿の購入記録' },
                    { key: 'receipt', label: 'レシート画像・PDF' },
                  ] as const
                ).map((row) => {
                  const val = group.defaultSharing[row.key];
                  return (
                    <div
                      key={row.key}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <span className="text-sm text-slate-800">{row.label}</span>
                      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => handleUpdateDefaultSharing(row.key, 'shared')}
                          className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer ${
                            val === 'shared'
                              ? 'bg-white text-teal-800 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>共有</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateDefaultSharing(row.key, 'personal')}
                          className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer ${
                            val === 'personal'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>本人用</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-4">
                <div className="flex items-center justify-between gap-3 py-1">
                  <div>
                    <div className="text-sm font-medium text-slate-800">
                      在庫が少なくなったら買い物リストへ自動追加
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      使用して残数が基準以下または在庫切れになった品目を自動的に買い物リストへ入れます
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateDefaultAlerts({
                        autoAddLowStock: group.defaultAlerts.autoAddLowStock === false,
                      })
                    }
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                      group.defaultAlerts.autoAddLowStock !== false
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {group.defaultAlerts.autoAddLowStock !== false ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      食材の賞味期限通知（何日前）
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={group.defaultAlerts.foodExpiryDays}
                      onChange={(e) =>
                        handleUpdateDefaultAlerts({
                          foodExpiryDays: Number(e.target.value),
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      日用品の残数通知・自動追加（以下）
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      max="20"
                      value={group.defaultAlerts.dailyMinQty}
                      onChange={(e) =>
                        handleUpdateDefaultAlerts({
                          dailyMinQty: Number(e.target.value),
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      食材の自動追加・残少目安（以下）
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.25"
                      max="10"
                      value={group.defaultAlerts.lowStockFoodQty ?? 0.5}
                      onChange={(e) =>
                        handleUpdateDefaultAlerts({
                          lowStockFoodQty: Number(e.target.value),
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Subpage 4: Category & Subcategory Manager */}
      {subPage === 'categories' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
          <div className="space-y-3">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <ItemIcon
                      categoryName={cat.name}
                      categoryKind={cat.kind}
                      subcategory={cat.subcategories[0]}
                      size="sm"
                    />
                    <span className="text-sm font-semibold text-slate-900">
                      {cat.name}
                    </span>
                    <span className="text-xs text-slate-500">
                      · {cat.trackInventory ? '在庫管理あり' : '家計簿のみ'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.updateCategory(cat.id, {
                          trackInventory: !cat.trackInventory,
                        });
                        await onRefresh();
                      }}
                      className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer"
                    >
                      {cat.trackInventory ? '家計簿のみに変更' : '在庫管理ON'}
                    </button>
                    {!cat.isDefault && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteCategory(cat.id);
                          await onRefresh();
                        }}
                        className="min-h-[34px] min-w-[34px] p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-600 leading-relaxed">
                  サブカテゴリ:{' '}
                  {cat.subcategories.map((sub, idx) => (
                    <span key={sub}>
                      {idx > 0 && ' · '}
                      <span className="text-slate-800">{sub}</span>
                    </span>
                  ))}
                </div>

                {editingSubCatId === cat.id ? (
                  <div className="flex gap-1.5 pt-1">
                    <input
                      type="text"
                      value={newSubInput}
                      onChange={(e) => setNewSubInput(e.target.value)}
                      placeholder="新しいサブカテゴリ名"
                      className="flex-1 min-h-[38px] px-3 py-1 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddSubcategory(cat)}
                      className="min-h-[38px] px-3 py-1 bg-teal-700 text-white text-xs font-medium rounded-lg cursor-pointer"
                    >
                      追加
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSubCatId(null)}
                      className="min-h-[38px] px-2.5 py-1 text-xs text-slate-500 cursor-pointer"
                    >
                      閉じる
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSubCatId(cat.id);
                      setNewSubInput('');
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>サブカテゴリを追加</span>
                  </button>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddCategory}
            className="pt-4 border-t border-slate-100 space-y-3"
          >
            <div className="text-sm font-semibold text-slate-900">
              カスタムカテゴリを追加
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="カテゴリ名 (例: ペット用品)"
                className="min-h-[44px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm"
              />
              <select
                value={newCatKind}
                onChange={(e) => setNewCatKind(e.target.value as CategoryKind)}
                className="min-h-[44px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm bg-white"
              >
                <option value="food">食材系</option>
                <option value="daily">日用品系</option>
                <option value="clothing">衣類・非消耗品系</option>
                <option value="other">その他</option>
              </select>
            </div>
            <input
              type="text"
              value={newCatSubs}
              onChange={(e) => setNewCatSubs(e.target.value)}
              placeholder="サブカテゴリ（読点区切り 例: フード、シーツ、おもちゃ）"
              className="w-full min-h-[44px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm"
            />
            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newCatTrack}
                  onChange={(e) => setNewCatTrack(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>残数・在庫管理の対象にする</span>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                カテゴリを追加
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Subpage 5: Data Export (Google Sheets & CSV) */}
      {subPage === 'export' && (
        <DataExportPanel
          group={group}
          items={items}
          receipts={receipts}
          initialMonth={initialExportMonth}
          initialScope={initialExportScope}
        />
      )}
    </div>
  );
};

