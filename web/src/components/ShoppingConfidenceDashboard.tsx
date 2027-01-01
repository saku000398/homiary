import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { api, formatQuantity } from '../api';
import { getMessages, type I18nMessages } from '../i18n';
import type {
  AppLanguage,
  FamilyGroup,
  LearnedPurchasePattern,
} from '../../../core/types';
import { ItemIcon } from './ItemIcon';

interface ShoppingConfidenceDashboardProps {
  appLanguage?: AppLanguage;
  group: FamilyGroup | null;
  learnedPatterns: LearnedPurchasePattern[];
  scopeFilter: 'all' | 'shared' | 'personal';
  defaultCollapsed?: boolean;
  onScopeChange?: (scope: 'all' | 'shared' | 'personal') => void;
  onRefresh: () => Promise<void>;
  onStatusMessage?: (msg: string) => void;
  onErrorMessage?: (msg: string) => void;
}

function formatShortDate(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const [, m, d] = isoDate.slice(0, 10).split('-');
  return `${Number(m)}/${Number(d)}`;
}

function confidenceTierMeta(
  confidence: LearnedPurchasePattern['confidence'],
  t: I18nMessages,
): {
  label: string;
  textClass: string;
  barClass: string;
} {
  if (confidence === 'high') {
    return {
      label: t.confidenceTierHigh,
      textClass: 'text-emerald-700',
      barClass: 'bg-emerald-600',
    };
  }
  if (confidence === 'medium') {
    return {
      label: t.confidenceTierMedium,
      textClass: 'text-amber-700',
      barClass: 'bg-amber-500',
    };
  }
  return {
    label: t.confidenceTierLearning,
    textClass: 'text-slate-600',
    barClass: 'bg-slate-400',
  };
}

function statusMeta(
  status: LearnedPurchasePattern['status'],
  t: I18nMessages,
): {
  label: string;
  textClass: string;
} {
  if (status === 'due_soon') {
    return { label: t.confidenceStatusDueSoon, textClass: 'text-amber-700' };
  }
  if (status === 'in_list') {
    return { label: t.confidenceStatusInList, textClass: 'text-teal-700' };
  }
  return { label: t.confidenceStatusInStock, textClass: 'text-slate-500' };
}

interface IntervalChartProps {
  pattern: LearnedPurchasePattern;
  t: I18nMessages;
}

