import React, { useEffect, useRef, useState } from 'react';
import {
  Minus,
  PackagePlus,
  Send,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { api } from '../api';
import type {
  FamilyGroup,
  GroupChatMessage,
  UserProfile,
} from '../types';

interface GroupChatViewProps {
  user: UserProfile;
  group: FamilyGroup | null;
  groups: FamilyGroup[];
  messages: GroupChatMessage[];
  onRefresh: () => Promise<void>;
  onOpenFriendsSettings: () => void;
}

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('ja-JP', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const GroupChatView: React.FC<GroupChatViewProps> = ({
  user,
  group,
  groups,
  messages,
  onRefresh,
  onOpenFriendsSettings,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [addedFeedbackId, setAddedFeedbackId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, group?.id]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || !group) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await api.sendChatMessage(clean);
      setDraft('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '送信に失敗しました');
    } finally {
      setSending(false);
    }
  };

  const handleSwitchGroup = async (groupId: string) => {
    setErrorMsg(null);
    try {
      await api.switchGroup(groupId);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'グループ切替に失敗しました');
    }
  };

  const handleQuickAddShopping = async (msg: GroupChatMessage) => {
    const name = msg.metadata?.itemNames?.[0];
    if (!name) return;
    setErrorMsg(null);
    try {
      await api.addShoppingItem({
        itemName: name,
        quantity: 1,
        unit: msg.metadata?.unit === 'g' || msg.metadata?.unit === 'ml' ? '個' : msg.metadata?.unit || '個',
        categoryKind: msg.metadata?.categoryKind || 'food',
        note: 'チャット通知から補充登録',
        visibility: 'shared',
      });
      setAddedFeedbackId(msg.id);
      await onRefresh();
      setTimeout(() => setAddedFeedbackId(null), 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '買い物リスト追加に失敗しました');
    }
  };

  if (!group) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <Users className="w-9 h-9 text-slate-300 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">
          まだ共有グループがありません
        </h2>
        <p className="text-sm text-slate-600">
          フレンドを追加して共有グループ（例: 家族、ルームシェア）を作成すると、冷蔵庫への追加・使用通知がリアルタイムに届くグループチャットが利用できます。
        </p>
        <button
          type="button"
          onClick={onOpenFriendsSettings}
          className="mt-2 min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
        >
          フレンド・グループ管理を開く
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-14.5rem)] md:h-[calc(100vh-12rem)] min-h-[440px] bg-white border border-slate-200 rounded-2xl overflow-hidden">
      {/* Chat Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {group.name} チャット
            </h2>
            <p className="text-xs text-slate-500 truncate">
              {group.members.map((m) => m.name).join(' · ')}（{group.members.length}人）
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {groups.length > 1 && (
            <select
              value={group.id}
              onChange={(e) => handleSwitchGroup(e.target.value)}
              aria-label="アクティブグループ切替"
              className="min-h-[36px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.members.length}人)
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={onOpenFriendsSettings}
            className="min-h-[36px] px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
          >
            メンバー管理
          </button>
        </div>
      </div>

      {/* Info Notice on Privacy */}
      <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 text-[11px] text-slate-500 shrink-0">
        共有アイテムを冷蔵庫・在庫へ追加したり消費すると自動通知されます。「本人用（非公開）」の品目はここへ通知されません。
      </div>

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3 bg-slate-50/60">
        {messages.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            まだメッセージがありません。材料の使用や購入品の追加、会話がここに表示されます。
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.kind === 'system') {
              return (
                <div key={msg.id} className="flex justify-center">
                  <div className="px-3 py-1.5 bg-slate-200/70 text-slate-700 text-xs rounded-xl text-center">
                    {msg.text}
                    <span className="ml-2 text-[10px] text-slate-500 tabular-nums">
                      {formatMessageTime(msg.createdAt)}
                    </span>
                  </div>
                </div>
              );
            }

            if (msg.kind === 'inventory_add' || msg.kind === 'inventory_use') {
              const isAdd = msg.kind === 'inventory_add';
              const showAddShopping =
                !isAdd &&
                msg.metadata?.itemNames?.[0] &&
                (msg.metadata?.remainingAfter ?? 1) <= 1;

              return (
                <div
                  key={msg.id}
                  className={`border rounded-2xl p-3.5 flex items-start justify-between gap-3 ${
                    isAdd
                      ? 'bg-teal-50/70 border-teal-200'
                      : 'bg-amber-50/70 border-amber-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        isAdd
                          ? 'bg-teal-700 text-white'
                          : 'bg-amber-700 text-white'
                      }`}
                    >
                      {isAdd ? (
                        <PackagePlus className="w-4 h-4" />
                      ) : (
                        <Minus className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          {msg.senderName}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {isAdd ? '在庫に追加' : '材料・在庫を使用'}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 leading-snug">
                        {msg.text}
                      </p>
                    </div>
                  </div>

                  {showAddShopping && (
                    <button
                      type="button"
                      onClick={() => handleQuickAddShopping(msg)}
                      className="min-h-[34px] px-2.5 py-1 bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-medium rounded-lg inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>
                        {addedFeedbackId === msg.id
                          ? '追加済み'
                          : '買い物リストへ'}
                      </span>
                    </button>
                  )}
                </div>
              );
            }

            const isMine = msg.senderId === user.id;
            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 ${
                  isMine ? 'justify-end' : 'justify-start'
                }`}
              >
                {!isMine && (
                  <span
                    className="w-7 h-7 rounded-full text-white text-xs font-semibold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: msg.senderAvatarColor }}
                  >
                    {msg.senderName.slice(0, 1)}
                  </span>
                )}
                <div
                  className={`max-w-[78%] space-y-1 ${
                    isMine ? 'items-end flex flex-col' : ''
                  }`}
                >
                  {!isMine && (
                    <div className="text-[11px] text-slate-500 pl-1">
                      {msg.senderName}
                    </div>
                  )}
                  <div className="flex items-end gap-1.5">
                    {isMine && (
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    )}
                    <div
                      className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed break-words ${
                        isMine
                          ? 'bg-teal-700 text-white rounded-br-sm'
                          : 'bg-white border border-slate-200 text-slate-900 rounded-bl-sm'
                      }`}
                    >
                      {msg.text}
                    </div>
                    {!isMine && (
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {errorMsg && (
        <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-xs text-rose-800 shrink-0">
          {errorMsg}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="p-3 sm:p-4 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`${group.name}へメッセージを送る...`}
          className="flex-1 min-h-[44px] px-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
          <span>送信</span>
        </button>
      </form>
    </div>
  );
};
