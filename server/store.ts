import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  CategoryDef,
  FamilyGroup,
  FriendRequest,
  FriendSummary,
  GroupChatMessage,
  InventoryLot,
  NotificationItem,
  PurchaseHistoryEvent,
  ReceiptFileRef,
  ReceiptRecord,
  ShoppingListItem,
  SplitBillRecord,
  UserProfile,
  Visibility,
} from '../core/types';
import { normalizeItemKey } from '../core/utils/itemNormalization';
import type {
  AppliedPredictiveCycle,
  DismissedSuggestionRecord,
  PredictiveAutoAddRule,
} from './shoppingLearning';

export interface StoredUser extends UserProfile {
  passwordHash?: string;
  passwordSalt?: string;
}

export interface StoredFileMeta extends ReceiptFileRef {
  ownerId: string;
  groupId: string;
  storedFileName: string;
  createdAt: string;
}

export interface StoreData {
  users: StoredUser[];
  groups: FamilyGroup[];
  friendRequests: FriendRequest[];
  categories: CategoryDef[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  splitBills: SplitBillRecord[];
  chatMessages: GroupChatMessage[];
  shoppingList: ShoppingListItem[];
  purchaseHistory: PurchaseHistoryEvent[];
  dismissedSuggestions: DismissedSuggestionRecord[];
  predictiveAutoAddRules: PredictiveAutoAddRule[];
  appliedPredictiveCycles: AppliedPredictiveCycle[];
  files: StoredFileMeta[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function isoTimestampOffset(hoursOffset: number): string {
  const d = new Date(Date.now() + hoursOffset * 3600 * 1000);
  return d.toISOString();
}

export function createDefaultCategories(groupId: string): CategoryDef[] {
  return [
    {
      id: `cat-food-${groupId}`,
      groupId,
      name: '食材',
      kind: 'food',
      trackInventory: true,
      subcategories: [
        '野菜',
        '肉・魚',
        '乳製品・卵',
        '冷凍食品',
        '調味料・乾物',
        '飲料',
        'パン・菓子',
      ],
      isDefault: true,
    },
    {
      id: `cat-daily-${groupId}`,
      groupId,
      name: '日用品',
      kind: 'daily',
      trackInventory: true,
      subcategories: [
        '洗剤・掃除',
        '紙類・衛生',
        'バス・トイレ',
        'キッチン消耗品',
      ],
      isDefault: true,
    },
    {
      id: `cat-dining-${groupId}`,
      groupId,
      name: '外食・レストラン',
      kind: 'other',
      trackInventory: false,
      subcategories: [
        'レストラン・居酒屋',
        'カフェ',
        'ファストフード',
        '海外レストラン',
      ],
      isDefault: true,
    },
    {
      id: `cat-travel-${groupId}`,
      groupId,
      name: '旅行・お土産',
      kind: 'other',
      trackInventory: false,
      subcategories: ['お土産', '観光・体験', '現地スーパー'],
      isDefault: true,
    },
    {
      id: `cat-clothing-${groupId}`,
      groupId,
      name: '衣類',
      kind: 'clothing',
      trackInventory: false,
      subcategories: ['トップス', 'ボトムス', '下着・靴下', 'アウター'],
      isDefault: true,
    },
    {
      id: `cat-other-${groupId}`,
      groupId,
      name: 'その他',
      kind: 'other',
      trackInventory: false,
      subcategories: ['雑貨', '医療・ケア', '趣味・その他'],
      isDefault: true,
    },
  ];
}

function buildSeedStore(): StoreData {
  const groupId = 'group-sato';
  const kenta: StoredUser = {
    id: 'user-kenta',
    name: '佐藤 健太',
    email: 'kenta@kurashiko.demo',
    provider: 'email',
    groupId,
    avatarColor: '#0F766E',
    friendCode: 'KENTA-101',
    friendIds: ['user-misaki', 'user-ren'],
    isDemo: true,
  };
  const misaki: StoredUser = {
    id: 'user-misaki',
    name: '佐藤 美咲',
    email: 'misaki@kurashiko.demo',
    provider: 'google',
    groupId,
    avatarColor: '#0369A1',
    friendCode: 'MISAK-202',
    friendIds: ['user-kenta'],
    isDemo: true,
  };
  const ren: StoredUser = {
    id: 'user-ren',
    name: '高橋 蓮',
    email: 'ren@kurashiko.demo',
    provider: 'apple',
    groupId: null,
    avatarColor: '#4338CA',
    friendCode: 'REN-303',
    friendIds: ['user-kenta'],
    isDemo: true,
  };

  const group: FamilyGroup = {
    id: groupId,
    name: '家族',
    inviteCode: 'SATO-2026',
    createdBy: kenta.id,
    members: [
      {
        id: kenta.id,
        name: kenta.name,
        email: kenta.email,
        provider: kenta.provider,
        avatarColor: kenta.avatarColor,
      },
      {
        id: misaki.id,
        name: misaki.name,
        email: misaki.email,
        provider: misaki.provider,
        avatarColor: misaki.avatarColor,
      },
    ],
    baseCurrency: 'JPY',
    language: 'ja',
    defaultSharing: {
      food: 'shared',
      daily: 'shared',
      ledger: 'shared',
      receipt: 'shared',
    },
    defaultAlerts: {
      foodExpiryDays: 3,
      dailyMinQty: 1,
      autoAddLowStock: true,
      lowStockFoodQty: 0.5,
    },
    createdAt: isoTimestampOffset(-240),
  };

  const categories = createDefaultCategories(groupId);
  const foodCatId = categories[0].id;
  const dailyCatId = categories[1].id;
  const diningCatId = categories[2].id;
  const travelCatId = categories[3].id;
  const clothingCatId = categories[4].id;

  const receipt1Id = 'rcpt-seed-1';

  const items: InventoryLot[] = [
    {
      id: 'item-milk-lot1',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: '北海道おいしい牛乳 1000ml',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: '乳製品・卵',
      initialQuantity: 1,
      remainingQuantity: 0.5,
      unit: '本',
      unitPrice: 238,
      totalPrice: 238,
      currency: 'JPY',
      originalUnitPrice: 238,
      originalTotalPrice: 238,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-5),
      expirationDate: isoDateOffset(1),
      visibility: 'shared',
      alertThreshold: 3,
      receiptId: receipt1Id,
      barcode: '4902720118903',
      trackInventory: true,
      usageHistory: [
        {
          id: 'log-1',
          userId: kenta.id,
          userName: kenta.name,
          delta: -0.25,
          remainingAfter: 0.75,
          unit: '本',
          note: '朝食のシリアルに使用',
          createdAt: isoTimestampOffset(-36),
        },
        {
          id: 'log-2',
          userId: misaki.id,
          userName: misaki.name,
          delta: -0.25,
          remainingAfter: 0.5,
          unit: '本',
          note: 'カフェラテに使用',
          createdAt: isoTimestampOffset(-10),
        },
      ],
      createdAt: isoTimestampOffset(-120),
      updatedAt: isoTimestampOffset(-10),
    },
    {
      id: 'item-milk-lot2',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: '北海道ジャージー牛乳 1000ml',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: '乳製品・卵',
      initialQuantity: 1,
      remainingQuantity: 1,
      unit: '本',
      unitPrice: 245,
      totalPrice: 245,
      currency: 'JPY',
      originalUnitPrice: 245,
      originalTotalPrice: 245,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(0),
      expirationDate: isoDateOffset(7),
      visibility: 'shared',
      alertThreshold: 3,
      receiptId: null,
      barcode: '4902720118903',
      trackInventory: true,
      usageHistory: [],
      createdAt: isoTimestampOffset(-3),
      updatedAt: isoTimestampOffset(-3),
    },
    {
      id: 'item-cabbage',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: 'キャベツ',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: '野菜',
      initialQuantity: 1,
      remainingQuantity: 0.5,
      unit: '玉',
      unitPrice: 198,
      totalPrice: 198,
      currency: 'JPY',
      originalUnitPrice: 198,
      originalTotalPrice: 198,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-3),
      expirationDate: isoDateOffset(2),
      visibility: 'shared',
      alertThreshold: 3,
      receiptId: receipt1Id,
      barcode: null,
      trackInventory: true,
      usageHistory: [
        {
          id: 'log-3',
          userId: misaki.id,
          userName: misaki.name,
          delta: -0.25,
          remainingAfter: 0.75,
          unit: '玉',
          note: '1/4使用（味噌汁）',
          createdAt: isoTimestampOffset(-48),
        },
        {
          id: 'log-4',
          userId: kenta.id,
          userName: kenta.name,
          delta: -0.25,
          remainingAfter: 0.5,
          unit: '玉',
          note: '1/4使用（お好み焼き）',
          createdAt: isoTimestampOffset(-18),
        },
      ],
      createdAt: isoTimestampOffset(-72),
      updatedAt: isoTimestampOffset(-18),
    },
    {
      id: 'item-pork',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: '国産豚こま切れ',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: '肉・魚',
      initialQuantity: 350,
      remainingQuantity: 200,
      unit: 'g',
      unitPrice: 498,
      totalPrice: 498,
      currency: 'JPY',
      originalUnitPrice: 498,
      originalTotalPrice: 498,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-2),
      expirationDate: isoDateOffset(1),
      visibility: 'shared',
      alertThreshold: 2,
      receiptId: receipt1Id,
      barcode: null,
      trackInventory: true,
      usageHistory: [
        {
          id: 'log-5',
          userId: misaki.id,
          userName: misaki.name,
          delta: -150,
          remainingAfter: 200,
          unit: 'g',
          note: '野菜炒めに150g使用',
          createdAt: isoTimestampOffset(-14),
        },
      ],
      createdAt: isoTimestampOffset(-48),
      updatedAt: isoTimestampOffset(-14),
    },
    {
      id: 'item-eggs',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: 'こだわり赤玉たまご',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: '乳製品・卵',
      initialQuantity: 10,
      remainingQuantity: 3,
      unit: '個',
      unitPrice: 288,
      totalPrice: 288,
      currency: 'JPY',
      originalUnitPrice: 288,
      originalTotalPrice: 288,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-3),
      expirationDate: isoDateOffset(9),
      visibility: 'shared',
      alertThreshold: null,
      receiptId: receipt1Id,
      barcode: null,
      trackInventory: true,
      usageHistory: [
        {
          id: 'log-6',
          userId: kenta.id,
          userName: kenta.name,
          delta: -7,
          remainingAfter: 3,
          unit: '個',
          note: '朝食用・お菓子作りに使用',
          createdAt: isoTimestampOffset(-12),
        },
      ],
      createdAt: isoTimestampOffset(-72),
      updatedAt: isoTimestampOffset(-12),
    },
    {
      id: 'item-bread',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: '超熟食パン 6枚切',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: 'パン・菓子',
      initialQuantity: 6,
      remainingQuantity: 2,
      unit: '枚',
      unitPrice: 178,
      totalPrice: 178,
      currency: 'JPY',
      originalUnitPrice: 178,
      originalTotalPrice: 178,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-3),
      expirationDate: isoDateOffset(2),
      visibility: 'shared',
      alertThreshold: 3,
      receiptId: null,
      barcode: null,
      trackInventory: true,
      usageHistory: [
        {
          id: 'log-bread-1',
          userId: kenta.id,
          userName: kenta.name,
          delta: -2,
          remainingAfter: 4,
          unit: '枚',
          note: '朝食トースト',
          createdAt: isoTimestampOffset(-36),
        },
        {
          id: 'log-bread-2',
          userId: misaki.id,
          userName: misaki.name,
          delta: -2,
          remainingAfter: 2,
          unit: '枚',
          note: '朝食トースト',
          createdAt: isoTimestampOffset(-10),
        },
      ],
      createdAt: isoTimestampOffset(-72),
      updatedAt: isoTimestampOffset(-10),
    },
    {
      id: 'item-kenta-coffee',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: 'ドリップコーヒー 10袋入',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: '飲料',
      initialQuantity: 10,
      remainingQuantity: 2,
      unit: '袋',
      unitPrice: 498,
      totalPrice: 498,
      currency: 'JPY',
      originalUnitPrice: 498,
      originalTotalPrice: 498,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-7),
      expirationDate: isoDateOffset(120),
      visibility: 'personal',
      alertThreshold: null,
      receiptId: null,
      barcode: null,
      trackInventory: true,
      usageHistory: [
        {
          id: 'log-coffee-1',
          userId: kenta.id,
          userName: kenta.name,
          delta: -8,
          remainingAfter: 2,
          unit: '袋',
          note: 'リモートワーク中に毎日飲用',
          createdAt: isoTimestampOffset(-16),
        },
      ],
      createdAt: isoTimestampOffset(-168),
      updatedAt: isoTimestampOffset(-16),
    },
    {
      id: 'item-dish-soap',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: '食器用洗剤 詰替用',
      categoryId: dailyCatId,
      categoryName: '日用品',
      categoryKind: 'daily',
      subcategory: 'キッチン消耗品',
      initialQuantity: 2,
      remainingQuantity: 1,
      unit: '本',
      unitPrice: 328,
      totalPrice: 656,
      currency: 'JPY',
      originalUnitPrice: 328,
      originalTotalPrice: 656,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-18),
      expirationDate: null,
      visibility: 'shared',
      alertThreshold: 1,
      receiptId: null,
      barcode: '4901301379276',
      trackInventory: true,
      usageHistory: [
        {
          id: 'log-7',
          userId: misaki.id,
          userName: misaki.name,
          delta: -1,
          remainingAfter: 1,
          unit: '本',
          note: 'ボトルに補充',
          createdAt: isoTimestampOffset(-72),
        },
      ],
      createdAt: isoTimestampOffset(-432),
      updatedAt: isoTimestampOffset(-72),
    },
    {
      id: 'item-tissue',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: 'トイレットペーパー 12ロール',
      categoryId: dailyCatId,
      categoryName: '日用品',
      categoryKind: 'daily',
      subcategory: '紙類・衛生',
      initialQuantity: 12,
      remainingQuantity: 5,
      unit: 'ロール',
      unitPrice: 548,
      totalPrice: 548,
      currency: 'JPY',
      originalUnitPrice: 548,
      originalTotalPrice: 548,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-12),
      expirationDate: null,
      visibility: 'shared',
      alertThreshold: 2,
      receiptId: null,
      barcode: null,
      trackInventory: true,
      usageHistory: [],
      createdAt: isoTimestampOffset(-288),
      updatedAt: isoTimestampOffset(-288),
    },
    {
      id: 'item-personal-pudding',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: 'ご褒美カスタードプリン',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: 'パン・菓子',
      initialQuantity: 2,
      remainingQuantity: 1,
      unit: '個',
      unitPrice: 220,
      totalPrice: 440,
      currency: 'JPY',
      originalUnitPrice: 220,
      originalTotalPrice: 440,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-1),
      expirationDate: isoDateOffset(2),
      visibility: 'personal',
      alertThreshold: 3,
      receiptId: null,
      barcode: null,
      trackInventory: true,
      usageHistory: [],
      createdAt: isoTimestampOffset(-20),
      updatedAt: isoTimestampOffset(-20),
    },
    {
      id: 'item-clothing-1',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: '防寒クルーネックインナー',
      categoryId: clothingCatId,
      categoryName: '衣類',
      categoryKind: 'clothing',
      subcategory: '下着・靴下',
      initialQuantity: 2,
      remainingQuantity: 2,
      unit: '着',
      unitPrice: 1290,
      totalPrice: 2580,
      currency: 'JPY',
      originalUnitPrice: 1290,
      originalTotalPrice: 2580,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-4),
      expirationDate: null,
      visibility: 'shared',
      alertThreshold: null,
      receiptId: null,
      barcode: null,
      trackInventory: false,
      usageHistory: [],
      createdAt: isoTimestampOffset(-96),
      updatedAt: isoTimestampOffset(-96),
    },
    {
      id: 'item-dining-1',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: 'トラットリア ランチセット',
      categoryId: diningCatId,
      categoryName: '外食・レストラン',
      categoryKind: 'other',
      subcategory: 'レストラン・居酒屋',
      initialQuantity: 2,
      remainingQuantity: 2,
      unit: '名分',
      unitPrice: 1650,
      totalPrice: 3300,
      currency: 'JPY',
      originalUnitPrice: 1650,
      originalTotalPrice: 3300,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-7),
      expirationDate: null,
      visibility: 'shared',
      alertThreshold: null,
      receiptId: null,
      barcode: null,
      trackInventory: false,
      usageHistory: [],
      createdAt: isoTimestampOffset(-168),
      updatedAt: isoTimestampOffset(-168),
    },
    {
      id: 'item-travel-souvenir',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: 'ハワイ土産 マカダミアナッツチョコ',
      categoryId: travelCatId,
      categoryName: '旅行・お土産',
      categoryKind: 'other',
      subcategory: 'お土産',
      initialQuantity: 2,
      remainingQuantity: 2,
      unit: '箱',
      unitPrice: 1406,
      totalPrice: 2812,
      currency: 'USD',
      originalUnitPrice: 9.25,
      originalTotalPrice: 18.5,
      exchangeRate: 152,
      purchaseDate: isoDateOffset(-14),
      expirationDate: null,
      visibility: 'shared',
      alertThreshold: null,
      receiptId: null,
      barcode: null,
      trackInventory: false,
      usageHistory: [],
      createdAt: isoTimestampOffset(-336),
      updatedAt: isoTimestampOffset(-336),
    },
    {
      id: 'item-last-month-groceries',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: '先月の週末まとめ買い（お米・調味料など）',
      categoryId: foodCatId,
      categoryName: '食材',
      categoryKind: 'food',
      subcategory: '調味料・乾物',
      initialQuantity: 1,
      remainingQuantity: 0,
      unit: '式',
      unitPrice: 5400,
      totalPrice: 5400,
      currency: 'JPY',
      originalUnitPrice: 5400,
      originalTotalPrice: 5400,
      exchangeRate: 1,
      purchaseDate: isoDateOffset(-34),
      expirationDate: null,
      visibility: 'shared',
      alertThreshold: null,
      receiptId: null,
      barcode: null,
      trackInventory: false,
      usageHistory: [],
      createdAt: isoTimestampOffset(-816),
      updatedAt: isoTimestampOffset(-816),
    },
  ];

  const receipts: ReceiptRecord[] = [
    {
      id: receipt1Id,
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      storeName: 'スーパーまるよし 中央店',
      purchaseDate: isoDateOffset(-3),
      totalAmount: 1222,
      currency: 'JPY',
      originalTotalAmount: 1222,
      exchangeRate: 1,
      visibility: 'shared',
      files: [],
      itemIds: [
        'item-milk-lot1',
        'item-cabbage',
        'item-pork',
        'item-eggs',
      ],
      createdAt: isoTimestampOffset(-72),
    },
  ];

  const friendRequests: FriendRequest[] = [
    {
      id: 'freq-seed-ren-misaki',
      fromUserId: ren.id,
      fromUserName: ren.name,
      fromUserEmail: ren.email,
      fromUserAvatarColor: ren.avatarColor,
      toUserId: misaki.id,
      toUserName: misaki.name,
      toUserEmail: misaki.email,
      status: 'pending',
      createdAt: isoTimestampOffset(-6),
    },
  ];

  const chatMessages: GroupChatMessage[] = [
    {
      id: 'chat-seed-1',
      groupId,
      senderId: kenta.id,
      senderName: kenta.name,
      senderAvatarColor: kenta.avatarColor,
      kind: 'inventory_add',
      text: 'スーパーまるよし 中央店 から4品を冷蔵庫・在庫に追加しました（北海道おいしい牛乳 1000ml、キャベツ、国産豚こま切れ 他1件）',
      metadata: {
        itemNames: ['北海道おいしい牛乳 1000ml', 'キャベツ', '国産豚こま切れ', 'こだわり赤玉たまご'],
        itemCount: 4,
        storeName: 'スーパーまるよし 中央店',
      },
      createdAt: isoTimestampOffset(-72),
    },
    {
      id: 'chat-seed-2',
      groupId,
      senderId: misaki.id,
      senderName: misaki.name,
      senderAvatarColor: misaki.avatarColor,
      kind: 'inventory_use',
      text: '国産豚こま切れ を 150g 使用しました（残り 200g）',
      metadata: {
        itemNames: ['国産豚こま切れ'],
        delta: -150,
        remainingAfter: 200,
        unit: 'g',
        categoryKind: 'food',
      },
      createdAt: isoTimestampOffset(-14),
    },
    {
      id: 'chat-seed-3',
      groupId,
      senderId: misaki.id,
      senderName: misaki.name,
      senderAvatarColor: misaki.avatarColor,
      kind: 'text',
      text: '今夜は野菜炒めにするね！牛乳と豚肉がそろそろ期限近いかも。',
      createdAt: isoTimestampOffset(-8),
    },
    {
      id: 'chat-seed-4',
      groupId,
      senderId: kenta.id,
      senderName: kenta.name,
      senderAvatarColor: kenta.avatarColor,
      kind: 'text',
      text: '了解！補充用の洗剤と牛乳を買い物リストに入れておいたよ。',
      createdAt: isoTimestampOffset(-4),
    },
  ];

  const shoppingList: ShoppingListItem[] = [
    {
      id: 'shop-seed-1',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: '北海道おいしい牛乳 1000ml',
      quantity: 2,
      unit: '本',
      categoryKind: 'food',
      note: '期限間近の補充用',
      visibility: 'shared',
      checked: false,
      checkedByUserId: null,
      checkedByUserName: null,
      checkedAt: null,
      sourceItemId: 'item-milk-lot1',
      createdAt: isoTimestampOffset(-5),
      updatedAt: isoTimestampOffset(-5),
    },
    {
      id: 'shop-seed-2',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: '食器用洗剤 詰替用',
      quantity: 1,
      unit: '本',
      categoryKind: 'daily',
      note: '残り1本になったため',
      visibility: 'shared',
      checked: false,
      checkedByUserId: null,
      checkedByUserName: null,
      checkedAt: null,
      sourceItemId: 'item-dish-soap',
      createdAt: isoTimestampOffset(-4),
      updatedAt: isoTimestampOffset(-4),
    },
    {
      id: 'shop-seed-3',
      groupId,
      ownerId: misaki.id,
      ownerName: misaki.name,
      itemName: '新玉ねぎ',
      quantity: 3,
      unit: '個',
      categoryKind: 'food',
      note: 'カレー・サラダ用',
      visibility: 'shared',
      checked: true,
      checkedByUserId: misaki.id,
      checkedByUserName: misaki.name,
      checkedAt: isoTimestampOffset(-1),
      sourceItemId: null,
      createdAt: isoTimestampOffset(-3),
      updatedAt: isoTimestampOffset(-1),
    },
    {
      id: 'shop-seed-personal-1',
      groupId,
      ownerId: kenta.id,
      ownerName: kenta.name,
      itemName: 'プロテインバー（個人用）',
      quantity: 5,
      unit: '本',
      categoryKind: 'food',
      note: 'ジム帰り用・自分だけのリスト',
      visibility: 'personal',
      checked: false,
      checkedByUserId: null,
      checkedByUserName: null,
      checkedAt: null,
      sourceItemId: null,
      createdAt: isoTimestampOffset(-2),
      updatedAt: isoTimestampOffset(-2),
    },
  ];

  const purchaseHistory: PurchaseHistoryEvent[] = [
    // 食パン: 週2回以上（約3.5日毎）
    ...[-17, -14, -10, -7, -3].map((offset, idx) => ({
      id: `ph-seed-bread-${idx}`,
      groupId,
      ownerId: idx % 2 === 0 ? kenta.id : misaki.id,
      itemName: '超熟食パン 6枚切',
      normalizedKey: normalizeItemKey('超熟食パン 6枚切'),
      quantity: 6,
      unit: '枚',
      categoryKind: 'food' as const,
      visibility: 'shared' as const,
      source: 'seed' as const,
      purchasedAt: isoDateOffset(offset),
    })),
    // たまご: 1週間毎（7日毎）
    ...[-24, -17, -10, -3].map((offset, idx) => ({
      id: `ph-seed-egg-${idx}`,
      groupId,
      ownerId: kenta.id,
      itemName: 'こだわり赤玉たまご',
      normalizedKey: normalizeItemKey('こだわり赤玉たまご'),
      quantity: 10,
      unit: '個',
      categoryKind: 'food' as const,
      visibility: 'shared' as const,
      source: 'seed' as const,
      purchasedAt: isoDateOffset(offset),
    })),
    // 牛乳: 週2回程度（3〜4日毎）
    ...[-14, -11, -7, -5, 0].map((offset, idx) => ({
      id: `ph-seed-milk-${idx}`,
      groupId,
      ownerId: idx % 2 === 0 ? kenta.id : misaki.id,
      itemName: '北海道おいしい牛乳 1000ml',
      normalizedKey: normalizeItemKey('北海道おいしい牛乳 1000ml'),
      quantity: 1,
      unit: '本',
      categoryKind: 'food' as const,
      visibility: 'shared' as const,
      source: 'seed' as const,
      purchasedAt: isoDateOffset(offset),
    })),
    // 健太の自分用: ドリップコーヒー 1週間毎（自分用にのみ提案・通知される）
    ...[-21, -14, -7].map((offset, idx) => ({
      id: `ph-seed-coffee-${idx}`,
      groupId,
      ownerId: kenta.id,
      itemName: 'ドリップコーヒー 10袋入',
      normalizedKey: normalizeItemKey('ドリップコーヒー 10袋入'),
      quantity: 10,
      unit: '袋',
      categoryKind: 'food' as const,
      visibility: 'personal' as const,
      source: 'seed' as const,
      purchasedAt: isoDateOffset(offset),
    })),
    // 豚こま切れ: 平均10日周期（在庫十分な定番品例）
    ...[-22, -12, -2].map((offset, idx) => ({
      id: `ph-seed-pork-${idx}`,
      groupId,
      ownerId: kenta.id,
      itemName: '国産豚こま切れ',
      normalizedKey: normalizeItemKey('国産豚こま切れ'),
      quantity: 350,
      unit: 'g',
      categoryKind: 'food' as const,
      visibility: 'shared' as const,
      source: 'seed' as const,
      purchasedAt: isoDateOffset(offset),
    })),
  ];

  return {
    users: [kenta, misaki, ren],
    groups: [group],
    friendRequests,
    categories,
    items,
    receipts,
    splitBills: [],
    chatMessages,
    shoppingList,
    purchaseHistory,
    dismissedSuggestions: [],
    predictiveAutoAddRules: [],
    appliedPredictiveCycles: [],
    files: [],
  };
}

