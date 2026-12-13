import { useEffect, useMemo, useRef, useState } from "react";
import EmojiPicker from "emoji-picker-react";
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Copy,
  CornerDownRight,
  CornerUpLeft,
  Eye,
  Forward,
  Image as ImageIcon,
  Info,
  Loader2,
  Paperclip,
  Pencil,
  Pin,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import {
  ConversationView,
  MessageView,
  formatClockTime,
  formatDateDivider,
  formatMessagePreview,
  parseChatMessage,
} from "@/components/messages/chatTypes";

interface TelegramChatViewProps {
  conversation: ConversationView;
  conversations: ConversationView[];
  messages: MessageView[];
  currentUserId: string;
  chatStyle: "telegram" | "whatsapp" | "snapchat";
  isBlocked: boolean;
  disappearingEnabled: boolean;
  viewOnce: boolean;
  newMessage: string;
  isSending: boolean;
  onChangeNewMessage: (val: string) => void;
  onToggleViewOnce: () => void;
  onSendMessage: (opts?: {
    replyTo?: MessageView | null;
    mediaUrl?: string | null;
    mediaKind?: "image" | "video" | null;
  }) => Promise<void> | void;
  onEditMessage: (messageId: string, newContent: string) => Promise<void> | void;
  onDeleteMessage: (messageId: string) => Promise<void> | void;
  onForwardMessage: (message: MessageView, targetConversationId: string) => Promise<void> | void;
  onMarkViewOnceOpened: (messageId: string) => Promise<void> | void;
  onUnblock: () => void;
  onOpenProfile: () => void;
  onExitChat: () => void;
}

const REACTION_EMOJIS = ["❤️", "👍", "🔥", "😂", "😮", "😢", "👏"];

type ReactionMap = Record<string, Record<string, string[]>>; // msgId -> emoji -> userIds

const REACTIONS_KEY_PREFIX = "campushub:chat_reactions:";
const PINNED_KEY_PREFIX = "campushub:chat_pinned:";

