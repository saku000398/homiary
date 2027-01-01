import { currencyFractionDigits } from '../../core/currency';
import type {
  AppLanguage,
  AppStatePayload,
  BarcodeLookupResponse,
  CategoryDef,
  CategoryKind,
  CurrencyCode,
  DatasetReceiptSample,
  FamilyGroup,
  FriendRequest,
  FriendSummary,
  GroupChatMessage,
  InventoryLot,
  NotificationItem,
  OcrLanguage,
  OcrMode,
  OcrReceiptResponse,
  OcrRestaurantResponse,
  ReceiptFileRef,
  ReceiptRecord,
  RecipeCuisineCode,
  RecipeSearchResponse,
  ShoppingListItem,
  SplitBillRecord,
  UserProfile,
  Visibility,
} from '../../core/types';

let memoryAuthToken: string | null = null;
const APP_LANGUAGE_STORAGE_KEY = 'kurashiko_app_language';
const VALID_APP_LANGUAGES = new Set<AppLanguage>(['ja', 'en', 'zh', 'ko']);

export function getStoredAppLanguage(): AppLanguage | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(APP_LANGUAGE_STORAGE_KEY) as AppLanguage | null;
    return val && VALID_APP_LANGUAGES.has(val) ? val : null;
  } catch {
    return null;
  }
}

