export type Visibility = 'shared' | 'personal';
export type AuthProvider = 'email' | 'google' | 'apple';
export type CategoryKind = 'food' | 'daily' | 'clothing' | 'other';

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
  unitPrice: number;
  totalPrice: number;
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

export interface AppStatePayload {
  user: UserProfile;
  group: FamilyGroup | null;
  categories: CategoryDef[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  notifications: NotificationItem[];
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
  items: OcrDraftItem[];
  savedFiles: ReceiptFileRef[];
  warnings?: string[];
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
