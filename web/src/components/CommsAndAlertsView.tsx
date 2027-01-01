import React, { useEffect, useState } from 'react';
import { Bell, MessageCircle } from 'lucide-react';
import { getMessages } from '../i18n';
import type {
  AppLanguage,
  CategoryDef,
  FamilyGroup,
  FriendRequest,
  FriendSummary,
  GroupChatMessage,
  InventoryLot,
  NotificationItem,
  ReceiptRecord,
  UserProfile,
} from '../../../core/types';
import { AlertsAndSettingsView } from './AlertsAndSettingsView';
import { GroupChatView } from './GroupChatView';

interface CommsAndAlertsViewProps {
  appLanguage: AppLanguage;
  user: UserProfile;
  group: FamilyGroup | null;
  groups: FamilyGroup[];
  friends: FriendSummary[];
  incomingFriendRequests: FriendRequest[];
  outgoingFriendRequests: FriendRequest[];
  categories: CategoryDef[];
  items: InventoryLot[];
  receipts: ReceiptRecord[];
  notifications: NotificationItem[];
  chatMessages: GroupChatMessage[];
  unreadChatCount: number;
  syncedAt: string;
  initialSubTab?: 'chat' | 'alerts';
  isMobileTyping?: boolean;
  onChatComposerFocusChange?: (focused: boolean) => void;
  onSubTabChange?: (sub: 'chat' | 'alerts') => void;
  onRefresh: () => Promise<void>;
  onSwitchUser: (user: UserProfile) => void;
  onOpenFriendsSettings: () => void;
}

export const CommsAndAlertsView: React.FC<CommsAndAlertsViewProps> = ({
  appLanguage,
  user,
  group,
  groups,
  friends,
  incomingFriendRequests,
  outgoingFriendRequests,
  categories,
  items,
  receipts,
  notifications,
  chatMessages,
  unreadChatCount,
  syncedAt,
  initialSubTab = 'chat',
  isMobileTyping = false,
  onChatComposerFocusChange,
  onSubTabChange,
  onRefresh,
  onSwitchUser,
  onOpenFriendsSettings,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'chat' | 'alerts'>(
    initialSubTab,
  );
  const t = getMessages(appLanguage);

  useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab]);

  const selectSubTab = (next: 'chat' | 'alerts') => {
    setActiveSubTab(next);
    onSubTabChange?.(next);
    if (next !== 'chat') {
      onChatComposerFocusChange?.(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full bg-white">
      {/* Slim Sub-Navigation Bar (collapses during mobile chat typing to pack upward) */}
      {!(isMobileTyping && activeSubTab === 'chat') && (
        <div className="px-3 sm:px-6 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-3 min-w-0">
            <h1 className="text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">
              {t.navComms}
            </h1>
            <span className="text-xs text-slate-500 truncate">
              {t.commsSubtitle}
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => selectSubTab('chat')}
              className={`flex-1 sm:flex-initial min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeSubTab === 'chat'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t.subChat}
                {unreadChatCount > 0 ? ` (${unreadChatCount})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => selectSubTab('alerts')}
              className={`flex-1 sm:flex-initial min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activeSubTab === 'alerts'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t.subAlerts} ({notifications.length})
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Content Area */}
      {activeSubTab === 'chat' ? (
        <div className="flex-1 min-h-0 flex flex-col w-full">
          <GroupChatView
            appLanguage={appLanguage}
            user={user}
            group={group}
            groups={groups}
            messages={chatMessages}
            isMobileTyping={isMobileTyping}
            onComposerFocusChange={onChatComposerFocusChange}
            onRefresh={onRefresh}
            onOpenFriendsSettings={onOpenFriendsSettings}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 px-4 sm:px-6 py-5 pb-12">
          <div className="max-w-5xl mx-auto w-full">
            <AlertsAndSettingsView
              mode="alerts"
              appLanguage={appLanguage}
              user={user}
              group={group}
              groups={groups}
              friends={friends}
              incomingFriendRequests={incomingFriendRequests}
              outgoingFriendRequests={outgoingFriendRequests}
              categories={categories}
              items={items}
              receipts={receipts}
              notifications={notifications}
              syncedAt={syncedAt}
              onRefresh={onRefresh}
              onSwitchUser={onSwitchUser}
            />
          </div>
        </div>
      )}
    </div>
  );
};