const IntervalBarChart: React.FC<IntervalChartProps> = ({ pattern, t }) => {
  const intervals = pattern.intervals;
  const dates = pattern.purchaseDates;
  const maxVal = Math.max(
    pattern.avgIntervalDays * 1.25,
    ...intervals,
    4,
  );
  const avgBottomPct = Math.min(
    94,
    Math.max(8, (pattern.avgIntervalDays / maxVal) * 100),
  );

  // Build bar labels pairing each interval with its purchase span
  const bars = intervals.map((days, idx) => {
    const startDate = dates[idx] ? formatShortDate(dates[idx]) : '';
    const endDate = dates[idx + 1] ? formatShortDate(dates[idx + 1]) : '';
    const ratio = Math.min(100, Math.max(10, (days / maxVal) * 100));
    const diffRatio =
      pattern.avgIntervalDays > 0
        ? Math.abs(days - pattern.avgIntervalDays) / pattern.avgIntervalDays
        : 0;
    const isStable = diffRatio <= 0.25;
    return {
      key: `${idx}-${days}`,
      days,
      ratio,
      isStable,
      spanLabel: startDate && endDate ? `${startDate}→${endDate}` : `#${idx + 1}`,
    };
  });

  return (
    <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-700">
          {t.confidencePurchaseCountPrefix}
          {pattern.purchaseCount}
          {t.confidencePurchaseCountSuffix} · ±{pattern.intervalStdDev}
          {t.confidenceDaysUnit}
        </span>
        <span className="font-mono tabular-nums text-teal-800 font-semibold">
          {t.confidenceAvgCycle} {pattern.avgIntervalDays}
          {t.confidenceDaysUnit}
          {pattern.minIntervalDays !== pattern.maxIntervalDays
            ? ` (${pattern.minIntervalDays}–${pattern.maxIntervalDays}${t.confidenceDaysUnit})`
            : ''}
        </span>
      </div>

      {/* Bar chart area with dashed mean line */}
      <div className="relative h-24 pt-4 pb-1 flex items-end gap-2 sm:gap-3">
        {/* Dashed baseline indicating average interval */}
        <div
          style={{ bottom: `calc(${avgBottomPct}% * 0.72 + 4px)` }}
          className="pointer-events-none absolute inset-x-0 border-t border-dashed border-teal-600/70 z-10 flex justify-end"
        >
          <span className="-mt-4 px-1 bg-slate-50/95 text-[10px] font-mono tabular-nums text-teal-700 font-medium">
            {t.confidenceAvgCycle} {pattern.avgIntervalDays}
            {t.confidenceDaysUnit}
          </span>
        </div>

        {bars.map((bar) => (
          <div
            key={bar.key}
            className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1"
          >
            <span className="text-[10px] font-mono tabular-nums font-semibold text-slate-700">
              {bar.days}
              {t.confidenceDaysUnit}
            </span>
            <div className="w-full max-w-[44px] flex-1 flex items-end">
              <div
                style={{ height: `${bar.ratio}%` }}
                className={`w-full rounded-t-md transition-all ${
                  bar.isStable
                    ? 'bg-teal-600/85'
                    : 'bg-amber-500/80'
                }`}
                title={`${bar.spanLabel}: ${bar.days}日間`}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Purchase date trip labels */}
      <div className="flex items-center gap-2 sm:gap-3 border-t border-slate-200/70 pt-1.5">
        {bars.map((bar) => (
          <div
            key={`${bar.key}-lbl`}
            className="flex-1 min-w-0 text-center text-[10px] font-mono tabular-nums text-slate-500 truncate"
          >
            {bar.spanLabel}
          </div>
        ))}
      </div>
    </div>
  );
};

export const ShoppingConfidenceDashboard: React.FC<
  ShoppingConfidenceDashboardProps
> = ({
  appLanguage,
  group,
  learnedPatterns,
  scopeFilter,
  defaultCollapsed = true,
  onScopeChange,
  onRefresh,
  onStatusMessage,
  onErrorMessage,
}) => {
  const t = getMessages(appLanguage || group?.language);
  const [panelOpen, setPanelOpen] = useState(!defaultCollapsed);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [globalBusy, setGlobalBusy] = useState(false);

  const visiblePatterns = useMemo(() => {
    if (scopeFilter === 'shared') {
      return learnedPatterns.filter((p) => p.visibility === 'shared');
    }
    if (scopeFilter === 'personal') {
      return learnedPatterns.filter((p) => p.visibility === 'personal');
    }
    return learnedPatterns;
  }, [learnedPatterns, scopeFilter]);

  const stats = useMemo(() => {
    if (visiblePatterns.length === 0) {
      return {
        total: 0,
        highCount: 0,
        avgScore: 0,
        permittedCount: 0,
        unpermittedHighKeys: [] as string[],
      };
    }
    const highItems = visiblePatterns.filter((p) => p.confidence === 'high');
    const sumScore = visiblePatterns.reduce(
      (acc, p) => acc + p.confidenceScore,
      0,
    );
    const permitted = visiblePatterns.filter((p) => p.autoAddPermitted);
    const unpermittedHigh = visiblePatterns
      .filter((p) => p.confidenceScore >= 75 && !p.autoAddPermitted)
      .map((p) => p.suggestionKey);

    return {
      total: visiblePatterns.length,
      highCount: highItems.length,
      avgScore: Math.round(sumScore / visiblePatterns.length),
      permittedCount: permitted.length,
      unpermittedHighKeys: unpermittedHigh,
    };
  }, [visiblePatterns]);

  if (learnedPatterns.length === 0) {
    return null;
  }

  const autoAddLowStockEnabled =
    group?.defaultAlerts?.autoAddLowStock !== false;

  const handleToggleRule = async (pattern: LearnedPurchasePattern) => {
    const nextEnabled = !pattern.autoAddPermitted;
    setBusyKey(pattern.suggestionKey);
    onErrorMessage?.('');
    try {
      const res = await api.setPredictionAutoAddPermissions([
        { suggestionKey: pattern.suggestionKey, enabled: nextEnabled },
      ]);
      await onRefresh();
      if (nextEnabled) {
        if (res.autoAddedItems.length > 0) {
          onStatusMessage?.(
            `「${pattern.itemName}」の予測自動追加を許可し、まもなく補充時期のためリストへ追加しました。`,
          );
        } else {
          onStatusMessage?.(
            `「${pattern.itemName}」の予測自動追加を許可しました（平均${pattern.avgIntervalDays}日周期の次回時期に自動追加されます）。`,
          );
        }
      } else {
        onStatusMessage?.(
          `「${pattern.itemName}」の予測自動追加をオフにしました（提案表示のみに戻しました）。`,
        );
      }
    } catch (err) {
      onErrorMessage?.(
        err instanceof Error ? err.message : '自動追加設定の更新に失敗しました',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkPermitHigh = async () => {
    if (stats.unpermittedHighKeys.length === 0) return;
    setBulkBusy(true);
    onErrorMessage?.('');
    try {
      const res = await api.setPredictionAutoAddPermissions(
        stats.unpermittedHighKeys.map((suggestionKey) => ({
          suggestionKey,
          enabled: true,
        })),
      );
      await onRefresh();
      onStatusMessage?.(
        `高信頼度（75%以上）の${stats.unpermittedHighKeys.length}品で自動追加を許可しました${
          res.autoAddedItems.length > 0
            ? `（うち補充時期の${res.autoAddedItems.length}品を今すぐ追加）`
            : ''
        }。`,
      );
    } catch (err) {
      onErrorMessage?.(
        err instanceof Error ? err.message : '一括許可の更新に失敗しました',
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleToggleLowStockAutoAdd = async () => {
    if (!group) return;
    setGlobalBusy(true);
    onErrorMessage?.('');
    try {
      await api.updateGroupSettings({
        defaultAlerts: {
          ...group.defaultAlerts,
          autoAddLowStock: !autoAddLowStockEnabled,
        },
      });
      await onRefresh();
    } catch (err) {
      onErrorMessage?.(
        err instanceof Error ? err.message : 'グループ設定の更新に失敗しました',
      );
    } finally {
      setGlobalBusy(false);
    }
  };

  return (
    <section
      aria-label={t.confidenceDashTitle}
      className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
    >
      {/* Collapsible Header */}
      <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Activity className="w-4 h-4 text-teal-700 mt-1 shrink-0" />
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold text-slate-900">
              {t.confidenceDashTitle}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
              {t.confidenceDashSubtitle}
            </p>
            <div className="text-[11px] text-slate-500 tabular-nums pt-0.5">
              <span>
                {t.confidenceKpiLearned}: <strong className="text-slate-800">{stats.total}</strong>
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>
                {t.confidenceKpiAutoRule}:{' '}
                <strong className="text-teal-800">
                  {stats.permittedCount}/{stats.total}
                </strong>
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>
                {t.confidenceKpiAvg}: <strong className="text-slate-800">{stats.avgScore}%</strong>
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen((prev) => !prev)}
          className="min-h-[40px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer transition-colors"
        >
          <span>{panelOpen ? t.confidenceToggleCollapse : t.confidenceToggleExpand}</span>
          {panelOpen ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>
      </div>

      {panelOpen && (
        <>
          {/* Controls Bar: Scope Filter + Auto-add Rules */}
          <div className="px-4 sm:px-5 py-3 border-t border-b border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-2.5">
            {onScopeChange ? (
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                {(
                  [
                    { id: 'all', label: t.scopeAll },
                    {
                      id: 'shared',
                      label: `${group?.name || t.scopeGroupDefault} ${t.scopeSharedSuffix}`,
                    },
                    { id: 'personal', label: t.scopePersonal },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onScopeChange(tab.id)}
                    className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      scopeFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            ) : (
              <div />
            )}

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {group && (
                <button
                  type="button"
                  disabled={globalBusy}
                  onClick={handleToggleLowStockAutoAdd}
                  className={`min-h-[38px] px-3 py-1.5 border rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    autoAddLowStockEnabled
                      ? 'bg-teal-50/70 border-teal-200 text-teal-900'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    {t.confidenceAutoAddLowStockLabel}:{' '}
                    {autoAddLowStockEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}

              {stats.unpermittedHighKeys.length > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkPermitHigh}
                  className="min-h-[38px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {t.confidenceBulkPermitLabel} ({stats.unpermittedHighKeys.length})
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* 3-Cell KPI Summary Strip */}
          <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/50">
            <div className="px-3 sm:px-5 py-3">
              <div className="text-[11px] font-medium text-slate-500">
                {t.confidenceKpiLearned}
              </div>
              <div className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                {stats.total} {t.dashboardKpiStockUnit}
              </div>
              <div className="text-[11px] text-emerald-700 tabular-nums">
                {t.confidenceKpiHighPrefix} {stats.highCount}
              </div>
            </div>

            <div className="px-3 sm:px-5 py-3">
              <div className="text-[11px] font-medium text-slate-500">
                {t.confidenceKpiAvg}
              </div>
              <div className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                {stats.avgScore}%
              </div>
              <div className="mt-1.5 h-1.5 w-full max-w-[140px] bg-slate-200 rounded-sm overflow-hidden">
                <div
                  style={{ width: `${stats.avgScore}%` }}
                  className="h-full bg-teal-600 transition-all"
                />
              </div>
            </div>

            <div className="px-3 sm:px-5 py-3">
              <div className="text-[11px] font-medium text-slate-500">
                {t.confidenceKpiAutoRule}
              </div>
              <div className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                {stats.permittedCount}/{stats.total}
              </div>
              <div className="text-[11px] text-slate-500">
                {t.confidenceKpiPermitted}
              </div>
            </div>
          </div>

          {/* Pattern Cards */}
          {visiblePatterns.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {t.confidenceEmptyScope}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
          {visiblePatterns.map((p) => {
            const tier = confidenceTierMeta(p.confidence, t);
            const st = statusMeta(p.status, t);
            const isExpanded = expandedId === p.id;
            const isRowBusy = busyKey === p.suggestionKey;

            return (
              <div key={p.id} className="px-4 sm:px-5 py-4 space-y-3">
                {/* Top Header Row: Item Info + Confidence Score + Auto-Add Permission Toggle */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <ItemIcon
                      name={p.itemName}
                      categoryKind={p.categoryKind}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-slate-900">
                          {p.itemName}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          {formatQuantity(p.quantity, p.unit)}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className={`text-xs font-semibold ${st.textClass}`}>
                          {st.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
                        <span className="font-semibold text-teal-800">
                          {p.avgIntervalDays}
                          {t.confidenceDaysUnit} · {t.confidenceAvgCycle}
                        </span>
                        <span>·</span>
                        <span>
                          {t.confidencePurchaseCountPrefix}
                          {p.purchaseCount}
                          {t.confidencePurchaseCountSuffix}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          {p.visibility === 'shared' ? (
                            <>
                              <Users className="w-3 h-3 text-teal-700" />
                              <span>
                                {group?.name || t.scopeGroupDefault}{' '}
                                {t.scopeSharedSuffix}
                              </span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3 text-slate-400" />
                              <span>{t.scopePersonal}</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right Side: Confidence Meter + Permission Toggle */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-3 shrink-0">
                    <div className="min-w-[128px] space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                        <span className={`font-bold ${tier.textClass}`}>
                          {tier.label}
                        </span>
                        <span className="font-mono font-bold text-slate-900">
                          {p.confidenceScore}%
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          style={{ width: `${p.confidenceScore}%` }}
                          className={`h-full ${tier.barClass}`}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isRowBusy}
                      onClick={() => handleToggleRule(p)}
                      aria-pressed={p.autoAddPermitted}
                      className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ${
                        p.autoAddPermitted
                          ? 'bg-teal-700 hover:bg-teal-800 text-white'
                          : 'bg-white border border-slate-300 hover:border-teal-600 text-slate-700 hover:text-teal-800'
                      }`}
                    >
                      {p.autoAddPermitted ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>{t.confidenceAutoPermitted}</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{t.confidenceAutoAsk}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Graphical Evidence: Purchase Interval Chart */}
                <IntervalBarChart pattern={p} t={t} />

                {/* Cycle Progress Timeline + Current Stock + Breakdown Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-0.5">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-slate-600">
                      <span>
                        {formatShortDate(p.lastPurchasedAt)} ({p.daysSinceLastPurchase}
                        {t.confidenceDaysUnit})
                      </span>
                      <span>
                        {formatQuantity(p.currentStockQty, p.stockUnit)}
                        {p.estimatedDaysLeft !== null
                          ? ` · ~${p.estimatedDaysLeft}${t.confidenceDaysUnit}`
                          : ''}
                      </span>
                      <span className="font-semibold text-slate-800">
                        {t.confidenceNextEst} {formatShortDate(p.nextPredictedDate)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        style={{ width: `${Math.max(4, p.cycleProgressPct)}%` }}
                        className={`h-full transition-all ${
                          p.cycleProgressPct >= 80
                            ? 'bg-amber-500'
                            : 'bg-teal-600'
                        }`}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : p.id)}
                    className="min-h-[34px] px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 self-start sm:self-center cursor-pointer shrink-0"
                  >
                    <span>
                      {isExpanded ? t.confidenceHideChart : t.confidenceShowChart}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* Score Breakdown Detail */}
                {isExpanded && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 text-[11px] tabular-nums">
                    <div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>{t.confidenceScoreSampleTitle}</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {p.confidenceBreakdown.sampleScore}/45
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-200 rounded-sm overflow-hidden">
                        <div
                          style={{
                            width: `${(p.confidenceBreakdown.sampleScore / 45) * 100}%`,
                          }}
                          className="h-full bg-teal-600"
                        />
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {t.confidencePurchaseCountPrefix}
                        {p.purchaseCount}
                        {t.confidencePurchaseCountSuffix}
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>{t.confidenceScoreConsistencyTitle}</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {p.confidenceBreakdown.consistencyScore}/45
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-200 rounded-sm overflow-hidden">
                        <div
                          style={{
                            width: `${(p.confidenceBreakdown.consistencyScore / 45) * 100}%`,
                          }}
                          className="h-full bg-emerald-600"
                        />
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {t.confidenceStdDevPrefix}
                        {p.intervalStdDev}
                        {t.confidenceDaysUnit}
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>{t.confidenceScoreRecencyTitle}</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {p.confidenceBreakdown.recencyScore}/10
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-200 rounded-sm overflow-hidden">
                        <div
                          style={{
                            width: `${(p.confidenceBreakdown.recencyScore / 10) * 100}%`,
                          }}
                          className="h-full bg-sky-600"
                        />
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {t.confidenceLastPurchaseDatePrefix}: {p.lastPurchasedAt}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </section>
  );
};
