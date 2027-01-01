import React, { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import type { AppLanguage } from '../../../core/types';

interface PWAInstallButtonProps {
  appLanguage?: AppLanguage;
  variant?: 'compact' | 'card';
}

const COPY: Record<
  AppLanguage,
  {
    installBtn: string;
    installShort: string;
    cardTitle: string;
    cardDescInstallable: string;
    cardDescIOS: string;
    cardDescBrowserMenu: string;
    iosModalTitle: string;
    iosStep1: string;
    iosStep2: string;
    close: string;
    offlineBadge: string;
    installedLabel: string;
  }
> = {
  ja: {
    installBtn: 'ホーム画面に追加',
    installShort: 'アプリ追加',
    cardTitle: 'ホーム画面に追加（アプリ化）',
    cardDescInstallable:
      'ブラウザからインストールして、スーパーや冷蔵庫の前でアプリのようにすぐ起動できます。',
    cardDescIOS:
      'iPhone / iPad の Safari では共有メニューからホーム画面に追加できます。',
    cardDescBrowserMenu:
      'ブラウザのメニュー（⋮ または共有）から「ホーム画面に追加」／「アプリをインストール」で追加できます。',
    iosModalTitle: 'iPhone / iPad でホーム画面に追加',
    iosStep1: '1. Safari 下部（または上部）の「共有」ボタンをタップします。',
    iosStep2: '2. 下にスクロールして「ホーム画面に追加」をタップします。',
    close: '閉じる',
    offlineBadge: 'オフライン中 — 保存済みデータを表示しています',
    installedLabel: 'ホーム画面に追加済み（スタンドアロン動作中）',
  },
  en: {
    installBtn: 'Add to Home Screen',
    installShort: 'Install',
    cardTitle: 'Add to Home Screen (PWA)',
    cardDescInstallable:
      'Install Kurashiko to launch quickly like a native app in stores or at home.',
    cardDescIOS:
      'On iPhone or iPad Safari, add to your Home Screen from the Share menu.',
    cardDescBrowserMenu:
      'Use your browser menu to select "Install App" or "Add to Home Screen".',
    iosModalTitle: 'Add to Home Screen on iOS',
    iosStep1: '1. Tap the Share button in the Safari toolbar.',
    iosStep2: '2. Scroll down and tap "Add to Home Screen".',
    close: 'Close',
    offlineBadge: 'Offline Mode — Showing cached data',
    installedLabel: 'Installed on Home Screen (Standalone)',
  },
  zh: {
    installBtn: '添加到主屏幕',
    installShort: '安装应用',
    cardTitle: '添加到主屏幕（应用安装）',
    cardDescInstallable: '安装到桌面或主屏幕，买菜和整理冰箱时一键快速打开。',
    cardDescIOS: '在 iPhone / iPad Safari 中，可通过分享菜单添加到主屏幕。',
    cardDescBrowserMenu: '可通过浏览器菜单选择“安装应用”或“添加到主屏幕”。',
    iosModalTitle: '在 iPhone / iPad 添加到主屏幕',
    iosStep1: '1. 点击 Safari 工具栏中的“分享”按钮。',
    iosStep2: '2. 向下滑动并点击“添加到主屏幕”。',
    close: '关闭',
    offlineBadge: '离线模式 — 正在使用本地缓存数据',
    installedLabel: '已添加到主屏幕（独立应用模式）',
  },
  ko: {
    installBtn: '홈 화면에 추가',
    installShort: '앱 설치',
    cardTitle: '홈 화면에 추가 (앱 설치)',
    cardDescInstallable:
      '홈 화면에 설치해 마트나 냉장고 앞에서 앱처럼 빠르게 실행할 수 있습니다.',
    cardDescIOS:
      'iPhone / iPad Safari에서는 공유 메뉴에서 홈 화면에 추가할 수 있습니다.',
    cardDescBrowserMenu:
      '브라우저 메뉴에서 "앱 설치" 또는 "홈 화면에 추가"를 선택해 주세요.',
    iosModalTitle: 'iPhone / iPad 홈 화면에 추가',
    iosStep1: '1. Safari 도구 모음의 "공유" 버튼을 탭합니다.',
    iosStep2: '2. 아래로 스크롤해 "홈 화면에 추가"를 탭합니다.',
    close: '닫기',
    offlineBadge: '오프라인 모드 — 저장된 데이터를 표시 중입니다',
    installedLabel: '홈 화면에 설치됨 (독립 실행 모드)',
  },
};

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  appLanguage = 'ja',
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const copy = COPY[appLanguage] || COPY.ja;

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="bg-teal-50/70 border border-teal-200 rounded-2xl p-4 flex items-center gap-3 text-xs text-teal-900">
          <Smartphone className="w-4 h-4 text-teal-700 shrink-0" />
          <span className="font-medium">{copy.installedLabel}</span>
        </div>
      );
    }
    return null;
  }

  if (variant === 'card') {
    return (
      <>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900">
                {copy.cardTitle}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {isInstallable
                  ? copy.cardDescInstallable
                  : isIOS
                    ? copy.cardDescIOS
                    : copy.cardDescBrowserMenu}
              </p>
            </div>
          </div>

          {isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{copy.installBtn}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Share className="w-4 h-4 text-teal-700" />
              <span>{copy.installBtn}</span>
            </button>
          )}
        </div>

        {showGuide && (
          <div
            onClick={() => setShowGuide(false)}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  {copy.iosModalTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label={copy.close}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs sm:text-sm text-slate-600 space-y-2 leading-relaxed">
                <p>{isIOS ? copy.iosStep1 : copy.cardDescBrowserMenu}</p>
                {isIOS && <p>{copy.iosStep2}</p>}
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[42px] bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {copy.close}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[38px] md:min-h-[40px] px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{copy.installBtn}</span>
        <span className="sm:hidden">{copy.installShort}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="min-h-[38px] px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{copy.installShort}</span>
        </button>

        {showGuide && (
          <div
            onClick={() => setShowGuide(false)}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  {copy.iosModalTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label={copy.close}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs sm:text-sm text-slate-600 space-y-2 leading-relaxed">
                <p>{copy.iosStep1}</p>
                <p>{copy.iosStep2}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[42px] bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {copy.close}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ appLanguage?: AppLanguage }> = ({
  appLanguage = 'ja',
}) => {
  const isOnline = useOnlineStatus();
  const copy = COPY[appLanguage] || COPY.ja;

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{copy.offlineBadge}</span>
    </div>
  );
};
