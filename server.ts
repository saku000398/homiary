import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  getRatesToBase,
  normalizeCurrencyCode,
  roundMoneyForCurrency,
  SUPPORTED_CURRENCIES,
} from './server/fx';
import {
  extractExpirationFromPackageWithGemini,
  extractReceiptBatchWithGemini,
  extractRestaurantBillWithGemini,
  hasGeminiApiKey,
  type ExtractedReceiptResult,
} from './server/gemini';
import {
  extractExpirationLocally,
  extractReceiptBatchLocally,
  extractRestaurantBillLocally,
} from './server/localOcr';
import { classifyItemMultilingual } from './server/receiptParser';
import { estimateShoppingItemPrice } from './server/priceEstimator';
import { searchRecipesForInventory } from './server/recipeSearch';
import {
  analyzeShoppingPredictions,
  applyPermittedPredictiveAutoAdds,
  evaluateAutoAddLowStockItem,
  recordPurchaseHistoryEvent,
} from './server/shoppingLearning';
import {
  canAccessRecord,
  canAccessShoppingItem,
  computeNotifications,
  createDefaultCategories,
  createFriendCode,
  createInviteCode,
  hashPassword,
  loadStore,
  makeFriendSummary,
  pickAvatarColor,
  resolveSafeUploadPath,
  sanitizeUser,
  saveStore,
  saveUploadedFile,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
  type StoreData,
  type StoredUser,
} from './server/store';
import { normalizeItemKey } from './core/utils/itemNormalization';
import { estimatePriceFromHistoryLots } from './core/utils/priceHistoryMatcher';
import type {
  AppLanguage,
  CategoryDef,
  CategoryKind,
  ChatMessageKind,
  CurrencyCode,
  DatasetReceiptSample,
  FamilyGroup,
  FriendRequest,
  GroupChatMessage,
  InventoryLot,
  OcrDraftItem,
  OcrLanguage,
  OcrMode,
  ReceiptFileRef,
  ReceiptRecord,
  RecipeCuisineCode,
  ShoppingListItem,
  SplitBillRecord,
  Visibility,
} from './core/types';

dotenv.config();