export const TelegramChatView = ({
  conversation,
  conversations,
  messages,
  currentUserId,
  chatStyle,
  isBlocked,
  disappearingEnabled,
  viewOnce,
  newMessage,
  isSending,
  onChangeNewMessage,
  onToggleViewOnce,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onForwardMessage,
  onMarkViewOnceOpened,
  onUnblock,
  onOpenProfile,
  onExitChat,
}: TelegramChatViewProps) => {
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<MessageView | null>(null);
  const [editingTarget, setEditingTarget] = useState<MessageView | null>(null);
  const [activeBubbleMenuId, setActiveBubbleMenuId] = useState<string | null>(null);
  const [forwardTarget, setForwardTarget] = useState<MessageView | null>(null);
  const [forwardSearch, setForwardSearch] = useState("");
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [viewOnceModalMsg, setViewOnceModalMsg] = useState<MessageView | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [pendingMedia, setPendingMedia] = useState<{ url: string; kind: "image" | "video" } | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  // Per-chat reactions & pinned message ID
  const [reactions, setReactions] = useState<ReactionMap>(() => {
    try {
      const raw = localStorage.getItem(`${REACTIONS_KEY_PREFIX}${conversation.id}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [pinnedMsgId, setPinnedMsgId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`${PINNED_KEY_PREFIX}${conversation.id}`);
    } catch {
      return null;
    }
  });

  // Swipe-right to exit chat (Telegram iOS)
  const [chatExitOffset, setChatExitOffset] = useState(0);
  const chatSwipeRef = useRef<{ x: number; y: number } | null>(null);

  // Swipe-bubble-to-reply state (synchronous refs prevent missed flicks & accidental menu opens)
  const [swipingBubbleId, setSwipingBubbleId] = useState<string | null>(null);
  const [bubbleSwipeX, setBubbleSwipeX] = useState(0);
  const bubbleTouchRef = useRef<{ x: number; y: number; msg: MessageView; locked: "h" | "v" | null } | null>(null);
  const bubbleSwipeXRef = useRef(0);
  const suppressBubbleClickRef = useRef(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Load reactions/pinned when conversation switches
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${REACTIONS_KEY_PREFIX}${conversation.id}`);
      setReactions(raw ? JSON.parse(raw) : {});
      setPinnedMsgId(localStorage.getItem(`${PINNED_KEY_PREFIX}${conversation.id}`));
    } catch {
      setReactions({});
      setPinnedMsgId(null);
    }
    setReplyTarget(null);
    setEditingTarget(null);
    setActiveBubbleMenuId(null);
  }, [conversation.id]);

  // Realtime Broadcast channel for instant live reactions & pins between participants
  useEffect(() => {
    const channel = supabase
      .channel(`chat-meta-${conversation.id}`)
      .on("broadcast", { event: "reaction" }, ({ payload }) => {
        if (!payload?.messageId || !payload?.nextMap) return;
        setReactions((prev) => {
          const updated = { ...prev, [payload.messageId]: payload.nextMap };
          try {
            localStorage.setItem(`${REACTIONS_KEY_PREFIX}${conversation.id}`, JSON.stringify(updated));
          } catch {
            // ignore
          }
          return updated;
        });
      })
      .on("broadcast", { event: "pin" }, ({ payload }) => {
        const nextPin = payload?.messageId ?? null;
        setPinnedMsgId(nextPin);
        try {
          if (nextPin) localStorage.setItem(`${PINNED_KEY_PREFIX}${conversation.id}`, nextPin);
          else localStorage.removeItem(`${PINNED_KEY_PREFIX}${conversation.id}`);
        } catch {
          // ignore
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversation.id]);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, conversation.id]);

  const filteredMessages = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => m.content.toLowerCase().includes(q));
  }, [messages, chatSearchQuery]);

  const pinnedMessage = useMemo(
    () => (pinnedMsgId ? messages.find((m) => m.id === pinnedMsgId) ?? null : null),
    [messages, pinnedMsgId],
  );

  const toggleReaction = (messageId: string, emoji: string) => {
    const msgReactions = { ...(reactions[messageId] || {}) };
    const usersForEmoji = new Set(msgReactions[emoji] || []);

    if (usersForEmoji.has(currentUserId)) {
      usersForEmoji.delete(currentUserId);
    } else {
      usersForEmoji.add(currentUserId);
    }

    if (usersForEmoji.size === 0) {
      delete msgReactions[emoji];
    } else {
      msgReactions[emoji] = Array.from(usersForEmoji);
    }

    const updated = { ...reactions, [messageId]: msgReactions };
    setReactions(updated);
    setActiveBubbleMenuId(null);

    try {
      localStorage.setItem(`${REACTIONS_KEY_PREFIX}${conversation.id}`, JSON.stringify(updated));
    } catch {
      // ignore
    }

    supabase.channel(`chat-meta-${conversation.id}`).send({
      type: "broadcast",
      event: "reaction",
      payload: { messageId, nextMap: msgReactions },
    });
  };

  const togglePinMessage = (message: MessageView) => {
    const nextPin = pinnedMsgId === message.id ? null : message.id;
    setPinnedMsgId(nextPin);
    setActiveBubbleMenuId(null);

    try {
      if (nextPin) localStorage.setItem(`${PINNED_KEY_PREFIX}${conversation.id}`, nextPin);
      else localStorage.removeItem(`${PINNED_KEY_PREFIX}${conversation.id}`);
    } catch {
      // ignore
    }

    supabase.channel(`chat-meta-${conversation.id}`).send({
      type: "broadcast",
      event: "pin",
      payload: { messageId: nextPin },
    });
    toast.success(nextPin ? "Message pinned to top of chat" : "Message unpinned");
  };

  const handleMediaPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVideo = file.type.startsWith("video");
    if (file.size > 35 * 1024 * 1024) {
      toast.error("File must be under 35MB");
      return;
    }

    setIsUploadingMedia(true);
    try {
      const ext = file.name.split(".").pop() || (isVideo ? "mp4" : "jpg");
      const path = `${currentUserId}/chat/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
      const { error } = await supabase.storage.from("post-media").upload(path, file, {
        cacheControl: "3600",
        upsert: false,
      });
      if (error) throw error;
      const { data } = supabase.storage.from("post-media").getPublicUrl(path);
      setPendingMedia({ url: data.publicUrl, kind: isVideo ? "video" : "image" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to attach media");
    } finally {
      setIsUploadingMedia(false);
      e.target.value = "";
    }
  };

  const handleSubmit = async () => {
    if (editingTarget) {
      if (!newMessage.trim()) return;
      await onEditMessage(editingTarget.id, newMessage.trim());
      setEditingTarget(null);
      onChangeNewMessage("");
      return;
    }

    if (!newMessage.trim() && !pendingMedia) return;
    await onSendMessage({
      replyTo: replyTarget,
      mediaUrl: pendingMedia?.url ?? null,
      mediaKind: pendingMedia?.kind ?? null,
    });
    setReplyTarget(null);
    setPendingMedia(null);
  };

  // Telegram Swipe-Right-to-Exit container handlers
  const handleContainerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (swipingBubbleId) return;
    const touch = e.touches[0];
    if (!touch) return;
    if (touch.clientX >= 16 && touch.clientX <= window.innerWidth * 0.45) {
      chatSwipeRef.current = { x: touch.clientX, y: touch.clientY };
    } else {
      chatSwipeRef.current = null;
    }
  };

  const handleContainerTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!chatSwipeRef.current || swipingBubbleId) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - chatSwipeRef.current.x;
    const dy = Math.abs(touch.clientY - chatSwipeRef.current.y);
    if (dy > 28) {
      chatSwipeRef.current = null;
      setChatExitOffset(0);
      return;
    }
    if (dx > 12) {
      setChatExitOffset(Math.min(180, dx * 0.72));
    }
  };

  const handleContainerTouchEnd = () => {
    chatSwipeRef.current = null;
    if (chatExitOffset > 72) {
      setChatExitOffset(0);
      onExitChat();
      return;
    }
    setChatExitOffset(0);
  };

  // Swipe-Bubble-to-Reply handlers (works anywhere on the message row, mobile touch + desktop pointer)
  const startBubbleSwipe = (msg: MessageView, clientX: number, clientY: number) => {
    bubbleSwipeXRef.current = 0;
    bubbleTouchRef.current = { x: clientX, y: clientY, msg, locked: null };
  };

  const moveBubbleSwipe = (clientX: number, clientY: number, stopProp?: () => void) => {
    const active = bubbleTouchRef.current;
    if (!active) return;
    const dx = clientX - active.x;
    const dy = clientY - active.y;

    if (!active.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        active.locked = "v";
        bubbleTouchRef.current = null;
        setSwipingBubbleId(null);
        setBubbleSwipeX(0);
        bubbleSwipeXRef.current = 0;
        return;
      }
      if (dx < -8) {
        active.locked = "h";
        suppressBubbleClickRef.current = true;
      }
    }

    if (active.locked === "h") {
      stopProp?.();
      const clamped = Math.max(-72, Math.min(0, dx * 0.72));
      bubbleSwipeXRef.current = clamped;
      setSwipingBubbleId(active.msg.id);
      setBubbleSwipeX(clamped);
    }
  };

  const endBubbleSwipe = () => {
    const active = bubbleTouchRef.current;
    const finalX = bubbleSwipeXRef.current;
    if (active && finalX <= -36) {
      setReplyTarget(active.msg);
      setEditingTarget(null);
      setActiveBubbleMenuId(null);
      setTimeout(() => composerInputRef.current?.focus(), 60);
    }
    if (Math.abs(finalX) > 6) {
      suppressBubbleClickRef.current = true;
      setTimeout(() => {
        suppressBubbleClickRef.current = false;
      }, 120);
    }
    bubbleTouchRef.current = null;
    bubbleSwipeXRef.current = 0;
    setSwipingBubbleId(null);
    setBubbleSwipeX(0);
  };

  const scrollToMessage = (id: string) => {
    const el = msgRefs.current[id];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-primary/50", "rounded-2xl");
      setTimeout(() => el.classList.remove("ring-2", "ring-primary/50", "rounded-2xl"), 1200);
    }
  };

  const forwardOptions = useMemo(() => {
    const q = forwardSearch.trim().toLowerCase();
    return conversations.filter(
      (c) =>
        c.id !== conversation.id &&
        (!q || c.name.toLowerCase().includes(q) || c.handle.toLowerCase().includes(q)),
    );
  }, [conversations, conversation.id, forwardSearch]);

  return (
    <div
      data-no-drawer-swipe="true"
      onTouchStart={handleContainerTouchStart}
      onTouchMove={handleContainerTouchMove}
      onTouchEnd={handleContainerTouchEnd}
      onTouchCancel={handleContainerTouchEnd}
      style={{
        transform: chatExitOffset > 0 ? `translate3d(${chatExitOffset}px, 0, 0)` : undefined,
        transition: chatExitOffset === 0 ? "transform 220ms ease-out" : "none",
      }}
      className="flex flex-1 flex-col h-full min-h-0 w-full overflow-hidden bg-background"
    >
      {/* Telegram Chat Header */}
      <div className="shrink-0 border-b border-border/60 bg-background/95 backdrop-blur-xl px-2.5 sm:px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="md:hidden h-9 w-9 rounded-full shrink-0 text-primary hover:bg-primary/10"
              onClick={onExitChat}
              title="Back to chats (or swipe right)"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>

            <button
              type="button"
              onClick={onOpenProfile}
              className="flex items-center gap-2.5 text-left min-w-0 rounded-xl p-1 -m-1 hover:bg-muted/60 transition-colors"
            >
              <div className="relative shrink-0">
                <Avatar className="h-9 w-9 sm:h-10 sm:w-10 border border-primary/25">
                  {conversation.avatarUrl && <AvatarImage src={conversation.avatarUrl} alt={conversation.name} />}
                  <AvatarFallback className="bg-gradient-to-br from-sky-500/20 to-primary/20 text-primary font-bold">
                    {conversation.name.charAt(0)}
                  </AvatarFallback>
                </Avatar>
                {!isBlocked && conversation.presenceState === "online" && (
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-background" />
                )}
              </div>

              <div className="min-w-0">
                <p className="font-semibold text-sm truncate max-w-[160px] sm:max-w-[240px]">
                  {conversation.name}
                </p>
                <p
                  className={`text-[11px] font-medium truncate ${
                    isBlocked
                      ? "text-destructive"
                      : conversation.presenceState === "online"
                      ? "text-emerald-500"
                      : conversation.presenceState === "recent"
                      ? "text-amber-500"
                      : "text-muted-foreground"
                  }`}
                >
                  {isBlocked
                    ? "Blocked"
                    : `${conversation.presenceLabel || "Offline"} · swipe right to exit`}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
              onClick={() => setChatSearchOpen((v) => !v)}
              title="Search in chat"
            >
              {chatSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
              onClick={onOpenProfile}
              title="Chat info & privacy"
            >
              <Info className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* In-Chat Search Strip */}
        {chatSearchOpen && (
          <div className="mt-2 pt-2 border-t border-border/40">
            <Input
              value={chatSearchQuery}
              onChange={(e) => setChatSearchQuery(e.target.value)}
              placeholder="Search messages in this chat..."
              className="h-8 rounded-full bg-muted/60 border-none text-xs"
              autoFocus
            />
          </div>
        )}

        {/* Blocked User Warning */}
        {isBlocked && (
          <div className="mt-2 flex items-center justify-between rounded-xl bg-destructive/10 border border-destructive/20 px-3 py-1.5 text-xs text-destructive">
            <span className="flex items-center gap-1.5 font-medium">
              <Ban className="h-3.5 w-3.5" /> User blocked
            </span>
            <Button variant="outline" size="sm" className="h-6 text-[11px] px-2" onClick={onUnblock}>
              Unblock
            </Button>
          </div>
        )}
      </div>

      {/* Telegram Pinned Message Banner */}
      {pinnedMessage && (
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-border/50 bg-sky-500/5 px-3 py-1.5">
          <button
            type="button"
            onClick={() => scrollToMessage(pinnedMessage.id)}
            className="flex items-center gap-2 min-w-0 flex-1 text-left"
          >
            <span className="h-6 w-0.5 rounded-full bg-sky-500 shrink-0" />
            <Pin className="h-3.5 w-3.5 text-sky-500 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-sky-600 dark:text-sky-400">Pinned Message</p>
              <p className="text-xs text-muted-foreground truncate">
                {formatMessagePreview(pinnedMessage.content)}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => togglePinMessage(pinnedMessage)}
            className="p-1 text-muted-foreground hover:text-foreground shrink-0"
            aria-label="Unpin"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Telegram Messages Feed */}
      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-3 space-y-1 bg-gradient-to-b from-muted/20 via-background to-muted/25">
        <div className="mx-auto mb-3 max-w-xs text-center py-1.5 px-3 rounded-full bg-muted/60 border border-border/40 text-[11px] text-muted-foreground">
          <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-sky-500" />
          Swipe any bubble left to reply · Tap for reactions &amp; forward
        </div>

        {filteredMessages.map((message, idx) => {
          const isMine = message.sender_id === currentUserId;
          const prev = idx > 0 ? filteredMessages[idx - 1] : null;
          const next = idx < filteredMessages.length - 1 ? filteredMessages[idx + 1] : null;
          const showDateDivider =
            !prev || formatDateDivider(prev.created_at) !== formatDateDivider(message.created_at);
          const isLastInGroup = !next || next.sender_id !== message.sender_id || formatDateDivider(next.created_at) !== formatDateDivider(message.created_at);
          const isFirstInGroup = !prev || prev.sender_id !== message.sender_id || showDateDivider;

          const parsed = parseChatMessage(message.content);
          const msgReactions = Object.entries(reactions[message.id] || {});
          const swipeX = swipingBubbleId === message.id ? bubbleSwipeX : 0;

          const bubbleColors =
            chatStyle === "whatsapp"
              ? isMine
                ? "bg-emerald-600 text-white"
                : "bg-card border border-border/60 text-foreground"
              : chatStyle === "snapchat"
              ? isMine
                ? "bg-violet-600 text-white"
                : "bg-card border border-border/60 text-foreground"
              : isMine
              ? "bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm"
              : "bg-card border border-border/70 text-foreground shadow-xs";

          const tailHex =
            chatStyle === "whatsapp"
              ? "#059669"
              : chatStyle === "snapchat"
              ? "#7c3aed"
              : "#2563eb";

          const isViewOnceLocked = Boolean(message.view_once && message.viewed_at && !isMine);

          return (
            <div
              key={message.id}
              ref={(el) => {
                msgRefs.current[message.id] = el;
              }}
              className="transition-all"
            >
              {showDateDivider && (
                <div className="my-3 flex justify-center">
                  <span className="rounded-full bg-muted/80 px-3 py-0.5 text-[11px] font-medium text-muted-foreground shadow-2xs">
                    {formatDateDivider(message.created_at)}
                  </span>
                </div>
              )}

              <div
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (t) startBubbleSwipe(message, t.clientX, t.clientY);
                }}
                onTouchMove={(e) => {
                  const t = e.touches[0];
                  if (t) moveBubbleSwipe(t.clientX, t.clientY, () => e.stopPropagation());
                }}
                onTouchEnd={endBubbleSwipe}
                onTouchCancel={endBubbleSwipe}
                onPointerDown={(e) => {
                  if (e.pointerType === "mouse" && e.button === 0) {
                    startBubbleSwipe(message, e.clientX, e.clientY);
                  }
                }}
                onPointerMove={(e) => {
                  if (e.pointerType === "mouse" && e.buttons === 1) {
                    moveBubbleSwipe(e.clientX, e.clientY, () => e.stopPropagation());
                  }
                }}
                onPointerUp={(e) => {
                  if (e.pointerType === "mouse") endBubbleSwipe();
                }}
                className={`relative flex items-end touch-pan-y select-none ${isMine ? "justify-end" : "justify-start"} ${
                  isFirstInGroup ? "mt-2" : "mt-0.5"
                }`}
              >
                {/* Swipe-left Reply Indicator (locks solid blue past -36px threshold) */}
                {swipeX < -6 && (
                  <div
                    className={`absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full transition-transform ${
                      swipeX <= -36
                        ? "bg-sky-500 text-white scale-110 shadow-sm"
                        : "bg-sky-500/20 text-sky-500 scale-95"
                    }`}
                    style={{ opacity: Math.min(1, Math.abs(swipeX) / 30) }}
                  >
                    <CornerUpLeft className="h-4 w-4" />
                  </div>
                )}

                <Popover
                  open={activeBubbleMenuId === message.id}
                  onOpenChange={(open) => {
                    if (open && suppressBubbleClickRef.current) return;
                    setActiveBubbleMenuId(open ? message.id : null);
                  }}
                >
                  <PopoverTrigger asChild>
                    <div
                      style={{
                        transform: swipeX ? `translate3d(${swipeX}px, 0, 0)` : undefined,
                        transition: swipeX ? "none" : "transform 180ms ease-out",
                      }}
                      className={`relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-3 py-2 cursor-pointer select-text ${bubbleColors} ${
                        isLastInGroup
                          ? isMine
                            ? "rounded-br-[4px]"
                            : "rounded-bl-[4px]"
                          : ""
                      }`}
                    >
                      {/* Authentic Telegram Curved SVG Tail on Last Bubble of Group */}
                      {isLastInGroup && (
                        <svg
                          viewBox="0 0 11 20"
                          width="11"
                          height="20"
                          className={`absolute bottom-0 pointer-events-none ${
                            isMine ? "-right-[7px]" : "-left-[7px] -scale-x-100"
                          }`}
                        >
                          <path
                            d="M0 0 C2 10 5 17 11 20 L0 20 Z"
                            fill={isMine ? tailHex : "hsl(var(--card))"}
                          />
                        </svg>
                      )}

                      {/* Forwarded Header */}
                      {parsed.forwardHeader && (
                        <div className={`mb-1 flex items-center gap-1 text-[11px] italic ${isMine ? "text-white/85" : "text-sky-500"}`}>
                          <Forward className="h-3 w-3 shrink-0" />
                          <span className="truncate">Forwarded from {parsed.forwardHeader}</span>
                        </div>
                      )}

                      {/* Quoted Reply Block */}
                      {parsed.replyHeader && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (message.reference_id) scrollToMessage(message.reference_id);
                          }}
                          className={`mb-1.5 flex w-full items-center gap-1.5 rounded-lg border-l-2 px-2 py-1 text-left text-[11px] ${
                            isMine
                              ? "border-white/85 bg-black/15 text-white/95"
                              : "border-sky-500 bg-sky-500/10 text-foreground"
                          }`}
                        >
                          <CornerDownRight className="h-3 w-3 shrink-0" />
                          <span className="truncate font-medium">{parsed.replyHeader}</span>
                        </button>
                      )}

                      {/* View-Once Snapchat/Telegram Secure Card */}
                      {message.view_once ? (
                        isViewOnceLocked ? (
                          <div className="flex items-center gap-2 py-1 text-xs italic opacity-75">
                            <Eye className="h-4 w-4" />
                            <span>View-once message opened</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewOnceModalMsg(message);
                              if (!isMine && !message.viewed_at) {
                                void onMarkViewOnceOpened(message.id);
                              }
                            }}
                            className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold ${
                              isMine ? "bg-black/15 text-white" : "bg-primary/10 text-primary"
                            }`}
                          >
                            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-current text-[10px]">
                              1
                            </span>
                            <span>Tap to view secret message</span>
                          </button>
                        )
                      ) : (
                        <>
                          {/* Media Attachment */}
                          {parsed.mediaUrl && parsed.mediaKind === "image" && (
                            <img
                              src={parsed.mediaUrl}
                              alt="Chat attachment"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxUrl(parsed.mediaUrl);
                              }}
                              className="mb-1.5 max-h-64 w-full rounded-xl object-cover cursor-pointer"
                            />
                          )}
                          {parsed.mediaUrl && parsed.mediaKind === "video" && (
                            <video
                              src={parsed.mediaUrl}
                              controls
                              playsInline
                              onClick={(e) => e.stopPropagation()}
                              className="mb-1.5 max-h-64 w-full rounded-xl bg-black"
                            />
                          )}

                          {/* Text Body */}
                          {parsed.body && (
                            <p className="whitespace-pre-wrap text-[14px] leading-snug break-words [overflow-wrap:anywhere]">
                              {parsed.body}
                            </p>
                          )}
                        </>
                      )}

                      {/* Telegram Reactions Row inside/below bubble */}
                      {msgReactions.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                          {msgReactions.map(([emoji, userIds]) => {
                            const reactedByMe = userIds.includes(currentUserId);
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => toggleReaction(message.id, emoji)}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-transform active:scale-95 ${
                                  isMine
                                    ? reactedByMe
                                      ? "bg-white/30 text-white"
                                      : "bg-black/20 text-white/90"
                                    : reactedByMe
                                    ? "bg-sky-500/20 text-sky-600 dark:text-sky-300 border border-sky-500/40"
                                    : "bg-muted text-foreground"
                                }`}
                              >
                                <span>{emoji}</span>
                                <span className="tabular-nums">{userIds.length}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Time + Read Checkmarks */}
                      <div
                        className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                          isMine ? "text-white/80" : "text-muted-foreground"
                        }`}
                      >
                        <span>{formatClockTime(message.created_at)}</span>
                        {isMine && (
                          message.is_read ? (
                            <CheckCheck className="h-3.5 w-3.5 text-cyan-200" />
                          ) : (
                            <Check className="h-3.5 w-3.5 opacity-80" />
                          )
                        )}
                      </div>
                    </div>
                  </PopoverTrigger>

                  {/* Telegram Quick Reactions + Message Actions Menu */}
                  <PopoverContent
                    side={isMine ? "left" : "right"}
                    align="center"
                    className="w-60 p-2 rounded-2xl shadow-xl border-border/80 bg-popover/95 backdrop-blur-xl"
                  >
                    {/* Reaction Strip */}
                    <div className="flex items-center justify-between pb-2 mb-1.5 border-b border-border/50">
                      {REACTION_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => toggleReaction(message.id, emoji)}
                          className="text-lg hover:scale-125 active:scale-95 transition-transform px-1"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTarget(message);
                          setEditingTarget(null);
                          setActiveBubbleMenuId(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-muted font-medium"
                      >
                        <CornerUpLeft className="h-4 w-4 text-sky-500" /> Reply
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setForwardTarget(message);
                          setActiveBubbleMenuId(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-muted font-medium"
                      >
                        <Forward className="h-4 w-4 text-emerald-500" /> Forward to Friend
                      </button>

                      <button
                        type="button"
                        onClick={() => togglePinMessage(message)}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-muted font-medium"
                      >
                        <Pin className="h-4 w-4 text-amber-500" />
                        {pinnedMsgId === message.id ? "Unpin Message" : "Pin in Chat"}
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(parsed.body || message.content);
                            toast.success("Copied to clipboard");
                          } catch {
                            toast.error("Copy failed");
                          }
                          setActiveBubbleMenuId(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-muted font-medium"
                      >
                        <Copy className="h-4 w-4 text-muted-foreground" /> Copy Text
                      </button>

                      {isMine && !message.view_once && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTarget(message);
                              setReplyTarget(null);
                              onChangeNewMessage(parsed.body || message.content);
                              setActiveBubbleMenuId(null);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-muted font-medium"
                          >
                            <Pencil className="h-4 w-4 text-primary" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setActiveBubbleMenuId(null);
                              await onDeleteMessage(message.id);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-destructive/10 text-destructive font-medium"
                          >
                            <Trash2 className="h-4 w-4" /> Delete
                          </button>
                        </>
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Telegram Bottom Composer Dock (Safe-Area Aware) */}
      <div className="shrink-0 border-t border-border/60 bg-card/95 backdrop-blur-xl px-2.5 sm:px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {isBlocked ? (
          <div className="p-2.5 text-center text-xs text-muted-foreground bg-muted/40 rounded-xl">
            Unblock {conversation.name} to continue chatting.
          </div>
        ) : (
          <div className="space-y-1.5">
            {/* Reply or Edit Banner */}
            {(replyTarget || editingTarget) && (
              <div className="flex items-center justify-between gap-2 rounded-xl border-l-4 border-sky-500 bg-sky-500/10 px-3 py-1.5 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sky-600 dark:text-sky-400">
                    {editingTarget
                      ? "Editing message"
                      : `Replying to ${replyTarget?.sender_id === currentUserId ? "yourself" : conversation.name}`}
                  </p>
                  <p className="truncate text-muted-foreground">
                    {formatMessagePreview((editingTarget || replyTarget)!.content)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTarget(null);
                    setEditingTarget(null);
                    if (editingTarget) onChangeNewMessage("");
                  }}
                  className="p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Pending Media Preview */}
            {pendingMedia && (
              <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/40 p-2 text-xs">
                {pendingMedia.kind === "image" ? (
                  <img src={pendingMedia.url} alt="Pending" className="h-10 w-10 rounded-lg object-cover" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-primary" />
                )}
                <span className="flex-1 truncate font-medium">
                  {pendingMedia.kind === "image" ? "Photo attached" : "Video attached"}
                </span>
                <button type="button" onClick={() => setPendingMedia(null)} className="p-1">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                ref={mediaInputRef}
                type="file"
                accept="image/*,video/*"
                className="hidden"
                onChange={handleMediaPick}
              />

              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isUploadingMedia}
                onClick={() => mediaInputRef.current?.click()}
                className="h-9 w-9 rounded-full shrink-0 text-muted-foreground hover:text-primary"
                title="Attach photo or video"
              >
                {isUploadingMedia ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
              </Button>

              <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-full shrink-0 text-muted-foreground hover:text-primary"
                  >
                    <Smile className="h-5 w-5" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent side="top" className="w-auto p-0 border-none">
                  <EmojiPicker
                    onEmojiClick={(data) => {
                      onChangeNewMessage(newMessage + data.emoji);
                      setEmojiOpen(false);
                    }}
                  />
                </PopoverContent>
              </Popover>

              <Input
                ref={composerInputRef}
                placeholder={editingTarget ? "Edit message..." : `Message ${conversation.name}...`}
                value={newMessage}
                onChange={(event) => onChangeNewMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void handleSubmit();
                  }
                }}
                className="flex-1 rounded-full bg-background h-10 px-4 text-base md:text-sm"
              />

              <button
                type="button"
                onClick={onToggleViewOnce}
                title={viewOnce ? "View-Once enabled" : "Enable View-Once"}
                className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-xs font-bold transition-all border ${
                  viewOnce
                    ? "bg-primary text-primary-foreground border-primary ring-2 ring-primary/30"
                    : "bg-muted/60 text-muted-foreground border-border/80 hover:bg-muted"
                }`}
              >
                ①
              </button>

              <Button
                type="button"
                size="icon"
                className="h-10 w-10 rounded-full shrink-0 bg-sky-500 hover:bg-sky-600 text-white shadow-sm"
                onClick={() => void handleSubmit()}
                disabled={(!newMessage.trim() && !pendingMedia) || isSending || isUploadingMedia}
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>

            {(viewOnce || disappearingEnabled) && (
              <div className="flex items-center gap-3 px-2 text-[10px] text-muted-foreground">
                {viewOnce && <span className="text-primary font-semibold">① View-Once active</span>}
                {disappearingEnabled && <span className="text-emerald-500 font-semibold">24h Auto-Delete active</span>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Forward to Friends Modal */}
      <Dialog open={Boolean(forwardTarget)} onOpenChange={(open) => !open && setForwardTarget(null)}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-sm rounded-2xl p-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Forward className="h-4 w-4 text-sky-500" /> Forward to...
            </DialogTitle>
          </DialogHeader>
          <Input
            placeholder="Search friends or chats..."
            value={forwardSearch}
            onChange={(e) => setForwardSearch(e.target.value)}
            className="h-9 rounded-full"
          />
          <div className="max-h-64 overflow-y-auto space-y-1.5 py-1">
            {forwardOptions.length === 0 ? (
              <p className="text-xs text-center text-muted-foreground py-6">No other chats found.</p>
            ) : (
              forwardOptions.map((target) => (
                <button
                  key={target.id}
                  type="button"
                  onClick={async () => {
                    if (!forwardTarget) return;
                    await onForwardMessage(forwardTarget, target.id);
                    setForwardTarget(null);
                    toast.success(`Forwarded to ${target.name}`);
                  }}
                  className="flex w-full items-center justify-between rounded-xl p-2.5 hover:bg-muted transition-colors text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="h-9 w-9 shrink-0">
                      {target.avatarUrl && <AvatarImage src={target.avatarUrl} alt={target.name} />}
                      <AvatarFallback className="bg-primary/15 text-primary font-bold text-xs">
                        {target.name.charAt(0)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{target.name}</p>
                      <p className="text-xs text-muted-foreground truncate">{target.handle}</p>
                    </div>
                  </div>
                  <span className="rounded-full bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-600 dark:text-sky-400">
                    Send
                  </span>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* View-Once Secret Modal */}
      <Dialog open={Boolean(viewOnceModalMsg)} onOpenChange={(open) => !open && setViewOnceModalMsg(null)}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-sm rounded-2xl p-5 text-center">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-center gap-2 text-base">
              <Eye className="h-4 w-4 text-primary" /> View-Once Message
            </DialogTitle>
          </DialogHeader>
          {viewOnceModalMsg && (
            <div className="space-y-3 py-2">
              {(() => {
                const parsed = parseChatMessage(viewOnceModalMsg.content);
                return (
                  <>
                    {parsed.mediaUrl && parsed.mediaKind === "image" && (
                      <img src={parsed.mediaUrl} alt="Secret" className="max-h-72 mx-auto rounded-xl object-contain" />
                    )}
                    {parsed.body && (
                      <p className="text-base font-medium whitespace-pre-wrap">{parsed.body}</p>
                    )}
                  </>
                );
              })()}
              <p className="text-xs text-muted-foreground">
                This secret message will lock once closed.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Media Lightbox */}
      <Dialog open={Boolean(lightboxUrl)} onOpenChange={(open) => !open && setLightboxUrl(null)}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-2xl border-none bg-black/95 p-2">
          {lightboxUrl && (
            <img src={lightboxUrl} alt="Full media" className="max-h-[82vh] w-auto mx-auto rounded-xl object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default TelegramChatView;