function migrateStore(data: StoreData): StoreData {
  if (!Array.isArray(data.splitBills)) {
    data.splitBills = [];
  }
  if (!Array.isArray(data.friendRequests)) {
    data.friendRequests = [];
  }
  if (!Array.isArray(data.chatMessages)) {
    data.chatMessages = [];
  }
  if (!Array.isArray(data.shoppingList)) {
    data.shoppingList = [];
  }
  if (!Array.isArray(data.purchaseHistory)) {
    data.purchaseHistory = [];
  }
  if (!Array.isArray(data.dismissedSuggestions)) {
    data.dismissedSuggestions = [];
  }
  if (!Array.isArray(data.predictiveAutoAddRules)) {
    data.predictiveAutoAddRules = [];
  }
  if (!Array.isArray(data.appliedPredictiveCycles)) {
    data.appliedPredictiveCycles = [];
  }

  // Ensure demo user-ren exists for friend workflow testing
  if (!data.users.some((u) => u.id === 'user-ren')) {
    data.users.push({
      id: 'user-ren',
      name: '高橋 蓮',
      email: 'ren@kurashiko.demo',
      provider: 'apple',
      groupId: null,
      avatarColor: '#4338CA',
      friendCode: 'REN-303',
      friendIds: ['user-kenta'],
      isDemo: true,
    });
  }

  for (const u of data.users) {
    if (!u.friendCode) {
      if (u.id === 'user-kenta') u.friendCode = 'KENTA-101';
      else if (u.id === 'user-misaki') u.friendCode = 'MISAK-202';
      else if (u.id === 'user-ren') u.friendCode = 'REN-303';
      else u.friendCode = createFriendCode();
    }
    if (!Array.isArray(u.friendIds)) {
      u.friendIds = [];
    }
  }

  // Ensure seeded friends are connected if present
  const kenta = data.users.find((u) => u.id === 'user-kenta');
  const misaki = data.users.find((u) => u.id === 'user-misaki');
  const ren = data.users.find((u) => u.id === 'user-ren');
  if (kenta && misaki) {
    if (!kenta.friendIds.includes(misaki.id)) kenta.friendIds.push(misaki.id);
    if (!misaki.friendIds.includes(kenta.id)) misaki.friendIds.push(kenta.id);
  }
  if (kenta && ren) {
    if (!kenta.friendIds.includes(ren.id)) kenta.friendIds.push(ren.id);
    if (!ren.friendIds.includes(kenta.id)) ren.friendIds.push(kenta.id);
  }

  for (const g of data.groups) {
    if (!g.baseCurrency) g.baseCurrency = 'JPY';
    if (!g.language) g.language = 'ja';
    if (!g.defaultAlerts) {
      g.defaultAlerts = {
        foodExpiryDays: 3,
        dailyMinQty: 1,
        autoAddLowStock: true,
        lowStockFoodQty: 0.5,
      };
    } else {
      if (typeof g.defaultAlerts.autoAddLowStock !== 'boolean') {
        g.defaultAlerts.autoAddLowStock = true;
      }
      if (typeof g.defaultAlerts.lowStockFoodQty !== 'number') {
        g.defaultAlerts.lowStockFoodQty = 0.5;
      }
    }
    // Ensure dining and travel categories exist on existing groups
    const groupCats = data.categories.filter((c) => c.groupId === g.id);
    if (!groupCats.some((c) => c.id === `cat-dining-${g.id}`)) {
      data.categories.push({
        id: `cat-dining-${g.id}`,
        groupId: g.id,
        name: '外食・レストラン',
        kind: 'other',
        trackInventory: false,
        subcategories: [
          'レストラン・居酒屋',
          'カフェ',
          'ファストフード',
          '海外レストラン',
        ],
        isDefault: true,
      });
    }
    if (!groupCats.some((c) => c.id === `cat-travel-${g.id}`)) {
      data.categories.push({
        id: `cat-travel-${g.id}`,
        groupId: g.id,
        name: '旅行・お土産',
        kind: 'other',
        trackInventory: false,
        subcategories: ['お土産', '観光・体験', '現地スーパー'],
        isDefault: true,
      });
    }
  }

  // Backfill purchaseHistory for existing seeded demo stores that don't have it yet
  if (data.purchaseHistory.length === 0 && data.groups.some((g) => g.id === 'group-sato')) {
    const satoGroupId = 'group-sato';
    const seedFoodCat =
      data.categories.find((c) => c.groupId === satoGroupId && c.kind === 'food')?.id ||
      `cat-food-${satoGroupId}`;
    if (!data.items.some((i) => i.id === 'item-bread')) {
      data.items.push({
        id: 'item-bread',
        groupId: satoGroupId,
        ownerId: 'user-misaki',
        ownerName: '佐藤 美咲',
        itemName: '超熟食パン 6枚切',
        categoryId: seedFoodCat,
        categoryName: '食材',
        categoryKind: 'food',
        subcategory: 'パン・菓子',
        initialQuantity: 6,
        remainingQuantity: 2,
        unit: '枚',
        unitPrice: 178,
        totalPrice: 178,
        currency: 'JPY',
        originalUnitPrice: 178,
        originalTotalPrice: 178,
        exchangeRate: 1,
        purchaseDate: isoDateOffset(-3),
        expirationDate: isoDateOffset(2),
        visibility: 'shared',
        alertThreshold: 3,
        receiptId: null,
        barcode: null,
        trackInventory: true,
        usageHistory: [
          {
            id: 'log-bread-1',
            userId: 'user-kenta',
            userName: '佐藤 健太',
            delta: -2,
            remainingAfter: 4,
            unit: '枚',
            note: '朝食トースト',
            createdAt: isoTimestampOffset(-36),
          },
          {
            id: 'log-bread-2',
            userId: 'user-misaki',
            userName: '佐藤 美咲',
            delta: -2,
            remainingAfter: 2,
            unit: '枚',
            note: '朝食トースト',
            createdAt: isoTimestampOffset(-10),
          },
        ],
        createdAt: isoTimestampOffset(-72),
        updatedAt: isoTimestampOffset(-10),
      });
    }
    if (!data.items.some((i) => i.id === 'item-kenta-coffee')) {
      data.items.push({
        id: 'item-kenta-coffee',
        groupId: satoGroupId,
        ownerId: 'user-kenta',
        ownerName: '佐藤 健太',
        itemName: 'ドリップコーヒー 10袋入',
        categoryId: seedFoodCat,
        categoryName: '食材',
        categoryKind: 'food',
        subcategory: '飲料',
        initialQuantity: 10,
        remainingQuantity: 2,
        unit: '袋',
        unitPrice: 498,
        totalPrice: 498,
        currency: 'JPY',
        originalUnitPrice: 498,
        originalTotalPrice: 498,
        exchangeRate: 1,
        purchaseDate: isoDateOffset(-7),
        expirationDate: isoDateOffset(120),
        visibility: 'personal',
        alertThreshold: null,
        receiptId: null,
        barcode: null,
        trackInventory: true,
        usageHistory: [
          {
            id: 'log-coffee-1',
            userId: 'user-kenta',
            userName: '佐藤 健太',
            delta: -8,
            remainingAfter: 2,
            unit: '袋',
            note: 'リモートワーク中に毎日飲用',
            createdAt: isoTimestampOffset(-16),
          },
        ],
        createdAt: isoTimestampOffset(-168),
        updatedAt: isoTimestampOffset(-16),
      });
    }
    const eggsLot = data.items.find((i) => i.id === 'item-eggs');
    if (eggsLot && eggsLot.remainingQuantity >= 6) {
      eggsLot.remainingQuantity = 3;
    }
    data.purchaseHistory.push(
      ...[-17, -14, -10, -7, -3].map((offset, idx) => ({
        id: `ph-seed-bread-${idx}`,
        groupId: satoGroupId,
        ownerId: idx % 2 === 0 ? 'user-kenta' : 'user-misaki',
        itemName: '超熟食パン 6枚切',
        normalizedKey: normalizeItemKey('超熟食パン 6枚切'),
        quantity: 6,
        unit: '枚',
        categoryKind: 'food' as const,
        visibility: 'shared' as const,
        source: 'seed' as const,
        purchasedAt: isoDateOffset(offset),
      })),
      ...[-24, -17, -10, -3].map((offset, idx) => ({
        id: `ph-seed-egg-${idx}`,
        groupId: satoGroupId,
        ownerId: 'user-kenta',
        itemName: 'こだわり赤玉たまご',
        normalizedKey: normalizeItemKey('こだわり赤玉たまご'),
        quantity: 10,
        unit: '個',
        categoryKind: 'food' as const,
        visibility: 'shared' as const,
        source: 'seed' as const,
        purchasedAt: isoDateOffset(offset),
      })),
      ...[-21, -14, -7].map((offset, idx) => ({
        id: `ph-seed-coffee-${idx}`,
        groupId: satoGroupId,
        ownerId: 'user-kenta',
        itemName: 'ドリップコーヒー 10袋入',
        normalizedKey: normalizeItemKey('ドリップコーヒー 10袋入'),
        quantity: 10,
        unit: '袋',
        categoryKind: 'food' as const,
        visibility: 'personal' as const,
        source: 'seed' as const,
        purchasedAt: isoDateOffset(offset),
      })),
    );
  }
  for (const item of data.items) {
    if (!item.currency) item.currency = 'JPY';
    if (typeof item.originalUnitPrice !== 'number') {
      item.originalUnitPrice = item.unitPrice;
    }
    if (typeof item.originalTotalPrice !== 'number') {
      item.originalTotalPrice = item.totalPrice;
    }
    if (typeof item.exchangeRate !== 'number') {
      item.exchangeRate = 1;
    }
  }
  for (const r of data.receipts) {
    if (!r.currency) r.currency = 'JPY';
    if (typeof r.originalTotalAmount !== 'number') {
      r.originalTotalAmount = r.totalAmount;
    }
    if (typeof r.exchangeRate !== 'number') {
      r.exchangeRate = 1;
    }
  }
  return data;
}

