import type {
  AppStatePayload,
  BarcodeLookupResponse,
  CategoryDef,
  CategoryKind,
  FamilyGroup,
  InventoryLot,
  OcrReceiptResponse,
  ReceiptFileRef,
  ReceiptRecord,
  UserProfile,
  Visibility,
} from './types';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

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

  createGroup: (name: string) =>
    apiRequest<{ group: FamilyGroup }>('/api/group/create', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  joinGroup: (inviteCode: string) =>
    apiRequest<{ group: FamilyGroup }>('/api/group/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    }),

  updateGroupSettings: (payload: {
    name?: string;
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
    apiRequest<{ category: CategoryDef }>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteCategory: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  ocrReceiptBatch: (
    files: { fileName: string; mimeType: string; base64Data: string }[],
  ) =>
    apiRequest<OcrReceiptResponse>('/api/ocr/receipt', {
      method: 'POST',
      body: JSON.stringify({ files }),
    }),

  ocrExpiration: (file: {
    fileName: string;
    mimeType: string;
    base64Data: string;
  }) =>
    apiRequest<{ expirationDate: string; rawText: string; confidence: string }>(
      '/api/ocr/expiration',
      {
        method: 'POST',
        body: JSON.stringify({ file }),
      },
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

  useItem: (id: string, amount: number, note?: string) =>
    apiRequest<{ item: InventoryLot }>(`/api/items/${encodeURIComponent(id)}/use`, {
      method: 'POST',
      body: JSON.stringify({ amount, note }),
    }),

  updateItem: (id: string, payload: Partial<InventoryLot>) =>
    apiRequest<{ item: InventoryLot }>(`/api/items/${encodeURIComponent(id)}`, {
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

export function formatYen(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('ja-JP')}`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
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
