export type Visibility = 'shared' | 'personal';
export type AuthProvider = 'email' | 'google' | 'apple';
export type CategoryKind = 'food' | 'daily' | 'clothing' | 'other';
export type AppLanguage = 'ja' | 'en' | 'zh' | 'ko';
export type CurrencyCode =
  | 'JPY'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'KRW'
  | 'TWD'
  | 'THB'
  | 'AUD'
  | 'SGD'
  | 'CNY'
  | 'MYR';

export type OcrMode = 'local' | 'hybrid' | 'ai';
export type OcrLanguage = 'auto' | 'ja' | 'en' | 'zh' | 'ko';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  provider: AuthProvider;
  groupId: string | null;
  avatarColor: string;
  friendCode: string;
  friendIds: string[];
  preferredLanguage?: AppLanguage;
  isDemo?: boolean;
}

export interface FriendSummary {
  id: string;
  name: string;
  email: string;
  provider: AuthProvider;
  avatarColor: string;
  friendCode: string;
  isDemo?: boolean;
}

export interface FriendRequest {
  id: string;
  fromUserId: string;
  fromUserName: string;
  fromUserEmail: string;
  fromUserAvatarColor: string;
  toUserId: string;
  toUserName: string;
  toUserEmail: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

export interface GroupMember {
  id: string;
  name: string;
  email: string;
  provider: AuthProvider;
  avatarColor: string;
}

export interface DefaultSharingSettings {
  food: Visibility;
  daily: Visibility;
  ledger: Visibility;
  receipt: Visibility;
}

export interface DefaultAlertSettings {
  foodExpiryDays: number;
  dailyMinQty: number;
  autoAddLowStock?: boolean;
  lowStockFoodQty?: number;
}

export interface FamilyGroup {
  id: string;
  name: string;
  inviteCode: string;
  createdBy: string;
  members: GroupMember[];
  baseCurrency: CurrencyCode;
  language: AppLanguage;
  defaultSharing: DefaultSharingSettings;
  defaultAlerts: DefaultAlertSettings;
  createdAt: string;
}

export type ChatMessageKind =
  | 'text'
  | 'inventory_add'
  | 'inventory_use'
  | 'shopping_update'
  | 'system';

export interface GroupChatMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderAvatarColor: string;
  kind: ChatMessageKind;
  text: string;
  metadata?: {
    itemNames?: string[];
    itemCount?: number;
    delta?: number;
    remainingAfter?: number;
    unit?: string;
    categoryKind?: CategoryKind;
    storeName?: string;
  };
  createdAt: string;
}

export type ShoppingPriceSource =
  | 'history'
  | 'web'
  | 'unavailable'
  | 'manual';