let cachedStore: StoreData | null = null;

export function loadStore(): StoreData {
  ensureDirs();
  if (cachedStore) {
    return cachedStore;
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      cachedStore = migrateStore(JSON.parse(raw) as StoreData);
      return cachedStore;
    } catch {
      // Fall back to fresh seed
    }
  }
  const seeded = buildSeedStore();
  saveStore(seeded);
  return seeded;
}

export function saveStore(data: StoreData): void {
  ensureDirs();
  cachedStore = data;
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function hashPassword(
  password: string,
  existingSalt?: string,
): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(
  password: string,
  hash: string,
  salt: string,
): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function signAuthToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 14,
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf-8'),
    ) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

export function sanitizeUser(user: StoredUser): UserProfile {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    provider: user.provider,
    groupId: user.groupId,
    avatarColor: user.avatarColor,
    friendCode: user.friendCode || '',
    friendIds: Array.isArray(user.friendIds) ? [...user.friendIds] : [],
    preferredLanguage: user.preferredLanguage,
    isDemo: user.isDemo,
  };
}

export function makeFriendSummary(user: StoredUser): FriendSummary {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    provider: user.provider,
    avatarColor: user.avatarColor,
    friendCode: user.friendCode || '',
    isDemo: user.isDemo,
  };
}

