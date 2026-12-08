/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  BadgeCheck,
  Ban,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  ExternalLink,
  Flag,
  MessageCircle,
  MessageSquarePlus,
  MoreVertical,
  Pin,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import StoriesCarousel from "@/components/messages/StoriesCarousel";
import TelegramChatView from "@/components/messages/TelegramChatView";
import {
  ConversationView,
  MessageView,
  PeopleSearchResult,
  encodeChatMessage,
  formatChatListTime,
  formatMessagePreview,
} from "@/components/messages/chatTypes";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import {
  computeUnreadByConversation,
  markConversationAsRead,
  markManualUnread,
  UNREAD_SYNC_EVENT,
} from "@/lib/chatReadState";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const loadIdSet = (key: string): string[] => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

const saveIdSet = (key: string, items: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
};

const Messages = () => {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<"chats" | "directory" | "communities">("chats");
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const [newMessage, setNewMessage] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [disappearingEnabled, setDisappearingEnabled] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const [chatStyle, setChatStyle] = useState<"telegram" | "whatsapp" | "snapchat">("telegram");
  const [newChatDialogOpen, setNewChatDialogOpen] = useState(false);
  const [userSearchTerm, setUserSearchTerm] = useState("");
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [chatFilter, setChatFilter] = useState<"all" | "unread" | "groups" | "archived">("all");
  const [officialChannelOpen, setOfficialChannelOpen] = useState(false);

  // Pull-to-refresh state on Chats page
  const [pullDistance, setPullDistance] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const pullStartRef = useRef<{ x: number; y: number } | null>(null);
  const isRefreshingRef = useRef(false);

  // Per-user local WhatsApp preferences (pinned, muted, archived, blocked, friends)
  const [blockedUsers, setBlockedUsers] = useState<string[]>(() =>
    loadIdSet(`campushub_blocked_users:${user?.id}`),
  );
  const [followingUsers, setFollowingUsers] = useState<string[]>(() =>
    loadIdSet(`campushub_following:${user?.id}`),
  );
  const [pinnedChats, setPinnedChats] = useState<string[]>(() =>
    loadIdSet(`campushub_pinned_chats:${user?.id}`),
  );
  const [mutedChats, setMutedChats] = useState<string[]>(() =>
    loadIdSet(`campushub_muted_chats:${user?.id}`),
  );
  const [archivedChats, setArchivedChats] = useState<string[]>(() =>
    loadIdSet(`campushub_archived_chats:${user?.id}`),
  );

  const triggerChatsRefresh = useCallback(async () => {
    if (isRefreshingRef.current) return;
    isRefreshingRef.current = true;
    setIsRefreshing(true);
    setPullDistance(0);
    setIsPulling(false);

    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversations", user?.id] }),
        queryClient.invalidateQueries({ queryKey: ["stories-carousel"] }),
        queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user?.id] }),
        new Promise((resolve) => setTimeout(resolve, 680)),
      ]);
    } finally {
      isRefreshingRef.current = false;
      setIsRefreshing(false);
    }
  }, [queryClient, user?.id]);

  // People directory / lookup
  const peopleSearchQuery = useQuery({
    queryKey: ["people-search", user?.id, userSearchTerm, searchQuery],
    enabled: Boolean(user) && (newChatDialogOpen || activeTab === "directory" || searchQuery.trim().length > 1),
    queryFn: async (): Promise<PeopleSearchResult[]> => {
      const term = (userSearchTerm.trim() || searchQuery.trim()).replace(/^@/, "");
      if (!term) {
        const { data, error } = await (supabase as any)
          .from("profiles")
          .select("user_id, display_name, username, avatar_url, user_type")
          .neq("user_id", user?.id)
          .limit(20);
        if (error) throw error;
        return (data ?? []).map((p: any) => ({
          ...p,
          friendship_status: null,
          friendship_id: null,
        }));
      }

      const { data, error } = await (supabase as any).rpc("search_people", {
        search_term: term,
      });

      if (error) {
        const { data: fallbackData } = await (supabase as any)
          .from("profiles")
          .select("user_id, display_name, username, avatar_url, user_type")
          .neq("user_id", user?.id)
          .or(`display_name.ilike.%${term}%,username.ilike.%${term}%`)
          .limit(20);
        return (fallbackData ?? []).map((p: any) => ({
          ...p,
          friendship_status: null,
          friendship_id: null,
        }));
      }

      return data ?? [];
    },
  });

  const conversationsQuery = useQuery({
    queryKey: ["conversations", user?.id],
    enabled: Boolean(user),
    queryFn: async (): Promise<ConversationView[]> => {
      if (!user) return [];
      const { data: conversations, error } = await supabase
        .from("conversations")
        .select("id, participant_1, participant_2, last_message_at, created_at")
        .order("last_message_at", { ascending: false });

      if (error) throw error;

      const otherUserIds = (conversations ?? []).map((conversation) =>
        conversation.participant_1 === user.id ? conversation.participant_2 : conversation.participant_1,
      );
      const conversationIds = (conversations ?? []).map((conversation) => conversation.id);

      const [{ data: profiles }, { data: latestMessages }, { data: unreadRows }] = await Promise.all([
        otherUserIds.length
          ? (supabase as any)
              .from("profiles")
              .select("user_id, display_name, username, user_type, avatar_url, bio, university_id")
              .in("user_id", otherUserIds)
          : Promise.resolve({ data: [] }),
        conversationIds.length
          ? supabase
              .from("messages")
              .select("conversation_id, sender_id, content, is_read, created_at")
              .in("conversation_id", conversationIds)
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [] }),
        conversationIds.length
          ? supabase
              .from("messages")
              .select("conversation_id, created_at, is_read")
              .in("conversation_id", conversationIds)
              .neq("sender_id", user.id)
              .eq("is_read", false)
          : Promise.resolve({ data: [] }),
      ]);

      const profileMap = new Map((profiles ?? []).map((profile: any) => [profile.user_id, profile]));
      const latestMap = new Map<string, any>();
      (latestMessages ?? []).forEach((message: any) => {
        if (!latestMap.has(message.conversation_id)) latestMap.set(message.conversation_id, message);
      });

      const { perChat: unreadCountMap } = computeUnreadByConversation(unreadRows ?? [], user.id);

      return (conversations ?? []).map((conversation) => {
        const otherUserId =
          conversation.participant_1 === user.id ? conversation.participant_2 : conversation.participant_1;
        const profile = profileMap.get(otherUserId);
        const latest = latestMap.get(conversation.id);
        const name = profile?.display_name || "Campus Member";

        return {
          id: conversation.id,
          otherUserId,
          name,
          handle: `@${profile?.username || name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 15)}`,
          userType: profile?.user_type || "student",
          avatarUrl: profile?.avatar_url || null,
          bio: profile?.bio || "CampusHub student and community member.",
          universityName: profile?.university_id ? "Verified Campus Member" : "Campus Community",
          lastMessage: latest?.content ? formatMessagePreview(latest.content) : "Tap to start conversation",
          lastMessageAt: latest?.created_at || conversation.last_message_at || conversation.created_at,
          lastMessageIsMine: latest?.sender_id === user.id,
          lastMessageIsRead: Boolean(latest?.is_read),
          time: latest?.created_at ? formatChatListTime(latest.created_at) : "New",
          unread: unreadCountMap.get(conversation.id) || 0,
          isOnline: true,
        };
      });
    },
  });

  const messagesQuery = useQuery({
    queryKey: ["messages", selectedChat],
    enabled: Boolean(selectedChat),
    queryFn: async (): Promise<MessageView[]> => {
      const { data, error } = await supabase
        .from("messages")
        .select(
          "id, sender_id, content, created_at, expires_at, is_read, view_once, viewed_at, reference_id, reference_type, saved_by",
        )
        .eq("conversation_id", selectedChat)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
        .order("created_at", { ascending: true });

      if (error) throw error;
      return data ?? [];
    },
  });

  // Realtime listener for incoming messages & read-receipt sync
  useEffect(() => {
    const channel = supabase
      .channel("realtime-messages")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        queryClient.invalidateQueries({ queryKey: ["messages"] });
        queryClient.invalidateQueries({ queryKey: ["conversations", user?.id] });
        queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user?.id] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => {
        queryClient.invalidateQueries({ queryKey: ["conversations", user?.id] });
      })
      .subscribe();

    const onUnreadSync = () => {
      queryClient.invalidateQueries({ queryKey: ["conversations", user?.id] });
    };
    window.addEventListener(UNREAD_SYNC_EVENT, onUnreadSync);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener(UNREAD_SYNC_EVENT, onUnreadSync);
    };
  }, [queryClient, user?.id]);

  // Reset active chat when tapping Chats bottom tab again
  useEffect(() => {
    const handleReset = () => setSelectedChat(null);
    window.addEventListener("campushub:reset-chat-selection", handleReset);
    return () => window.removeEventListener("campushub:reset-chat-selection", handleReset);
  }, []);

  // Mark entire opened conversation as read instantaneously & whenever new messages arrive inside it
  useEffect(() => {
    if (!selectedChat || !user?.id) return;
    const msgs = messagesQuery.data ?? [];
    const incomingMsgs = msgs.filter((m) => m.sender_id !== user.id);
    const latestIncoming = incomingMsgs[incomingMsgs.length - 1]?.created_at;
    const hasUnreadIncoming = incomingMsgs.some((m) => !m.is_read) ||
      (conversationsQuery.data?.find((c) => c.id === selectedChat)?.unread ?? 0) > 0;

    if (hasUnreadIncoming || msgs.length >= 0) {
      void markConversationAsRead(user.id, selectedChat, latestIncoming).then(() => {
        queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user.id] });
        queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
      });
    }
  }, [selectedChat, user?.id, messagesQuery.data, queryClient]);

  const startConversationMutation = useMutation({
    mutationFn: async ({ target, prefill }: { target: string; prefill?: string | null }) => {
      if (!user) throw new Error("Please sign in to send messages.");

      let targetUserId = target;
      if (!uuidPattern.test(target)) {
        const { data: profile } = await (supabase as any)
          .from("profiles")
          .select("user_id")
          .ilike("display_name", target)
          .maybeSingle();
        targetUserId = profile?.user_id;
      }

      if (!targetUserId || targetUserId === user.id) throw new Error("Could not find that campus member.");

      const existing = (conversationsQuery.data ?? []).find((c) => c.otherUserId === targetUserId);
      if (existing) {
        setSelectedChat(existing.id);
        if (prefill) setNewMessage(prefill);
        return existing.id;
      }

      const { data, error } = await supabase
        .from("conversations")
        .insert({ participant_1: user.id, participant_2: targetUserId })
        .select("id")
        .single();

      if (error) throw error;

      setSelectedChat(data.id);
      if (prefill) setNewMessage(prefill);
      await queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
      return data.id;
    },
    onError: (error) => toast.error(error.message),
  });

  useEffect(() => {
    const to = searchParams.get("to");
    const message = searchParams.get("message");
    if (to && user && !startConversationMutation.isPending) {
      startConversationMutation.mutate({ target: to, prefill: message });
    }
  }, [searchParams, user]);

  const conversations = useMemo(() => conversationsQuery.data ?? [], [conversationsQuery.data]);
  const selectedConversation = conversations.find((c) => c.id === selectedChat) ?? null;
  const isOtherUserBlocked = Boolean(selectedConversation && blockedUsers.includes(selectedConversation.otherUserId));
  const isOtherUserFriend = Boolean(selectedConversation && followingUsers.includes(selectedConversation.otherUserId));

  const sendMessageMutation = useMutation({
    mutationFn: async (opts?: {
      replyTo?: MessageView | null;
      mediaUrl?: string | null;
      mediaKind?: "image" | "video" | null;
    }) => {
      if (!user || !selectedChat) return;
      if (!newMessage.trim() && !opts?.mediaUrl) return;

      const otherUserId = selectedConversation?.otherUserId;
      if (otherUserId && blockedUsers.includes(otherUserId)) {
        throw new Error("You have blocked this user. Unblock them first to send messages.");
      }

      const encoded = encodeChatMessage({
        text: newMessage,
        replyTo: opts?.replyTo
          ? {
              authorName:
                opts.replyTo.sender_id === user.id
                  ? "You"
                  : selectedConversation?.name || "Member",
              snippet: formatMessagePreview(opts.replyTo.content),
            }
          : null,
        mediaUrl: opts?.mediaUrl ?? null,
        mediaKind: opts?.mediaKind ?? null,
      });

      const { error } = await supabase.from("messages").insert({
        conversation_id: selectedChat,
        sender_id: user.id,
        content: encoded,
        reference_id: opts?.replyTo?.id ?? null,
        reference_type: opts?.replyTo
          ? "reply"
          : opts?.mediaKind
          ? `media:${opts.mediaKind}`
          : null,
        expires_at: disappearingEnabled ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null,
        view_once: viewOnce,
      });

      if (error) throw error;

      await supabase.from("conversations").update({ last_message_at: new Date().toISOString() }).eq("id", selectedChat);
    },
    onSuccess: () => {
      setNewMessage("");
      setViewOnce(false);
      queryClient.invalidateQueries({ queryKey: ["messages", selectedChat] });
      queryClient.invalidateQueries({ queryKey: ["conversations", user?.id] });
    },
    onError: (error) => toast.error(error.message),
  });

  const handleEditMessage = async (messageId: string, updatedBody: string) => {
    if (!user) return;
    const { error } = await supabase
      .from("messages")
      .update({ content: updatedBody })
      .eq("id", messageId)
      .eq("sender_id", user.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Message updated");
    queryClient.invalidateQueries({ queryKey: ["messages", selectedChat] });
    queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!user) return;
    const { error } = await supabase
      .from("messages")
      .delete()
      .eq("id", messageId)
      .eq("sender_id", user.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Message deleted");
    queryClient.invalidateQueries({ queryKey: ["messages", selectedChat] });
    queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
  };

  const handleForwardMessage = async (message: MessageView, targetConversationId: string) => {
    if (!user) return;
    const senderLabel =
      message.sender_id === user.id ? "You" : selectedConversation?.name || "Campus Member";
    const encoded = encodeChatMessage({
      text: formatMessagePreview(message.content),
      forwardedFrom: senderLabel,
    });
    const { error } = await supabase.from("messages").insert({
      conversation_id: targetConversationId,
      sender_id: user.id,
      content: encoded,
      reference_type: "forward",
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    await supabase
      .from("conversations")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", targetConversationId);
    queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
  };

  const handleMarkViewOnceOpened = async (messageId: string) => {
    await supabase
      .from("messages")
      .update({ viewed_at: new Date().toISOString(), is_read: true })
      .eq("id", messageId);
    queryClient.invalidateQueries({ queryKey: ["messages", selectedChat] });
  };

  const toggleChatFlag = (
    chatId: string,
    current: string[],
    setter: (next: string[]) => void,
    storageKey: string,
    addedMsg: string,
    removedMsg: string,
  ) => {
    const exists = current.includes(chatId);
    const next = exists ? current.filter((id) => id !== chatId) : [...current, chatId];
    setter(next);
    saveIdSet(storageKey, next);
    toast.info(exists ? removedMsg : addedMsg);
  };

  const toggleBlockUser = (userId: string) => {
    if (!user) return;
    const isCurrentlyBlocked = blockedUsers.includes(userId);
    const updated = isCurrentlyBlocked
      ? blockedUsers.filter((id) => id !== userId)
      : [...blockedUsers, userId];
    setBlockedUsers(updated);
    saveIdSet(`campushub_blocked_users:${user.id}`, updated);
    toast[isCurrentlyBlocked ? "success" : "warning"](
      isCurrentlyBlocked ? "User unblocked." : "User blocked.",
    );
  };

  const toggleFollowUser = (userId: string) => {
    if (!user) return;
    const isFollowed = followingUsers.includes(userId);
    const updated = isFollowed
      ? followingUsers.filter((id) => id !== userId)
      : [...followingUsers, userId];
    setFollowingUsers(updated);
    saveIdSet(`campushub_following:${user.id}`, updated);
    toast[isFollowed ? "info" : "success"](
      isFollowed ? "Removed from campus friends." : "Added to campus friends!",
    );
  };

  const totalUnreadCount = useMemo(
    () => conversations.reduce((acc, c) => acc + (c.unread || 0), 0),
    [conversations],
  );

  const archivedCount = useMemo(
    () => conversations.filter((c) => archivedChats.includes(c.id)).length,
    [conversations, archivedChats],
  );

  const filteredConversations = useMemo(() => {
    const list = conversations.filter((conversation) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        conversation.name.toLowerCase().includes(q) ||
        conversation.handle.toLowerCase().includes(q) ||
        conversation.lastMessage.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      const isArchived = archivedChats.includes(conversation.id);
      if (chatFilter === "archived") return isArchived;
      if (isArchived) return false;

      if (chatFilter === "unread") return (conversation.unread || 0) > 0;
      if (chatFilter === "groups") {
        return conversation.userType === "group" || conversation.userType === "agent_trader";
      }
      return true;
    });

    // Pin WhatsApp-pinned chats to the top
    return [...list].sort((a, b) => {
      const aPinned = pinnedChats.includes(a.id) ? 1 : 0;
      const bPinned = pinnedChats.includes(b.id) ? 1 : 0;
      return bPinned - aPinned;
    });
  }, [conversations, searchQuery, chatFilter, archivedChats, pinnedChats]);

  // WhatsApp Chats List Pull-to-Refresh handlers
  const PULL_THRESHOLD = 58;

  const handleListTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const scroller = listScrollRef.current;
    if (isRefreshingRef.current || (scroller && scroller.scrollTop > 4)) {
      pullStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (touch) pullStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleListTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!pullStartRef.current || isRefreshingRef.current) return;
    const scroller = listScrollRef.current;
    if (scroller && scroller.scrollTop > 4) {
      pullStartRef.current = null;
      setPullDistance(0);
      setIsPulling(false);
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    const dy = touch.clientY - pullStartRef.current.y;
    const dx = Math.abs(touch.clientX - pullStartRef.current.x);
    if (dx > dy && dy < 20) {
      pullStartRef.current = null;
      setPullDistance(0);
      setIsPulling(false);
      return;
    }
    if (dy > 8) {
      setIsPulling(true);
      setPullDistance(Math.min(92, (dy - 8) * 0.48));
    } else {
      setIsPulling(false);
      setPullDistance(0);
    }
  };

  const handleListTouchEnd = () => {
    pullStartRef.current = null;
    if (isRefreshingRef.current) return;
    if (pullDistance >= PULL_THRESHOLD) {
      void triggerChatsRefresh();
    } else {
      setIsPulling(false);
      setPullDistance(0);
    }
  };

  return (
    <div className="relative flex h-[calc(100dvh-9rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] md:h-[calc(100vh-7rem)] gap-0 md:gap-4 overflow-hidden w-full max-w-full min-w-0">
      {/* LEFT PANE: WHATSAPP-STYLE CHATS PAGE */}
      <Card
        className={`md:glass-card border-0 md:border md:border-border/60 rounded-none md:rounded-2xl shrink-0 flex-col overflow-hidden w-full md:w-[380px] bg-background ${
          selectedChat ? "hidden md:flex" : "flex"
        }`}
      >
        {/* WhatsApp Top Bar */}
        <div className="shrink-0 px-3.5 pt-3 pb-2 border-b border-border/50 bg-background/95 backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <h1 className="font-display font-bold text-2xl tracking-tight">Chats</h1>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => void triggerChatsRefresh()}
                className="h-9 w-9 rounded-full text-muted-foreground hover:text-foreground"
                title="Refresh Chats"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin text-primary" : ""}`} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => window.dispatchEvent(new CustomEvent("campushub:open-new-status"))}
                className="h-9 w-9 rounded-full text-muted-foreground hover:text-foreground"
                title="Add Status"
              >
                <Camera className="h-5 w-5" />
              </Button>
              <Button
                type="button"
                size="icon"
                onClick={() => setNewChatDialogOpen(true)}
                className="h-8 w-8 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                title="New Chat"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 rounded-full">
                    <MoreVertical className="h-5 w-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem
                    onClick={async () => {
                      if (!user?.id) return;
                      await Promise.all(
                        conversations
                          .filter((c) => c.unread > 0)
                          .map((c) => markConversationAsRead(user.id, c.id, c.lastMessageAt)),
                      );
                      queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
                      queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user.id] });
                      toast.success("All chats marked as read");
                    }}
                  >
                    <CheckCheck className="mr-2 h-4 w-4 text-sky-500" />
                    Mark all as read
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setChatFilter(chatFilter === "archived" ? "all" : "archived")}>
                    <Archive className="mr-2 h-4 w-4" />
                    {chatFilter === "archived" ? "Back to All Chats" : `Archived (${archivedCount})`}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setChatStyle("telegram")}>
                    Bubble Theme: Telegram {chatStyle === "telegram" ? "✓" : ""}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setChatStyle("whatsapp")}>
                    Bubble Theme: WhatsApp {chatStyle === "whatsapp" ? "✓" : ""}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setChatStyle("snapchat")}>
                    Bubble Theme: Snapchat {chatStyle === "snapchat" ? "✓" : ""}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* WhatsApp Rounded Search Bar */}
          <div className="relative mt-2.5">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Ask Meta/Campus or search chats..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-10 rounded-full bg-muted/60 border-none h-9 text-base md:text-sm"
            />
          </div>

          {/* Sub-navigation Tabs: Chats | Lookup | Groups */}
          <div className="pt-2.5">
            <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
              <TabsList className="w-full grid grid-cols-3 bg-muted/60 p-1 rounded-xl h-9">
                <TabsTrigger value="chats" className="text-xs font-semibold rounded-lg">
                  Chats ({conversations.length})
                </TabsTrigger>
                <TabsTrigger value="directory" className="text-xs font-semibold flex items-center gap-1 rounded-lg">
                  <Search className="w-3 h-3 text-primary" /> Lookup
                </TabsTrigger>
                <TabsTrigger value="communities" className="text-xs font-semibold flex items-center gap-1 rounded-lg">
                  <Radio className="w-3 h-3 text-emerald-500" /> Groups
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        {/* Scrollable WhatsApp Chats List + Pull-to-Refresh */}
        <div
          ref={listScrollRef}
          onTouchStart={handleListTouchStart}
          onTouchMove={handleListTouchMove}
          onTouchEnd={handleListTouchEnd}
          onTouchCancel={handleListTouchEnd}
          className="flex-1 overflow-y-auto overflow-x-clip"
        >
          {/* Animated CampusHub Logo Pull-to-Refresh Dropdown */}
          <div
            aria-hidden={!isRefreshing && pullDistance === 0}
            style={{ height: isRefreshing ? 72 : pullDistance }}
            className={`flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-emerald-500/5 to-transparent ${
              isPulling ? "" : "transition-[height] duration-300 ease-out"
            } ${isRefreshing || pullDistance > 6 ? "border-b border-border/50" : ""}`}
          >
            <div className="relative flex flex-col items-center justify-center gap-1">
              <img
                src="/hub-refresh-logo.png"
                alt="Refreshing Chats"
                style={
                  !isRefreshing
                    ? {
                        transform: `scale(${Math.min(1.06, 0.55 + (pullDistance / PULL_THRESHOLD) * 0.45)}) rotate(${
                          Math.min(0, -14 + (pullDistance / PULL_THRESHOLD) * 14)
                        }deg)`,
                        opacity: Math.min(1, 0.25 + (pullDistance / PULL_THRESHOLD) * 0.75),
                      }
                    : undefined
                }
                className={`h-9 w-auto object-contain select-none ${isRefreshing ? "animate-hub-refresh" : ""}`}
              />
              {(isRefreshing || pullDistance >= 28) && (
                <span className="text-[10px] font-semibold text-muted-foreground">
                  {isRefreshing
                    ? "Refreshing chats..."
                    : pullDistance >= PULL_THRESHOLD
                    ? "Release to refresh"
                    : "Pull to refresh"}
                </span>
              )}
            </div>
          </div>

          {/* Telegram Status Swipe Carousel */}
          {activeTab === "chats" && (
            <StoriesCarousel
              onSelectUserForChat={(userId, initialMessage) => {
                startConversationMutation.mutate({ target: userId, prefill: initialMessage });
              }}
            />
          )}

          {activeTab === "chats" && (
            <div>
              {/* WhatsApp Filter Chips */}
              <div
                data-no-drawer-swipe="true"
                className="flex items-center gap-1.5 px-3 py-2 overflow-x-auto no-scrollbar border-b border-border/40"
              >
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "unread", label: "Unread", count: totalUnreadCount },
                    { id: "groups", label: "Groups" },
                    { id: "archived", label: "Archived", count: archivedCount },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setChatFilter(chip.id)}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1 rounded-full text-xs font-medium transition-colors shrink-0 ${
                      chatFilter === chip.id
                        ? "bg-emerald-600 text-white font-semibold"
                        : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <span>{chip.label}</span>
                    {"count" in chip && (chip.count ?? 0) > 0 && (
                      <span
                        className={`px-1.5 rounded-full text-[10px] font-bold tabular-nums ${
                          chatFilter === chip.id ? "bg-white text-emerald-700" : "bg-foreground/10"
                        }`}
                      >
                        {chip.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* WhatsApp Archived Shortcut Row */}
              {chatFilter === "all" && archivedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setChatFilter("archived")}
                  className="flex w-full items-center justify-between px-4 py-2.5 border-b border-border/40 hover:bg-muted/40 transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-emerald-600">
                      <Archive className="h-4 w-4" />
                    </div>
                    <span className="text-sm font-semibold">Archived</span>
                  </div>
                  <span className="text-xs font-semibold text-emerald-600">{archivedCount}</span>
                </button>
              )}

              {/* Verified CampusHub Official Broadcast Channel */}
              {chatFilter === "all" && (
                <button
                  type="button"
                  onClick={() => setOfficialChannelOpen(true)}
                  className="flex w-full items-center gap-3 px-3.5 py-3 border-b border-border/40 hover:bg-muted/40 transition-colors text-left"
                >
                  <div className="relative shrink-0">
                    <div className="h-12 w-12 rounded-full bg-gradient-to-tr from-primary via-emerald-600 to-teal-500 flex items-center justify-center text-white font-bold shadow-xs">
                      <ShieldCheck className="h-6 w-6" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 min-w-0">
                        <p className="truncate text-[15px] font-bold">CampusHub Official</p>
                        <BadgeCheck className="w-4 h-4 text-primary shrink-0" />
                      </div>
                      <Badge variant="secondary" className="text-[10px] py-0 px-1.5 shrink-0">
                        Channel
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-muted-foreground mt-0.5">
                      Official announcements, escrow alerts &amp; support
                    </p>
                  </div>
                </button>
              )}

              {/* WhatsApp Chat Rows */}
              {filteredConversations.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <MessageSquarePlus className="mx-auto mb-2 h-10 w-10 text-muted-foreground/50" />
                  <p className="font-semibold text-foreground">
                    {chatFilter === "unread"
                      ? "No unread chats"
                      : chatFilter === "archived"
                      ? "No archived chats"
                      : "No chats yet"}
                  </p>
                  <p className="text-xs mt-1">
                    {chatFilter === "unread"
                      ? "Every message has been read."
                      : "Tap New Chat to message any student or vendor."}
                  </p>
                </div>
              ) : (
                filteredConversations.map((conversation) => {
                  const isPinned = pinnedChats.includes(conversation.id);
                  const isMuted = mutedChats.includes(conversation.id);
                  const isArchived = archivedChats.includes(conversation.id);
                  const isSelected = selectedChat === conversation.id;

                  return (
                    <div
                      key={conversation.id}
                      className={`group flex items-center gap-3 px-3.5 py-3 border-b border-border/40 transition-colors cursor-pointer ${
                        isSelected ? "bg-primary/10" : "hover:bg-muted/45"
                      }`}
                      onClick={() => setSelectedChat(conversation.id)}
                    >
                      <div className="relative shrink-0">
                        <Avatar className="h-12 w-12 border border-border/60">
                          {conversation.avatarUrl && (
                            <AvatarImage src={conversation.avatarUrl} alt={conversation.name} />
                          )}
                          <AvatarFallback className="bg-primary/15 text-primary font-bold">
                            {conversation.name.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 rounded-full border-2 border-background" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[15px] font-semibold text-foreground">
                            {conversation.name}
                          </p>
                          <span
                            className={`text-[11px] shrink-0 ${
                              conversation.unread > 0
                                ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                                : "text-muted-foreground"
                            }`}
                          >
                            {conversation.time}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <div className="flex items-center gap-1 min-w-0 flex-1">
                            {conversation.lastMessageIsMine && (
                              conversation.lastMessageIsRead ? (
                                <CheckCheck className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                              ) : (
                                <Check className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              )
                            )}
                            <p className="truncate text-xs text-muted-foreground">
                              {blockedUsers.includes(conversation.otherUserId) ? (
                                <span className="text-destructive font-medium">[Blocked]</span>
                              ) : (
                                conversation.lastMessage
                              )}
                            </p>
                          </div>

                          <div
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isPinned && <Pin className="h-3.5 w-3.5 text-muted-foreground" />}
                            {isMuted && <BellOff className="h-3.5 w-3.5 text-muted-foreground" />}
                            {conversation.unread > 0 && (
                              <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full bg-emerald-600 text-white font-bold text-[11px] tabular-nums">
                                {conversation.unread}
                              </span>
                            )}

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  className="h-7 w-7 flex items-center justify-center rounded-full text-muted-foreground hover:bg-muted opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                                  aria-label="Chat actions"
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuItem
                                  onClick={() =>
                                    toggleChatFlag(
                                      conversation.id,
                                      pinnedChats,
                                      setPinnedChats,
                                      `campushub_pinned_chats:${user?.id}`,
                                      "Chat pinned to top",
                                      "Chat unpinned",
                                    )
                                  }
                                >
                                  <Pin className="mr-2 h-4 w-4" />
                                  {isPinned ? "Unpin chat" : "Pin chat"}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() =>
                                    toggleChatFlag(
                                      conversation.id,
                                      mutedChats,
                                      setMutedChats,
                                      `campushub_muted_chats:${user?.id}`,
                                      "Notifications muted",
                                      "Notifications unmuted",
                                    )
                                  }
                                >
                                  <BellOff className="mr-2 h-4 w-4" />
                                  {isMuted ? "Unmute" : "Mute notifications"}
                                </DropdownMenuItem>
                                {conversation.unread > 0 ? (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      if (user?.id) {
                                        void markConversationAsRead(
                                          user.id,
                                          conversation.id,
                                          conversation.lastMessageAt,
                                        ).then(() => {
                                          queryClient.invalidateQueries({
                                            queryKey: ["conversations", user.id],
                                          });
                                          queryClient.invalidateQueries({
                                            queryKey: ["bottom-nav-unread", user.id],
                                          });
                                        });
                                      }
                                    }}
                                  >
                                    <CheckCheck className="mr-2 h-4 w-4 text-sky-500" />
                                    Mark as read
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      if (user?.id) {
                                        markManualUnread(user.id, conversation.id);
                                      }
                                    }}
                                  >
                                    <MessageCircle className="mr-2 h-4 w-4 text-emerald-500" />
                                    Mark as unread
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                  onClick={() =>
                                    toggleChatFlag(
                                      conversation.id,
                                      archivedChats,
                                      setArchivedChats,
                                      `campushub_archived_chats:${user?.id}`,
                                      "Chat archived",
                                      "Chat unarchived",
                                    )
                                  }
                                >
                                  <Archive className="mr-2 h-4 w-4" />
                                  {isArchived ? "Unarchive" : "Archive chat"}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={async () => {
                                    await supabase
                                      .from("conversations")
                                      .delete()
                                      .eq("id", conversation.id);
                                    if (selectedChat === conversation.id) setSelectedChat(null);
                                    queryClient.invalidateQueries({
                                      queryKey: ["conversations", user?.id],
                                    });
                                    queryClient.invalidateQueries({
                                      queryKey: ["bottom-nav-unread", user?.id],
                                    });
                                    toast.success("Chat deleted");
                                  }}
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Delete chat
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* DIRECTORY TAB */}
          {activeTab === "directory" && (
            <div className="space-y-2 p-3">
              {(peopleSearchQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">
                  No users matching &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                (peopleSearchQuery.data ?? []).map((person) => (
                  <div
                    key={person.user_id}
                    className="p-2.5 rounded-xl border border-border/60 bg-card flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar className="h-9 w-9">
                        {person.avatar_url && <AvatarImage src={person.avatar_url} alt={person.display_name} />}
                        <AvatarFallback className="bg-primary/10 text-xs text-primary font-bold">
                          {person.display_name.charAt(0)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{person.display_name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          @{person.username || "student"}
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      className="rounded-full text-xs shrink-0 h-8 px-3.5"
                      onClick={() => {
                        startConversationMutation.mutate({ target: person.user_id });
                        setActiveTab("chats");
                      }}
                    >
                      Chat
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* COMMUNITIES TAB */}
          {activeTab === "communities" && (
            <div className="space-y-3 p-3">
              <div className="p-3 rounded-xl border bg-card space-y-2">
                <p className="font-semibold text-sm flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-500" /> Study Squads &amp; Campus Groups
                </p>
                <p className="text-xs text-muted-foreground">
                  Access course circles, exam prep groups, and hostel forums.
                </p>
                <Button asChild size="sm" variant="hero" className="w-full text-xs">
                  <a href="/groups">Browse All Campus Groups</a>
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* RIGHT PANE: TELEGRAM-STYLE FULL-SCREEN MOBILE / SPLIT DESKTOP CHAT ROOM */}
      <div
        className={`${
          selectedChat
            ? "fixed inset-0 z-50 flex bg-background pt-[env(safe-area-inset-top)] md:static md:inset-auto md:z-auto md:pt-0 md:flex-1 md:rounded-2xl md:border md:border-border/60 overflow-hidden"
            : "hidden md:flex md:flex-1 md:rounded-2xl md:border md:border-border/60 overflow-hidden bg-card"
        }`}
      >
        {selectedConversation && user ? (
          <TelegramChatView
            conversation={selectedConversation}
            conversations={conversations}
            messages={messagesQuery.data ?? []}
            currentUserId={user.id}
            chatStyle={chatStyle}
            isBlocked={isOtherUserBlocked}
            disappearingEnabled={disappearingEnabled}
            viewOnce={viewOnce}
            newMessage={newMessage}
            isSending={sendMessageMutation.isPending}
            onChangeNewMessage={setNewMessage}
            onToggleViewOnce={() => setViewOnce((v) => !v)}
            onSendMessage={(opts) => sendMessageMutation.mutateAsync(opts)}
            onEditMessage={handleEditMessage}
            onDeleteMessage={handleDeleteMessage}
            onForwardMessage={handleForwardMessage}
            onMarkViewOnceOpened={handleMarkViewOnceOpened}
            onUnblock={() => toggleBlockUser(selectedConversation.otherUserId)}
            onOpenProfile={() => setProfileModalOpen(true)}
            onExitChat={() => setSelectedChat(null)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="h-16 w-16 rounded-2xl bg-sky-500/10 flex items-center justify-center text-sky-500 mb-4">
              <MessageCircle className="h-8 w-8" />
            </div>
            <h3 className="font-display font-bold text-lg">CampusHub Chats</h3>
            <p className="text-sm text-muted-foreground max-w-sm mt-1">
              Select a conversation on the left or start a new chat.
            </p>
            <Button variant="hero" className="mt-4 gap-1.5 rounded-full" onClick={() => setNewChatDialogOpen(true)}>
              <UserPlus className="h-4 w-4" />
              Start New Chat
            </Button>
          </div>
        )}
      </div>

      {/* IN-CHAT USER PROFILE & PRIVACY MODAL */}
      <Dialog open={profileModalOpen} onOpenChange={setProfileModalOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-sm p-0 overflow-hidden rounded-2xl">
          {selectedConversation && (
            <div className="flex flex-col">
              <div className="bg-gradient-to-r from-sky-500/20 via-primary/10 to-background p-6 text-center border-b border-border/50">
                <Avatar className="h-20 w-20 mx-auto border-4 border-background shadow-md">
                  {selectedConversation.avatarUrl && (
                    <AvatarImage src={selectedConversation.avatarUrl} alt={selectedConversation.name} />
                  )}
                  <AvatarFallback className="bg-primary text-primary-foreground font-bold text-2xl">
                    {selectedConversation.name.charAt(0)}
                  </AvatarFallback>
                </Avatar>
                <h3 className="mt-3 text-lg font-bold font-display">{selectedConversation.name}</h3>
                <p className="text-xs text-muted-foreground">{selectedConversation.handle}</p>
              </div>

              <div className="p-4 space-y-4">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">About</Label>
                  <p className="text-xs font-medium bg-muted/40 p-2.5 rounded-lg">
                    {selectedConversation.bio || "Active on CampusHub Connect."}
                  </p>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl border border-border/60 bg-card">
                  <div>
                    <p className="text-xs font-semibold">Campus Friends List</p>
                    <p className="text-[11px] text-muted-foreground">
                      {isOtherUserFriend ? "On your friends list" : "Not yet added"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={isOtherUserFriend ? "outline" : "hero"}
                    className="h-8 text-xs gap-1"
                    onClick={() => toggleFollowUser(selectedConversation.otherUserId)}
                  >
                    {isOtherUserFriend ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Friends
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" /> Add Friend
                      </>
                    )}
                  </Button>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-border/50">
                  <div className="flex items-center justify-between p-2.5 rounded-xl border border-border/60 bg-muted/30">
                    <div>
                      <p className="text-xs font-semibold">24h Auto-Delete</p>
                      <p className="text-[11px] text-muted-foreground">Messages vanish after 24h</p>
                    </div>
                    <Switch checked={disappearingEnabled} onCheckedChange={setDisappearingEnabled} />
                  </div>

                  <Button
                    variant={isOtherUserBlocked ? "outline" : "destructive"}
                    className="w-full text-xs justify-start gap-2 h-9"
                    onClick={() => toggleBlockUser(selectedConversation.otherUserId)}
                  >
                    <Ban className="h-4 w-4" />
                    <span>
                      {isOtherUserBlocked
                        ? `Unblock ${selectedConversation.name}`
                        : `Block ${selectedConversation.name}`}
                    </span>
                  </Button>

                  <Button
                    variant="ghost"
                    className="w-full text-xs justify-start gap-2 h-9 text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      window.open(
                        `https://wa.me/2348051454564?text=${encodeURIComponent(
                          `Report user on CampusHub: ${selectedConversation.name} (${selectedConversation.otherUserId})`,
                        )}`,
                        "_blank",
                      )
                    }
                  >
                    <Flag className="h-4 w-4" />
                    <span>Report User (08051454564)</span>
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* NEW CHAT LOOKUP DIALOG */}
      <Dialog open={newChatDialogOpen} onOpenChange={setNewChatDialogOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" /> Start New Chat
            </DialogTitle>
            <DialogDescription>
              Look up any student, faculty member, or vendor by name or @username.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Type name or @username..."
                value={userSearchTerm}
                onChange={(event) => setUserSearchTerm(event.target.value)}
                className="pl-10 h-10 rounded-full"
                autoFocus
              />
            </div>

            <ScrollArea className="h-64 rounded-xl border p-2">
              <div className="space-y-2">
                {(peopleSearchQuery.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-10">
                    No students found matching &ldquo;{userSearchTerm}&rdquo;.
                  </p>
                ) : (
                  (peopleSearchQuery.data ?? []).map((person) => (
                    <div
                      key={person.user_id}
                      className="flex items-center justify-between p-2.5 rounded-xl border border-border/60 bg-card"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar className="h-10 w-10">
                          {person.avatar_url && <AvatarImage src={person.avatar_url} alt={person.display_name} />}
                          <AvatarFallback className="bg-primary/10 text-primary font-bold">
                            {person.display_name.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{person.display_name}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            @{person.username || "student"}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        className="rounded-full text-xs shrink-0 h-8 px-3.5"
                        onClick={() => {
                          startConversationMutation.mutate({ target: person.user_id });
                          setNewChatDialogOpen(false);
                        }}
                      >
                        Chat
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </ScrollArea>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setNewChatDialogOpen(false)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* OFFICIAL BROADCAST CHANNEL MODAL */}
      <Dialog open={officialChannelOpen} onOpenChange={setOfficialChannelOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md p-0 overflow-hidden rounded-2xl">
          <div className="bg-gradient-to-r from-primary via-emerald-600 to-teal-500 p-5 text-white">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-white/20 flex items-center justify-center border border-white/30">
                <ShieldCheck className="h-7 w-7 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="font-display font-bold text-lg text-white">CampusHub Official</h3>
                  <BadgeCheck className="h-4 w-4 text-white" />
                </div>
                <p className="text-xs text-white/90">@campushubofficial • Verified Channel</p>
              </div>
            </div>
          </div>

          <div className="p-4 space-y-3 max-h-[60vh] overflow-y-auto">
            <div className="p-3.5 rounded-xl border border-primary/20 bg-primary/5 space-y-1.5">
              <h4 className="font-semibold text-xs">CampusHub Safety &amp; Escrow</h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                All marketplace transactions are protected by SecurePay Escrow. Direct messages support 24h auto-delete and view-once secrets.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="w-full text-xs gap-1.5 text-emerald-600 border-emerald-600/30"
              onClick={() =>
                window.open(
                  "https://wa.me/2348051454564?text=Hello%20CampusHub%20Official%20Channel%20Support",
                  "_blank",
                )
              }
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open WhatsApp Support (08051454564)
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Messages;
