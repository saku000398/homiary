import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Minus,
  PackagePlus,
  Send,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { getMessages } from '../i18n';
import type {
  AppLanguage,
  FamilyGroup,
  GroupChatMessage,
  UserProfile,
} from '../../../core/types';

interface GroupChatViewProps {
  appLanguage?: AppLanguage;
  user: UserProfile;
  group: FamilyGroup | null;
  groups: FamilyGroup[];
  messages: GroupChatMessage[];
  isMobileTyping?: boolean;
  onComposerFocusChange?: (focused: boolean) => void;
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
  appLanguage,
  user,
  group,
  groups,
  messages,
  isMobileTyping = false,
  onComposerFocusChange,
  onRefresh,
  onOpenFriendsSettings,
}) => {
  const t = getMessages(appLanguage || group?.language);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [addedFeedbackId, setAddedFeedbackId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const streamRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const scrollStreamToBottom = useCallback((smooth = false) => {
    const el = streamRef.current;
    if (!el) return;
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollStreamToBottom(true);
  }, [messages.length, group?.id, scrollStreamToBottom]);

  useEffect(() => {
    if (!isMobileTyping) return;
    const raf = requestAnimationFrame(() => {
      scrollStreamToBottom(false);
    });
    const timer = setTimeout(() => {
      scrollStreamToBottom(false);
    }, 180);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [isMobileTyping, draft, scrollStreamToBottom]);

  // Auto-size textarea cleanly so multi-line typed text stays visible
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 112);
    el.style.height = `${Math.max(42, nextHeight)}px`;
  }, [draft]);

  const submitMessage = async () => {
    const clean = draft.trim();
    if (!clean || !group || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await api.sendChatMessage(clean);
      setDraft('');
      await onRefresh();
      requestAnimationFrame(() => scrollStreamToBottom(true));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '送信に失敗しました');
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitMessage();
  };

  const handleComposerKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      e.nativeEvent.keyCode !== 229
    ) {
      e.preventDefault();
      submitMessage();
    }
  };

  const handleDismissMobileKeyboard = () => {
    onComposerFocusChange?.(false);
    textareaRef.current?.blur();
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
        unit:
          msg.metadata?.unit === 'g' || msg.metadata?.unit === 'ml'
            ? '個'
            : msg.metadata?.unit || '個',
        categoryKind: msg.metadata?.categoryKind || 'food',
        note: 'チャット通知から補充登録',
        visibility: 'shared',
      });
      setAddedFeedbackId(msg.id);
      await onRefresh();
      setTimeout(() => setAddedFeedbackId(null), 2500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '買い物リスト追加に失敗しました',
      );
    }
  };

  if (!group) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 bg-slate-50">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <Users className="w-9 h-9 text-slate-300 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">
            {t.chatNoGroupTitle}
          </h2>
          <p className="text-sm text-slate-600">{t.chatNoGroupDesc}</p>
          <button
            type="button"
            onClick={onOpenFriendsSettings}
            className="mt-2 min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            {t.chatNoGroupBtn}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full flex-1 min-h-0 flex flex-col bg-white overflow-hidden">
      {/* Chat Header (ultra-compact while typing on mobile to pack upward) */}
      <div
        className={`border-b border-slate-200 flex items-center justify-between gap-2 bg-white shrink-0 ${
          isMobileTyping ? 'px-3 py-1.5' : 'px-3 sm:px-6 py-2.5 sm:py-3'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {!isMobileTyping && (
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          )}
          <div className="min-w-0">
            <h2
              className={`font-bold text-slate-900 truncate ${
                isMobileTyping ? 'text-sm' : 'text-sm sm:text-base'
              }`}
            >
              {group.name} {t.chatHeaderSuffix}
              {isMobileTyping && (
                <span className="ml-1.5 text-xs font-normal text-slate-500">
                  ({group.members.length}
                  {t.chatMembersUnit})
                </span>
              )}
            </h2>
            {!isMobileTyping && (
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                {group.members.map((m) => m.name).join(' · ')} (
                {group.members.length} {t.chatMembersUnit})
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isMobileTyping ? (
            <button
              type="button"
              onClick={handleDismissMobileKeyboard}
              className="min-h-[34px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>{t.closeLabel}</span>
            </button>
          ) : (
            <>
              {groups.length > 1 && (
                <select
                  value={group.id}
                  onChange={(e) => handleSwitchGroup(e.target.value)}
                  aria-label={group.name}
                  className="min-h-[36px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 max-w-[130px] sm:max-w-none"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.members.length})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={onOpenFriendsSettings}
                className="min-h-[36px] px-2.5 sm:px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
              >
                {t.chatManageMembersBtn}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Full-Height Message Stream */}
      <div
        ref={streamRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-6 lg:px-8 py-3 sm:py-4 space-y-3 bg-slate-50/70"
      >
        {/* Privacy Notice tucked cleanly inside stream so it doesn't shrink keyboard viewport */}
        <div className="text-[11px] text-slate-500 text-center bg-white/90 border border-slate-200/80 rounded-xl px-3 py-1.5 mx-auto max-w-2xl">
          {t.chatPrivacyNotice}
        </div>

        {messages.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            {t.chatEmpty}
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
                  className={`border rounded-2xl p-3 sm:p-3.5 flex items-start justify-between gap-3 ${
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
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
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
                      <p className="text-sm text-slate-800 leading-snug break-words">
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
                          ? t.alertsAdded
                          : t.dashboardGoShoppingList}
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
                  className={`max-w-[78%] lg:max-w-[65%] space-y-1 ${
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
      </div>

      {errorMsg && (
        <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-xs text-rose-800 shrink-0">
          {errorMsg}
        </div>
      )}

      {/* Composer: auto-growing textarea (16px on mobile to prevent iOS zoom & show full typed text) */}
      <form
        onSubmit={handleSend}
        className={`bg-white border-t border-slate-200 flex items-end gap-2 shrink-0 ${
          isMobileTyping
            ? 'px-2.5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]'
            : 'p-2.5 sm:px-6 sm:py-3.5'
        }`}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleComposerKeyDown}
          onFocus={() => {
            onComposerFocusChange?.(true);
            requestAnimationFrame(() => scrollStreamToBottom(false));
          }}
          onBlur={() => {
            onComposerFocusChange?.(false);
          }}
          enterKeyHint="send"
          placeholder={`${group.name}${t.chatInputPlaceholderSuffix}`}
          className="flex-1 min-h-[42px] max-h-28 px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-base sm:text-sm leading-snug resize-none overflow-y-auto focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
        />
        <button
          type="submit"
          onPointerDown={(e) => e.preventDefault()}
          disabled={sending || !draft.trim()}
          className="min-h-[42px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Send className="w-4 h-4" />
          <span>{t.chatSendBtn}</span>
        </button>
      </form>
    </div>
  );
};
