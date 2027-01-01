import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import type { CurrencyCode, InventoryLot, ReceiptRecord } from '../../core/types';

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'consent',
});

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initGoogleSheetsAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      if (!user) cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInGoogleSheets(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google アクセストークンを取得できませんでした。');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleSheetsAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCurrentGoogleUser(): User | null {
  return auth.currentUser;
}

export function clearCachedGoogleToken(): void {
  cachedAccessToken = null;
}

export async function signOutGoogleSheets(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{15,}$/.test(trimmed)) return trimmed;
  return null;
}

export interface MonthlyExportPayload {
  groupName: string;
  month: string;
  scopeLabel: string;
  baseCurrency: CurrencyCode;
  totalSpend: number;
  sharedSpend: number;
  personalSpend: number;
  categoryBreakdown: {
    name: string;
    count: number;
    pct: number;
    total: number;
  }[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
}

export interface ExportResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  mode: 'created' | 'updated';
}

function buildSheetRows(payload: MonthlyExportPayload) {
  const exportedAt = new Date().toLocaleString('ja-JP');

  const summaryRows: (string | number)[][] = [
    ['Kurashiko 月間家計レポート', payload.month],
    ['家族グループ', payload.groupName || 'マイ家計簿'],
    ['集計対象', payload.scopeLabel],
    ['メイン通貨', payload.baseCurrency],
    ['出力日時', exportedAt],
    [],
    ['項目', `金額 (${payload.baseCurrency})`, '備考'],
    ['月間購入合計', payload.totalSpend, `${payload.items.length}品目`],
    ['家族共有の支出', payload.sharedSpend, ''],
    ['本人用の支出', payload.personalSpend, ''],
    [],
    ['カテゴリ別支出', '品目数', '構成比 (%)', `合計 (${payload.baseCurrency})`],
    ...payload.categoryBreakdown.map((cat) => [
      cat.name,
      cat.count,
      Number(cat.pct.toFixed(1)),
      cat.total,
    ]),
  ];

  const itemRows: (string | number)[][] = [
    [
      '購入日',
      '品目名',
      'カテゴリ',
      'サブカテゴリ',
      '購入数量',
      '単位',
      `単価 (${payload.baseCurrency})`,
      `合計 (${payload.baseCurrency})`,
      '元通貨',
      '元通貨金額',
      '共有設定',
      '登録者',
      '在庫管理',
    ],
    ...payload.items.map((item) => [
      item.purchaseDate,
      item.itemName,
      item.categoryName,
      item.subcategory,
      item.initialQuantity,
      item.unit,
      item.unitPrice,
      item.totalPrice,
      item.currency || payload.baseCurrency,
      item.originalTotalPrice ?? item.totalPrice,
      item.visibility === 'shared' ? '家族共有' : '本人用',
      item.ownerName,
      item.trackInventory ? 'あり' : '家計簿のみ',
    ]),
  ];

  const receiptRows: (string | number)[][] = [
    [
      '購入日',
      '店舗・請求元',
      '品目数',
      `合計 (${payload.baseCurrency})`,
      '元通貨',
      '元通貨合計',
      '共有設定',
      '登録者',
    ],
    ...payload.receipts.map((r) => [
      r.purchaseDate,
      r.storeName,
      r.itemIds.length,
      r.totalAmount,
      r.currency || payload.baseCurrency,
      r.originalTotalAmount ?? r.totalAmount,
      r.visibility === 'shared' ? '家族共有' : '本人用',
      r.ownerName,
    ]),
  ];

  return { summaryRows, itemRows, receiptRows };
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string; status?: string };
  };
  if (res.status === 401) {
    clearCachedGoogleToken();
    throw new Error('Google の認証有効期限が切れました。再度「Sign in with Google」を実行してください。');
  }
  if (!res.ok) {
    throw new Error(
      data.error?.message || `Google Sheets API エラー (${res.status})`,
    );
  }
  return data;
}

export async function fetchSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string,
): Promise<{
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: { sheetId: number; title: string }[];
}> {
  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`,
    accessToken,
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'スプレッドシート',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    sheets: (data.sheets || [])
      .map((s) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title || '',
      }))
      .filter((s) => s.title),
  };
}

export async function createAndExportMonthlySpreadsheet(
  accessToken: string,
  payload: MonthlyExportPayload,
): Promise<ExportResult> {
  const title = `Kurashiko 家計簿 ${payload.month} (${payload.groupName || '家族'})`;
  const summaryTab = `サマリー_${payload.month}`;
  const itemsTab = `購入明細_${payload.month}`;
  const receiptsTab = `レシート_${payload.month}`;

  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: summaryTab } },
        { properties: { title: itemsTab } },
        { properties: { title: receiptsTab } },
      ],
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  const { summaryRows, itemRows, receiptRows } = buildSheetRows(payload);

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'${summaryTab}'!A1`, values: summaryRows },
          { range: `'${itemsTab}'!A1`, values: itemRows },
          { range: `'${receiptsTab}'!A1`, values: receiptRows },
        ],
      }),
    },
  );

  // Format header rows cleanly
  const sheetIds = (created.sheets || []).map((s) => s.properties?.sheetId ?? 0);
  if (sheetIds.length > 0) {
    const formatRequests = sheetIds.map((sheetId) => ({
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
        cell: {
          userEnteredFormat: {
            textFormat: { bold: true },
            backgroundColor: { red: 0.92, green: 0.96, blue: 0.96 },
          },
        },
        fields: 'userEnteredFormat(textFormat,backgroundColor)',
      },
    }));
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests: formatRequests }),
      },
    ).catch(() => {
      // Non-fatal formatting failure
    });
  }

  return {
    spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title,
    mode: 'created',
  };
}

export async function exportToExistingSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  payload: MonthlyExportPayload,
): Promise<ExportResult> {
  // Always inspect actual existing sheets first (avoid hardcoding "Sheet1")
  const meta = await fetchSpreadsheetMeta(accessToken, spreadsheetId);
  const existingTitles = new Set(meta.sheets.map((s) => s.title));

  const summaryTab = `サマリー_${payload.month}`;
  const itemsTab = `購入明細_${payload.month}`;
  const receiptsTab = `レシート_${payload.month}`;
  const targetTabs = [summaryTab, itemsTab, receiptsTab];

  const tabsToCreate = targetTabs.filter((tab) => !existingTitles.has(tab));
  if (tabsToCreate.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: tabsToCreate.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      },
    );
  }

  // Clear existing ranges on those monthly tabs before writing fresh monthly data
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: targetTabs.map((tab) => `'${tab}'!A1:Z1000`),
      }),
    },
  );

  const { summaryRows, itemRows, receiptRows } = buildSheetRows(payload);

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'${summaryTab}'!A1`, values: summaryRows },
          { range: `'${itemsTab}'!A1`, values: itemRows },
          { range: `'${receiptsTab}'!A1`, values: receiptRows },
        ],
      }),
    },
  );

  return {
    spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl,
    title: meta.title,
    mode: 'updated',
  };
}