export function setStoredAppLanguage(lang: AppLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(APP_LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

const DEMO_SAMPLES_STORAGE_KEY = 'kurashiko_show_demo_samples';

export function getShowDemoSamples(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DEMO_SAMPLES_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setShowDemoSamples(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_SAMPLES_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export const CURRENCY_LIST: {
  code: CurrencyCode;
  symbol: string;
  label: string;
}[] = [
  { code: 'JPY', symbol: '¥', label: 'JPY (日本円)' },
  { code: 'USD', symbol: '$', label: 'USD (米ドル)' },
  { code: 'EUR', symbol: '€', label: 'EUR (ユーロ)' },
  { code: 'GBP', symbol: '£', label: 'GBP (英ポンド)' },
  { code: 'KRW', symbol: '₩', label: 'KRW (韓国ウォン)' },
  { code: 'TWD', symbol: 'NT$', label: 'TWD (台湾ドル)' },
  { code: 'THB', symbol: '฿', label: 'THB (タイバーツ)' },
  { code: 'AUD', symbol: 'A$', label: 'AUD (豪ドル)' },
  { code: 'SGD', symbol: 'S$', label: 'SGD (シンガポールドル)' },
  { code: 'CNY', symbol: '¥', label: 'CNY (人民元)' },
  { code: 'MYR', symbol: 'RM', label: 'MYR (マレーシアリンギット)' },
];

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `リクエストエラー (${res.status})`);
  }
  return data;
}

export async function fetchAuthenticatedFileUrl(fileId: string): Promise<string> {
  const headers = new Headers();
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  const res = await fetch(`/api/uploads/${encodeURIComponent(fileId)}`, {
    headers,
  });
  if (!res.ok) {
    throw new Error('ファイルの読み込みに失敗しました');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export const api = {
  register: (payload: {
    name: string;
    email: string;
    password: string;
    groupName?: string;
    inviteCode?: string;
  }) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginProvider: (payload: {
    provider: 'google' | 'apple';
    name: string;
    email: string;
  }) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/provider', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginDemo: (userId: string) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  getState: () => apiRequest<AppStatePayload>('/api/state'),

  updateUserLanguage: (language: AppLanguage) =>
    apiRequest<{ user: UserProfile; language: AppLanguage }>('/api/user/language', {
      method: 'PATCH',
      body: JSON.stringify({ language }),
    }),

  sendFriendRequest: (target: string) =>
    apiRequest<{
      request?: FriendRequest;
      autoAccepted?: boolean;
      friend?: FriendSummary;
    }>('/api/friends/request', {
      method: 'POST',
      body: JSON.stringify({ target }),
    }),

  respondFriendRequest: (id: string, action: 'accept' | 'decline') =>
    apiRequest<{ request: FriendRequest }>(
      `/api/friends/requests/${encodeURIComponent(id)}/respond`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    ),

  removeFriend: (friendId: string) =>
    apiRequest<{ removed: boolean }>(
      `/api/friends/${encodeURIComponent(friendId)}`,
      {
        method: 'DELETE',
      },
    ),

  createGroup: (name: string, friendIds?: string[]) =>
    apiRequest<{ group: FamilyGroup }>('/api/group/create', {
      method: 'POST',
      body: JSON.stringify({ name, friendIds }),
    }),

  switchGroup: (groupId: string) =>
    apiRequest<{ group: FamilyGroup }>('/api/group/switch', {
      method: 'POST',
      body: JSON.stringify({ groupId }),
    }),

  addFriendToGroup: (friendId: string) =>
    apiRequest<{ group: FamilyGroup }>('/api/group/add-friend', {
      method: 'POST',
      body: JSON.stringify({ friendId }),
    }),

  joinGroup: (inviteCode: string) =>
    apiRequest<{ group: FamilyGroup }>('/api/group/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    }),

  updateGroupSettings: (payload: {
    name?: string;
    baseCurrency?: CurrencyCode;
    language?: AppLanguage;
    defaultSharing?: Partial<FamilyGroup['defaultSharing']>;
    defaultAlerts?: Partial<FamilyGroup['defaultAlerts']>;
  }) =>
    apiRequest<{ group: FamilyGroup }>('/api/group/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  addCategory: (payload: {
    name: string;
    kind: CategoryKind;
    trackInventory: boolean;
    subcategories: string[];
  }) =>
    apiRequest<{ category: CategoryDef }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (
    id: string,
    payload: { name?: string; trackInventory?: boolean; subcategories?: string[] },
  ) =>
    apiRequest<{ category: CategoryDef }>(
      `/api/categories/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  deleteCategory: (id: string) =>
    apiRequest<{ deleted: boolean }>(
      `/api/categories/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    ),

  ocrReceiptBatch: (
    files: { fileName: string; mimeType: string; base64Data: string }[],
    options?: { ocrMode?: OcrMode; ocrLang?: OcrLanguage },
  ) =>
    apiRequest<OcrReceiptResponse>('/api/ocr/receipt', {
      method: 'POST',
      body: JSON.stringify({ files, ...options }),
    }),

  ocrRestaurantBill: (
    files: { fileName: string; mimeType: string; base64Data: string }[],
    options?: { ocrMode?: OcrMode; ocrLang?: OcrLanguage },
  ) =>
    apiRequest<OcrRestaurantResponse>('/api/ocr/restaurant', {
      method: 'POST',
      body: JSON.stringify({ files, ...options }),
    }),

  ocrExpiration: (
    file: {
      fileName: string;
      mimeType: string;
      base64Data: string;
    },
    options?: { ocrMode?: OcrMode; ocrLang?: OcrLanguage },
  ) =>
    apiRequest<{
      expirationDate: string;
      rawText: string;
      confidence: string;
      engineUsed?: string;
    }>('/api/ocr/expiration', {
      method: 'POST',
      body: JSON.stringify({ file, ...options }),
    }),

  getOcrSamples: () =>
    apiRequest<{ samples: DatasetReceiptSample[] }>('/api/ocr/samples'),

  getOcrSampleFile: (id: string) =>
    apiRequest<DatasetReceiptSample & { base64Data: string }>(
      `/api/ocr/samples/${encodeURIComponent(id)}`,
    ),

  lookupBarcode: (code: string) =>
    apiRequest<BarcodeLookupResponse>(`/api/barcode/${encodeURIComponent(code)}`),

  classifyItem: (itemName: string) =>
    apiRequest<{ categoryId: string; subcategory: string; trackInventory: boolean }>(
      '/api/classify',
      {
        method: 'POST',
        body: JSON.stringify({ itemName }),
      },
    ),

  registerBatchItems: (payload: {
    storeName?: string;
    purchaseDate?: string;
    totalAmount?: number;
    currency?: CurrencyCode;
    exchangeRate?: number;
    receiptVisibility?: Visibility;
    savedFiles?: ReceiptFileRef[];
    items: {
      itemName: string;
      categoryId: string;
      subcategory: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      totalPrice: number;
      purchaseDate?: string;
      expirationDate?: string;
      visibility?: Visibility;
      trackInventory?: boolean;
      barcode?: string | null;
      alertThreshold?: number | null;
    }[];
  }) =>
    apiRequest<{ items: InventoryLot[]; receipt: ReceiptRecord | null }>(
      '/api/items/batch',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  saveSplitBill: (
    payload: Omit<
      SplitBillRecord,
      | 'id'
      | 'groupId'
      | 'ownerId'
      | 'ownerName'
      | 'baseCurrencyTotal'
      | 'recordedToLedger'
      | 'createdAt'
    > & {
      recordMode: 'none' | 'my_share' | 'full_total';
      recordParticipantId?: string;
      visibility?: Visibility;
    },
  ) =>
    apiRequest<{ splitBill: SplitBillRecord; ledgerItem: InventoryLot | null }>(
      '/api/split-bills',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  useItem: (id: string, amount: number, note?: string) =>
    apiRequest<{
      item: InventoryLot;
      autoAddedShoppingItem?: ShoppingListItem | null;
      triggeredPrediction?: NotificationItem | null;
    }>(`/api/items/${encodeURIComponent(id)}/use`, {
      method: 'POST',
      body: JSON.stringify({ amount, note }),
    }),

  updateItem: (id: string, payload: Partial<InventoryLot>) =>
    apiRequest<{
      item: InventoryLot;
      autoAddedShoppingItem?: ShoppingListItem | null;
    }>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteItem: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  updateReceiptVisibility: (id: string, visibility: Visibility) =>
    apiRequest<{ receipt: ReceiptRecord }>(
      `/api/receipts/${encodeURIComponent(id)}/visibility`,
      {
        method: 'PATCH',
        body: JSON.stringify({ visibility }),
      },
    ),

  sendChatMessage: (text: string) =>
    apiRequest<{ message: GroupChatMessage }>('/api/chat/messages', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  addShoppingItem: (payload: {
    itemName: string;
    quantity?: number;
    unit?: string;
    categoryKind?: CategoryKind;
    note?: string;
    visibility?: Visibility;
    sourceItemId?: string | null;
    clientOffline?: boolean;
    estimatedUnitPrice?: number | null;
  }) =>
    apiRequest<{ item: ShoppingListItem }>('/api/shopping-list', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  estimateShoppingPrices: (payload?: {
    ids?: string[];
    forceRefresh?: boolean;
    clientOffline?: boolean;
  }) =>
    apiRequest<{ updatedItems: ShoppingListItem[] }>(
      '/api/shopping-list/estimate-prices',
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      },
    ),

  updateShoppingItem: (id: string, payload: Partial<ShoppingListItem>) =>
    apiRequest<{ item: ShoppingListItem }>(
      `/api/shopping-list/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  deleteShoppingItem: (id: string) =>
    apiRequest<{ deleted: boolean }>(
      `/api/shopping-list/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    ),

  moveCheckedShoppingToInventory: (ids?: string[]) =>
    apiRequest<{
      addedItems: InventoryLot[];
      movedIds: string[];
      chatMessage: GroupChatMessage | null;
    }>('/api/shopping-list/move-checked-to-inventory', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  dismissShoppingSuggestion: (suggestionKey: string, lastPurchasedAt: string) =>
    apiRequest<{ dismissed: boolean }>('/api/shopping-list/suggestions/dismiss', {
      method: 'POST',
      body: JSON.stringify({ suggestionKey, lastPurchasedAt }),
    }),

  setPredictionAutoAddPermissions: (
    rules: { suggestionKey: string; enabled: boolean }[],
  ) =>
    apiRequest<{ updatedCount: number; autoAddedItems: ShoppingListItem[] }>(
      '/api/shopping-list/predictions/auto-add-permission',
      {
        method: 'POST',
        body: JSON.stringify({ rules }),
      },
    ),

  searchRecipes: (payload: {
    ingredients?: string[];
    cuisine?: RecipeCuisineCode;
    keyword?: string;
    targetLanguage?: AppLanguage;
  }) =>
    apiRequest<RecipeSearchResponse>('/api/recipes/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function formatQuantity(qty: number, unit: string): string {
  const whole = Math.floor(qty);
  const frac = Math.round((qty - whole) * 100) / 100;
  let fracText = '';
  if (Math.abs(frac - 0.25) < 0.02) fracText = '1/4';
  else if (Math.abs(frac - 0.5) < 0.02) fracText = '1/2';
  else if (Math.abs(frac - 0.75) < 0.02) fracText = '3/4';

  if (fracText && whole === 0) return `${fracText}${unit}`;
  if (fracText && whole > 0) return `${whole}と${fracText}${unit}`;
  const clean = Math.round(qty * 100) / 100;
  return `${clean}${unit}`;
}

export function formatMoney(
  amount: number,
  currency: CurrencyCode = 'JPY',
): string {
  const fractionDigits = currencyFractionDigits(currency);
  try {
    return new Intl.NumberFormat('ja-JP', {
      style: 'currency',
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
}

export function formatYen(amount: number): string {
  return formatMoney(amount, 'JPY');
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () =>
      reject(new Error('ファイルの読み込みに失敗しました'));
    reader.readAsDataURL(file);
  });
}

export function generateSampleReceiptDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 860;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('スーパーまるよし 中央店', 320, 64);

  ctx.font = '18px monospace';
  ctx.fillText('TEL 03-1234-5678', 320, 96);
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
  ctx.fillText(`領収証  ${today} 18:42`, 320, 128);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(40, 155);
  ctx.lineTo(600, 155);
  ctx.stroke();

  const lines = [
    { name: '国産キャベツ 1玉', qty: '1', price: '¥198' },
    { name: '北海道おいしい牛乳 1000ml', qty: '2本', price: '¥476' },
    { name: '国産豚ロース薄切り 250g', qty: '1パック', price: '¥450' },
    { name: 'キュキュット 詰替用', qty: '1本', price: '¥328' },
    { name: '綿混クルーソックス 3足組', qty: '1組', price: '¥980' },
  ];

  ctx.setLineDash([]);
  ctx.textAlign = 'left';
  ctx.font = '22px sans-serif';
  let y = 210;
  for (const line of lines) {
    ctx.fillText(line.name, 48, y);
    ctx.textAlign = 'right';
    ctx.font = '20px monospace';
    ctx.fillText(`${line.qty}   ${line.price}`, 592, y + 32);
    ctx.textAlign = 'left';
    ctx.font = '22px sans-serif';
    y += 86;
  }

  ctx.strokeStyle = '#334155';
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(40, y + 10);
  ctx.lineTo(600, y + 10);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('合計 (税込)', 48, y + 66);
  ctx.textAlign = 'right';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('¥2,432', 592, y + 66);

  ctx.textAlign = 'center';
  ctx.font = '16px sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('お買い上げありがとうございました', 320, y + 135);

  return canvas.toDataURL('image/png');
}

export function generateSampleTravelReceiptDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 760;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HONOLULU SOUVENIR & MART', 320, 64);

  const today = new Date().toISOString().slice(0, 10);
  ctx.font = '18px monospace';
  ctx.fillText(`Waikiki Ave #210  ${today} 15:20`, 320, 100);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(40, 130);
  ctx.lineTo(600, 130);
  ctx.stroke();

  const lines = [
    { name: 'Macadamia Nuts Chocolate Box', qty: '2', price: '$18.00' },
    { name: 'Aloha Kona Coffee 250g', qty: '1', price: '$14.50' },
    { name: 'Kids Aloha T-Shirt', qty: '1', price: '$22.00' },
  ];

  ctx.setLineDash([]);
  ctx.textAlign = 'left';
  ctx.font = '21px sans-serif';
  let y = 188;
  for (const line of lines) {
    ctx.fillText(line.name, 48, y);
    ctx.textAlign = 'right';
    ctx.font = '20px monospace';
    ctx.fillText(`Qty ${line.qty}   ${line.price}`, 592, y + 32);
    ctx.textAlign = 'left';
    ctx.font = '21px sans-serif';
    y += 92;
  }

  ctx.strokeStyle = '#334155';
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(40, y + 10);
  ctx.lineTo(600, y + 10);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('TOTAL (USD)', 48, y + 66);
  ctx.textAlign = 'right';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('$54.50', 592, y + 66);

  ctx.textAlign = 'center';
  ctx.font = '16px sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('MAHALO FOR SHOPPING WITH US', 320, y + 130);

  return canvas.toDataURL('image/png');
}

export function generateSampleRestaurantBillDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 880;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ビストロ・マルシェ 神楽坂', 320, 64);

  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
  ctx.font = '18px monospace';
  ctx.fillText(`お会計伝票  ${today} 21:15  4名様`, 320, 108);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(40, 138);
  ctx.lineTo(600, 138);
  ctx.stroke();

  const lines = [
    { name: 'お通しチャージ', qty: '4名', price: '¥2,000' },
    { name: '赤ワイン ボトル', qty: '1本', price: '¥4,500' },
    { name: '生ハムとチーズ盛合せ', qty: '1皿', price: '¥1,800' },
    { name: '特製ボロネーゼパスタ', qty: '1', price: '¥1,400' },
    { name: 'マルゲリータピザ', qty: '1', price: '¥1,600' },
    { name: 'ウーロン茶', qty: '1', price: '¥400' },
  ];

  ctx.setLineDash([]);
  ctx.textAlign = 'left';
  ctx.font = '21px sans-serif';
  let y = 190;
  for (const line of lines) {
    ctx.fillText(line.name, 48, y);
    ctx.textAlign = 'right';
    ctx.font = '20px monospace';
    ctx.fillText(`${line.qty}   ${line.price}`, 592, y + 30);
    ctx.textAlign = 'left';
    ctx.font = '21px sans-serif';
    y += 84;
  }

  ctx.strokeStyle = '#334155';
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(40, y + 10);
  ctx.lineTo(600, y + 10);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('合計 (税込)', 48, y + 66);
  ctx.textAlign = 'right';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('¥11,700', 592, y + 66);

  return canvas.toDataURL('image/png');
}
