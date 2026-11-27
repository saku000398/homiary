import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, CURRENCY_LIST, setAuthToken } from '../api';
import { getMessages, LANGUAGE_LABELS } from '../i18n';
import type {
  AppLanguage,
  CategoryDef,
  CategoryKind,
  CurrencyCode,
  FamilyGroup,
  NotificationItem,
  UserProfile,
  Visibility,
} from '../types';

interface AlertsAndSettingsViewProps {
  mode: 'alerts' | 'settings';
  user: UserProfile;
  group: FamilyGroup | null;
  categories: CategoryDef[];
  notifications: NotificationItem[];
  syncedAt: string;
  onRefresh: () => Promise<void>;
  onSwitchUser: (user: UserProfile) => void;
}

export const AlertsAndSettingsView: React.FC<AlertsAndSettingsViewProps> = ({
  mode,
  user,
  group,
  categories,
  notifications,
  syncedAt,
  onRefresh,
  onSwitchUser,
}) => {
  const [copied, setCopied] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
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

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.joinGroup(joinCode.trim());
      setJoinCode('');
      await onRefresh();
      setStatusMsg('家族グループに参加しました。');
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
      await api.createGroup(newGroupName.trim());
      setNewGroupName('');
      await onRefresh();
      setStatusMsg('新しい家族グループを作成しました。');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '作成に失敗しました');
    } finally {
      setBusy(false);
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
    if (!group) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.updateGroupSettings({ language });
      await onRefresh();
      setStatusMsg(`表示言語を ${LANGUAGE_LABELS[language]} に変更しました。`);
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
              期限・残数アラート ({notifications.length}件)
            </h2>
            <p className="text-xs text-slate-500">
              標準設定: 食材は賞味期限の{group?.defaultAlerts.foodExpiryDays ?? 3}日前、日用品は残り{group?.defaultAlerts.dailyMinQty ?? 1}以下で通知。共有対象の在庫はグループ全員へ通知されます。
            </p>
          </div>
          {notifPermission !== 'unsupported' && (
            <div className="flex items-center gap-2 shrink-0">
              {notifPermission !== 'granted' ? (
                <button
                  type="button"
                  onClick={handleRequestBrowserNotifications}
                  className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  <span>ブラウザ通知を許可</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSendTestNotification}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Bell className="w-4 h-4 text-teal-700" />
                  <span>通知テスト送信</span>
                </button>
              )}
            </div>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <p className="text-base font-medium text-slate-800">
              現在お知らせはありません
            </p>
            <p className="text-sm text-slate-500">
              賞味期限が近い食材や、残りが少ない日用品が検出されるとここに表示されます。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {notifications.map((n) => (
              <div
                key={n.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex items-start justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`mt-0.5 p-2 rounded-xl shrink-0 ${
                      n.severity === 'urgent'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="text-base font-semibold text-slate-900">
                      {n.itemName}
                    </div>
                    <div
                      className={`text-sm font-medium ${
                        n.severity === 'urgent' ? 'text-rose-700' : 'text-amber-700'
                      }`}
                    >
                      {n.message}
                    </div>
                    <div className="text-xs text-slate-500">
                      {n.type === 'expiry' ? '賞味期限アラート' : '日用品残少アラート'}
                      <span className="mx-1.5">·</span>
                      {n.visibility === 'shared'
                        ? 'グループ全員に通知対象'
                        : '本人用の通知'}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Family Group & Sync + App Currency/Language */}
        <div className="lg:col-span-6 space-y-6">
          {group && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">
                  通貨・言語設定
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                海外旅行中の外貨レシートや外食費を登録しても、ここで選んだメイン通貨へ自動換算して合計を表示します。
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {getMessages(group.language).mainCurrencyLabel}
                  </label>
                  <select
                    disabled={busy}
                    value={group.baseCurrency || 'JPY'}
                    onChange={(e) =>
                      handleUpdateMainCurrency(e.target.value as CurrencyCode)
                    }
                    className="w-full min-h-[42px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm"
                  >
                    {CURRENCY_LIST.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {getMessages(group.language).languageLabel}
                  </label>
                  <select
                    disabled={busy}
                    value={group.language || 'ja'}
                    onChange={(e) =>
                      handleUpdateLanguage(e.target.value as AppLanguage)
                    }
                    className="w-full min-h-[42px] px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm"
                  >
                    {(Object.keys(LANGUAGE_LABELS) as AppLanguage[]).map((lang) => (
                      <option key={lang} value={lang}>
                        {LANGUAGE_LABELS[lang]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  家族グループ・同期
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  最終同期: {new Date(syncedAt).toLocaleTimeString('ja-JP')}（10秒ごとに自動同期）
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

            {group && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-500">現在のグループ</div>
                    <div className="text-lg font-bold text-slate-900">{group.name}</div>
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
                        {(m.id === 'user-kenta' || m.id === 'user-misaki') &&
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
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <form onSubmit={handleJoinGroup} className="space-y-2">
                <label className="block text-xs font-medium text-slate-600">
                  招待コードでグループに参加
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    placeholder="例: SATO-2026"
                    className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-mono uppercase"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[40px] px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-xl cursor-pointer shrink-0"
                  >
                    参加
                  </button>
                </div>
              </form>

              <form onSubmit={handleCreateGroup} className="space-y-2">
                <label className="block text-xs font-medium text-slate-600">
                  新規グループを作成
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="例: 佐藤家"
                    className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 border border-slate-300 rounded-xl text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[40px] px-3 py-1.5 bg-teal-700 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>作成</span>
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Sharing & Alert Defaults */}
          {group && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <h3 className="text-base font-semibold text-slate-900">
                共有初期設定・通知タイミング
              </h3>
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
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <span className="text-sm text-slate-800">{row.label}</span>
                      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => handleUpdateDefaultSharing(row.key, 'shared')}
                          className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer ${
                            val === 'shared'
                              ? 'bg-white text-teal-800 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          <Users className="w-3 h-3" />
                          <span>共有</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateDefaultSharing(row.key, 'personal')}
                          className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer ${
                            val === 'personal'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          <Lock className="w-3 h-3" />
                          <span>本人用</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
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
                    className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    日用品の残数通知（何個以下）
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
                    className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm tabular-nums"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Category & Subcategory Manager */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              カテゴリ・サブカテゴリ設定
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              自動分類に使うカテゴリや、在庫管理の対象（食材・日用品＝ON、衣類＝家計簿のみ）をカスタマイズできます。
            </p>
          </div>

          <div className="space-y-3">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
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
                      className="min-h-[32px] px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer"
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
                        className="min-h-[32px] min-w-[32px] p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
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
                      className="flex-1 min-h-[36px] px-3 py-1 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddSubcategory(cat)}
                      className="min-h-[36px] px-3 py-1 bg-teal-700 text-white text-xs font-medium rounded-lg cursor-pointer"
                    >
                      追加
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSubCatId(null)}
                      className="min-h-[36px] px-2.5 py-1 text-xs text-slate-500 cursor-pointer"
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
                className="min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm"
              />
              <select
                value={newCatKind}
                onChange={(e) => setNewCatKind(e.target.value as CategoryKind)}
                className="min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm bg-white"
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
              className="w-full min-h-[42px] px-3 py-1.5 border border-slate-300 rounded-xl text-sm"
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
                className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                カテゴリを追加
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