export function saveUploadedFile(params: {
  ownerId: string;
  groupId: string;
  fileName: string;
  mimeType: string;
  base64Data: string;
}): StoredFileMeta {
  ensureDirs();
  const id = `file-${crypto.randomBytes(8).toString('hex')}`;
  const extMap: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
  };
  const ext = extMap[params.mimeType] || '.bin';
  const storedFileName = `${id}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, storedFileName);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid file path');
  }

  const cleanBase64 = params.base64Data.includes(',')
    ? params.base64Data.split(',')[1]
    : params.base64Data;
  const buffer = Buffer.from(cleanBase64, 'base64');
  fs.writeFileSync(targetPath, buffer);

  const store = loadStore();
  const meta: StoredFileMeta = {
    id,
    ownerId: params.ownerId,
    groupId: params.groupId,
    fileName: params.fileName.slice(0, 120),
    mimeType: params.mimeType,
    size: buffer.length,
    storedFileName,
    createdAt: new Date().toISOString(),
  };
  store.files.push(meta);
  saveStore(store);
  return meta;
}

export function resolveSafeUploadPath(storedFileName: string): string | null {
  const baseName = path.basename(storedFileName);
  const resolved = path.resolve(UPLOADS_DIR, baseName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

export function canAccessRecord(
  user: StoredUser,
  record: { ownerId: string; groupId: string; visibility: Visibility },
): boolean {
  if (record.ownerId === user.id) return true;
  if (
    record.visibility === 'shared' &&
    user.groupId &&
    record.groupId === user.groupId
  ) {
    return true;
  }
  return false;
}

export function canAccessShoppingItem(
  user: StoredUser,
  item: ShoppingListItem,
): boolean {
  if (item.visibility === 'personal') {
    return item.ownerId === user.id;
  }
  return Boolean(user.groupId && item.groupId === user.groupId);
}

export function computeNotifications(
  items: InventoryLot[],
  group: FamilyGroup | null,
  predictionNotifications: NotificationItem[] = [],
  shoppingList: ShoppingListItem[] = [],
): NotificationItem[] {
  const defaultFoodDays = group?.defaultAlerts.foodExpiryDays ?? 3;
  const defaultDailyMin = group?.defaultAlerts.dailyMinQty ?? 1;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const notifications: NotificationItem[] = [];

  const isAlreadyInShoppingList = (item: InventoryLot): boolean => {
    const key = normalizeItemKey(item.itemName);
    return shoppingList.some(
      (s) =>
        !s.checked &&
        s.visibility === item.visibility &&
        (s.visibility === 'personal'
          ? s.ownerId === item.ownerId
          : s.groupId === item.groupId) &&
        (s.sourceItemId === item.id || normalizeItemKey(s.itemName) === key),
    );
  };

  for (const item of items) {
    if (!item.trackInventory || item.remainingQuantity <= 0) continue;

    if (item.categoryKind === 'food' && item.expirationDate) {
      const exp = new Date(`${item.expirationDate}T00:00:00`);
      const diffMs = exp.getTime() - today.getTime();
      const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      const threshold = item.alertThreshold ?? defaultFoodDays;

      if (daysLeft <= threshold) {
        const message =
          daysLeft < 0
            ? `賞味期限を${Math.abs(daysLeft)}日過ぎています（残 ${item.remainingQuantity}${item.unit}）`
            : daysLeft === 0
              ? `本日が賞味期限です（残 ${item.remainingQuantity}${item.unit}）`
              : `賞味期限まであと${daysLeft}日です（残 ${item.remainingQuantity}${item.unit}）`;

        notifications.push({
          id: `notif-exp-${item.id}`,
          type: 'expiry',
          severity: daysLeft <= 1 ? 'urgent' : 'warning',
          itemId: item.id,
          itemName: item.itemName,
          message,
          visibility: item.visibility,
          daysLeft,
          remainingQuantity: item.remainingQuantity,
          unit: item.unit,
          autoAddedToShopping: isAlreadyInShoppingList(item),
          categoryKind: item.categoryKind,
        });
      }
    }

    if (item.categoryKind === 'daily') {
      const threshold = item.alertThreshold ?? defaultDailyMin;
      if (item.remainingQuantity <= threshold) {
        notifications.push({
          id: `notif-low-${item.id}`,
          type: 'low_stock',
          severity: item.remainingQuantity <= 0.5 ? 'urgent' : 'warning',
          itemId: item.id,
          itemName: item.itemName,
          message: `残数が少なくなっています（残り ${item.remainingQuantity}${item.unit} / 通知基準 ${threshold}${item.unit}）`,
          visibility: item.visibility,
          remainingQuantity: item.remainingQuantity,
          unit: item.unit,
          autoAddedToShopping: isAlreadyInShoppingList(item),
          categoryKind: item.categoryKind,
        });
      }
    }
  }

  for (const pred of predictionNotifications) {
    notifications.push(pred);
  }

  return notifications.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'urgent' ? -1 : 1;
    return (a.daysLeft ?? 99) - (b.daysLeft ?? 99);
  });
}

export function createInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[crypto.randomInt(chars.length)];
  }
  const suffix = crypto.randomInt(1000, 9999);
  return `${code}-${suffix}`;
}

export function createFriendCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let prefix = '';
  for (let i = 0; i < 4; i++) {
    prefix += chars[crypto.randomInt(chars.length)];
  }
  const suffix = crypto.randomInt(100, 999);
  return `${prefix}-${suffix}`;
}

export function pickAvatarColor(seed: string): string {
  const palette = [
    '#0F766E',
    '#0369A1',
    '#4338CA',
    '#B45309',
    '#BE185D',
    '#047857',
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}
