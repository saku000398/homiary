import crypto from 'crypto';
import type {
  CategoryKind,
  FamilyGroup,
  InventoryLot,
  LearnedPurchasePattern,
  NotificationItem,
  PurchaseCadenceType,
  PurchaseHistoryEvent,
  ShoppingListItem,
  ShoppingSuggestion,
  UserProfile,
  Visibility,
} from '../core/types';
import {
  normalizeItemKey,
  simplifyItemName,
} from '../core/utils/itemNormalization';
import { estimatePriceFromHistoryLots } from '../core/utils/priceHistoryMatcher';

export interface DismissedSuggestionRecord {
  suggestionKey: string;
  userId: string;
  lastPurchasedAt: string;
  dismissedAt: string;
}

export interface PredictiveAutoAddRule {
  suggestionKey: string;
  enabled: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface AppliedPredictiveCycle {
  suggestionKey: string;
  lastPurchasedAt: string;
  appliedAt: string;
}

export interface LearningStoreSlice {
  items: InventoryLot[];
  shoppingList: ShoppingListItem[];
  purchaseHistory: PurchaseHistoryEvent[];
  dismissedSuggestions: DismissedSuggestionRecord[];
  predictiveAutoAddRules: PredictiveAutoAddRule[];
  appliedPredictiveCycles: AppliedPredictiveCycle[];
}

function roundQty(val: number): number {
  return Math.max(0, Math.round(val * 1000) / 1000);
}

function daysBetweenIsoDates(fromDateStr: string, toDateStr: string): number {
  const from = new Date(`${fromDateStr}T00:00:00Z`).getTime();
  const to = new Date(`${toDateStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

function addDaysToIsoDate(dateStr: string, days: number): string {
  const ts = new Date(`${dateStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(ts)) return getTodayIsoDate();
  const next = new Date(ts + Math.round(days) * 24 * 60 * 60 * 1000);
  return next.toISOString().slice(0, 10);
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function computeLowStockThreshold(
  lot: Pick<InventoryLot, 'categoryKind' | 'initialQuantity' | 'unit' | 'alertThreshold'>,
  group: FamilyGroup | null,
): number {
  if (lot.categoryKind === 'daily') {
    return lot.alertThreshold ?? group?.defaultAlerts.dailyMinQty ?? 1;
  }
  const baseFoodMin = group?.defaultAlerts.lowStockFoodQty ?? 0.5;
  const u = lot.unit.trim().toLowerCase();
  if (u === 'g' || u === 'ｇ' || u === 'ml' || u === 'ｍｌ') {
    return Math.max(
      baseFoodMin,
      Math.min(100, Math.round(Math.max(0, lot.initialQuantity) * 0.25)),
    );
  }
  if (
    lot.initialQuantity >= 4 &&
    ['個', '枚', '本', '袋', 'パック', 'ロール'].includes(lot.unit.trim())
  ) {
    return Math.max(
      baseFoodMin,
      Math.min(2, Math.floor(lot.initialQuantity * 0.2)),
    );
  }
  return baseFoodMin;
}

export function isScopeLowStock(
  lot: InventoryLot,
  totalScopeStock: number,
  group: FamilyGroup | null,
): { isLow: boolean; threshold: number; isEmpty: boolean } {
  if (!lot.trackInventory || (lot.categoryKind !== 'food' && lot.categoryKind !== 'daily')) {
    return { isLow: false, threshold: 0, isEmpty: false };
  }
  if (totalScopeStock <= 0) {
    return { isLow: true, threshold: 0, isEmpty: true };
  }
  const threshold = computeLowStockThreshold(lot, group);
  return {
    isLow: totalScopeStock <= threshold,
    threshold,
    isEmpty: false,
  };
}

export function suggestBuyQuantityAndUnit(
  lot: Pick<InventoryLot, 'initialQuantity' | 'unit'>,
): { quantity: number; unit: string } {
  const unit = (lot.unit || '個').trim();
  const lower = unit.toLowerCase();
  if (lower === 'g' || lower === 'ｇ' || lower === 'ml' || lower === 'ｍｌ') {
    return { quantity: 1, unit: 'パック' };
  }
  if (lot.initialQuantity >= 4 && unit === '個') {
    return { quantity: Math.round(lot.initialQuantity), unit };
  }
  return { quantity: 1, unit: unit || '個' };
}

export function isSameScope(
  a: { visibility: Visibility; ownerId: string; groupId: string },
  b: { visibility: Visibility; ownerId: string; groupId: string },
): boolean {
  if (a.visibility !== b.visibility) return false;
  if (a.visibility === 'personal') {
    return a.ownerId === b.ownerId;
  }
  return a.groupId === b.groupId;
}

export function evaluateAutoAddLowStockItem(params: {
  store: LearningStoreSlice;
  lot: InventoryLot;
  triggerUser: Pick<UserProfile, 'id' | 'name'>;
  group: FamilyGroup | null;
}): {
  addedItem: ShoppingListItem | null;
  totalScopeStock: number;
  threshold: number;
  alreadyInList: boolean;
} {
  const { store, lot, triggerUser, group } = params;
  if (group?.defaultAlerts.autoAddLowStock === false) {
    return { addedItem: null, totalScopeStock: lot.remainingQuantity, threshold: 0, alreadyInList: false };
  }
  if (!lot.trackInventory || (lot.categoryKind !== 'food' && lot.categoryKind !== 'daily')) {
    return { addedItem: null, totalScopeStock: lot.remainingQuantity, threshold: 0, alreadyInList: false };
  }

  const normalizedKey = normalizeItemKey(lot.itemName);
  if (!normalizedKey) {
    return { addedItem: null, totalScopeStock: lot.remainingQuantity, threshold: 0, alreadyInList: false };
  }

  const totalScopeStock = roundQty(
    store.items
      .filter(
        (i) =>
          i.trackInventory &&
          i.remainingQuantity > 0 &&
          isSameScope(i, lot) &&
          normalizeItemKey(i.itemName) === normalizedKey,
      )
      .reduce((sum, i) => sum + i.remainingQuantity, 0),
  );

  const check = isScopeLowStock(lot, totalScopeStock, group);
  if (!check.isLow) {
    return {
      addedItem: null,
      totalScopeStock,
      threshold: check.threshold,
      alreadyInList: false,
    };
  }

  const existingUnchecked = store.shoppingList.some(
    (s) =>
      !s.checked &&
      isSameScope(s, lot) &&
      (normalizeItemKey(s.itemName) === normalizedKey || s.sourceItemId === lot.id),
  );
  if (existingUnchecked) {
    return {
      addedItem: null,
      totalScopeStock,
      threshold: check.threshold,
      alreadyInList: true,
    };
  }

  const { quantity, unit } = suggestBuyQuantityAndUnit(lot);
  const reason = check.isEmpty
    ? '在庫切れのため自動追加'
    : `在庫少のため自動追加（残 ${totalScopeStock}${lot.unit}）`;

  const nowIso = new Date().toISOString();
  const scopeLots = store.items.filter((i) => isSameScope(i, lot));
  const priceEst = estimatePriceFromHistoryLots({
    itemName: lot.itemName,
    quantity,
    unit,
    items: scopeLots,
    baseCurrency: group?.baseCurrency || 'JPY',
    sourceItemId: lot.id,
  });

  const addedItem: ShoppingListItem = {
    id: `shop-${crypto.randomBytes(6).toString('hex')}`,
    groupId: lot.groupId,
    ownerId: lot.visibility === 'personal' ? lot.ownerId : triggerUser.id,
    ownerName: lot.visibility === 'personal' ? lot.ownerName : triggerUser.name,
    itemName: lot.itemName,
    quantity,
    unit,
    categoryKind: lot.categoryKind,
    note: reason,
    visibility: lot.visibility,
    checked: false,
    checkedByUserId: null,
    checkedByUserName: null,
    checkedAt: null,
    sourceItemId: lot.id,
    autoAdded: true,
    autoAddedReason: reason,
    estimatedUnitPrice: priceEst?.estimatedUnitPrice ?? null,
    estimatedTotalPrice: priceEst?.estimatedTotalPrice ?? null,
    priceCurrency: group?.baseCurrency || 'JPY',
    priceSource: priceEst ? 'history' : undefined,
    priceBasisLabel: priceEst?.priceBasisLabel,
    priceCheckedAt: priceEst ? nowIso : null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.shoppingList.unshift(addedItem);

  return {
    addedItem,
    totalScopeStock,
    threshold: check.threshold,
    alreadyInList: false,
  };
}

export function recordPurchaseHistoryEvent(
  store: LearningStoreSlice,
  params: {
    groupId: string;
    ownerId: string;
    itemName: string;
    quantity: number;
    unit: string;
    categoryKind: CategoryKind;
    visibility: Visibility;
    source: PurchaseHistoryEvent['source'];
    shoppingItemId?: string;
    purchasedAt?: string;
  },
): PurchaseHistoryEvent | null {
  const cleanName = params.itemName.trim();
  const normalizedKey = normalizeItemKey(cleanName);
  if (!cleanName || !normalizedKey) return null;

  const purchasedAt =
    params.purchasedAt && /^\d{4}-\d{2}-\d{2}$/.test(params.purchasedAt)
      ? params.purchasedAt
      : getTodayIsoDate();

  if (
    params.shoppingItemId &&
    store.purchaseHistory.some((e) => e.shoppingItemId === params.shoppingItemId)
  ) {
    return null;
  }

  const event: PurchaseHistoryEvent = {
    id: `ph-${crypto.randomBytes(6).toString('hex')}`,
    groupId: params.groupId,
    ownerId: params.ownerId,
    itemName: cleanName.slice(0, 80),
    normalizedKey,
    quantity: Math.max(0.1, roundQty(params.quantity || 1)),
    unit: (params.unit || '個').trim().slice(0, 16),
    categoryKind: params.categoryKind,
    visibility: params.visibility,
    source: params.source,
    shoppingItemId: params.shoppingItemId,
    purchasedAt,
  };
  store.purchaseHistory.push(event);
  if (store.purchaseHistory.length > 2000) {
    store.purchaseHistory = store.purchaseHistory.slice(-2000);
  }
  return event;
}

function classifyCadence(avgIntervalDays: number): {
  cadenceType: PurchaseCadenceType;
  cadenceLabel: string;
  purchasesPerWeek: number;
} {
  const purchasesPerWeek = Math.round((7 / Math.max(1, avgIntervalDays)) * 10) / 10;
  const roundedAvg = Math.round(avgIntervalDays * 10) / 10;

  if (avgIntervalDays <= 4.3) {
    return {
      cadenceType: 'multi_weekly',
      cadenceLabel:
        purchasesPerWeek >= 2
          ? `週2回以上購入（平均${roundedAvg}日毎）`
          : `週1〜2回購入（平均${roundedAvg}日毎）`,
      purchasesPerWeek,
    };
  }
  if (avgIntervalDays <= 10.5) {
    return {
      cadenceType: 'weekly',
      cadenceLabel: `1週間毎に定期購入（平均${Math.round(avgIntervalDays)}日毎）`,
      purchasesPerWeek,
    };
  }
  if (avgIntervalDays <= 18.5) {
    return {
      cadenceType: 'biweekly',
      cadenceLabel: `約2週間毎に定期購入（平均${Math.round(avgIntervalDays)}日毎）`,
      purchasesPerWeek,
    };
  }
  if (avgIntervalDays <= 35) {
    return {
      cadenceType: 'monthly',
      cadenceLabel: `月1回定期購入（平均${Math.round(avgIntervalDays)}日毎）`,
      purchasesPerWeek,
    };
  }
  return {
    cadenceType: 'irregular',
    cadenceLabel: '不定期',
    purchasesPerWeek,
  };
}

function computeRobustAvgInterval(intervals: number[]): number {
  if (intervals.length === 0) return 999;
  const sorted = [...intervals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  // Drop extreme vacation/pause outliers (> 2.2x median) when >= 3 intervals exist
  const filtered =
    sorted.length >= 3
      ? sorted.filter((d) => d <= Math.max(median * 2.2, median + 7))
      : sorted;
  const active = filtered.length > 0 ? filtered : sorted;
  const sum = active.reduce((acc, v) => acc + v, 0);
  return Math.round((sum / active.length) * 10) / 10;
}

function estimateBurnRatePerDay(
  lots: InventoryLot[],
  avgTripQty: number,
  avgIntervalDays: number,
): number {
  let totalConsumed = 0;
  let minTs = Infinity;
  let maxTs = -Infinity;

  for (const lot of lots) {
    for (const log of lot.usageHistory) {
      if (log.delta < 0) {
        totalConsumed += Math.abs(log.delta);
        const ts = new Date(log.createdAt).getTime();
        if (Number.isFinite(ts)) {
          minTs = Math.min(minTs, ts);
          maxTs = Math.max(maxTs, ts);
        }
      }
    }
    const createdTs = new Date(lot.createdAt).getTime();
    if (Number.isFinite(createdTs)) {
      minTs = Math.min(minTs, createdTs);
    }
  }

  if (totalConsumed > 0 && Number.isFinite(minTs)) {
    const endTs = Math.max(Date.now(), Number.isFinite(maxTs) ? maxTs : 0);
    const activeDays = Math.max(1, (endTs - minTs) / (1000 * 60 * 60 * 24));
    const observedRate = totalConsumed / activeDays;
    const cycleRate = avgTripQty / Math.max(1, avgIntervalDays);
    // Blend observed usage rate with historical purchase cycle rate
    return Math.round(((observedRate * 0.65 + cycleRate * 0.35) || cycleRate) * 1000) / 1000;
  }

  return Math.round((avgTripQty / Math.max(1, avgIntervalDays)) * 1000) / 1000;
}

function computeConfidenceMetrics(params: {
  purchaseCount: number;
  intervals: number[];
  avgIntervalDays: number;
  daysSinceLastPurchase: number;
}): {
  intervalStdDev: number;
  minIntervalDays: number;
  maxIntervalDays: number;
  confidenceScore: number;
  confidence: 'high' | 'medium' | 'low';
  confidenceBreakdown: {
    sampleScore: number;
    consistencyScore: number;
    recencyScore: number;
  };
  consistencyLabel: string;
} {
  const { purchaseCount, intervals, avgIntervalDays, daysSinceLastPurchase } = params;
  const minIntervalDays = intervals.length > 0 ? Math.min(...intervals) : Math.round(avgIntervalDays);
  const maxIntervalDays = intervals.length > 0 ? Math.max(...intervals) : Math.round(avgIntervalDays);

  let intervalStdDev = 0;
  if (intervals.length >= 2) {
    const mean = intervals.reduce((s, v) => s + v, 0) / intervals.length;
    const variance =
      intervals.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / intervals.length;
    intervalStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
  }

  // 1) Sample count score (0..45)
  const sampleScore = Math.min(45, Math.max(0, (purchaseCount - 1) * 12));

  // 2) Interval consistency score (0..45)
  // When only 2 purchases exist (1 interval), cap consistency score at 26 so single interval isn't over-rated.
  let consistencyScore = 26;
  if (intervals.length >= 2) {
    const cv = intervalStdDev / Math.max(1, avgIntervalDays);
    consistencyScore = Math.round(Math.max(0, 45 * (1 - Math.min(1, cv))));
  }

  // 3) Recency score (0..10)
  let recencyScore = 2;
  if (daysSinceLastPurchase <= avgIntervalDays * 1.5) {
    recencyScore = 10;
  } else if (daysSinceLastPurchase <= avgIntervalDays * 2.5) {
    recencyScore = 6;
  }

  const confidenceScore = Math.min(
    99,
    Math.max(15, Math.round(sampleScore + consistencyScore + recencyScore)),
  );
  const confidence: 'high' | 'medium' | 'low' =
    confidenceScore >= 75 ? 'high' : confidenceScore >= 52 ? 'medium' : 'low';

  const consistencyLabel =
    intervals.length < 2
      ? `データ蓄積中（${purchaseCount}回購入）`
      : intervalStdDev <= 1.2
        ? `周期が非常に安定（誤差 ±${intervalStdDev}日）`
        : intervalStdDev <= 3
          ? `概ね規則的（誤差 ±${intervalStdDev}日）`
          : `変動あり（${minIntervalDays}〜${maxIntervalDays}日）`;

  return {
    intervalStdDev,
    minIntervalDays,
    maxIntervalDays,
    confidenceScore,
    confidence,
    confidenceBreakdown: {
      sampleScore,
      consistencyScore,
      recencyScore,
    },
    consistencyLabel,
  };
}

export function analyzeShoppingPredictions(params: {
  store: LearningStoreSlice;
  user: Pick<UserProfile, 'id' | 'groupId'>;
  group: FamilyGroup | null;
  todayStr?: string;
}): {
  shoppingSuggestions: ShoppingSuggestion[];
  learnedPatterns: LearnedPurchasePattern[];
  predictionNotifications: NotificationItem[];
} {
  const { store, user, group } = params;
  const todayStr = params.todayStr || getTodayIsoDate();

  const canSeeEvent = (e: {
    visibility: Visibility;
    ownerId: string;
    groupId: string;
  }): boolean => {
    if (e.visibility === 'personal') return e.ownerId === user.id;
    return Boolean(group && e.groupId === group.id);
  };

  // Collect persisted purchaseHistory + synthetic events from accessible inventory lots
  const allEvents: PurchaseHistoryEvent[] = store.purchaseHistory.filter(canSeeEvent);
  const existingKeys = new Set(
    allEvents.map(
      (e) =>
        `${e.visibility}::${e.visibility === 'personal' ? e.ownerId : e.groupId}::${e.normalizedKey}::${e.purchasedAt}`,
    ),
  );

  for (const lot of store.items) {
    if (!canSeeEvent(lot)) continue;
    if (!lot.trackInventory && lot.categoryKind !== 'food' && lot.categoryKind !== 'daily') {
      continue;
    }
    const nk = normalizeItemKey(lot.itemName);
    if (!nk) continue;
    const scopeId = lot.visibility === 'personal' ? lot.ownerId : lot.groupId;
    const dedupKey = `${lot.visibility}::${scopeId}::${nk}::${lot.purchaseDate}`;
    if (!existingKeys.has(dedupKey)) {
      existingKeys.add(dedupKey);
      allEvents.push({
        id: `inv-${lot.id}`,
        groupId: lot.groupId,
        ownerId: lot.ownerId,
        itemName: lot.itemName,
        normalizedKey: nk,
        quantity: lot.initialQuantity,
        unit: lot.unit,
        categoryKind: lot.categoryKind,
        visibility: lot.visibility,
        source: 'inventory',
        purchasedAt: lot.purchaseDate,
      });
    }
  }

  // Group events by privacy-isolated scope + normalized item key
  const buckets = new Map<string, PurchaseHistoryEvent[]>();
  for (const ev of allEvents) {
    const scopeId = ev.visibility === 'personal' ? ev.ownerId : ev.groupId;
    const bucketKey = `${ev.visibility}::${scopeId}::${ev.normalizedKey}`;
    const list = buckets.get(bucketKey) || [];
    list.push(ev);
    buckets.set(bucketKey, list);
  }

  const shoppingSuggestions: ShoppingSuggestion[] = [];
  const learnedPatterns: LearnedPurchasePattern[] = [];
  const predictionNotifications: NotificationItem[] = [];

  for (const [bucketKey, events] of buckets.entries()) {
    // Collapse same-day purchases into single shopping trips
    const byDate = new Map<
      string,
      {
        date: string;
        qty: number;
        itemName: string;
        unit: string;
        categoryKind: CategoryKind;
      }
    >();

    for (const ev of events) {
      const existing = byDate.get(ev.purchasedAt);
      if (existing) {
        existing.qty += ev.quantity;
        existing.itemName = ev.itemName;
        existing.unit = ev.unit;
      } else {
        byDate.set(ev.purchasedAt, {
          date: ev.purchasedAt,
          qty: ev.quantity,
          itemName: ev.itemName,
          unit: ev.unit,
          categoryKind: ev.categoryKind,
        });
      }
    }

    const trips = Array.from(byDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    if (trips.length < 2) continue;

    const intervals: number[] = [];
    for (let i = 1; i < trips.length; i++) {
      const diff = daysBetweenIsoDates(trips[i - 1].date, trips[i].date);
      if (diff >= 1) intervals.push(diff);
    }
    if (intervals.length === 0) continue;

    const avgIntervalDays = computeRobustAvgInterval(intervals);
    const { cadenceType, cadenceLabel, purchasesPerWeek } =
      classifyCadence(avgIntervalDays);
    if (cadenceType === 'irregular') continue;

    const latestTrip = trips[trips.length - 1];
    const sampleEvent = events[events.length - 1];
    const visibility = sampleEvent.visibility;
    const ownerId = sampleEvent.ownerId;
    const normalizedKey = sampleEvent.normalizedKey;

    const matchingLots = store.items.filter(
      (lot) =>
        lot.trackInventory &&
        isSameScope(lot, sampleEvent) &&
        normalizeItemKey(lot.itemName) === normalizedKey,
    );
    const activeLots = matchingLots.filter((l) => l.remainingQuantity > 0);
    const currentStockQty = roundQty(
      activeLots.reduce((sum, l) => sum + l.remainingQuantity, 0),
    );
    const stockUnit =
      activeLots[0]?.unit || matchingLots[0]?.unit || latestTrip.unit || '個';

    const avgTripQty =
      trips.reduce((sum, t) => sum + t.qty, 0) / trips.length || 1;
    const burnPerDay = estimateBurnRatePerDay(
      matchingLots,
      avgTripQty,
      avgIntervalDays,
    );
    const daysSinceLastPurchase = Math.max(
      0,
      daysBetweenIsoDates(latestTrip.date, todayStr),
    );

    const estimatedDaysLeft =
      currentStockQty <= 0
        ? 0
        : burnPerDay > 0
          ? Math.round((currentStockQty / burnPerDay) * 10) / 10
          : Math.max(
              0,
              Math.round((avgIntervalDays - daysSinceLastPurchase) * 10) / 10,
            );

    const daysUntilCycleDue = avgIntervalDays - daysSinceLastPurchase;
    const refLot = activeLots[0] || matchingLots[0];
    const lowStockCheck = refLot
      ? isScopeLowStock(refLot, currentStockQty, group)
      : { isLow: currentStockQty <= 0, threshold: 0, isEmpty: currentStockQty <= 0 };

    // Do not warn on the same day a full pack was just bought unless already depleted
    const boughtFullToday =
      daysSinceLastPurchase === 0 &&
      currentStockQty >= avgTripQty * 0.8 &&
      !lowStockCheck.isLow;

    const dueSoonWindow =
      cadenceType === 'multi_weekly' ? 1.8 : cadenceType === 'weekly' ? 2.5 : 3.5;

    const isRunningOut =
      !boughtFullToday &&
      (lowStockCheck.isLow ||
        estimatedDaysLeft <= dueSoonWindow ||
        (daysUntilCycleDue <= 1.5 && currentStockQty <= avgTripQty * 0.75));

    const inUncheckedShoppingList = store.shoppingList.some(
      (s) =>
        !s.checked &&
        isSameScope(s, sampleEvent) &&
        normalizeItemKey(s.itemName) === normalizedKey,
    );

    const canonicalName = simplifyItemName(latestTrip.itemName);
    const displayTitle =
      canonicalName && canonicalName !== latestTrip.itemName
        ? latestTrip.itemName
        : latestTrip.itemName;

    const { quantity: buyQty, unit: buyUnit } = refLot
      ? suggestBuyQuantityAndUnit(refLot)
      : { quantity: 1, unit: latestTrip.unit || '個' };

    const conf = computeConfidenceMetrics({
      purchaseCount: trips.length,
      intervals,
      avgIntervalDays,
      daysSinceLastPurchase,
    });

    const rule = (store.predictiveAutoAddRules || []).find(
      (r) => r.suggestionKey === bucketKey,
    );
    const autoAddPermitted = Boolean(rule?.enabled);
    const nextPredictedDate = addDaysToIsoDate(latestTrip.date, avgIntervalDays);
    const cycleProgressPct = Math.min(
      100,
      Math.max(0, Math.round((daysSinceLastPurchase / Math.max(1, avgIntervalDays)) * 100)),
    );
    const purchaseDates = trips.map((t) => t.date);

    const patternId = `pat-${crypto.createHash('md5').update(bucketKey).digest('hex').slice(0, 10)}`;
    const status: LearnedPurchasePattern['status'] = inUncheckedShoppingList
      ? 'in_list'
      : isRunningOut
        ? 'due_soon'
        : 'stocked';

    learnedPatterns.push({
      id: patternId,
      suggestionKey: bucketKey,
      normalizedKey,
      itemName: displayTitle,
      quantity: buyQty,
      unit: buyUnit,
      categoryKind: latestTrip.categoryKind,
      visibility,
      ownerId: visibility === 'personal' ? ownerId : user.id,
      cadenceType,
      cadenceLabel,
      purchaseCount: trips.length,
      purchasesPerWeek,
      avgIntervalDays,
      minIntervalDays: conf.minIntervalDays,
      maxIntervalDays: conf.maxIntervalDays,
      intervalStdDev: conf.intervalStdDev,
      intervals,
      purchaseDates,
      daysSinceLastPurchase,
      estimatedDaysLeft,
      currentStockQty,
      stockUnit,
      nextPredictedDate,
      cycleProgressPct,
      confidence: conf.confidence,
      confidenceScore: conf.confidenceScore,
      confidenceBreakdown: conf.confidenceBreakdown,
      consistencyLabel: conf.consistencyLabel,
      status,
      autoAddPermitted,
      lastPurchasedAt: latestTrip.date,
    });

    if (!isRunningOut) continue;

    const reason =
      currentStockQty <= 0
        ? `在庫切れ · 前回購入から${daysSinceLastPurchase}日経過`
        : `残 ${currentStockQty}${stockUnit}（残り約${estimatedDaysLeft}日分）· 前回購入から${daysSinceLastPurchase}日経過`;

    const isDismissed = store.dismissedSuggestions.some(
      (d) =>
        d.suggestionKey === bucketKey &&
        d.userId === user.id &&
        d.lastPurchasedAt === latestTrip.date,
    );

    // Emit replenishment prediction notification
    const isUrgent = currentStockQty <= 0 || estimatedDaysLeft <= 1;
    predictionNotifications.push({
      id: `notif-pred-${bucketKey}`,
      type: 'replenish_prediction',
      severity: isUrgent ? 'urgent' : 'warning',
      itemId: refLot?.id || bucketKey,
      itemName: displayTitle,
      message:
        currentStockQty <= 0
          ? `よく買う品の在庫が切れています（${cadenceLabel}）`
          : `よく買う品の在庫がまもなく切れます（残 ${currentStockQty}${stockUnit} · 約${estimatedDaysLeft}日分）`,
      visibility,
      daysLeft: Math.round(estimatedDaysLeft),
      remainingQuantity: currentStockQty,
      unit: stockUnit,
      cadenceLabel,
      autoAddedToShopping: inUncheckedShoppingList,
      categoryKind: latestTrip.categoryKind,
    });

    if (!inUncheckedShoppingList && !isDismissed) {
      const sugPrice = estimatePriceFromHistoryLots({
        itemName: displayTitle,
        quantity: buyQty,
        unit: buyUnit,
        items: store.items.filter((lot) => isSameScope(lot, sampleEvent)),
        baseCurrency: group?.baseCurrency || 'JPY',
        sourceItemId: refLot?.id,
      });

      shoppingSuggestions.push({
        id: `sug-${crypto.createHash('md5').update(bucketKey).digest('hex').slice(0, 10)}`,
        suggestionKey: bucketKey,
        normalizedKey,
        itemName: displayTitle,
        quantity: buyQty,
        unit: buyUnit,
        categoryKind: latestTrip.categoryKind,
        visibility,
        ownerId: visibility === 'personal' ? ownerId : user.id,
        cadenceType,
        cadenceLabel,
        purchaseCount: trips.length,
        purchasesPerWeek,
        avgIntervalDays,
        intervalStdDev: conf.intervalStdDev,
        intervals,
        purchaseDates,
        daysSinceLastPurchase,
        estimatedDaysLeft,
        currentStockQty,
        stockUnit,
        confidence: conf.confidence,
        confidenceScore: conf.confidenceScore,
        autoAddPermitted,
        nextPredictedDate,
        reason,
        lastPurchasedAt: latestTrip.date,
        estimatedUnitPrice: sugPrice?.estimatedUnitPrice ?? null,
        estimatedTotalPrice: sugPrice?.estimatedTotalPrice ?? null,
        priceCurrency: group?.baseCurrency || 'JPY',
        priceSource: sugPrice ? 'history' : undefined,
        priceBasisLabel: sugPrice?.priceBasisLabel,
      });
    }
  }

  // Sort urgent & high-frequency suggestions first
  shoppingSuggestions.sort((a, b) => {
    const aDays = a.estimatedDaysLeft ?? 99;
    const bDays = b.estimatedDaysLeft ?? 99;
    if (aDays !== bDays) return aDays - bDays;
    return b.confidenceScore - a.confidenceScore;
  });

  // Sort learned patterns: due_soon -> in_list -> stocked, then highest confidence
  const statusRank: Record<LearnedPurchasePattern['status'], number> = {
    due_soon: 0,
    in_list: 1,
    stocked: 2,
  };
  learnedPatterns.sort((a, b) => {
    if (statusRank[a.status] !== statusRank[b.status]) {
      return statusRank[a.status] - statusRank[b.status];
    }
    return b.confidenceScore - a.confidenceScore;
  });

  return { shoppingSuggestions, learnedPatterns, predictionNotifications };
}

export function applyPermittedPredictiveAutoAdds(params: {
  store: LearningStoreSlice;
  user: Pick<UserProfile, 'id' | 'name' | 'groupId'>;
  group: FamilyGroup | null;
  onlySuggestionKeys?: string[];
}): ShoppingListItem[] {
  const { store, user, group, onlySuggestionKeys } = params;
  const { shoppingSuggestions } = analyzeShoppingPredictions({
    store,
    user,
    group,
  });

  const filterSet = onlySuggestionKeys ? new Set(onlySuggestionKeys) : null;
  const addedItems: ShoppingListItem[] = [];
  const nowIso = new Date().toISOString();

  for (const sug of shoppingSuggestions) {
    if (!sug.autoAddPermitted) continue;
    if (filterSet && !filterSet.has(sug.suggestionKey)) continue;

    const alreadyAppliedForCycle = (store.appliedPredictiveCycles || []).some(
      (c) =>
        c.suggestionKey === sug.suggestionKey &&
        c.lastPurchasedAt === sug.lastPurchasedAt,
    );
    if (alreadyAppliedForCycle) continue;

    const targetGroupId =
      sug.visibility === 'shared'
        ? group?.id || user.groupId || user.id
        : user.groupId || user.id;

    const alreadyInList = store.shoppingList.some(
      (s) =>
        !s.checked &&
        s.visibility === sug.visibility &&
        (sug.visibility === 'personal'
          ? s.ownerId === sug.ownerId
          : s.groupId === targetGroupId) &&
        normalizeItemKey(s.itemName) === sug.normalizedKey,
    );
    if (alreadyInList) continue;

    const reason = `定期予測により自動追加（平均${sug.avgIntervalDays}日周期 · 信頼度${sug.confidenceScore}%）`;
    const newItem: ShoppingListItem = {
      id: `shop-${crypto.randomBytes(6).toString('hex')}`,
      groupId: targetGroupId,
      ownerId: sug.visibility === 'personal' ? sug.ownerId : user.id,
      ownerName: user.name,
      itemName: sug.itemName,
      quantity: sug.quantity,
      unit: sug.unit,
      categoryKind: sug.categoryKind,
      note: reason,
      visibility: sug.visibility,
      checked: false,
      checkedByUserId: null,
      checkedByUserName: null,
      checkedAt: null,
      sourceItemId: null,
      autoAdded: true,
      autoAddedReason: reason,
      estimatedUnitPrice: sug.estimatedUnitPrice ?? null,
      estimatedTotalPrice: sug.estimatedTotalPrice ?? null,
      priceCurrency: sug.priceCurrency || group?.baseCurrency || 'JPY',
      priceSource: sug.priceSource,
      priceBasisLabel: sug.priceBasisLabel,
      priceCheckedAt: sug.priceSource ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.shoppingList.unshift(newItem);
    store.appliedPredictiveCycles.push({
      suggestionKey: sug.suggestionKey,
      lastPurchasedAt: sug.lastPurchasedAt,
      appliedAt: nowIso,
    });
    if (store.appliedPredictiveCycles.length > 500) {
      store.appliedPredictiveCycles = store.appliedPredictiveCycles.slice(-500);
    }
    addedItems.push(newItem);
  }

  return addedItems;
}