interface AuthedRequest extends Request {
  user?: StoredUser;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

function roundQty(val: number): number {
  return Math.max(0, Math.round(val * 1000) / 1000);
}

function getDefaultVisibilityForKind(
  group: FamilyGroup | null,
  kind: CategoryKind,
): Visibility {
  if (!group) return 'personal';
  if (kind === 'food') return group.defaultSharing.food;
  if (kind === 'daily') return group.defaultSharing.daily;
  return group.defaultSharing.ledger;
}

function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: '認証が必要です。ログインしてください。' });
    return;
  }
  const userId = verifyAuthToken(match[1]);
  if (!userId) {
    res.status(401).json({ error: 'セッションの有効期限が切れました。再ログインしてください。' });
    return;
  }
  const store = loadStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) {
    res.status(401).json({ error: 'ユーザーが見つかりません。' });
    return;
  }
  req.user = user;
  next();
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const PORT = Number(process.env.PORT) || 3000;

  interface WsClient {
    ws: WebSocket;
    userId: string;
  }
  const wsClients = new Set<WsClient>();

  wss.on('connection', (ws, req) => {
    let authedUserId: string | null = null;
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const token = reqUrl.searchParams.get('token');
      if (token) {
        const uid = verifyAuthToken(token);
        if (uid) {
          const store = loadStore();
          if (store.users.some((u) => u.id === uid)) {
            authedUserId = uid;
          }
        }
      }
    } catch {
      authedUserId = null;
    }

    if (!authedUserId) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const client: WsClient = { ws, userId: authedUserId };
    wsClients.add(client);

    ws.send(
      JSON.stringify({
        type: 'ws:connected',
        userId: authedUserId,
        ts: new Date().toISOString(),
      }),
    );

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as { type?: string };
        if (parsed.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      wsClients.delete(client);
    });
  });

  function broadcastToUser(userId: string, payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    for (const c of wsClients) {
      if (c.userId === userId && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(serialized);
      }
    }
  }

  function broadcastToGroup(groupId: string, payload: Record<string, unknown>): void {
    const store = loadStore();
    const activeMemberIds = new Set(
      store.users.filter((u) => u.groupId === groupId).map((u) => u.id),
    );
    const serialized = JSON.stringify(payload);
    for (const c of wsClients) {
      if (activeMemberIds.has(c.userId) && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(serialized);
      }
    }
  }

  function broadcastToGroupMembers(
    group: FamilyGroup,
    payload: Record<string, unknown>,
  ): void {
    const memberIds = new Set(group.members.map((m) => m.id));
    const serialized = JSON.stringify(payload);
    for (const c of wsClients) {
      if (memberIds.has(c.userId) && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(serialized);
      }
    }
  }

  function appendChatMessage(
    store: StoreData,
    params: {
      groupId: string;
      sender: Pick<StoredUser, 'id' | 'name' | 'avatarColor'>;
      kind: ChatMessageKind;
      text: string;
      metadata?: GroupChatMessage['metadata'];
    },
  ): GroupChatMessage {
    const msg: GroupChatMessage = {
      id: `chat-${crypto.randomBytes(6).toString('hex')}`,
      groupId: params.groupId,
      senderId: params.sender.id,
      senderName: params.sender.name,
      senderAvatarColor: params.sender.avatarColor,
      kind: params.kind,
      text: params.text.trim().slice(0, 1000),
      metadata: params.metadata,
      createdAt: new Date().toISOString(),
    };
    store.chatMessages.push(msg);
    // Keep at most 400 recent messages per group to prevent unbounded growth
    const groupMsgs = store.chatMessages.filter((m) => m.groupId === params.groupId);
    if (groupMsgs.length > 400) {
      const dropIds = new Set(
        groupMsgs.slice(0, groupMsgs.length - 400).map((m) => m.id),
      );
      store.chatMessages = store.chatMessages.filter((m) => !dropIds.has(m.id));
    }
    return msg;
  }

  app.use(express.json({ limit: '30mb' }));

  // --- Auth Routes ---
  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, groupName, inviteCode } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      groupName?: string;
      inviteCode?: string;
    };

    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    if (!cleanName || !cleanEmail || !password || password.length < 6) {
      res.status(400).json({
        error: 'お名前・メールアドレス・6文字以上のパスワードを入力してください。',
      });
      return;
    }

    const store = loadStore();
    if (store.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'このメールアドレスは既に登録されています。' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const userId = `user-${crypto.randomBytes(6).toString('hex')}`;
    const avatarColor = pickAvatarColor(cleanEmail);

    let targetGroup: FamilyGroup | undefined;
    if (inviteCode && inviteCode.trim()) {
      targetGroup = store.groups.find(
        (g) => g.inviteCode.toUpperCase() === inviteCode.trim().toUpperCase(),
      );
      if (!targetGroup) {
        res.status(404).json({ error: '指定された招待コードの共有グループが見つかりません。' });
        return;
      }
    } else if (groupName && groupName.trim()) {
      const groupId = `group-${crypto.randomBytes(6).toString('hex')}`;
      targetGroup = {
        id: groupId,
        name: groupName.trim().slice(0, 60),
        inviteCode: createInviteCode(),
        createdBy: userId,
        members: [],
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
        createdAt: new Date().toISOString(),
      };
      store.groups.push(targetGroup);
      store.categories.push(...createDefaultCategories(groupId));
    } else {
      const groupId = `group-${crypto.randomBytes(6).toString('hex')}`;
      targetGroup = {
        id: groupId,
        name: `${cleanName}の共有グループ`,
        inviteCode: createInviteCode(),
        createdBy: userId,
        members: [],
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
        createdAt: new Date().toISOString(),
      };
      store.groups.push(targetGroup);
      store.categories.push(...createDefaultCategories(groupId));
    }

    const newUser: StoredUser = {
      id: userId,
      name: cleanName,
      email: cleanEmail,
      provider: 'email',
      groupId: targetGroup.id,
      avatarColor,
      friendCode: createFriendCode(),
      friendIds: [],
      passwordHash: hash,
      passwordSalt: salt,
    };

    targetGroup.members.push({
      id: newUser.id,
      name: newUser.name,
      email: newUser.email,
      provider: newUser.provider,
      avatarColor: newUser.avatarColor,
    });

    store.users.push(newUser);
    saveStore(store);

    const token = signAuthToken(newUser.id);
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'メールアドレスとパスワードを入力してください。' });
      return;
    }
    const store = loadStore();
    const user = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user || !user.passwordHash || !user.passwordSalt) {
      res.status(401).json({ error: 'メールアドレスまたはパスワードが正しくありません。' });
      return;
    }
    if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'メールアドレスまたはパスワードが正しくありません。' });
      return;
    }
    const token = signAuthToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/provider', (req, res) => {
    const { provider, email, name } = req.body as {
      provider?: 'google' | 'apple';
      email?: string;
      name?: string;
    };
    if (provider !== 'google' && provider !== 'apple') {
      res.status(400).json({ error: '未対応の認証プロバイダです。' });
      return;
    }
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    if (!cleanEmail || !cleanName) {
      res.status(400).json({ error: 'アカウント名とメールアドレスを入力してください。' });
      return;
    }

    const store = loadStore();
    let user = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) {
      const userId = `user-${crypto.randomBytes(6).toString('hex')}`;
      const groupId = `group-${crypto.randomBytes(6).toString('hex')}`;
      const avatarColor = pickAvatarColor(cleanEmail);

      const newGroup: FamilyGroup = {
        id: groupId,
        name: `${cleanName}の共有グループ`,
        inviteCode: createInviteCode(),
        createdBy: userId,
        members: [
          {
            id: userId,
            name: cleanName,
            email: cleanEmail,
            provider,
            avatarColor,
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
        createdAt: new Date().toISOString(),
      };

      user = {
        id: userId,
        name: cleanName,
        email: cleanEmail,
        provider,
        groupId,
        avatarColor,
        friendCode: createFriendCode(),
        friendIds: [],
      };
      store.groups.push(newGroup);
      store.categories.push(...createDefaultCategories(groupId));
      store.users.push(user);
      saveStore(store);
    }

    const token = signAuthToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/demo', (req, res) => {
    const { userId } = req.body as { userId?: string };
    const store = loadStore();
    const user = store.users.find((u) => u.id === userId && u.isDemo);
    if (!user) {
      res.status(404).json({ error: 'デモユーザーが見つかりません。' });
      return;
    }
    const token = signAuthToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.get('/api/auth/me', authenticate, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!) });
  });

  app.patch('/api/user/language', authenticate, (req: AuthedRequest, res) => {
    const { language } = req.body as { language?: AppLanguage };
    if (
      language !== 'ja' &&
      language !== 'en' &&
      language !== 'zh' &&
      language !== 'ko'
    ) {
      res.status(400).json({ error: '対応していない言語コードです。' });
      return;
    }

    const store = loadStore();
    const storedUser = store.users.find((u) => u.id === req.user!.id);
    if (!storedUser) {
      res.status(404).json({ error: 'ユーザーが見つかりません。' });
      return;
    }

    storedUser.preferredLanguage = language;
    if (storedUser.groupId) {
      const group = store.groups.find((g) => g.id === storedUser.groupId);
      if (group) {
        group.language = language;
      }
    }
    saveStore(store);
    res.json({ user: sanitizeUser(storedUser), language });
  });

  // --- Full Synced State ---
  app.get('/api/state', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const groups = store.groups.filter((g) =>
      g.members.some((m) => m.id === user.id),
    );
    const group = user.groupId
      ? groups.find((g) => g.id === user.groupId) || null
      : null;

    const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
    const fxRates = await getRatesToBase(baseCurrency);

    const categories = group
      ? store.categories.filter((c) => c.groupId === group.id)
      : [];

    const items = store.items
      .filter((item) => canAccessRecord(user, item))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const receipts = store.receipts
      .filter((r) => canAccessRecord(user, r))
      .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));

    const splitBills = group
      ? store.splitBills
          .filter((sb) => sb.groupId === group.id)
          .sort((a, b) => b.date.localeCompare(a.date))
      : [];

    const shoppingList = store.shoppingList
      .filter((s) => canAccessShoppingItem(user, s))
      .map((s) => {
        if (s.priceSource) return s;
        const hist = estimatePriceFromHistoryLots({
          itemName: s.itemName,
          quantity: s.quantity,
          unit: s.unit,
          items,
          receipts,
          baseCurrency,
          sourceItemId: s.sourceItemId,
        });
        if (!hist) return s;
        return {
          ...s,
          estimatedUnitPrice: hist.estimatedUnitPrice,
          estimatedTotalPrice: hist.estimatedTotalPrice,
          priceCurrency: hist.priceCurrency,
          priceSource: 'history' as const,
          priceBasisLabel: hist.priceBasisLabel,
          priceCheckedAt: s.updatedAt,
        };
      })
      .sort(
        (a, b) =>
          Number(a.checked) - Number(b.checked) ||
          b.updatedAt.localeCompare(a.updatedAt),
      );

    const { shoppingSuggestions, learnedPatterns, predictionNotifications } =
      analyzeShoppingPredictions({
        store,
        user,
        group,
      });

    const notifications = computeNotifications(
      items,
      group,
      predictionNotifications,
      shoppingList,
    );

    const friends = (user.friendIds || [])
      .map((fid) => store.users.find((u) => u.id === fid))
      .filter((u): u is StoredUser => Boolean(u))
      .map(makeFriendSummary);

    const incomingFriendRequests = store.friendRequests
      .filter((r) => r.toUserId === user.id && r.status === 'pending')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const outgoingFriendRequests = store.friendRequests
      .filter((r) => r.fromUserId === user.id && r.status === 'pending')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const chatMessages = group
      ? store.chatMessages
          .filter((m) => m.groupId === group.id)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      : [];

    res.json({
      user: sanitizeUser(user),
      group,
      groups,
      friends,
      incomingFriendRequests,
      outgoingFriendRequests,
      categories,
      items,
      receipts,
      splitBills,
      notifications,
      chatMessages,
      shoppingList,
      shoppingSuggestions,
      learnedPatterns,
      fxRates,
      syncedAt: new Date().toISOString(),
    });
  });

  app.get('/api/fx/rates', authenticate, async (req: AuthedRequest, res) => {
    const base = normalizeCurrencyCode(String(req.query.base || 'JPY'));
    const rates = await getRatesToBase(base);
    res.json({ base, rates });
  });

  // --- Friend System Routes ---
  app.post('/api/friends/request', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { target } = req.body as { target?: string };
    const clean = (target || '').trim();
    if (!clean) {
      res.status(400).json({ error: 'フレンドコードまたはメールアドレスを入力してください。' });
      return;
    }

    const store = loadStore();
    const storedUser = store.users.find((u) => u.id === user.id)!;
    const targetUser = store.users.find(
      (u) =>
        u.friendCode.toUpperCase() === clean.toUpperCase() ||
        u.email.toLowerCase() === clean.toLowerCase(),
    );
    if (!targetUser) {
      res.status(404).json({ error: '該当するユーザーが見つかりません。コードやメールアドレスをご確認ください。' });
      return;
    }
    if (targetUser.id === storedUser.id) {
      res.status(400).json({ error: '自分自身にフレンド申請は送れません。' });
      return;
    }
    if (storedUser.friendIds.includes(targetUser.id)) {
      res.status(409).json({ error: `${targetUser.name} さんはすでにフレンドです。` });
      return;
    }

    // If the target already sent a pending request to us, auto-accept symmetrically
    const reversePending = store.friendRequests.find(
      (r) =>
        r.fromUserId === targetUser.id &&
        r.toUserId === storedUser.id &&
        r.status === 'pending',
    );
    if (reversePending) {
      reversePending.status = 'accepted';
      if (!storedUser.friendIds.includes(targetUser.id)) {
        storedUser.friendIds.push(targetUser.id);
      }
      if (!targetUser.friendIds.includes(storedUser.id)) {
        targetUser.friendIds.push(storedUser.id);
      }
      saveStore(store);
      broadcastToUser(storedUser.id, { type: 'friend:updated' });
      broadcastToUser(targetUser.id, { type: 'friend:updated' });
      res.json({ autoAccepted: true, friend: makeFriendSummary(targetUser) });
      return;
    }

    const existingPending = store.friendRequests.find(
      (r) =>
        r.fromUserId === storedUser.id &&
        r.toUserId === targetUser.id &&
        r.status === 'pending',
    );
    if (existingPending) {
      res.status(409).json({ error: `${targetUser.name} さんにはすでに申請済みです。` });
      return;
    }

    const freq: FriendRequest = {
      id: `freq-${crypto.randomBytes(6).toString('hex')}`,
      fromUserId: storedUser.id,
      fromUserName: storedUser.name,
      fromUserEmail: storedUser.email,
      fromUserAvatarColor: storedUser.avatarColor,
      toUserId: targetUser.id,
      toUserName: targetUser.name,
      toUserEmail: targetUser.email,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    store.friendRequests.push(freq);
    saveStore(store);
    broadcastToUser(targetUser.id, { type: 'friend:updated', request: freq });
    res.status(201).json({ request: freq });
  });

  app.post('/api/friends/requests/:id/respond', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { action } = req.body as { action?: 'accept' | 'decline' };
    if (action !== 'accept' && action !== 'decline') {
      res.status(400).json({ error: '不正な操作です。' });
      return;
    }

    const store = loadStore();
    const freq = store.friendRequests.find(
      (r) => r.id === req.params.id && r.toUserId === user.id && r.status === 'pending',
    );
    if (!freq) {
      res.status(404).json({ error: '対象のフレンド申請が見つかりません。' });
      return;
    }

    const fromUser = store.users.find((u) => u.id === freq.fromUserId);
    const toUser = store.users.find((u) => u.id === freq.toUserId);

    freq.status = action === 'accept' ? 'accepted' : 'declined';
    if (action === 'accept' && fromUser && toUser) {
      if (!toUser.friendIds.includes(fromUser.id)) toUser.friendIds.push(fromUser.id);
      if (!fromUser.friendIds.includes(toUser.id)) fromUser.friendIds.push(toUser.id);
    }
    saveStore(store);
    broadcastToUser(freq.fromUserId, { type: 'friend:updated' });
    broadcastToUser(freq.toUserId, { type: 'friend:updated' });
    res.json({ request: freq });
  });

  app.delete('/api/friends/:friendId', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const storedUser = store.users.find((u) => u.id === user.id)!;
    const friendUser = store.users.find((u) => u.id === req.params.friendId);
    storedUser.friendIds = storedUser.friendIds.filter((id) => id !== req.params.friendId);
    if (friendUser) {
      friendUser.friendIds = friendUser.friendIds.filter((id) => id !== storedUser.id);
    }
    saveStore(store);
    broadcastToUser(storedUser.id, { type: 'friend:updated' });
    if (friendUser) {
      broadcastToUser(friendUser.id, { type: 'friend:updated' });
    }
    res.json({ removed: true });
  });

  // --- Friend Share Group Routes (Multi-group capable) ---
  app.post('/api/group/create', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { name, friendIds } = req.body as {
      name?: string;
      friendIds?: string[];
    };
    const cleanName = (name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'グループ名を入力してください。' });
      return;
    }

    const store = loadStore();
    const storedUser = store.users.find((u) => u.id === user.id)!;

    const groupId = `group-${crypto.randomBytes(6).toString('hex')}`;
    const members = [
      {
        id: storedUser.id,
        name: storedUser.name,
        email: storedUser.email,
        provider: storedUser.provider,
        avatarColor: storedUser.avatarColor,
      },
    ];

    const validFriendIds = Array.isArray(friendIds)
      ? friendIds.filter((fid) => storedUser.friendIds.includes(fid))
      : [];

    for (const fid of validFriendIds) {
      const friend = store.users.find((u) => u.id === fid);
      if (friend && !members.some((m) => m.id === friend.id)) {
        members.push({
          id: friend.id,
          name: friend.name,
          email: friend.email,
          provider: friend.provider,
          avatarColor: friend.avatarColor,
        });
        if (!friend.groupId) {
          friend.groupId = groupId;
        }
      }
    }

    const newGroup: FamilyGroup = {
      id: groupId,
      name: cleanName.slice(0, 60),
      inviteCode: createInviteCode(),
      createdBy: storedUser.id,
      members,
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
      createdAt: new Date().toISOString(),
    };

    storedUser.groupId = groupId;
    store.groups.push(newGroup);
    store.categories.push(...createDefaultCategories(groupId));
    appendChatMessage(store, {
      groupId,
      sender: storedUser,
      kind: 'system',
      text: `${storedUser.name} が共有グループ「${newGroup.name}」（${members.length}人）を作成しました。`,
    });
    saveStore(store);

    broadcastToGroupMembers(newGroup, { type: 'group:updated', groupId });
    res.json({ group: newGroup });
  });

  app.post('/api/group/switch', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { groupId } = req.body as { groupId?: string };
    const store = loadStore();
    const targetGroup = store.groups.find(
      (g) => g.id === groupId && g.members.some((m) => m.id === user.id),
    );
    if (!targetGroup) {
      res.status(404).json({ error: '指定されたグループが見つかりません。' });
      return;
    }
    const storedUser = store.users.find((u) => u.id === user.id)!;
    storedUser.groupId = targetGroup.id;
    saveStore(store);
    res.json({ group: targetGroup });
  });

  app.post('/api/group/add-friend', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.groupId) {
      res.status(400).json({ error: '先にグループを選択または作成してください。' });
      return;
    }
    const { friendId } = req.body as { friendId?: string };
    const store = loadStore();
    const storedUser = store.users.find((u) => u.id === user.id)!;
    const group = store.groups.find(
      (g) => g.id === storedUser.groupId && g.members.some((m) => m.id === storedUser.id),
    );
    if (!group) {
      res.status(404).json({ error: 'グループが見つかりません。' });
      return;
    }
    if (!friendId || !storedUser.friendIds.includes(friendId)) {
      res.status(403).json({ error: 'フレンド一覧のユーザーのみグループに追加できます。' });
      return;
    }
    const friend = store.users.find((u) => u.id === friendId);
    if (!friend) {
      res.status(404).json({ error: 'フレンドが見つかりません。' });
      return;
    }
    if (group.members.some((m) => m.id === friend.id)) {
      res.json({ group });
      return;
    }
    group.members.push({
      id: friend.id,
      name: friend.name,
      email: friend.email,
      provider: friend.provider,
      avatarColor: friend.avatarColor,
    });
    if (!friend.groupId) {
      friend.groupId = group.id;
    }
    const msg = appendChatMessage(store, {
      groupId: group.id,
      sender: storedUser,
      kind: 'system',
      text: `${storedUser.name} がフレンドの ${friend.name} さんをグループへ招待しました。`,
    });
    saveStore(store);
    broadcastToGroupMembers(group, { type: 'group:updated', groupId: group.id });
    broadcastToGroup(group.id, { type: 'chat:message', message: msg });
    res.json({ group });
  });

  app.post('/api/group/join', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { inviteCode } = req.body as { inviteCode?: string };
    const code = (inviteCode || '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ error: '招待コードを入力してください。' });
      return;
    }

    const store = loadStore();
    const targetGroup = store.groups.find((g) => g.inviteCode.toUpperCase() === code);
    if (!targetGroup) {
      res.status(404).json({ error: '招待コードに一致するグループが見つかりません。' });
      return;
    }

    const storedUser = store.users.find((u) => u.id === user.id)!;
    const alreadyMember = targetGroup.members.some((m) => m.id === storedUser.id);
    storedUser.groupId = targetGroup.id;
    if (!alreadyMember) {
      targetGroup.members.push({
        id: storedUser.id,
        name: storedUser.name,
        email: storedUser.email,
        provider: storedUser.provider,
        avatarColor: storedUser.avatarColor,
      });
      const msg = appendChatMessage(store, {
        groupId: targetGroup.id,
        sender: storedUser,
        kind: 'system',
        text: `${storedUser.name} さんがグループに参加しました。`,
      });
      saveStore(store);
      broadcastToGroup(targetGroup.id, { type: 'chat:message', message: msg });
    } else {
      saveStore(store);
    }

    broadcastToGroupMembers(targetGroup, {
      type: 'group:updated',
      groupId: targetGroup.id,
    });
    res.json({ group: targetGroup });
  });

  app.patch('/api/group/settings', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.groupId) {
      res.status(400).json({ error: '共有グループに所属していません。' });
      return;
    }
    const store = loadStore();
    const group = store.groups.find((g) => g.id === user.groupId);
    if (!group) {
      res.status(404).json({ error: 'グループが見つかりません。' });
      return;
    }

    const { name, baseCurrency, language, defaultSharing, defaultAlerts } = req.body as {
      name?: string;
      baseCurrency?: CurrencyCode;
      language?: AppLanguage;
      defaultSharing?: Partial<FamilyGroup['defaultSharing']>;
      defaultAlerts?: Partial<FamilyGroup['defaultAlerts']>;
    };

    if (typeof name === 'string' && name.trim()) {
      group.name = name.trim().slice(0, 60);
    }
    if (
      language === 'ja' ||
      language === 'en' ||
      language === 'zh' ||
      language === 'ko'
    ) {
      group.language = language;
    }
    if (
      baseCurrency &&
      SUPPORTED_CURRENCIES.includes(baseCurrency) &&
      baseCurrency !== group.baseCurrency
    ) {
      group.baseCurrency = baseCurrency;
      const newRates = await getRatesToBase(baseCurrency);
      for (const item of store.items) {
        if (item.groupId !== group.id) continue;
        const r = newRates[item.currency] || 1;
        item.exchangeRate = r;
        item.unitPrice = roundMoneyForCurrency(item.originalUnitPrice * r, baseCurrency);
        item.totalPrice = roundMoneyForCurrency(item.originalTotalPrice * r, baseCurrency);
      }
      for (const rcpt of store.receipts) {
        if (rcpt.groupId !== group.id) continue;
        const r = newRates[rcpt.currency] || 1;
        rcpt.exchangeRate = r;
        rcpt.totalAmount = roundMoneyForCurrency(rcpt.originalTotalAmount * r, baseCurrency);
      }
      for (const sb of store.splitBills) {
        if (sb.groupId !== group.id) continue;
        const r = newRates[sb.currency] || 1;
        sb.exchangeRate = r;
        sb.baseCurrencyTotal = roundMoneyForCurrency(sb.calculatedTotal * r, baseCurrency);
      }
    }
    if (defaultSharing) {
      for (const key of ['food', 'daily', 'ledger', 'receipt'] as const) {
        const val = defaultSharing[key];
        if (val === 'shared' || val === 'personal') {
          group.defaultSharing[key] = val;
        }
      }
    }
    if (defaultAlerts) {
      if (
        typeof defaultAlerts.foodExpiryDays === 'number' &&
        defaultAlerts.foodExpiryDays >= 0 &&
        defaultAlerts.foodExpiryDays <= 60
      ) {
        group.defaultAlerts.foodExpiryDays = Math.round(defaultAlerts.foodExpiryDays);
      }
      if (
        typeof defaultAlerts.dailyMinQty === 'number' &&
        defaultAlerts.dailyMinQty >= 0 &&
        defaultAlerts.dailyMinQty <= 50
      ) {
        group.defaultAlerts.dailyMinQty = roundQty(defaultAlerts.dailyMinQty);
      }
      if (typeof defaultAlerts.autoAddLowStock === 'boolean') {
        group.defaultAlerts.autoAddLowStock = defaultAlerts.autoAddLowStock;
      }
      if (
        typeof defaultAlerts.lowStockFoodQty === 'number' &&
        defaultAlerts.lowStockFoodQty >= 0 &&
        defaultAlerts.lowStockFoodQty <= 500
      ) {
        group.defaultAlerts.lowStockFoodQty = roundQty(defaultAlerts.lowStockFoodQty);
      }
    }

    saveStore(store);
    broadcastToGroupMembers(group, { type: 'group:updated', groupId: group.id });
    res.json({ group });
  });

  // --- Categories Routes ---
  app.post('/api/categories', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.groupId) {
      res.status(400).json({ error: 'グループが必要です。' });
      return;
    }
    const { name, kind, trackInventory, subcategories } = req.body as {
      name?: string;
      kind?: CategoryKind;
      trackInventory?: boolean;
      subcategories?: string[];
    };
    const cleanName = (name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'カテゴリ名を入力してください。' });
      return;
    }
    const validKind: CategoryKind =
      kind === 'food' || kind === 'daily' || kind === 'clothing' || kind === 'other'
        ? kind
        : 'other';

    const store = loadStore();
    const newCat: CategoryDef = {
      id: `cat-${crypto.randomBytes(6).toString('hex')}`,
      groupId: user.groupId,
      name: cleanName.slice(0, 30),
      kind: validKind,
      trackInventory: Boolean(trackInventory),
      subcategories: Array.isArray(subcategories)
        ? subcategories.map((s) => s.trim()).filter(Boolean)
        : ['その他'],
      isDefault: false,
    };
    store.categories.push(newCat);
    saveStore(store);
    res.status(201).json({ category: newCat });
  });

  app.patch('/api/categories/:id', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const cat = store.categories.find(
      (c) => c.id === req.params.id && c.groupId === user.groupId,
    );
    if (!cat) {
      res.status(404).json({ error: 'カテゴリが見つかりません。' });
      return;
    }
    const { name, trackInventory, subcategories } = req.body as {
      name?: string;
      trackInventory?: boolean;
      subcategories?: string[];
    };
    if (typeof name === 'string' && name.trim()) {
      cat.name = name.trim().slice(0, 30);
    }
    if (typeof trackInventory === 'boolean') {
      cat.trackInventory = trackInventory;
    }
    if (Array.isArray(subcategories)) {
      cat.subcategories = subcategories.map((s) => s.trim()).filter(Boolean);
    }
    saveStore(store);
    res.json({ category: cat });
  });

  app.delete('/api/categories/:id', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const idx = store.categories.findIndex(
      (c) => c.id === req.params.id && c.groupId === user.groupId,
    );
    if (idx === -1) {
      res.status(404).json({ error: 'カテゴリが見つかりません。' });
      return;
    }
    if (store.categories[idx].isDefault) {
      res.status(400).json({ error: '標準カテゴリは削除できません。名前やサブカテゴリの編集は可能です。' });
      return;
    }
    store.categories.splice(idx, 1);
    saveStore(store);
    res.json({ deleted: true });
  });

  // --- Curated Dataset Sample Receipts (isolated in ml/datasets/, never bundled in dist/) ---
  const DATASET_SAMPLE_CATALOG: (DatasetReceiptSample & { relPath: string })[] = [
    {
      id: 'ds-jp-supermarket',
      label: '実写: 日本スーパー (円)',
      shortLabel: '実写: スーパー(円)',
      dataset: 'IngCrowd/japanese-receipts-detailed',
      language: 'ja',
      currency: 'JPY',
      kind: 'receipt',
      fileName: 'receipt_supermarket_0014.jpg',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/japanese-receipts-detailed/images/receipt_supermarket_0014.jpg',
    },
    {
      id: 'ds-jp-convenience',
      label: '実写: 日本コンビニ (円)',
      shortLabel: '実写: コンビニ(円)',
      dataset: 'IngCrowd/japanese-receipts-detailed',
      language: 'ja',
      currency: 'JPY',
      kind: 'receipt',
      fileName: 'receipt_convenience_0004.jpg',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/japanese-receipts-detailed/images/receipt_convenience_0004.jpg',
    },
    {
      id: 'ds-jp-drugstore',
      label: '実写: ドラッグストア (円)',
      shortLabel: '実写: ドラッグ(円)',
      dataset: 'IngCrowd/japanese-receipts-detailed',
      language: 'ja',
      currency: 'JPY',
      kind: 'receipt',
      fileName: 'receipt_drugstore_0023.jpg',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/japanese-receipts-detailed/images/receipt_drugstore_0023.jpg',
    },
    {
      id: 'ds-jp-restaurant',
      label: '実写: 日本飲食店 (円)',
      shortLabel: '実写: 飲食店(円)',
      dataset: 'IngCrowd/japanese-receipts-detailed',
      language: 'ja',
      currency: 'JPY',
      kind: 'restaurant',
      fileName: 'receipt_restaurant_0042.jpg',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/japanese-receipts-detailed/images/receipt_restaurant_0042.jpg',
    },
    {
      id: 'ds-my-sroie',
      label: '実写: マレーシア (MYR)',
      shortLabel: '実写: マレーシア(RM)',
      dataset: 'urbikn/sroie-datasetv2',
      language: 'en',
      currency: 'MYR',
      kind: 'receipt',
      fileName: 'X51005230605.jpg',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/sroie-datasetv2/SROIE2019/test/img/X51005230605.jpg',
    },
    {
      id: 'ds-en-invoice',
      label: '実写: 英語領収書 (USD)',
      shortLabel: '実写: 英語領収書($)',
      dataset: 'mychen76/invoices-and-receipts_ocr_v1',
      language: 'en',
      currency: 'USD',
      kind: 'receipt',
      fileName: 'en_0000.jpg',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/invoices-receipts-en/images/en_0000.jpg',
    },
    {
      id: 'ds-cord-cafe',
      label: '実写: カフェ伝票 (CORD-v2)',
      shortLabel: '実写: カフェ(CORD)',
      dataset: 'naver-clova-ix/cord-v2',
      language: 'en',
      currency: 'JPY',
      kind: 'restaurant',
      fileName: 'validation_0001.jpg',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/cord-v2/images/validation_0001.jpg',
    },
    {
      id: 'ds-kr-receipt',
      label: '実写: 韓国レシート (KRW)',
      shortLabel: '実写: 韓国語(₩)',
      dataset: 'HumynLabs/Korean_Receipts_Dataset',
      language: 'ko',
      currency: 'KRW',
      kind: 'receipt',
      fileName: 'Kgen_Korean_Receipts_1005_1.JPEG',
      mimeType: 'image/jpeg',
      relPath: 'ml/datasets/korean-receipts/images/Kgen_Korean_Receipts_1005_1.JPEG',
    },
  ];

  app.get('/api/ocr/samples', authenticate, (_req: AuthedRequest, res) => {
    const available = DATASET_SAMPLE_CATALOG.filter((s) =>
      fs.existsSync(path.join(process.cwd(), s.relPath)),
    ).map(({ relPath: _rel, ...pub }) => pub);
    res.json({ samples: available });
  });

  app.get('/api/ocr/samples/:id', authenticate, (req: AuthedRequest, res) => {
    const entry = DATASET_SAMPLE_CATALOG.find((s) => s.id === req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'サンプルレシートが見つかりません。' });
      return;
    }
    const fullPath = path.join(process.cwd(), entry.relPath);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'サンプル画像ファイルがディスク上にありません。' });
      return;
    }
    const base64 = fs.readFileSync(fullPath).toString('base64');
    const { relPath: _rel, ...pub } = entry;
    res.json({
      ...pub,
      base64Data: `data:${entry.mimeType};base64,${base64}`,
    });
  });

  // --- OCR & Barcode Routes ---
  app.post('/api/ocr/receipt', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { files, ocrMode, ocrLang } = req.body as {
      files?: { fileName: string; mimeType: string; base64Data: string }[];
      ocrMode?: OcrMode;
      ocrLang?: OcrLanguage;
    };
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'レシート画像またはPDFを1つ以上選択してください。' });
      return;
    }
    if (files.length > 8) {
      res.status(400).json({ error: '一度に読み取れるのは最大8ファイルまでです。' });
      return;
    }
    for (const f of files) {
      if (!ALLOWED_MIME_TYPES.has(f.mimeType)) {
        res.status(400).json({
          error: `非対応のファイル形式です (${f.mimeType})。JPEG / PNG / WebP / PDF に対応しています。`,
        });
        return;
      }
    }

    const mode: OcrMode =
      ocrMode === 'hybrid' || ocrMode === 'ai' ? ocrMode : 'local';
    const lang: OcrLanguage =
      ocrLang === 'auto' ||
      ocrLang === 'ja' ||
      ocrLang === 'en' ||
      ocrLang === 'zh' ||
      ocrLang === 'ko'
        ? ocrLang
        : 'ja';

    const store = loadStore();
    const group = user.groupId
      ? store.groups.find((g) => g.id === user.groupId) || null
      : null;
    const categories = user.groupId
      ? store.categories.filter((c) => c.groupId === user.groupId)
      : createDefaultCategories('temp');

    // Save uploaded receipt files securely even if OCR later needs manual correction
    const savedFiles: ReceiptFileRef[] = files.map((f) => {
      const meta = saveUploadedFile({
        ownerId: user.id,
        groupId: user.groupId || user.id,
        fileName: f.fileName || 'receipt',
        mimeType: f.mimeType,
        base64Data: f.base64Data,
      });
      return {
        id: meta.id,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        size: meta.size,
      };
    });

    try {
      let extracted: ExtractedReceiptResult;
      let engineUsed:
        | 'local-tesseract'
        | 'local-pdf'
        | 'gemini-fallback'
        | 'gemini' = 'local-tesseract';
      let ocrConfidence: number | undefined;
      let ocrRawText: string | undefined;

      if (mode === 'ai') {
        extracted = await extractReceiptBatchWithGemini(files, categories);
        engineUsed = 'gemini';
      } else {
        const localRes = await extractReceiptBatchLocally(files, categories, lang);
        extracted = localRes;
        engineUsed = localRes.engineUsed;
        ocrConfidence = localRes.ocrConfidence;
        ocrRawText = localRes.ocrRawText;

        const needsFallback =
          mode === 'hybrid' &&
          hasGeminiApiKey() &&
          (localRes.items.length === 0 || (localRes.ocrConfidence ?? 0) < 42);

        if (needsFallback) {
          try {
            const aiRes = await extractReceiptBatchWithGemini(files, categories);
            if (aiRes.items.length > 0) {
              extracted = aiRes;
              engineUsed = 'gemini-fallback';
              extracted.warnings = [
                'ローカルOCRでの判読が難しかったため、AI補助で補完しました。',
                ...(aiRes.warnings || []),
              ];
            }
          } catch {
            // Keep local result if AI fallback fails
          }
        }
      }

      const draftItems: OcrDraftItem[] = extracted.items.map((raw, idx) => {
        const matchedCat =
          categories.find((c) => c.name === raw.categoryName) ||
          classifyItemMultilingual(raw.name, categories, extracted.storeName)
            .category;
        const matchedSub = matchedCat.subcategories.includes(raw.subcategory)
          ? raw.subcategory
          : matchedCat.subcategories[0] || '';

        const qty = Number(raw.quantity) > 0 ? Number(raw.quantity) : 1;
        const total = roundMoneyForCurrency(
          Math.max(0, Number(raw.totalPrice) || 0),
          extracted.currency,
        );
        const unitPrice =
          Number(raw.unitPrice) > 0
            ? roundMoneyForCurrency(Number(raw.unitPrice), extracted.currency)
            : qty > 0
              ? roundMoneyForCurrency(total / qty, extracted.currency)
              : total;

        return {
          tempId: `draft-${Date.now()}-${idx}`,
          name: (raw.name || '不明な品目').trim(),
          quantity: qty,
          unit: (raw.unit || '個').trim(),
          unitPrice,
          totalPrice: total,
          categoryId: matchedCat.id,
          subcategory: matchedSub,
          trackInventory: matchedCat.trackInventory,
          expirationDate: /^\d{4}-\d{2}-\d{2}$/.test(raw.expirationDate || '')
            ? raw.expirationDate
            : '',
          visibility: getDefaultVisibilityForKind(group, matchedCat.kind),
          confidence: raw.confidence || 'medium',
        };
      });

      res.json({
        storeName: extracted.storeName,
        purchaseDate: extracted.purchaseDate,
        currency: extracted.currency,
        totalAmount: extracted.totalAmount,
        items: draftItems,
        savedFiles,
        warnings: extracted.warnings,
        engineUsed,
        ocrConfidence,
        ocrRawText,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'レシートOCR処理に失敗しました。';
      res.status(502).json({
        error: message,
        savedFiles,
      });
    }
  });

  app.post('/api/ocr/restaurant', authenticate, async (req: AuthedRequest, res) => {
    const { files, ocrMode, ocrLang } = req.body as {
      files?: { fileName: string; mimeType: string; base64Data: string }[];
      ocrMode?: OcrMode;
      ocrLang?: OcrLanguage;
    };
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: '飲食店レシート画像を選択してください。' });
      return;
    }
    for (const f of files) {
      if (!ALLOWED_MIME_TYPES.has(f.mimeType)) {
        res.status(400).json({
          error: `非対応のファイル形式です (${f.mimeType})。`,
        });
        return;
      }
    }
    const mode: OcrMode =
      ocrMode === 'hybrid' || ocrMode === 'ai' ? ocrMode : 'local';
    const lang: OcrLanguage =
      ocrLang === 'auto' ||
      ocrLang === 'ja' ||
      ocrLang === 'en' ||
      ocrLang === 'zh' ||
      ocrLang === 'ko'
        ? ocrLang
        : 'ja';

    try {
      if (mode === 'ai') {
        const aiRes = await extractRestaurantBillWithGemini(files);
        res.json({ ...aiRes, engineUsed: 'gemini' });
        return;
      }
      const localRes = await extractRestaurantBillLocally(files, lang);
      if (
        mode === 'hybrid' &&
        hasGeminiApiKey() &&
        (localRes.items.length === 0 || (localRes.ocrConfidence ?? 0) < 42)
      ) {
        try {
          const aiRes = await extractRestaurantBillWithGemini(files);
          if (aiRes.items.length > 0) {
            res.json({ ...aiRes, engineUsed: 'gemini-fallback' });
            return;
          }
        } catch {
          // Keep local result
        }
      }
      res.json(localRes);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '飲食レシートのOCR読み取りに失敗しました。';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ocr/expiration', authenticate, async (req: AuthedRequest, res) => {
    const { file, ocrMode, ocrLang } = req.body as {
      file?: { fileName: string; mimeType: string; base64Data: string };
      ocrMode?: OcrMode;
      ocrLang?: OcrLanguage;
    };
    if (!file || !file.base64Data || !ALLOWED_MIME_TYPES.has(file.mimeType)) {
      res.status(400).json({ error: '有効な商品パッケージ画像を選択してください。' });
      return;
    }

    const mode: OcrMode =
      ocrMode === 'hybrid' || ocrMode === 'ai' ? ocrMode : 'local';
    const lang: OcrLanguage =
      ocrLang === 'auto' ||
      ocrLang === 'ja' ||
      ocrLang === 'en' ||
      ocrLang === 'zh' ||
      ocrLang === 'ko'
        ? ocrLang
        : 'ja';

    try {
      if (mode === 'ai') {
        const aiRes = await extractExpirationFromPackageWithGemini(file);
        res.json({ ...aiRes, engineUsed: 'gemini' });
        return;
      }
      const localRes = await extractExpirationLocally(file, lang);
      if (
        mode === 'hybrid' &&
        hasGeminiApiKey() &&
        !localRes.expirationDate
      ) {
        try {
          const aiRes = await extractExpirationFromPackageWithGemini(file);
          if (aiRes.expirationDate) {
            res.json({ ...aiRes, engineUsed: 'gemini-fallback' });
            return;
          }
        } catch {
          // Keep local result
        }
      }
      res.json(localRes);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '賞味期限の読み取りに失敗しました。';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/classify', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { itemName } = req.body as { itemName?: string };
    const store = loadStore();
    const categories = user.groupId
      ? store.categories.filter((c) => c.groupId === user.groupId)
      : createDefaultCategories('temp');
    const result = classifyItemMultilingual(itemName || '', categories);
    res.json({
      categoryId: result.category.id,
      subcategory: result.subcategory,
      trackInventory: result.category.trackInventory,
    });
  });

  app.get('/api/barcode/:code', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const code = (req.params.code || '').replace(/[^0-9]/g, '');
    if (!/^\d{8,14}$/.test(code)) {
      res.status(400).json({ error: 'バーコードは8〜14桁の数字で入力してください。' });
      return;
    }

    const store = loadStore();
    const categories = user.groupId
      ? store.categories.filter((c) => c.groupId === user.groupId)
      : createDefaultCategories('temp');

    // Also check if user already registered this barcode previously in their group!
    const existingItem = store.items.find(
      (i) => i.barcode === code && canAccessRecord(user, i),
    );
    if (existingItem) {
      res.json({
        found: true,
        barcode: code,
        productName: existingItem.itemName,
        categoryId: existingItem.categoryId,
        subcategory: existingItem.subcategory,
        unit: existingItem.unit,
        quantity: 1,
        trackInventory: existingItem.trackInventory,
        source: '家族の過去の登録履歴',
      });
      return;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const offRes = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`,
        {
          headers: { 'User-Agent': 'KurashikoInventoryMVP/1.0' },
          signal: controller.signal,
        },
      );
      clearTimeout(timeoutId);

      if (offRes.ok) {
        const data = (await offRes.json()) as {
          status?: number;
          product?: {
            product_name_ja?: string;
            product_name?: string;
            brands?: string;
            quantity?: string;
          };
        };
        if (data.status === 1 && data.product) {
          const name =
            data.product.product_name_ja ||
            data.product.product_name ||
            '';
          if (name) {
            const fullName = data.product.brands
              ? `${data.product.brands.split(',')[0]} ${name}`.trim()
              : name;
            const classified = classifyItemMultilingual(fullName, categories);
            res.json({
              found: true,
              barcode: code,
              productName: fullName,
              brand: data.product.brands,
              categoryId: classified.category.id,
              subcategory: classified.subcategory,
              unit: '個',
              quantity: 1,
              trackInventory: classified.category.trackInventory,
              source: 'Open Food Facts',
            });
            return;
          }
        }
      }
    } catch {
      // Network timeout or API unavailable -> fall through to not-found manual fallback
    }

    const defaultCat = categories[0];
    res.json({
      found: false,
      barcode: code,
      productName: '',
      categoryId: defaultCat?.id || '',
      subcategory: defaultCat?.subcategories[0] || '',
      unit: '個',
      quantity: 1,
      trackInventory: true,
      source: 'not_found',
    });
  });

  // --- Items & Receipts Batch Registration ---
  app.post('/api/items/batch', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.groupId) {
      res.status(400).json({ error: 'グループに所属してから登録してください。' });
      return;
    }
    const {
      storeName,
      purchaseDate,
      totalAmount,
      currency,
      exchangeRate,
      receiptVisibility,
      savedFiles,
      items,
    } = req.body as {
      storeName?: string;
      purchaseDate?: string;
      totalAmount?: number;
      currency?: CurrencyCode;
      exchangeRate?: number;
      receiptVisibility?: Visibility;
      savedFiles?: ReceiptFileRef[];
      items?: {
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
    };

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: '登録する品目を1件以上入力してください。' });
      return;
    }

    const store = loadStore();
    const group = store.groups.find((g) => g.id === user.groupId) || null;
    const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
    const txCurrency = normalizeCurrencyCode(currency || baseCurrency);
    const fxRates = await getRatesToBase(baseCurrency);
    const rate =
      typeof exchangeRate === 'number' && exchangeRate > 0
        ? exchangeRate
        : fxRates[txCurrency] || 1;

    const categories = store.categories.filter((c) => c.groupId === user.groupId);
    const nowIso = new Date().toISOString();
    const todayStr = nowIso.slice(0, 10);
    const baseDate =
      purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) ? purchaseDate : todayStr;

    const receiptId =
      (savedFiles && savedFiles.length > 0) || (storeName && storeName.trim())
        ? `rcpt-${crypto.randomBytes(6).toString('hex')}`
        : null;

    const createdItems: InventoryLot[] = [];

    for (const raw of items) {
      const itemName = (raw.itemName || '').trim();
      if (!itemName) continue;

      const cat =
        categories.find((c) => c.id === raw.categoryId) ||
        classifyItemMultilingual(itemName, categories, storeName).category;

      const qty = roundQty(Number(raw.quantity) > 0 ? Number(raw.quantity) : 1);
      const origTotal = roundMoneyForCurrency(
        Math.max(0, Number(raw.totalPrice) || 0),
        txCurrency,
      );
      const origUnitPrice =
        Number(raw.unitPrice) > 0
          ? roundMoneyForCurrency(Number(raw.unitPrice), txCurrency)
          : qty > 0
            ? roundMoneyForCurrency(origTotal / qty, txCurrency)
            : origTotal;
      const finalOrigTotal =
        origTotal > 0 ? origTotal : roundMoneyForCurrency(origUnitPrice * qty, txCurrency);

      const convertedUnitPrice = roundMoneyForCurrency(origUnitPrice * rate, baseCurrency);
      const convertedTotalPrice = roundMoneyForCurrency(finalOrigTotal * rate, baseCurrency);

      const itemDate =
        raw.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(raw.purchaseDate)
          ? raw.purchaseDate
          : baseDate;

      const expDate =
        raw.expirationDate && /^\d{4}-\d{2}-\d{2}$/.test(raw.expirationDate)
          ? raw.expirationDate
          : null;

      const visibility: Visibility =
        raw.visibility === 'personal' || raw.visibility === 'shared'
          ? raw.visibility
          : getDefaultVisibilityForKind(group, cat.kind);

      const newLot: InventoryLot = {
        id: `item-${crypto.randomBytes(6).toString('hex')}`,
        groupId: user.groupId,
        ownerId: user.id,
        ownerName: user.name,
        itemName: itemName.slice(0, 80),
        categoryId: cat.id,
        categoryName: cat.name,
        categoryKind: cat.kind,
        subcategory: raw.subcategory || cat.subcategories[0] || '',
        initialQuantity: qty,
        remainingQuantity: qty,
        unit: (raw.unit || '個').trim().slice(0, 16),
        unitPrice: convertedUnitPrice,
        totalPrice: convertedTotalPrice,
        currency: txCurrency,
        originalUnitPrice: origUnitPrice,
        originalTotalPrice: finalOrigTotal,
        exchangeRate: rate,
        purchaseDate: itemDate,
        expirationDate: expDate,
        visibility,
        alertThreshold:
          typeof raw.alertThreshold === 'number' ? raw.alertThreshold : null,
        receiptId,
        barcode: raw.barcode || null,
        trackInventory:
          typeof raw.trackInventory === 'boolean' ? raw.trackInventory : cat.trackInventory,
        usageHistory: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      createdItems.push(newLot);
      store.items.push(newLot);
      if (newLot.trackInventory || newLot.categoryKind === 'food' || newLot.categoryKind === 'daily') {
        recordPurchaseHistoryEvent(store, {
          groupId: newLot.groupId,
          ownerId: newLot.ownerId,
          itemName: newLot.itemName,
          quantity: newLot.initialQuantity,
          unit: newLot.unit,
          categoryKind: newLot.categoryKind,
          visibility: newLot.visibility,
          source: 'inventory',
          purchasedAt: newLot.purchaseDate,
        });
      }
    }

    if (createdItems.length === 0) {
      res.status(400).json({ error: '有効な品目名が入力されていません。' });
      return;
    }

    let createdReceipt: ReceiptRecord | null = null;
    if (receiptId) {
      const origReceiptTotal =
        Number(totalAmount) > 0
          ? roundMoneyForCurrency(Number(totalAmount), txCurrency)
          : roundMoneyForCurrency(
              createdItems.reduce((sum, i) => sum + i.originalTotalPrice, 0),
              txCurrency,
            );
      const convertedReceiptTotal = roundMoneyForCurrency(
        origReceiptTotal * rate,
        baseCurrency,
      );

      const rVis: Visibility =
        receiptVisibility === 'personal' || receiptVisibility === 'shared'
          ? receiptVisibility
          : group?.defaultSharing.receipt || 'shared';

      createdReceipt = {
        id: receiptId,
        groupId: user.groupId,
        ownerId: user.id,
        ownerName: user.name,
        storeName: (storeName || '').trim() || '手入力 / スキャン購入',
        purchaseDate: baseDate,
        totalAmount: convertedReceiptTotal,
        currency: txCurrency,
        originalTotalAmount: origReceiptTotal,
        exchangeRate: rate,
        visibility: rVis,
        files: Array.isArray(savedFiles) ? savedFiles : [],
        itemIds: createdItems.map((i) => i.id),
        createdAt: nowIso,
      };
      store.receipts.push(createdReceipt);
    }

    const sharedAdded = createdItems.filter((i) => i.visibility === 'shared');
    let addedChatMsg: GroupChatMessage | null = null;
    if (sharedAdded.length > 0 && user.groupId) {
      const previewNames = sharedAdded
        .slice(0, 3)
        .map((i) => i.itemName)
        .join('、');
      const extraCount =
        sharedAdded.length > 3 ? ` 他${sharedAdded.length - 3}件` : '';
      const storePrefix =
        storeName && storeName.trim() ? `${storeName.trim()} から` : '';
      addedChatMsg = appendChatMessage(store, {
        groupId: user.groupId,
        sender: user,
        kind: 'inventory_add',
        text: `${storePrefix}${sharedAdded.length}品を冷蔵庫・在庫に追加しました（${previewNames}${extraCount}）`,
        metadata: {
          itemNames: sharedAdded.map((i) => i.itemName),
          itemCount: sharedAdded.length,
          storeName: storeName?.trim() || undefined,
        },
      });
    }

    saveStore(store);
    if (user.groupId) {
      if (addedChatMsg) {
        broadcastToGroup(user.groupId, {
          type: 'chat:message',
          message: addedChatMsg,
        });
      }
      if (sharedAdded.length > 0) {
        broadcastToGroup(user.groupId, { type: 'inventory:updated' });
      }
    }
    res.status(201).json({ items: createdItems, receipt: createdReceipt });
  });

  // --- Split-Bill Calculation & Ledger Logging ---
  app.post('/api/split-bills', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.groupId) {
      res.status(400).json({ error: 'グループに所属してから保存してください。' });
      return;
    }

    const {
      title,
      date,
      currency,
      exchangeRate,
      receiptExpectedTotal,
      extraFee,
      roundingUnit,
      participants,
      sharedItems,
      personalItems,
      summaries,
      calculatedTotal,
      recordMode,
      recordParticipantId,
      visibility,
    } = req.body as Omit<
      SplitBillRecord,
      'id' | 'groupId' | 'ownerId' | 'ownerName' | 'baseCurrencyTotal' | 'recordedToLedger' | 'createdAt'
    > & {
      recordMode?: 'none' | 'my_share' | 'full_total';
      recordParticipantId?: string;
      visibility?: Visibility;
    };

    const store = loadStore();
    const group = store.groups.find((g) => g.id === user.groupId) || null;
    const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
    const txCurrency = normalizeCurrencyCode(currency || baseCurrency);
    const fxRates = await getRatesToBase(baseCurrency);
    const rate =
      typeof exchangeRate === 'number' && exchangeRate > 0
        ? exchangeRate
        : fxRates[txCurrency] || 1;

    const nowIso = new Date().toISOString();
    const safeDate =
      date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : nowIso.slice(0, 10);
    const baseCurrencyTotal = roundMoneyForCurrency(
      (Number(calculatedTotal) || 0) * rate,
      baseCurrency,
    );

    const record: SplitBillRecord = {
      id: `split-${crypto.randomBytes(6).toString('hex')}`,
      groupId: user.groupId,
      ownerId: user.id,
      ownerName: user.name,
      title: (title || '').trim() || '食事・割り勘',
      date: safeDate,
      currency: txCurrency,
      exchangeRate: rate,
      receiptExpectedTotal:
        typeof receiptExpectedTotal === 'number' ? receiptExpectedTotal : null,
      extraFee: Number(extraFee) || 0,
      roundingUnit: roundingUnit === 10 || roundingUnit === 100 ? roundingUnit : 1,
      participants: Array.isArray(participants) ? participants : [],
      sharedItems: Array.isArray(sharedItems) ? sharedItems : [],
      personalItems: Array.isArray(personalItems) ? personalItems : [],
      summaries: Array.isArray(summaries) ? summaries : [],
      calculatedTotal: Number(calculatedTotal) || 0,
      baseCurrencyTotal,
      recordedToLedger: Boolean(recordMode && recordMode !== 'none'),
      createdAt: nowIso,
    };

    store.splitBills.push(record);

    let createdLedgerItem: InventoryLot | null = null;
    if (recordMode && recordMode !== 'none') {
      const targetSummary =
        record.summaries.find((s) => s.participantId === recordParticipantId) ||
        record.summaries.find((s) => s.isPayer) ||
        record.summaries[0];

      const origAmount =
        recordMode === 'full_total'
          ? record.calculatedTotal
          : targetSummary?.roundedTotal || record.calculatedTotal;

      const convertedAmount = roundMoneyForCurrency(origAmount * rate, baseCurrency);

      const categories = store.categories.filter((c) => c.groupId === user.groupId);
      const diningCat =
        categories.find((c) => c.name.includes('外食')) ||
        categories.find((c) => c.kind === 'other') ||
        categories[0];

      const vis: Visibility =
        visibility === 'personal' || visibility === 'shared'
          ? visibility
          : group?.defaultSharing.ledger || 'shared';

      createdLedgerItem = {
        id: `item-${crypto.randomBytes(6).toString('hex')}`,
        groupId: user.groupId,
        ownerId: user.id,
        ownerName: user.name,
        itemName:
          recordMode === 'full_total'
            ? `${record.title}（立て替え全額）`
            : `${record.title}（割り勘・自分負担分）`,
        categoryId: diningCat.id,
        categoryName: diningCat.name,
        categoryKind: diningCat.kind,
        subcategory: diningCat.subcategories[0] || 'レストラン・居酒屋',
        initialQuantity: 1,
        remainingQuantity: 1,
        unit: '回',
        unitPrice: convertedAmount,
        totalPrice: convertedAmount,
        currency: txCurrency,
        originalUnitPrice: origAmount,
        originalTotalPrice: origAmount,
        exchangeRate: rate,
        purchaseDate: safeDate,
        expirationDate: null,
        visibility: vis,
        alertThreshold: null,
        receiptId: null,
        barcode: null,
        trackInventory: false,
        usageHistory: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      store.items.push(createdLedgerItem);
    }

    saveStore(store);
    res.status(201).json({ splitBill: record, ledgerItem: createdLedgerItem });
  });

  app.post('/api/items/:id/use', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { amount, note } = req.body as { amount?: number; note?: string };
    const deltaAmount = Number(amount);
    if (!Number.isFinite(deltaAmount) || deltaAmount === 0) {
      res.status(400).json({ error: '使用する数量を正しく指定してください。' });
      return;
    }

    const store = loadStore();
    const item = store.items.find((i) => i.id === req.params.id);
    if (!item || !canAccessRecord(user, item)) {
      res.status(404).json({ error: '対象の在庫アイテムが見つかりません。' });
      return;
    }

    const group = store.groups.find((g) => g.id === item.groupId) || null;
    const itemKey = normalizeItemKey(item.itemName);
    const beforePredictions = analyzeShoppingPredictions({
      store,
      user,
      group,
    });
    const hadPredictionBefore = beforePredictions.predictionNotifications.some(
      (p) =>
        p.visibility === item.visibility &&
        (p.itemId === item.id || normalizeItemKey(p.itemName) === itemKey),
    );

    // Positive amount passed -> consume (subtract); negative amount -> restock/undo
    const nextQty = roundQty(item.remainingQuantity - deltaAmount);
    const actualDelta =
      Math.round((nextQty - item.remainingQuantity) * 1000) / 1000;
    item.remainingQuantity = nextQty;
    item.updatedAt = new Date().toISOString();

    item.usageHistory.unshift({
      id: `log-${crypto.randomBytes(5).toString('hex')}`,
      userId: user.id,
      userName: user.name,
      delta: actualDelta,
      remainingAfter: nextQty,
      unit: item.unit,
      note: (note || '').trim().slice(0, 100) || (actualDelta < 0 ? '在庫を使用' : '残数を調整'),
      createdAt: item.updatedAt,
    });

    let usageChatMsg: GroupChatMessage | null = null;
    if (item.visibility === 'shared' && item.groupId) {
      const absDelta = Math.round(Math.abs(actualDelta) * 1000) / 1000;
      const actionLabel =
        actualDelta < 0
          ? nextQty <= 0
            ? '使い切りました'
            : '使用しました'
          : '戻しました（補充）';
      usageChatMsg = appendChatMessage(store, {
        groupId: item.groupId,
        sender: user,
        kind: 'inventory_use',
        text: `${item.itemName} を ${absDelta}${item.unit} ${actionLabel}（残り ${nextQty}${item.unit}）`,
        metadata: {
          itemNames: [item.itemName],
          delta: actualDelta,
          remainingAfter: nextQty,
          unit: item.unit,
          categoryKind: item.categoryKind,
        },
      });
    }

    // Auto-add to shopping list if stock dropped to low/empty
    let autoAddedShoppingItem: ShoppingListItem | null = null;
    let autoAddChatMsg: GroupChatMessage | null = null;
    if (actualDelta < 0) {
      const autoRes = evaluateAutoAddLowStockItem({
        store,
        lot: item,
        triggerUser: user,
        group,
      });
      autoAddedShoppingItem = autoRes.addedItem;
      if (autoAddedShoppingItem && item.visibility === 'shared' && item.groupId) {
        autoAddChatMsg = appendChatMessage(store, {
          groupId: item.groupId,
          sender: user,
          kind: 'shopping_update',
          text: `${item.itemName} の在庫が少なくなったため（残り ${autoRes.totalScopeStock}${item.unit}）、共有の買い物リストへ自動追加しました`,
          metadata: {
            itemNames: [item.itemName],
            remainingAfter: autoRes.totalScopeStock,
            unit: item.unit,
            categoryKind: item.categoryKind,
          },
        });
      }
    }

    // Also apply any permitted predictive auto-adds when stock enters due-soon range
    if (actualDelta < 0 && !autoAddedShoppingItem) {
      const predAdded = applyPermittedPredictiveAutoAdds({
        store,
        user,
        group,
      });
      const matched = predAdded.find(
        (p) =>
          p.visibility === item.visibility &&
          normalizeItemKey(p.itemName) === itemKey,
      );
      if (matched) {
        autoAddedShoppingItem = matched;
        if (matched.visibility === 'shared' && item.groupId) {
          autoAddChatMsg = appendChatMessage(store, {
            groupId: item.groupId,
            sender: user,
            kind: 'shopping_update',
            text: `${matched.itemName} の補充時期が近づいたため（予測許可ルール）、共有の買い物リストへ自動追加しました`,
            metadata: {
              itemNames: [matched.itemName],
              categoryKind: matched.categoryKind,
            },
          });
        }
      }
    }

    const afterPredictions = analyzeShoppingPredictions({
      store,
      user,
      group,
    });
    const triggeredPrediction =
      actualDelta < 0
        ? afterPredictions.predictionNotifications.find(
            (p) =>
              p.visibility === item.visibility &&
              (p.itemId === item.id || normalizeItemKey(p.itemName) === itemKey),
          ) || null
        : null;
    const isNewlyTriggeredPred = Boolean(triggeredPrediction && !hadPredictionBefore);

    saveStore(store);
    if (item.visibility === 'shared' && item.groupId) {
      if (usageChatMsg) {
        broadcastToGroup(item.groupId, {
          type: 'chat:message',
          message: usageChatMsg,
        });
      }
      if (autoAddChatMsg) {
        broadcastToGroup(item.groupId, {
          type: 'chat:message',
          message: autoAddChatMsg,
        });
      }
      if (autoAddedShoppingItem) {
        broadcastToGroup(item.groupId, {
          type: 'shopping:updated',
          item: autoAddedShoppingItem,
          autoAdded: true,
        });
      }
      if (isNewlyTriggeredPred && triggeredPrediction) {
        broadcastToGroup(item.groupId, {
          type: 'prediction:alert',
          notification: triggeredPrediction,
        });
      }
      broadcastToGroup(item.groupId, { type: 'inventory:updated' });
    } else {
      if (autoAddedShoppingItem) {
        broadcastToUser(item.ownerId, {
          type: 'shopping:updated',
          item: autoAddedShoppingItem,
          autoAdded: true,
        });
      }
      if (isNewlyTriggeredPred && triggeredPrediction) {
        broadcastToUser(item.ownerId, {
          type: 'prediction:alert',
          notification: triggeredPrediction,
        });
      }
    }
    res.json({
      item,
      autoAddedShoppingItem,
      triggeredPrediction: isNewlyTriggeredPred ? triggeredPrediction : null,
    });
  });

  app.patch('/api/items/:id', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const item = store.items.find((i) => i.id === req.params.id);
    if (!item || !canAccessRecord(user, item)) {
      res.status(404).json({ error: 'アイテムが見つかりません。' });
      return;
    }

    const {
      itemName,
      categoryId,
      subcategory,
      remainingQuantity,
      unit,
      unitPrice,
      totalPrice,
      expirationDate,
      visibility,
      alertThreshold,
      trackInventory,
    } = req.body as Partial<InventoryLot>;

    let qtyDecreased = false;
    if (typeof itemName === 'string' && itemName.trim()) {
      item.itemName = itemName.trim().slice(0, 80);
    }
    if (typeof categoryId === 'string') {
      const cat = store.categories.find(
        (c) => c.id === categoryId && c.groupId === item.groupId,
      );
      if (cat) {
        item.categoryId = cat.id;
        item.categoryName = cat.name;
        item.categoryKind = cat.kind;
      }
    }
    if (typeof subcategory === 'string') {
      item.subcategory = subcategory.trim();
    }
    if (typeof remainingQuantity === 'number' && remainingQuantity >= 0) {
      const next = roundQty(remainingQuantity);
      if (next !== item.remainingQuantity) {
        const diff = Math.round((next - item.remainingQuantity) * 1000) / 1000;
        if (diff < 0) qtyDecreased = true;
        item.usageHistory.unshift({
          id: `log-${crypto.randomBytes(5).toString('hex')}`,
          userId: user.id,
          userName: user.name,
          delta: diff,
          remainingAfter: next,
          unit: item.unit,
          note: '残数を直接編集',
          createdAt: new Date().toISOString(),
        });
        item.remainingQuantity = next;
      }
    }
    if (typeof unit === 'string' && unit.trim()) {
      item.unit = unit.trim().slice(0, 16);
    }
    if (typeof unitPrice === 'number' && unitPrice >= 0) {
      item.unitPrice = Math.round(unitPrice);
    }
    if (typeof totalPrice === 'number' && totalPrice >= 0) {
      item.totalPrice = Math.round(totalPrice);
    }
    if (expirationDate !== undefined) {
      item.expirationDate =
        expirationDate && /^\d{4}-\d{2}-\d{2}$/.test(expirationDate)
          ? expirationDate
          : null;
    }
    if (visibility === 'shared' || visibility === 'personal') {
      // Only owner can change personal <-> shared
      if (item.ownerId === user.id || item.visibility === 'shared') {
        item.visibility = visibility;
      }
    }
    if (alertThreshold === null || (typeof alertThreshold === 'number' && alertThreshold >= 0)) {
      item.alertThreshold = alertThreshold;
    }
    if (typeof trackInventory === 'boolean') {
      item.trackInventory = trackInventory;
    }
    item.updatedAt = new Date().toISOString();

    const group = store.groups.find((g) => g.id === item.groupId) || null;
    let autoAddedShoppingItem: ShoppingListItem | null = null;
    let autoAddChatMsg: GroupChatMessage | null = null;
    if (qtyDecreased) {
      const autoRes = evaluateAutoAddLowStockItem({
        store,
        lot: item,
        triggerUser: user,
        group,
      });
      autoAddedShoppingItem = autoRes.addedItem;
      if (autoAddedShoppingItem && item.visibility === 'shared' && item.groupId) {
        autoAddChatMsg = appendChatMessage(store, {
          groupId: item.groupId,
          sender: user,
          kind: 'shopping_update',
          text: `${item.itemName} の在庫が少なくなったため（残り ${autoRes.totalScopeStock}${item.unit}）、共有の買い物リストへ自動追加しました`,
          metadata: {
            itemNames: [item.itemName],
            remainingAfter: autoRes.totalScopeStock,
            unit: item.unit,
            categoryKind: item.categoryKind,
          },
        });
      }
    }

    saveStore(store);
    if (item.visibility === 'shared' && item.groupId) {
      if (autoAddChatMsg) {
        broadcastToGroup(item.groupId, {
          type: 'chat:message',
          message: autoAddChatMsg,
        });
      }
      if (autoAddedShoppingItem) {
        broadcastToGroup(item.groupId, {
          type: 'shopping:updated',
          item: autoAddedShoppingItem,
          autoAdded: true,
        });
      }
      broadcastToGroup(item.groupId, { type: 'inventory:updated' });
    } else if (autoAddedShoppingItem) {
      broadcastToUser(item.ownerId, {
        type: 'shopping:updated',
        item: autoAddedShoppingItem,
        autoAdded: true,
      });
    }
    res.json({ item, autoAddedShoppingItem });
  });

  app.delete('/api/items/:id', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const idx = store.items.findIndex((i) => i.id === req.params.id);
    if (idx === -1 || !canAccessRecord(user, store.items[idx])) {
      res.status(404).json({ error: 'アイテムが見つかりません。' });
      return;
    }
    store.items.splice(idx, 1);
    saveStore(store);
    res.json({ deleted: true });
  });

  app.patch('/api/receipts/:id/visibility', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { visibility } = req.body as { visibility?: Visibility };
    if (visibility !== 'shared' && visibility !== 'personal') {
      res.status(400).json({ error: '無効な共有設定です。' });
      return;
    }
    const store = loadStore();
    const receipt = store.receipts.find((r) => r.id === req.params.id);
    if (!receipt || !canAccessRecord(user, receipt)) {
      res.status(404).json({ error: 'レシートが見つかりません。' });
      return;
    }
    if (receipt.ownerId !== user.id && receipt.visibility === 'personal') {
      res.status(403).json({ error: '他人の本人用レシートは変更できません。' });
      return;
    }
    receipt.visibility = visibility;
    saveStore(store);
    res.json({ receipt });
  });

  app.get('/api/uploads/:fileId', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const meta = store.files.find((f) => f.id === req.params.fileId);
    if (!meta) {
      res.status(404).json({ error: 'ファイルが見つかりません。' });
      return;
    }
    // Check receipt visibility if linked to a receipt, otherwise owner check
    const linkedReceipt = store.receipts.find((r) =>
      r.files.some((rf) => rf.id === meta.id),
    );
    if (linkedReceipt) {
      if (!canAccessRecord(user, linkedReceipt)) {
        res.status(403).json({ error: 'このファイルへのアクセス権限がありません。' });
        return;
      }
    } else if (meta.ownerId !== user.id && meta.groupId !== user.groupId) {
      res.status(403).json({ error: 'このファイルへのアクセス権限がありません。' });
      return;
    }

    const safePath = resolveSafeUploadPath(meta.storedFileName);
    if (!safePath) {
      res.status(404).json({ error: 'ファイルが存在しません。' });
      return;
    }

    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(safePath);
  });

  // --- Group Chat Routes ---
  app.post('/api/chat/messages', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.groupId) {
      res.status(400).json({ error: 'グループに所属してからメッセージを送信してください。' });
      return;
    }
    const { text } = req.body as { text?: string };
    const cleanText = (text || '').trim();
    if (!cleanText) {
      res.status(400).json({ error: 'メッセージを入力してください。' });
      return;
    }
    const store = loadStore();
    const group = store.groups.find(
      (g) => g.id === user.groupId && g.members.some((m) => m.id === user.id),
    );
    if (!group) {
      res.status(403).json({ error: 'このグループのメンバーではありません。' });
      return;
    }

    const msg = appendChatMessage(store, {
      groupId: group.id,
      sender: user,
      kind: 'text',
      text: cleanText,
    });
    saveStore(store);
    broadcastToGroup(group.id, { type: 'chat:message', message: msg });
    res.status(201).json({ message: msg });
  });

  // --- Shopping List Routes (Personal & Shared) ---
  app.post('/api/shopping-list', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const {
      itemName,
      quantity,
      unit,
      categoryKind,
      note,
      visibility,
      sourceItemId,
      clientOffline,
      estimatedUnitPrice,
    } = req.body as {
      itemName?: string;
      quantity?: number;
      unit?: string;
      categoryKind?: CategoryKind;
      note?: string;
      visibility?: Visibility;
      sourceItemId?: string | null;
      clientOffline?: boolean;
      estimatedUnitPrice?: number | null;
    };
    const cleanName = (itemName || '').trim().slice(0, 80);
    if (!cleanName) {
      res.status(400).json({ error: '商品名を入力してください。' });
      return;
    }
    const vis: Visibility = visibility === 'personal' ? 'personal' : 'shared';
    if (vis === 'shared' && !user.groupId) {
      res.status(400).json({ error: 'グループ共有リストに追加するにはグループに所属してください。' });
      return;
    }

    const validKind: CategoryKind =
      categoryKind === 'food' ||
      categoryKind === 'daily' ||
      categoryKind === 'clothing' ||
      categoryKind === 'other'
        ? categoryKind
        : 'food';

    const store = loadStore();
    const group = user.groupId
      ? store.groups.find((g) => g.id === user.groupId) || null
      : null;
    const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
    const qty = roundQty(Number(quantity) > 0 ? Number(quantity) : 1);
    const cleanUnit = (unit || '個').trim().slice(0, 16) || '個';
    const nowIso = new Date().toISOString();

    let priceMeta;
    if (
      typeof estimatedUnitPrice === 'number' &&
      Number.isFinite(estimatedUnitPrice) &&
      estimatedUnitPrice >= 0
    ) {
      const unitP = roundMoneyForCurrency(estimatedUnitPrice, baseCurrency);
      priceMeta = {
        estimatedUnitPrice: unitP,
        estimatedTotalPrice: roundMoneyForCurrency(unitP * qty, baseCurrency),
        priceCurrency: baseCurrency,
        priceSource: 'manual' as const,
        priceBasisLabel: '手動入力',
        priceCheckedAt: nowIso,
      };
    } else {
      priceMeta = await estimateShoppingItemPrice({
        user,
        group,
        itemName: cleanName,
        quantity: qty,
        unit: cleanUnit,
        categoryKind: validKind,
        items: store.items,
        receipts: store.receipts,
        sourceItemId,
        clientOffline: Boolean(clientOffline),
      });
    }

    const newItem: ShoppingListItem = {
      id: `shop-${crypto.randomBytes(6).toString('hex')}`,
      groupId: user.groupId || user.id,
      ownerId: user.id,
      ownerName: user.name,
      itemName: cleanName,
      quantity: qty,
      unit: cleanUnit,
      categoryKind: validKind,
      note: (note || '').trim().slice(0, 140),
      visibility: vis,
      checked: false,
      checkedByUserId: null,
      checkedByUserName: null,
      checkedAt: null,
      sourceItemId: sourceItemId || null,
      estimatedUnitPrice: priceMeta.estimatedUnitPrice,
      estimatedTotalPrice: priceMeta.estimatedTotalPrice,
      priceCurrency: priceMeta.priceCurrency,
      priceSource: priceMeta.priceSource,
      priceBasisLabel: priceMeta.priceBasisLabel,
      priceCheckedAt: priceMeta.priceCheckedAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.shoppingList.unshift(newItem);
    saveStore(store);

    if (vis === 'shared' && user.groupId) {
      broadcastToGroup(user.groupId, { type: 'shopping:updated', item: newItem });
    } else {
      broadcastToUser(user.id, { type: 'shopping:updated', item: newItem });
    }
    res.status(201).json({ item: newItem });
  });

  app.patch('/api/shopping-list/:id', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const item = store.shoppingList.find((s) => s.id === req.params.id);
    if (!item || !canAccessShoppingItem(user, item)) {
      res.status(404).json({ error: '買い物リストの項目が見つかりません。' });
      return;
    }

    const group = user.groupId
      ? store.groups.find((g) => g.id === user.groupId) || null
      : null;
    const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';

    const {
      itemName,
      quantity,
      unit,
      categoryKind,
      note,
      checked,
      visibility,
      estimatedUnitPrice,
    } = req.body as Partial<ShoppingListItem>;

    let nameOrUnitChanged = false;
    let qtyChanged = false;

    if (typeof itemName === 'string' && itemName.trim()) {
      const nextName = itemName.trim().slice(0, 80);
      if (nextName !== item.itemName) {
        item.itemName = nextName;
        nameOrUnitChanged = true;
      }
    }
    if (typeof quantity === 'number' && quantity > 0) {
      const nextQty = roundQty(quantity);
      if (nextQty !== item.quantity) {
        item.quantity = nextQty;
        qtyChanged = true;
      }
    }
    if (typeof unit === 'string' && unit.trim()) {
      const nextUnit = unit.trim().slice(0, 16);
      if (nextUnit !== item.unit) {
        item.unit = nextUnit;
        nameOrUnitChanged = true;
      }
    }
    if (
      categoryKind === 'food' ||
      categoryKind === 'daily' ||
      categoryKind === 'clothing' ||
      categoryKind === 'other'
    ) {
      item.categoryKind = categoryKind;
    }
    if (typeof note === 'string') {
      item.note = note.trim().slice(0, 140);
    }
    const nowIso = new Date().toISOString();

    if (
      typeof estimatedUnitPrice === 'number' &&
      Number.isFinite(estimatedUnitPrice) &&
      estimatedUnitPrice >= 0
    ) {
      const unitP = roundMoneyForCurrency(estimatedUnitPrice, baseCurrency);
      item.estimatedUnitPrice = unitP;
      item.estimatedTotalPrice = roundMoneyForCurrency(unitP * item.quantity, baseCurrency);
      item.priceCurrency = baseCurrency;
      item.priceSource = 'manual';
      item.priceBasisLabel = '手動入力';
      item.priceCheckedAt = nowIso;
    } else if (nameOrUnitChanged) {
      const reestimated = await estimateShoppingItemPrice({
        user,
        group,
        itemName: item.itemName,
        quantity: item.quantity,
        unit: item.unit,
        categoryKind: item.categoryKind,
        items: store.items,
        receipts: store.receipts,
        sourceItemId: item.sourceItemId,
      });
      item.estimatedUnitPrice = reestimated.estimatedUnitPrice;
      item.estimatedTotalPrice = reestimated.estimatedTotalPrice;
      item.priceCurrency = reestimated.priceCurrency;
      item.priceSource = reestimated.priceSource;
      item.priceBasisLabel = reestimated.priceBasisLabel;
      item.priceCheckedAt = reestimated.priceCheckedAt;
    } else if (
      qtyChanged &&
      typeof item.estimatedUnitPrice === 'number' &&
      Number.isFinite(item.estimatedUnitPrice)
    ) {
      const cur = item.priceCurrency || baseCurrency;
      item.estimatedTotalPrice = roundMoneyForCurrency(
        item.estimatedUnitPrice * item.quantity,
        cur,
      );
    }

    if (typeof checked === 'boolean') {
      const wasChecked = item.checked;
      item.checked = checked;
      if (checked) {
        item.checkedByUserId = user.id;
        item.checkedByUserName = user.name;
        item.checkedAt = nowIso;
        if (!wasChecked) {
          recordPurchaseHistoryEvent(store, {
            groupId: item.groupId,
            ownerId: item.visibility === 'personal' ? item.ownerId : user.id,
            itemName: item.itemName,
            quantity: item.quantity,
            unit: item.unit,
            categoryKind: item.categoryKind,
            visibility: item.visibility,
            source: 'shopping_checked',
            shoppingItemId: item.id,
            purchasedAt: nowIso.slice(0, 10),
          });
        }
      } else {
        item.checkedByUserId = null;
        item.checkedByUserName = null;
        item.checkedAt = null;
      }
    }
    if (
      (visibility === 'shared' || visibility === 'personal') &&
      item.ownerId === user.id
    ) {
      if (visibility === 'shared' && user.groupId) {
        item.groupId = user.groupId;
        item.visibility = 'shared';
      } else if (visibility === 'personal') {
        item.visibility = 'personal';
      }
    }
    item.updatedAt = nowIso;
    saveStore(store);

    if (item.visibility === 'shared' && user.groupId) {
      broadcastToGroup(user.groupId, { type: 'shopping:updated', item });
    } else {
      broadcastToUser(item.ownerId, { type: 'shopping:updated', item });
    }
    res.json({ item });
  });

  app.post(
    '/api/shopping-list/estimate-prices',
    authenticate,
    async (req: AuthedRequest, res) => {
      const user = req.user!;
      const { ids, forceRefresh, clientOffline } = req.body as {
        ids?: string[];
        forceRefresh?: boolean;
        clientOffline?: boolean;
      };
      const store = loadStore();
      const group = user.groupId
        ? store.groups.find((g) => g.id === user.groupId) || null
        : null;

      const idFilter = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
      const targets = store.shoppingList.filter((s) => {
        if (!canAccessShoppingItem(user, s)) return false;
        if (idFilter) return idFilter.has(s.id);
        return (
          Boolean(forceRefresh) ||
          s.priceSource === 'unavailable' ||
          !s.priceSource ||
          s.estimatedTotalPrice == null
        );
      });

      const updatedItems: ShoppingListItem[] = [];
      for (let i = 0; i < targets.length; i += 3) {
        const batch = targets.slice(i, i + 3);
        await Promise.all(
          batch.map(async (item) => {
            const meta = await estimateShoppingItemPrice({
              user,
              group,
              itemName: item.itemName,
              quantity: item.quantity,
              unit: item.unit,
              categoryKind: item.categoryKind,
              items: store.items,
              receipts: store.receipts,
              sourceItemId: item.sourceItemId,
              clientOffline: Boolean(clientOffline),
            });
            item.estimatedUnitPrice = meta.estimatedUnitPrice;
            item.estimatedTotalPrice = meta.estimatedTotalPrice;
            item.priceCurrency = meta.priceCurrency;
            item.priceSource = meta.priceSource;
            item.priceBasisLabel = meta.priceBasisLabel;
            item.priceCheckedAt = meta.priceCheckedAt;
            item.updatedAt = meta.priceCheckedAt;
            updatedItems.push(item);
          }),
        );
      }

      if (updatedItems.length > 0) {
        saveStore(store);
        if (user.groupId) {
          broadcastToGroup(user.groupId, { type: 'shopping:updated' });
        } else {
          broadcastToUser(user.id, { type: 'shopping:updated' });
        }
      }

      res.json({ updatedItems });
    },
  );

  app.post(
    '/api/shopping-list/suggestions/dismiss',
    authenticate,
    (req: AuthedRequest, res) => {
      const user = req.user!;
      const { suggestionKey, lastPurchasedAt } = req.body as {
        suggestionKey?: string;
        lastPurchasedAt?: string;
      };
      if (!suggestionKey || !lastPurchasedAt) {
        res.status(400).json({ error: '見送り対象の情報が不足しています。' });
        return;
      }
      const store = loadStore();
      const already = store.dismissedSuggestions.some(
        (d) =>
          d.suggestionKey === suggestionKey &&
          d.userId === user.id &&
          d.lastPurchasedAt === lastPurchasedAt,
      );
      if (!already) {
        store.dismissedSuggestions.push({
          suggestionKey,
          userId: user.id,
          lastPurchasedAt,
          dismissedAt: new Date().toISOString(),
        });
        if (store.dismissedSuggestions.length > 500) {
          store.dismissedSuggestions = store.dismissedSuggestions.slice(-500);
        }
        saveStore(store);
      }
      res.json({ dismissed: true });
    },
  );

  app.post(
    '/api/shopping-list/predictions/auto-add-permission',
    authenticate,
    (req: AuthedRequest, res) => {
      const user = req.user!;
      const { rules } = req.body as {
        rules?: { suggestionKey: string; enabled: boolean }[];
      };
      if (!Array.isArray(rules) || rules.length === 0) {
        res.status(400).json({ error: '更新するルールを指定してください。' });
        return;
      }

      const store = loadStore();
      const group = user.groupId
        ? store.groups.find((g) => g.id === user.groupId) || null
        : null;
      const nowIso = new Date().toISOString();
      const newlyEnabledKeys: string[] = [];
      let updatedCount = 0;

      for (const r of rules) {
        if (!r || typeof r.suggestionKey !== 'string' || typeof r.enabled !== 'boolean') {
          continue;
        }
        const parts = r.suggestionKey.split('::');
        if (parts.length < 3) continue;
        const [vis, scopeId] = parts;
        if (vis === 'personal' && scopeId !== user.id) {
          res.status(403).json({ error: '他のユーザーの個人予測ルールは変更できません。' });
          return;
        }
        if (vis === 'shared' && (!user.groupId || scopeId !== user.groupId)) {
          res.status(403).json({ error: '所属グループ以外の共有予測ルールは変更できません。' });
          return;
        }

        const existing = store.predictiveAutoAddRules.find(
          (item) => item.suggestionKey === r.suggestionKey,
        );
        if (existing) {
          existing.enabled = r.enabled;
          existing.updatedBy = user.id;
          existing.updatedAt = nowIso;
        } else {
          store.predictiveAutoAddRules.push({
            suggestionKey: r.suggestionKey,
            enabled: r.enabled,
            updatedBy: user.id,
            updatedAt: nowIso,
          });
        }
        updatedCount += 1;
        if (r.enabled) {
          newlyEnabledKeys.push(r.suggestionKey);
        }
      }

      const autoAddedItems =
        newlyEnabledKeys.length > 0
          ? applyPermittedPredictiveAutoAdds({
              store,
              user,
              group,
              onlySuggestionKeys: newlyEnabledKeys,
            })
          : [];

      const sharedAdded = autoAddedItems.filter((i) => i.visibility === 'shared');
      let chatMsg: GroupChatMessage | null = null;
      if (sharedAdded.length > 0 && user.groupId) {
        const names = sharedAdded.map((i) => i.itemName).join('、');
        chatMsg = appendChatMessage(store, {
          groupId: user.groupId,
          sender: user,
          kind: 'shopping_update',
          text: `予測自動追加ルールにより ${names} を共有の買い物リストへ自動追加しました`,
          metadata: {
            itemNames: sharedAdded.map((i) => i.itemName),
            itemCount: sharedAdded.length,
          },
        });
      }

      saveStore(store);

      if (sharedAdded.length > 0 && user.groupId) {
        if (chatMsg) {
          broadcastToGroup(user.groupId, { type: 'chat:message', message: chatMsg });
        }
        broadcastToGroup(user.groupId, {
          type: 'shopping:updated',
          autoAdded: true,
          item: sharedAdded[0],
        });
      } else if (autoAddedItems.some((i) => i.visibility === 'personal')) {
        const personalFirst = autoAddedItems.find((i) => i.visibility === 'personal');
        broadcastToUser(user.id, {
          type: 'shopping:updated',
          autoAdded: true,
          item: personalFirst,
        });
      } else if (user.groupId) {
        broadcastToGroup(user.groupId, { type: 'shopping:updated' });
      }

      res.json({ updatedCount, autoAddedItems });
    },
  );

  app.delete('/api/shopping-list/:id', authenticate, (req: AuthedRequest, res) => {
    const user = req.user!;
    const store = loadStore();
    const idx = store.shoppingList.findIndex((s) => s.id === req.params.id);
    if (idx === -1 || !canAccessShoppingItem(user, store.shoppingList[idx])) {
      res.status(404).json({ error: '買い物リストの項目が見つかりません。' });
      return;
    }
    const [removed] = store.shoppingList.splice(idx, 1);
    saveStore(store);
    if (removed.visibility === 'shared' && user.groupId) {
      broadcastToGroup(user.groupId, { type: 'shopping:updated' });
    } else {
      broadcastToUser(user.id, { type: 'shopping:updated' });
    }
    res.json({ deleted: true });
  });

  app.post(
    '/api/shopping-list/move-checked-to-inventory',
    authenticate,
    async (req: AuthedRequest, res) => {
      const user = req.user!;
      if (!user.groupId) {
        res.status(400).json({ error: '在庫へ登録するにはグループを作成または参加してください。' });
        return;
      }
      const { ids } = req.body as { ids?: string[] };
      const store = loadStore();
      const group = store.groups.find((g) => g.id === user.groupId) || null;
      const baseCurrency: CurrencyCode = group?.baseCurrency || 'JPY';
      const categories = store.categories.filter((c) => c.groupId === user.groupId);

      const idFilter = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
      const targets = store.shoppingList.filter(
        (s) =>
          canAccessShoppingItem(user, s) &&
          s.checked &&
          (!idFilter || idFilter.has(s.id)),
      );

      if (targets.length === 0) {
        res.status(400).json({ error: '購入済みにチェックされた品目がありません。' });
        return;
      }

      const nowIso = new Date().toISOString();
      const todayStr = nowIso.slice(0, 10);
      const addedItems: InventoryLot[] = [];
      const movedIds: string[] = [];

      for (const s of targets) {
        const matchedCat =
          categories.find((c) => c.kind === s.categoryKind) ||
          classifyItemMultilingual(s.itemName, categories).category;
        const classified = classifyItemMultilingual(s.itemName, categories);

        const newLot: InventoryLot = {
          id: `item-${crypto.randomBytes(6).toString('hex')}`,
          groupId: user.groupId,
          ownerId: s.ownerId,
          ownerName: s.ownerId === user.id ? user.name : s.ownerName,
          itemName: s.itemName,
          categoryId: matchedCat.id,
          categoryName: matchedCat.name,
          categoryKind: matchedCat.kind,
          subcategory: classified.subcategory || matchedCat.subcategories[0] || '',
          initialQuantity: s.quantity,
          remainingQuantity: s.quantity,
          unit: s.unit,
          unitPrice: 0,
          totalPrice: 0,
          currency: baseCurrency,
          originalUnitPrice: 0,
          originalTotalPrice: 0,
          exchangeRate: 1,
          purchaseDate: todayStr,
          expirationDate: null,
          visibility: s.visibility,
          alertThreshold: null,
          receiptId: null,
          barcode: null,
          trackInventory: true,
          usageHistory: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.items.push(newLot);
        addedItems.push(newLot);
        movedIds.push(s.id);
        recordPurchaseHistoryEvent(store, {
          groupId: newLot.groupId,
          ownerId: newLot.ownerId,
          itemName: newLot.itemName,
          quantity: newLot.initialQuantity,
          unit: newLot.unit,
          categoryKind: newLot.categoryKind,
          visibility: newLot.visibility,
          source: 'shopping_checked',
          shoppingItemId: s.id,
          purchasedAt: todayStr,
        });
      }

      const movedSet = new Set(movedIds);
      store.shoppingList = store.shoppingList.filter((s) => !movedSet.has(s.id));

      const sharedAdded = addedItems.filter((i) => i.visibility === 'shared');
      let chatMsg: GroupChatMessage | null = null;
      if (sharedAdded.length > 0) {
        const namesSummary = sharedAdded
          .slice(0, 3)
          .map((i) => i.itemName)
          .join('、');
        const extra =
          sharedAdded.length > 3 ? ` 他${sharedAdded.length - 3}件` : '';
        chatMsg = appendChatMessage(store, {
          groupId: user.groupId,
          sender: user,
          kind: 'inventory_add',
          text: `買い物リストから${sharedAdded.length}品を購入し冷蔵庫・在庫に追加しました（${namesSummary}${extra}）`,
          metadata: {
            itemNames: sharedAdded.map((i) => i.itemName),
            itemCount: sharedAdded.length,
          },
        });
      }

      saveStore(store);
      if (chatMsg) {
        broadcastToGroup(user.groupId, { type: 'chat:message', message: chatMsg });
      }
      if (sharedAdded.length > 0) {
        broadcastToGroup(user.groupId, { type: 'inventory:updated' });
      }
      broadcastToGroup(user.groupId, { type: 'shopping:updated' });

      res.json({ addedItems, movedIds, chatMessage: chatMsg });
    },
  );

  // --- Expiring & Active Inventory Recipe Search (Multi-source + Translation) ---
  app.post('/api/recipes/search', authenticate, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { ingredients, cuisine, keyword, targetLanguage } = req.body as {
      ingredients?: string[];
      cuisine?: RecipeCuisineCode;
      keyword?: string;
      targetLanguage?: AppLanguage;
    };

    const store = loadStore();
    const group = user.groupId
      ? store.groups.find((g) => g.id === user.groupId) || null
      : null;

    const resolvedLang: AppLanguage =
      targetLanguage && ['ja', 'en', 'zh', 'ko'].includes(targetLanguage)
        ? targetLanguage
        : user.preferredLanguage || group?.language || 'ja';

    const visibleFoodItems = store.items.filter(
      (item) =>
        canAccessRecord(user, item) &&
        item.trackInventory &&
        item.categoryKind === 'food' &&
        item.remainingQuantity > 0,
    );

    const notifications = computeNotifications(visibleFoodItems, group);
    const expiringItemIdSet = new Set(
      notifications
        .filter((n) => n.type === 'expiry')
        .map((n) => n.itemId),
    );
    const expiringItemNames = Array.from(
      new Set(
        visibleFoodItems
          .filter((i) => expiringItemIdSet.has(i.id))
          .map((i) => i.itemName),
      ),
    );

    const selectedIngredients =
      Array.isArray(ingredients) && ingredients.length > 0
        ? ingredients.filter((x): x is string => typeof x === 'string')
        : expiringItemNames.length > 0
          ? expiringItemNames.slice(0, 2)
          : visibleFoodItems.slice(0, 2).map((i) => i.itemName);

    try {
      const result = await searchRecipesForInventory({
        ingredients: selectedIngredients,
        cuisine: cuisine || 'all',
        keyword: typeof keyword === 'string' ? keyword : undefined,
        targetLanguage: resolvedLang,
        inventoryItems: visibleFoodItems,
        expiringItemNames,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `レシピ検索に失敗しました: ${err.message}`
            : 'レシピ検索に失敗しました',
      });
    }
  });

  // --- Vite / Static Frontend ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      configFile: path.resolve(process.cwd(), 'web/vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Kurashiko server running on http://localhost:${PORT}`);
  });
}

startServer();
