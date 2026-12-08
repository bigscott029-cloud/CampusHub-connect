import { supabase } from "@/integrations/supabase/client";

const READ_CURSORS_PREFIX = "campushub:chat_read_cursors:";
const MANUAL_UNREAD_PREFIX = "campushub:chat_manual_unread:";

export const UNREAD_SYNC_EVENT = "campushub:unread-sync";

export const getReadCursors = (userId: string): Record<string, string> => {
  try {
    const raw = localStorage.getItem(`${READ_CURSORS_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const setReadCursor = (userId: string, conversationId: string, isoTimestamp: string) => {
  const current = getReadCursors(userId);
  const existing = current[conversationId];
  if (!existing || new Date(isoTimestamp).getTime() > new Date(existing).getTime()) {
    current[conversationId] = isoTimestamp;
    try {
      localStorage.setItem(`${READ_CURSORS_PREFIX}${userId}`, JSON.stringify(current));
    } catch {
      // ignore storage errors
    }
  }
  clearManualUnread(userId, conversationId);
};

export const getManualUnreadSet = (userId: string): Set<string> => {
  try {
    const raw = localStorage.getItem(`${MANUAL_UNREAD_PREFIX}${userId}`);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
};

export const markManualUnread = (userId: string, conversationId: string) => {
  const set = getManualUnreadSet(userId);
  set.add(conversationId);
  try {
    localStorage.setItem(`${MANUAL_UNREAD_PREFIX}${userId}`, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage errors
  }
  emitUnreadSync();
};

export const clearManualUnread = (userId: string, conversationId: string) => {
  const set = getManualUnreadSet(userId);
  if (!set.has(conversationId)) return;
  set.delete(conversationId);
  try {
    localStorage.setItem(`${MANUAL_UNREAD_PREFIX}${userId}`, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage errors
  }
};

export const emitUnreadSync = () => {
  window.dispatchEvent(new CustomEvent(UNREAD_SYNC_EVENT));
};

export interface UnreadMessageRow {
  conversation_id: string;
  created_at: string;
  is_read?: boolean | null;
}

/**
 * Counts unread incoming messages per conversation using both database `is_read`
 * and local read cursors (so read state updates instantaneously in real time).
 */
export const computeUnreadByConversation = (
  rows: UnreadMessageRow[],
  userId: string,
): { perChat: Map<string, number>; total: number } => {
  const cursors = getReadCursors(userId);
  const manualUnread = getManualUnreadSet(userId);
  const perChat = new Map<string, number>();

  for (const row of rows) {
    if (row.is_read) continue;
    const cursorIso = cursors[row.conversation_id];
    if (cursorIso && new Date(row.created_at).getTime() <= new Date(cursorIso).getTime()) {
      continue;
    }
    perChat.set(row.conversation_id, (perChat.get(row.conversation_id) || 0) + 1);
  }

  for (const convId of manualUnread) {
    if (!perChat.has(convId)) {
      perChat.set(convId, 1);
    }
  }

  let total = 0;
  perChat.forEach((count) => {
    total += count;
  });

  return { perChat, total };
};

export const fetchUnreadMessagesTotal = async (userId: string): Promise<number> => {
  const { data: conversations } = await supabase
    .from("conversations")
    .select("id")
    .or(`participant_1.eq.${userId},participant_2.eq.${userId}`);

  const ids = (conversations ?? []).map((c) => c.id);
  if (!ids.length) return 0;

  const { data: unreadRows } = await supabase
    .from("messages")
    .select("conversation_id, created_at, is_read")
    .in("conversation_id", ids)
    .neq("sender_id", userId)
    .eq("is_read", false);

  return computeUnreadByConversation(unreadRows ?? [], userId).total;
};

export const markConversationAsRead = async (
  userId: string,
  conversationId: string,
  latestIncomingIso?: string,
) => {
  const stamp = latestIncomingIso || new Date().toISOString();
  setReadCursor(userId, conversationId, stamp);
  emitUnreadSync();

  try {
    await supabase
      .from("messages")
      .update({
        is_read: true,
        viewed_at: new Date().toISOString(),
      })
      .eq("conversation_id", conversationId)
      .neq("sender_id", userId)
      .eq("is_read", false);
  } catch {
    // Local cursor already updated so UI stays accurate even before migration push
  }
};