export interface ShoppingListItem {
  id: string;
  groupId: string;
  ownerId: string;
  ownerName: string;
  itemName: string;
  quantity: number;
  unit: string;
  categoryKind: CategoryKind;
  note: string;
  visibility: Visibility;
  checked: boolean;
  checkedByUserId: string | null;
  checkedByUserName: string | null;
  checkedAt: string | null;
  sourceItemId: string | null;
  autoAdded?: boolean;
  autoAddedReason?: string;
  estimatedUnitPrice?: number | null;
  estimatedTotalPrice?: number | null;
  priceCurrency?: CurrencyCode;
  priceSource?: ShoppingPriceSource;
  priceBasisLabel?: string;
  priceCheckedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseHistoryEvent {
  id: string;
  groupId: string;
  ownerId: string;
  itemName: string;
  normalizedKey: string;
  quantity: number;
  unit: string;
  categoryKind: CategoryKind;
  visibility: Visibility;
  source: 'inventory' | 'shopping_checked' | 'seed';
  shoppingItemId?: string;
  purchasedAt: string; // YYYY-MM-DD
}

export type PurchaseCadenceType =
  | 'multi_weekly'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'irregular';

export interface ShoppingSuggestion {
  id: string;
  suggestionKey: string;
  normalizedKey: string;
  itemName: string;
  quantity: number;
  unit: string;
  categoryKind: CategoryKind;
  visibility: Visibility;
  ownerId: string;
  cadenceType: PurchaseCadenceType;
  cadenceLabel: string;
  purchaseCount: number;
  purchasesPerWeek: number;
  avgIntervalDays: number;
  intervalStdDev: number;
  intervals: number[];
  purchaseDates: string[];
  daysSinceLastPurchase: number;
  estimatedDaysLeft: number | null;
  currentStockQty: number;
  stockUnit: string;
  confidence: 'high' | 'medium' | 'low';
  confidenceScore: number;
  autoAddPermitted: boolean;
  nextPredictedDate: string;
  reason: string;
  lastPurchasedAt: string;
  estimatedUnitPrice?: number | null;
  estimatedTotalPrice?: number | null;
  priceCurrency?: CurrencyCode;
  priceSource?: ShoppingPriceSource;
  priceBasisLabel?: string;
}

export interface LearnedPurchasePattern {
  id: string;
  suggestionKey: string;
  normalizedKey: string;
  itemName: string;
  quantity: number;
  unit: string;
  categoryKind: CategoryKind;
  visibility: Visibility;
  ownerId: string;
  cadenceType: PurchaseCadenceType;
  cadenceLabel: string;
  purchaseCount: number;
  purchasesPerWeek: number;
  avgIntervalDays: number;
  minIntervalDays: number;
  maxIntervalDays: number;
  intervalStdDev: number;
  intervals: number[];
  purchaseDates: string[];
  daysSinceLastPurchase: number;
  estimatedDaysLeft: number | null;
  currentStockQty: number;
  stockUnit: string;
  nextPredictedDate: string;
  cycleProgressPct: number;
  confidence: 'high' | 'medium' | 'low';
  confidenceScore: number;
  confidenceBreakdown: {
    sampleScore: number; // 0..45
    consistencyScore: number; // 0..45
    recencyScore: number; // 0..10
  };
  consistencyLabel: string;
  status: 'due_soon' | 'in_list' | 'stocked';
  autoAddPermitted: boolean;
  lastPurchasedAt: string;
}

export interface CategoryDef {
  id: string;
  groupId: string;
  name: string;
  kind: CategoryKind;
  trackInventory: boolean;
  subcategories: string[];
  isDefault: boolean;
}

export interface UsageLog {
  id: string;
  userId: string;
  userName: string;
  delta: number;
  remainingAfter: number;
  unit: string;
  note: string;
  createdAt: string;
}

export interface InventoryLot {
  id: string;
  groupId: string;
  ownerId: string;
  ownerName: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  categoryKind: CategoryKind;
  subcategory: string;
  initialQuantity: number;
  remainingQuantity: number;
  unit: string;
  /** Unit price converted to the group's main currency */
  unitPrice: number;
  /** Total price converted to the group's main currency */
  totalPrice: number;
  /** Original transaction currency */
  currency: CurrencyCode;
  /** Original unit price in transaction currency */
  originalUnitPrice: number;
  /** Original total price in transaction currency */
  originalTotalPrice: number;
  /** Rate used: 1 transaction currency = exchangeRate main currency */
  exchangeRate: number;
  purchaseDate: string;
  expirationDate: string | null;
  visibility: Visibility;
  alertThreshold: number | null;
  receiptId: string | null;
  barcode: string | null;
  trackInventory: boolean;
  usageHistory: UsageLog[];
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptFileRef {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface ReceiptRecord {
  id: string;
  groupId: string;
  ownerId: string;
  ownerName: string;
  storeName: string;
  purchaseDate: string;
  totalAmount: number;
  currency: CurrencyCode;
  originalTotalAmount: number;
  exchangeRate: number;
  visibility: Visibility;
  files: ReceiptFileRef[];
  itemIds: string[];
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  type: 'expiry' | 'low_stock' | 'replenish_prediction';
  severity: 'urgent' | 'warning';
  itemId: string;
  itemName: string;
  message: string;
  visibility: Visibility;
  daysLeft?: number;
  remainingQuantity?: number;
  unit?: string;
  cadenceLabel?: string;
  autoAddedToShopping?: boolean;
  categoryKind?: CategoryKind;
}

export interface SplitParticipant {
  id: string;
  name: string;
  isPayer: boolean;
}

export interface SplitSharedItem {
  id: string;
  name: string;
  amount: number;
  consumerIds: string[];
  note?: string;
}

export interface SplitPersonalItem {
  id: string;
  participantId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface SplitParticipantSummary {
  participantId: string;
  name: string;
  isPayer: boolean;
  sharedAmount: number;
  personalAmount: number;
  extraAmount: number;
  rawTotal: number;
  roundedTotal: number;
}

export interface SplitBillRecord {
  id: string;
  groupId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  date: string;
  currency: CurrencyCode;
  exchangeRate: number;
  receiptExpectedTotal: number | null;
  extraFee: number;
  roundingUnit: 1 | 10 | 100;
  participants: SplitParticipant[];
  sharedItems: SplitSharedItem[];
  personalItems: SplitPersonalItem[];
  summaries: SplitParticipantSummary[];
  calculatedTotal: number;
  baseCurrencyTotal: number;
  recordedToLedger: boolean;
  createdAt: string;
}

export interface AppStatePayload {
  user: UserProfile;
  group: FamilyGroup | null;
  groups: FamilyGroup[];
  friends: FriendSummary[];
  incomingFriendRequests: FriendRequest[];
  outgoingFriendRequests: FriendRequest[];
  categories: CategoryDef[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  splitBills: SplitBillRecord[];
  notifications: NotificationItem[];
  chatMessages: GroupChatMessage[];
  shoppingList: ShoppingListItem[];
  shoppingSuggestions: ShoppingSuggestion[];
  learnedPatterns: LearnedPurchasePattern[];
  fxRates: Record<CurrencyCode, number>;
  syncedAt: string;
}

export interface OcrDraftItem {
  tempId: string;
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  categoryId: string;
  subcategory: string;
  trackInventory: boolean;
  expirationDate: string;
  visibility: Visibility;
  confidence?: string;
}

export interface OcrReceiptResponse {
  storeName: string;
  purchaseDate: string;
  totalAmount: number;
  currency: CurrencyCode;
  items: OcrDraftItem[];
  savedFiles: ReceiptFileRef[];
  warnings?: string[];
  engineUsed?: 'local-tesseract' | 'local-pdf' | 'gemini-fallback' | 'gemini';
  ocrConfidence?: number;
  ocrRawText?: string;
}

export interface OcrRestaurantResponse {
  storeName: string;
  date: string;
  currency: CurrencyCode;
  totalAmount: number;
  items: {
    name: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    suggestedSplitType: 'shared' | 'personal';
  }[];
  warnings?: string[];
  engineUsed?: 'local-tesseract' | 'local-pdf' | 'gemini-fallback' | 'gemini';
  ocrConfidence?: number;
}

export interface BarcodeLookupResponse {
  found: boolean;
  barcode: string;
  productName: string;
  brand?: string;
  categoryId: string;
  subcategory: string;
  unit: string;
  quantity: number;
  trackInventory: boolean;
  source: string;
}

export interface DatasetReceiptSample {
  id: string;
  label: string;
  shortLabel: string;
  dataset: string;
  language: OcrLanguage;
  currency: CurrencyCode;
  kind: 'receipt' | 'restaurant';
  fileName: string;
  mimeType: string;
}

export type RecipeCuisineCode =
  | 'all'
  | 'Japanese'
  | 'Korean'
  | 'Italian'
  | 'French'
  | 'Chinese'
  | 'Thai'
  | 'Indian'
  | 'Mexican'
  | 'Spanish'
  | 'Vietnamese'
  | 'Greek'
  | 'American'
  | 'British';

export interface RecipeIngredientStatus {
  raw: string;
  displayName: string;
  inStock: boolean;
  matchedInventoryName: string | null;
  isExpiringMatch: boolean;
  isPantryStaple: boolean;
}

export type RecipeSourceName =
  | 'クラシル'
  | 'デリッシュキッチン'
  | '味の素パーク'
  | '楽天レシピ'
  | 'TheMealDB'
  | 'BBC Good Food'
  | 'DummyJSON'
  | 'Forkify';

export interface RecipeResult {
  id: string;
  title: string;
  originalTitle?: string;
  description: string;
  sourceName: RecipeSourceName;
  sourceUrl: string;
  imageUrl: string | null;
  cuisineCode: Exclude<RecipeCuisineCode, 'all'> | 'Other';
  cuisineLabel: string;
  sourceLanguage?: 'ja' | 'en';
  translatedToLanguage?: AppLanguage;
  cookMinutes: number | null;
  servings: string | null;
  ingredients: RecipeIngredientStatus[];
  steps: string[];
  matchedInventoryCount: number;
  expiringMatchedCount: number;
  missingCoreCount: number;
  matchedIngredientNames: string[];
}

export interface RecipeSearchResponse {
  recipes: RecipeResult[];
  searchedTermsJa: string[];
  searchedTermsEn: string[];
  sourcesUsed: string[];
  targetLanguage: AppLanguage;
  cached: boolean;
}

