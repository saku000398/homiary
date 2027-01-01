import React, { useState } from 'react';
import { ArrowRight, Globe, KeyRound, Mail, Users } from 'lucide-react';
import { api, setAuthToken } from '../api';
import { getMessages, LANGUAGE_LABELS } from '../i18n';
import type { AppLanguage, UserProfile } from '../../../core/types';

interface AuthScreenProps {
  appLanguage: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  appLanguage,
  onChangeLanguage,
  onAuthenticated,
}) => {
  const t = getMessages(appLanguage);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [groupName, setGroupName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [providerModal, setProviderModal] = useState<'google' | 'apple' | null>(null);
  const [providerName, setProviderName] = useState('');
  const [providerEmail, setProviderEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDemoLogin = async (userId: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.loginDemo(userId);
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ログインに失敗しました');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.register({
              name,
              email,
              password,
              groupName: inviteCode.trim() ? undefined : groupName,
              inviteCode: inviteCode.trim() || undefined,
            });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '認証エラーが発生しました');
    } finally {
      setLoading(false);
    }
  };

  const handleProviderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!providerModal) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.loginProvider({
        provider: providerModal,
        name: providerName,
        email: providerEmail,
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '認証エラーが発生しました');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      {/* Top Language Bar */}
      <div className="max-w-5xl w-full mx-auto mb-6 flex items-center justify-between gap-3">
        <span className="text-lg font-bold tracking-tight text-slate-900">
          Kurashiko
        </span>
        <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1">
          <Globe className="w-4 h-4 text-teal-700 shrink-0" />
          <label htmlFor="auth-language-select" className="sr-only">
            {t.languageLabel}
          </label>
          <select
            id="auth-language-select"
            value={appLanguage}
            onChange={(e) => onChangeLanguage(e.target.value as AppLanguage)}
            className="min-h-[34px] bg-transparent text-xs font-medium text-slate-800 focus:outline-none cursor-pointer"
          >
            {(Object.keys(LANGUAGE_LABELS) as AppLanguage[]).map((lang) => (
              <option key={lang} value={lang}>
                {LANGUAGE_LABELS[lang]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Overview & Instant Demo Friend/Group Accounts */}
        <div className="lg:col-span-6 space-y-6">
          <div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
              {t.authHeroTitle}
            </h1>
            <p className="mt-3 text-base text-slate-600 leading-relaxed">
              {t.authHeroDesc}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Users className="w-4 h-4 text-teal-700" />
              <span>{t.authDemoTitle}</span>
            </div>
            <p className="text-sm text-slate-600">{t.authDemoDesc}</p>
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoLogin('user-kenta')}
                className="min-h-[56px] flex items-center justify-between gap-3 px-4 py-3 bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-xl text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-teal-700 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                    健
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      佐藤 健太（コード: KENTA-101）
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      グループ「家族」· フレンド2人 · 個人用買い物リストあり
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoLogin('user-misaki')}
                className="min-h-[56px] flex items-center justify-between gap-3 px-4 py-3 bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-xl text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-sky-700 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                    美
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      佐藤 美咲（コード: MISAK-202）
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      グループ「家族」· 受信フレンド申請1件あり
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleDemoLogin('user-ren')}
                className="min-h-[56px] flex items-center justify-between gap-3 px-4 py-3 bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-xl text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-indigo-700 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                    蓮
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      高橋 蓮（コード: REN-303）
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      フレンド（健太と友達）· グループ未参加の状態を確認
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Email / Google / Apple Login Form */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.authTabLogin}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.authTabRegister}
            </button>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
              {error}
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {t.authNameLabel}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例: 田中 太郎"
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {t.authEmailLabel}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {t.authPasswordLabel}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {t.authGroupNameLabel}
                  </label>
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="例: 家族、ルームシェア"
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {t.authInviteCodeLabel}
                  </label>
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="例: SATO-2026"
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              <span>{mode === 'login' ? t.authSubmitLogin : t.authSubmitRegister}</span>
            </button>
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-3 bg-white text-slate-500">{t.authOrExternal}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setProviderModal('google');
                setProviderName('Google ユーザー');
                setProviderEmail('user@gmail.com');
              }}
              className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-medium rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-slate-600" />
              <span>{t.authContinueGoogle}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setProviderModal('apple');
                setProviderName('Apple ユーザー');
                setProviderEmail('user@icloud.com');
              }}
              className="min-h-[44px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{t.authContinueApple}</span>
            </button>
          </div>
        </div>
      </div>

      {/* MVP Provider Modal (Google / Apple preview without external OAuth secrets) */}
      {providerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              {providerModal === 'google' ? 'Google' : 'Apple'} サインイン（MVPプレビュー）
            </h2>
            <p className="text-sm text-slate-600">
              本番Expoアプリでは各OSネイティブSDK（Google Sign-In / Sign in with Apple）が実行されます。MVP環境ではアカウント情報を入力して連携動作を確認できます。
            </p>
            <form onSubmit={handleProviderSubmit} className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">表示名</label>
                <input
                  type="text"
                  required
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  メールアドレス
                </label>
                <input
                  type="email"
                  required
                  value={providerEmail}
                  onChange={(e) => setProviderEmail(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProviderModal(null)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  サインイン
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
