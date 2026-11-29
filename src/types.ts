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
  isDemo?: boolean;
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
  type: 'expiry' | 'low_stock';
  severity: 'urgent' | 'warning';
  itemId: string;
  itemName: string;
  message: string;
  visibility: Visibility;
  daysLeft?: number;
  remainingQuantity?: number;
  unit?: string;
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
  categories: CategoryDef[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  splitBills: SplitBillRecord[];
  notifications: NotificationItem[];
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
