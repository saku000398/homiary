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
import type {
  FamilyGroup,
  LearnedPurchasePattern,
} from '../types';
import { ItemIcon } from './ItemIcon';

interface ShoppingConfidenceDashboardProps {
  group: FamilyGroup | null;
  learnedPatterns: LearnedPurchasePattern[];
  scopeFilter: 'all' | 'shared' | 'personal';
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
): {
  label: string;
  textClass: string;
  barClass: string;
} {
  if (confidence === 'high') {
    return {
      label: '高信頼',
      textClass: 'text-emerald-700',
      barClass: 'bg-emerald-600',
    };
  }
  if (confidence === 'medium') {
    return {
      label: '中信頼',
      textClass: 'text-amber-700',
      barClass: 'bg-amber-500',
    };
  }
  return {
    label: '学習中',
    textClass: 'text-slate-600',
    barClass: 'bg-slate-400',
  };
}

function statusMeta(status: LearnedPurchasePattern['status']): {
  label: string;
  textClass: string;
} {
  if (status === 'due_soon') {
    return { label: 'まもなく補充時期', textClass: 'text-amber-700' };
  }
  if (status === 'in_list') {
    return { label: 'リスト追加済み', textClass: 'text-teal-700' };
  }
  return { label: '在庫あり', textClass: 'text-slate-500' };
}

interface IntervalChartProps {
  pattern: LearnedPurchasePattern;
}

const IntervalBarChart: React.FC<IntervalChartProps> = ({ pattern }) => {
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
          購買間隔の推移（過去{pattern.purchaseCount}回 · 周期のばらつき ±
          {pattern.intervalStdDev}日）
        </span>
        <span className="font-mono tabular-nums text-teal-800 font-semibold">
          平均 {pattern.avgIntervalDays}日周期
          {pattern.minIntervalDays !== pattern.maxIntervalDays
            ? `（${pattern.minIntervalDays}〜${pattern.maxIntervalDays}日）`
            : '（毎回同一間隔）'}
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
            平均 {pattern.avgIntervalDays}日
          </span>
        </div>

        {bars.map((bar) => (
          <div
            key={bar.key}
            className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1"
          >
            <span className="text-[10px] font-mono tabular-nums font-semibold text-slate-700">
              {bar.days}日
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
  group,
  learnedPatterns,
  scopeFilter,
  onRefresh,
  onStatusMessage,
  onErrorMessage,
}) => {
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
      aria-label="補充予測の信頼度ダッシュボード"
      className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
    >
      {/* Dashboard Header */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Activity className="w-4 h-4 text-teal-700 mt-1 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900">
              補充予測の信頼度ダッシュボード
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              購買間隔のばらつきと購入回数から信頼度を算出し、根拠グラフを確認して自動追加を許可できます。
            </p>
          </div>
        </div>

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
                在庫減少時の自動追加:{' '}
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
                高信頼度を一括許可 ({stats.unpermittedHighKeys.length}品)
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 3-Cell KPI Summary Strip */}
      <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/50">
        <div className="px-3 sm:px-5 py-3">
          <div className="text-[11px] font-medium text-slate-500">
            学習済み定番
          </div>
          <div className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
            {stats.total}品
          </div>
          <div className="text-[11px] text-emerald-700 tabular-nums">
            高信頼 {stats.highCount}品
          </div>
        </div>

        <div className="px-3 sm:px-5 py-3">
          <div className="text-[11px] font-medium text-slate-500">
            平均予測信頼度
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
            予測の自動追加
          </div>
          <div className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
            {stats.permittedCount}/{stats.total}品
          </div>
          <div className="text-[11px] text-slate-500">許可済み</div>
        </div>
      </div>

      {/* Pattern Cards */}
      {visiblePatterns.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">
          選択中の表示範囲（「自分用」または「グループ共有」）に学習済みの定期購入アイテムはまだありません。
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {visiblePatterns.map((p) => {
            const tier = confidenceTierMeta(p.confidence);
            const st = statusMeta(p.status);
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
                          {p.cadenceLabel}
                        </span>
                        <span>·</span>
                        <span>過去{p.purchaseCount}回購入</span>
                        <span>·</span>
                        <span>{p.consistencyLabel}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          {p.visibility === 'shared' ? (
                            <>
                              <Users className="w-3 h-3 text-teal-700" />
                              <span>{group?.name || 'グループ'}共有</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3 text-slate-400" />
                              <span>自分用</span>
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
                          <span>自動追加 ON</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>自動追加を許可</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Graphical Evidence: Purchase Interval Chart */}
                <IntervalBarChart pattern={p} />

                {/* Cycle Progress Timeline + Current Stock + Breakdown Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-0.5">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-slate-600">
                      <span>
                        前回購入 {formatShortDate(p.lastPurchasedAt)}（
                        {p.daysSinceLastPurchase}日前）
                      </span>
                      <span>
                        現在庫 {formatQuantity(p.currentStockQty, p.stockUnit)}
                        {p.estimatedDaysLeft !== null
                          ? ` · 残り約${p.estimatedDaysLeft}日分`
                          : ''}
                      </span>
                      <span className="font-semibold text-slate-800">
                        次回予測 {formatShortDate(p.nextPredictedDate)}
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
                    <span>信頼度の内訳</span>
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
                        <span>購入回数の実績</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {p.confidenceBreakdown.sampleScore}/45点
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
                        直近の購入回数: {p.purchaseCount}回
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>周期の安定度</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {p.confidenceBreakdown.consistencyScore}/45点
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
                        {p.consistencyLabel}（標準偏差 ±{p.intervalStdDev}日）
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>直近の継続性</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {p.confidenceBreakdown.recencyScore}/10点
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
                        最終購入: {p.lastPurchasedAt}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
