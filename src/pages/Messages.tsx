/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowUp,
  BadgeCheck,
  Ban,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  Contact,
  ExternalLink,
  Flag,
  Lock,
  MessageCircle,
  MessageSquarePlus,
  MoreVertical,
  Phone,
  Pin,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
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
import { resolvePresenceStatus, useLiveOnlineUsers } from "@/lib/presence";
import {
  getSavedContactFriends,
  hasContactPermission,
  isDeviceContactPickerSupported,
  lookupByExactUsername,
  matchPhoneNumbersOnPlatform,
  pickDeviceContactPhones,
  saveContactFriends,
  setContactPermission,
} from "@/lib/contactDiscovery";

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
  const chatStyle = "telegram" as const;
  const [newChatDialogOpen, setNewChatDialogOpen] = useState(false);
  const [userSearchTerm, setUserSearchTerm] = useState("");
  const [submittedUsername, setSubmittedUsername] = useState("");
  const [manualPhoneInput, setManualPhoneInput] = useState("");
  const [showPhoneFallback, setShowPhoneFallback] = useState(false);
  const [isSyncingContacts, setIsSyncingContacts] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [chatFilter, setChatFilter] = useState<"all" | "unread" | "groups">("all");
  const [officialChannelOpen, setOfficialChannelOpen] = useState(false);
  const [presenceTick, setPresenceTick] = useState(0);
  const liveOnlineIds = useLiveOnlineUsers(Boolean(user?.id));
  const [dismissedOfficialIds, setDismissedOfficialIds] = useState<string[]>(() =>
    loadIdSet(`campushub_dismissed_official:${user?.id}`),
  );
  const [seenOfficialIds, setSeenOfficialIds] = useState<string[]>(() =>
    loadIdSet(`campushub_seen_official:${user?.id}`),
  );

  // Feed-like collapsing top section on scroll + Telegram hard-pull Archived drawer
  const [headerShrunk, setHeaderShrunk] = useState(false);
  const [archivedPanelOpen, setArchivedPanelOpen] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const lastScrollTopRef = useRef(0);
  const pullStartRef = useRef<{ x: number; y: number } | null>(null);
  const pullDistanceRef = useRef(0);
  const archivedSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const isRefreshingRef = useRef(false);

  // Privacy-first contact-matched friends
  const [contactsGranted, setContactsGranted] = useState<boolean>(() =>
    user?.id ? hasContactPermission(user.id) : false,
  );
  const [contactFriends, setContactFriends] = useState<PeopleSearchResult[]>(() =>
    user?.id ? getSavedContactFriends(user.id) : [],
  );

  // Per-user local WhatsApp preferences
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

  useEffect(() => {
    if (!user?.id) return;
    setContactsGranted(hasContactPermission(user.id));
    setContactFriends(getSavedContactFriends(user.id));
  }, [user?.id]);

  const triggerChatsRefresh = useCallback(async () => {
    if (isRefreshingRef.current) return;
    isRefreshingRef.current = true;
    setIsRefreshing(true);
    setPullDistance(0);
    pullDistanceRef.current = 0;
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

  // Privacy-strict exact @username lookup (ONLY runs when user presses Enter / clicks Search)
  const exactUsernameQuery = useQuery({
    queryKey: ["exact-username-lookup", user?.id, submittedUsername],
    enabled: Boolean(user?.id && submittedUsername.trim().length > 0),
    queryFn: async (): Promise<PeopleSearchResult[]> => {
      if (!user?.id || !submittedUsername.trim()) return [];
      return lookupByExactUsername(user.id, submittedUsername);
    },
  });

  // Trigger contact permission + device phone matching
  const handleSyncDeviceContacts = async () => {
    if (!user?.id) return;
    if (!isDeviceContactPickerSupported()) {
      setShowPhoneFallback(true);
      toast.info("Enter or paste friend phone numbers to match contacts on this browser.");
      return;
    }

    setIsSyncingContacts(true);
    try {
      const phones = await pickDeviceContactPhones();
      setContactPermission(user.id, true);
      setContactsGranted(true);
      if (phones.length === 0) {
        toast.info("No contacts with phone numbers selected.");
        return;
      }
      const matched = await matchPhoneNumbersOnPlatform(user.id, phones);
      const mergedMap = new Map<string, PeopleSearchResult>();
      for (const prev of contactFriends) mergedMap.set(prev.user_id, prev);
      for (const m of matched) mergedMap.set(m.user_id, m);
      const merged = Array.from(mergedMap.values());
      setContactFriends(merged);
      saveContactFriends(user.id, merged);
      toast.success(
        matched.length > 0
          ? `Found ${matched.length} friend${matched.length > 1 ? "s" : ""} on CampusHub!`
          : "No selected contacts are registered yet.",
      );
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setShowPhoneFallback(true);
        toast.info("Could not access device contacts directly. Enter a phone number below.");
      }
    } finally {
      setIsSyncingContacts(false);
    }
  };

  const handleMatchManualPhones = async () => {
    if (!user?.id || !manualPhoneInput.trim()) return;
    const rawList = manualPhoneInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!rawList.length) return;

    setIsSyncingContacts(true);
    try {
      setContactPermission(user.id, true);
      setContactsGranted(true);
      const matched = await matchPhoneNumbersOnPlatform(user.id, rawList);
      const mergedMap = new Map<string, PeopleSearchResult>();
      for (const prev of contactFriends) mergedMap.set(prev.user_id, prev);
      for (const m of matched) mergedMap.set(m.user_id, m);
      const merged = Array.from(mergedMap.values());
      setContactFriends(merged);
      saveContactFriends(user.id, merged);
      setManualPhoneInput("");
      toast.success(
        matched.length > 0
          ? `Matched ${matched.length} friend${matched.length > 1 ? "s" : ""} from phone numbers!`
          : "No registered user found with that phone number.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not match phone numbers.");
    } finally {
      setIsSyncingContacts(false);
    }
  };

  const handleExactUsernameSubmit = (raw: string) => {
    const clean = raw.trim().replace(/^@/, "");
    if (!clean) {
      setSubmittedUsername("");
      return;
    }
    setSubmittedUsername(clean);
  };

  // Recommended friends filtered live ONLY from matched device contacts (zero stranger DB leak)
  const filteredContactFriends = useMemo(() => {
    const q = (userSearchTerm || searchQuery).trim().replace(/^@/, "").toLowerCase();
    if (!q) return contactFriends;
    return contactFriends.filter(
      (f) =>
        f.display_name.toLowerCase().includes(q) ||
        (f.username || "").toLowerCase().includes(q),
    );
  }, [contactFriends, userSearchTerm, searchQuery]);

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
              .select("user_id, display_name, username, user_type, avatar_url, bio, university_id, last_active_at")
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

      const profileMap = new Map<string, any>(
        (profiles ?? []).map((profile: any) => [profile.user_id, profile]),
      );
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
          lastActiveAt: profile?.last_active_at || null,
          isOnline: false,
        };
      });
    },
  });

  // Periodic refresh of relative presence ("last seen 2m ago" -> "Offline")
  useEffect(() => {
    const timer = window.setInterval(() => setPresenceTick((t) => t + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Ephemeral CampusHub Official Rollout Broadcasts (auto-expires cleanly after 24-48h)
  const officialBroadcastsQuery = useQuery({
    queryKey: ["official-channel-broadcasts", user?.id],
    enabled: Boolean(user?.id),
    refetchInterval: 60000,
    queryFn: async () => {
      const nowIso = new Date().toISOString();
      const cutoff48h = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      const [adsRes, notifRes] = await Promise.all([
        (supabase as any)
          .from("ads")
          .select("id, title, description, cta_url, cta_text, created_at, ends_at, placement_type, placement_slots")
          .eq("status", "active")
          .or(`ends_at.is.null,ends_at.gt.${nowIso}`)
          .order("created_at", { ascending: false })
          .limit(15),
        user?.id
          ? supabase
              .from("notifications")
              .select("id, title, description, created_at")
              .eq("user_id", user.id)
              .eq("type", "official_broadcast")
              .gte("created_at", cutoff48h)
              .order("created_at", { ascending: false })
              .limit(5)
          : Promise.resolve({ data: [] }),
      ]);

      const broadcasts: { id: string; title: string; body: string; createdAt: string; expiresAt: string; ctaUrl?: string | null; ctaText?: string | null }[] = [];
      for (const a of adsRes.data ?? []) {
        const slots: string[] = Array.isArray(a.placement_slots) ? a.placement_slots : [];
        const isOfficial = a.placement_type === "official_broadcast" || slots.includes("official_channel");
        if (!isOfficial) continue;
        const createdMs = new Date(a.created_at).getTime();
        const defaultExp = new Date(createdMs + 48 * 60 * 60 * 1000).toISOString();
        const expiresAt = a.ends_at || defaultExp;
        if (new Date(expiresAt).getTime() <= Date.now()) continue;
        broadcasts.push({
          id: `ad:${a.id}`,
          title: a.title || "CampusHub Rollout Update",
          body: a.description || "",
          createdAt: a.created_at,
          expiresAt,
          ctaUrl: a.cta_url,
          ctaText: a.cta_text,
        });
      }

      for (const n of notifRes.data ?? []) {
        const exp = new Date(new Date(n.created_at).getTime() + 48 * 60 * 60 * 1000).toISOString();
        if (new Date(exp).getTime() <= Date.now()) continue;
        broadcasts.push({
          id: `notif:${n.id}`,
          title: n.title || "CampusHub Announcement",
          body: n.description || "",
          createdAt: n.created_at,
          expiresAt: exp,
        });
      }

      return broadcasts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },
  });

  const activeOfficialBroadcasts = useMemo(
    () => (officialBroadcastsQuery.data ?? []).filter((b) => !dismissedOfficialIds.includes(b.id)),
    [officialBroadcastsQuery.data, dismissedOfficialIds],
  );
  const hasUnreadOfficial = useMemo(
    () => activeOfficialBroadcasts.some((b) => !seenOfficialIds.includes(b.id)),
    [activeOfficialBroadcasts, seenOfficialIds],
  );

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

  // Reset active chat when leaving / tapping Chats bottom tab, scroll to top first, then refresh on second tap
  useEffect(() => {
    const handleReset = () => setSelectedChat(null);
    const handleTabPress = () => {
      if (selectedChat) {
        setSelectedChat(null);
        return;
      }
      const scroller = listScrollRef.current;
      if (scroller && scroller.scrollTop > 20) {
        setHeaderShrunk(false);
        scroller.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        setHeaderShrunk(false);
        void triggerChatsRefresh();
      }
    };
    window.addEventListener("campushub:reset-chat-selection", handleReset);
    window.addEventListener("campushub:chats-tab-press", handleTabPress);
    return () => {
      window.removeEventListener("campushub:reset-chat-selection", handleReset);
      window.removeEventListener("campushub:chats-tab-press", handleTabPress);
    };
  }, [selectedChat, triggerChatsRefresh]);

  // Mark entire opened conversation as read instantaneously & whenever new messages arrive inside it
  useEffect(() => {
    if (!selectedChat || !user?.id) return;
    const msgs = messagesQuery.data ?? [];
    const incomingMsgs = msgs.filter((m) => m.sender_id !== user.id);
    const latestIncoming = incomingMsgs[incomingMsgs.length - 1]?.created_at;
    const hasUnreadIncoming =
      incomingMsgs.some((m) => !m.is_read) ||
      (conversationsQuery.data?.find((c) => c.id === selectedChat)?.unread ?? 0) > 0;

    if (hasUnreadIncoming) {
      void markConversationAsRead(user.id, selectedChat, latestIncoming).then(() => {
        queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user.id] });
        queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
      });
    }
  }, [selectedChat, user?.id, messagesQuery.data, conversationsQuery.data, queryClient]);

  const startConversationMutation = useMutation({
    mutationFn: async ({ target, prefill }: { target: string; prefill?: string | null }) => {
      if (!user) throw new Error("Please sign in to send messages.");

      let targetUserId = target;
      if (!uuidPattern.test(target)) {
        const clean = target.trim().replace(/^@/, "");
        const exact = await lookupByExactUsername(user.id, clean);
        targetUserId = exact[0]?.user_id || "";
      }

      if (!targetUserId || targetUserId === user.id) {
        throw new Error("Could not find that exact username.");
      }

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, user]);

  const conversations = useMemo(() => {
    const raw = conversationsQuery.data ?? [];
    void presenceTick;
    return raw.map((c) => {
      const p = resolvePresenceStatus(c.otherUserId, liveOnlineIds, c.lastActiveAt);
      return {
        ...c,
        isOnline: p.state === "online",
        presenceState: p.state,
        presenceLabel: p.label,
      };
    });
  }, [conversationsQuery.data, liveOnlineIds, presenceTick]);
  const selectedConversation = conversations.find((c) => c.id === selectedChat) ?? null;
  const isOtherUserBlocked = Boolean(
    selectedConversation && blockedUsers.includes(selectedConversation.otherUserId),
  );
  const isOtherUserFriend = Boolean(
    selectedConversation && followingUsers.includes(selectedConversation.otherUserId),
  );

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
                opts.replyTo.sender_id === user.id ? "You" : selectedConversation?.name || "Member",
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
        expires_at: disappearingEnabled
          ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
          : null,
        view_once: viewOnce,
      });

      if (error) throw error;

      await supabase
        .from("conversations")
        .update({ last_message_at: new Date().toISOString() })
        .eq("id", selectedChat);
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

  const archivedConversations = useMemo(
    () => conversations.filter((c) => archivedChats.includes(c.id)),
    [conversations, archivedChats],
  );

  const filteredConversations = useMemo(() => {
    const list = conversations.filter((conversation) => {
      if (archivedChats.includes(conversation.id)) return false;

      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        conversation.name.toLowerCase().includes(q) ||
        conversation.handle.toLowerCase().includes(q) ||
        conversation.lastMessage.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (chatFilter === "unread") return (conversation.unread || 0) > 0;
      if (chatFilter === "groups") {
        return conversation.userType === "group" || conversation.userType === "agent_trader";
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const aPinned = pinnedChats.includes(a.id) ? 1 : 0;
      const bPinned = pinnedChats.includes(b.id) ? 1 : 0;
      return bPinned - aPinned;
    });
  }, [conversations, searchQuery, chatFilter, archivedChats, pinnedChats]);

  // Feed-like shrink header on scroll down, expand on scroll up
  const handleListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const st = e.currentTarget.scrollTop;
    const prev = lastScrollTopRef.current;

    if (st > 36 && st > prev + 4) {
      setHeaderShrunk(true);
    } else if (st <= 14 || prev - st > 18) {
      setHeaderShrunk(false);
    }
    lastScrollTopRef.current = st;
  };

  // Telegram Pull-to-Refresh (56..104px) & Hard-Pull-Down for Archived Chats (>= 105px)
  const REFRESH_THRESHOLD = 56;
  const ARCHIVE_HARD_THRESHOLD = 105;

  const handleListTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const scroller = listScrollRef.current;
    if (isRefreshingRef.current || archivedPanelOpen || (scroller && scroller.scrollTop > 4)) {
      pullStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (touch) {
      pullStartRef.current = { x: touch.clientX, y: touch.clientY };
      pullDistanceRef.current = 0;
    }
  };

  const handleListTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!pullStartRef.current || isRefreshingRef.current || archivedPanelOpen) return;
    const scroller = listScrollRef.current;
    if (scroller && scroller.scrollTop > 4) {
      pullStartRef.current = null;
      pullDistanceRef.current = 0;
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
      pullDistanceRef.current = 0;
      setPullDistance(0);
      setIsPulling(false);
      return;
    }

    if (dy > 8) {
      const dist = Math.min(148, (dy - 8) * 0.52);
      pullDistanceRef.current = dist;
      setIsPulling(true);
      setPullDistance(dist);
    } else {
      pullDistanceRef.current = 0;
      setIsPulling(false);
      setPullDistance(0);
    }
  };

  const handleListTouchEnd = () => {
    pullStartRef.current = null;
    if (isRefreshingRef.current) return;
    const finalDist = pullDistanceRef.current;
    pullDistanceRef.current = 0;

    if (finalDist >= ARCHIVE_HARD_THRESHOLD) {
      setIsPulling(false);
      setPullDistance(0);
      setArchivedPanelOpen(true);
    } else if (finalDist >= REFRESH_THRESHOLD) {
      void triggerChatsRefresh();
    } else {
      setIsPulling(false);
      setPullDistance(0);
    }
  };

  // Swipe-Up inside Archived Chats panel to close everything back in (Telegram UX)
  const handleArchivedTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (t) archivedSwipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleArchivedTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!archivedSwipeStartRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dy = t.clientY - archivedSwipeStartRef.current.y;
    const dx = Math.abs(t.clientX - archivedSwipeStartRef.current.x);
    if (dy < -46 && dy < -dx) {
      archivedSwipeStartRef.current = null;
      setArchivedPanelOpen(false);
    }
  };

  const renderChatRow = (conversation: ConversationView, inArchived = false) => {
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
        onClick={() => {
          if (inArchived) setArchivedPanelOpen(false);
          setSelectedChat(conversation.id);
        }}
      >
        <div className="relative shrink-0">
          <Avatar className="h-12 w-12 border border-border/60">
            {conversation.avatarUrl && <AvatarImage src={conversation.avatarUrl} alt={conversation.name} />}
            <AvatarFallback className="bg-primary/15 text-primary font-bold">
              {conversation.name.charAt(0)}
            </AvatarFallback>
          </Avatar>
          {conversation.presenceState === "online" && (
            <span
              title="Active now"
              className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 rounded-full border-2 border-background"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="truncate text-[15px] font-semibold text-foreground">{conversation.name}</p>
              {conversation.presenceState === "recent" && (
                <span className="shrink-0 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                  · {conversation.presenceLabel}
                </span>
              )}
            </div>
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
              {conversation.lastMessageIsMine &&
                (conversation.lastMessageIsRead ? (
                  <CheckCheck className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                ) : (
                  <Check className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                ))}
              <p className="truncate text-xs text-muted-foreground">
                {blockedUsers.includes(conversation.otherUserId) ? (
                  <span className="text-destructive font-medium">[Blocked]</span>
                ) : (
                  conversation.lastMessage
                )}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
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
                            queryClient.invalidateQueries({ queryKey: ["conversations", user.id] });
                            queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user.id] });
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
                        if (user?.id) markManualUnread(user.id, conversation.id);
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
                      await supabase.from("conversations").delete().eq("id", conversation.id);
                      if (selectedChat === conversation.id) setSelectedChat(null);
                      queryClient.invalidateQueries({ queryKey: ["conversations", user?.id] });
                      queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user?.id] });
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
  };

  // Reusable privacy-first friend discovery panel (contacts + exact @username lookup)
  const renderFriendDiscoveryBody = (inputVal: string, onChangeInput: (v: string) => void) => (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleExactUsernameSubmit(inputVal);
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Filter friends or enter exact @username + Enter..."
            value={inputVal}
            onChange={(e) => {
              onChangeInput(e.target.value);
              if (!e.target.value.trim()) setSubmittedUsername("");
            }}
            className="pl-9 h-10 rounded-full text-base md:text-sm"
          />
        </div>
        <Button type="submit" size="sm" className="rounded-full px-3.5 h-10 shrink-0">
          Find
        </Button>
      </form>

      {/* Exact Username Match Section (runs only on Enter / Find submit) */}
      {submittedUsername && (
        <div className="space-y-2 rounded-2xl border border-primary/25 bg-primary/5 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-primary flex items-center gap-1">
            <Lock className="h-3 w-3" /> Exact Username Lookup: @{submittedUsername}
          </p>
          {exactUsernameQuery.isFetching ? (
            <p className="text-xs text-muted-foreground py-2">Checking exact username...</p>
          ) : (exactUsernameQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              No account found with exact username <strong>@{submittedUsername}</strong>.
            </p>
          ) : (
            (exactUsernameQuery.data ?? []).map((person) => (
              <div
                key={person.user_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card p-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar className="h-9 w-9">
                    {person.avatar_url && <AvatarImage src={person.avatar_url} alt={person.display_name} />}
                    <AvatarFallback className="bg-primary/15 text-xs font-bold text-primary">
                      {person.display_name.charAt(0)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{person.display_name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">@{person.username}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  className="rounded-full text-xs h-8 px-3.5 shrink-0"
                  onClick={() => {
                    startConversationMutation.mutate({ target: person.user_id });
                    setNewChatDialogOpen(false);
                    setActiveTab("chats");
                  }}
                >
                  Message
                </Button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Contacts Permission & Recommended Friends Section */}
      <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold flex items-center gap-1.5">
              <Contact className="h-4 w-4 text-emerald-500" /> Recommended from Contacts
            </p>
            <p className="text-[11px] text-muted-foreground">
              {contactsGranted
                ? "Matched securely from your phone contacts."
                : "Grant contacts permission to find friends who joined CampusHub."}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={contactsGranted ? "outline" : "hero"}
            disabled={isSyncingContacts}
            onClick={() => void handleSyncDeviceContacts()}
            className="rounded-full text-xs h-8 px-3 shrink-0"
          >
            {isSyncingContacts ? "Matching..." : contactsGranted ? "Resync" : "Sync Contacts"}
          </Button>
        </div>

        {(showPhoneFallback || (!isDeviceContactPickerSupported() && contactsGranted)) && (
          <div className="flex items-center gap-2 pt-1">
            <div className="relative flex-1">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Match friend's phone (e.g. 08012345678)..."
                value={manualPhoneInput}
                onChange={(e) => setManualPhoneInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleMatchManualPhones();
                  }
                }}
                className="pl-8 h-9 rounded-full text-base md:text-xs bg-background"
              />
            </div>
            <Button
              type="button"
              size="sm"
              disabled={!manualPhoneInput.trim() || isSyncingContacts}
              onClick={() => void handleMatchManualPhones()}
              className="rounded-full h-9 text-xs px-3 shrink-0"
            >
              Match
            </Button>
          </div>
        )}

        {filteredContactFriends.length === 0 ? (
          <div className="py-4 text-center text-xs text-muted-foreground">
            {contactsGranted
              ? "No matched contact friends yet. Try syncing more contacts or enter an exact @username and press Enter."
              : "For privacy, strangers are hidden. Sync your contacts or type an exact @username and press Enter."}
          </div>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto">
            {filteredContactFriends.map((person) => (
              <div
                key={person.user_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/50 bg-card p-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar className="h-9 w-9">
                    {person.avatar_url && <AvatarImage src={person.avatar_url} alt={person.display_name} />}
                    <AvatarFallback className="bg-emerald-500/15 text-xs font-bold text-emerald-600">
                      {person.display_name.charAt(0)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{person.display_name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      @{person.username || "student"} · In your contacts
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  className="rounded-full text-xs h-8 px-3.5 shrink-0"
                  onClick={() => {
                    startConversationMutation.mutate({ target: person.user_id });
                    setNewChatDialogOpen(false);
                    setActiveTab("chats");
                  }}
                >
                  Chat
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex h-[calc(100dvh-9rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] md:h-[calc(100vh-7rem)] gap-0 md:gap-4 overflow-hidden w-full max-w-full min-w-0">
      {/* LEFT PANE: WHATSAPP-STYLE CHATS PAGE */}
      <Card
        className={`md:glass-card border-0 md:border md:border-border/60 rounded-none md:rounded-2xl shrink-0 flex-col overflow-hidden w-full md:w-[380px] bg-background ${
          selectedChat ? "hidden md:flex" : "flex"
        }`}
      >
        {/* Top Bar (Always crisp) + Collapsible Feed-like Search/Tabs Section */}
        <div className="shrink-0 px-3.5 pt-2.5 pb-2 border-b border-border/50 bg-background/95 backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <h1 className="font-display font-bold text-xl sm:text-2xl tracking-tight">Chats</h1>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => window.dispatchEvent(new CustomEvent("campushub:open-new-status"))}
                className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
                title="Add Status"
              >
                <Camera className="h-4 w-4" />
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
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-full">
                    <MoreVertical className="h-4 w-4" />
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
                  <DropdownMenuItem onClick={() => setArchivedPanelOpen((v) => !v)}>
                    <Archive className="mr-2 h-4 w-4" />
                    {archivedPanelOpen
                      ? "Hide Archived Chats"
                      : `Archived Chats (${archivedConversations.length})`}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Collapsible Search & Tabs (shrinks out when scrolling down like the Feed page!) */}
          <div
            className={`transition-all duration-250 ease-out overflow-hidden ${
              headerShrunk && activeTab === "chats"
                ? "max-h-0 opacity-0 mt-0 pointer-events-none"
                : "max-h-32 opacity-100 mt-2"
            }`}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (searchQuery.trim()) {
                  handleExactUsernameSubmit(searchQuery);
                  setActiveTab("directory");
                }
              }}
              className="relative"
            >
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search chats, contact friends, or @username + Enter..."
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  if (!event.target.value.trim()) setSubmittedUsername("");
                }}
                className="pl-10 rounded-full bg-muted/60 border-none h-9 text-base md:text-sm"
              />
            </form>

            <div className="pt-2">
              <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
                <TabsList className="w-full grid grid-cols-3 bg-muted/60 p-1 rounded-xl h-9">
                  <TabsTrigger value="chats" className="text-xs font-semibold rounded-lg">
                    Chats ({filteredConversations.length})
                  </TabsTrigger>
                  <TabsTrigger value="directory" className="text-xs font-semibold flex items-center gap-1 rounded-lg">
                    <Contact className="w-3 h-3 text-emerald-500" /> Friends
                  </TabsTrigger>
                  <TabsTrigger value="communities" className="text-xs font-semibold flex items-center gap-1 rounded-lg">
                    <Radio className="w-3 h-3 text-sky-500" /> Groups
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </div>
        </div>

        {/* Scrollable WhatsApp Chats List + Pull-to-Refresh + Telegram Hard-Pull Archived */}
        <div
          ref={listScrollRef}
          onScroll={handleListScroll}
          onTouchStart={handleListTouchStart}
          onTouchMove={handleListTouchMove}
          onTouchEnd={handleListTouchEnd}
          onTouchCancel={handleListTouchEnd}
          className="flex-1 overflow-y-auto overflow-x-clip"
        >
          {/* Pull-to-Refresh OR Hard-Swipe-Down Archived Trigger */}
          <div
            aria-hidden={!isRefreshing && pullDistance === 0}
            style={{ height: isRefreshing ? 72 : pullDistance }}
            className={`flex flex-col items-center justify-center overflow-hidden ${
              pullDistance >= ARCHIVE_HARD_THRESHOLD
                ? "bg-sky-500/15"
                : "bg-gradient-to-b from-emerald-500/5 to-transparent"
            } ${isPulling ? "" : "transition-[height] duration-300 ease-out"} ${
              isRefreshing || pullDistance > 6 ? "border-b border-border/50" : ""
            }`}
          >
            {pullDistance >= ARCHIVE_HARD_THRESHOLD ? (
              <div className="flex flex-col items-center justify-center gap-1 text-sky-600 dark:text-sky-400">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-500 text-white shadow-sm scale-110 transition-transform">
                  <Archive className="h-4 w-4" />
                </div>
                <span className="text-[11px] font-bold">
                  Release for Archived Chats ({archivedConversations.length})
                </span>
              </div>
            ) : (
              <div className="relative flex flex-col items-center justify-center gap-1">
                <img
                  src="/hub-refresh-logo.png"
                  alt="Refreshing Chats"
                  style={
                    !isRefreshing
                      ? {
                          transform: `scale(${Math.min(1.06, 0.55 + (pullDistance / REFRESH_THRESHOLD) * 0.45)}) rotate(${
                            Math.min(0, -14 + (pullDistance / REFRESH_THRESHOLD) * 14)
                          }deg)`,
                          opacity: Math.min(1, 0.25 + (pullDistance / REFRESH_THRESHOLD) * 0.75),
                        }
                      : undefined
                  }
                  className={`h-9 w-auto object-contain select-none ${isRefreshing ? "animate-hub-refresh" : ""}`}
                />
                {(isRefreshing || pullDistance >= 26) && (
                  <span className="text-[10px] font-semibold text-muted-foreground">
                    {isRefreshing
                      ? "Refreshing chats..."
                      : pullDistance >= REFRESH_THRESHOLD
                      ? "Release to refresh · Keep pulling for Archived"
                      : "Pull to refresh"}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Telegram-Style Swipe-Up-to-Close Archived Chats Drawer */}
          {archivedPanelOpen && (
            <div
              onTouchStart={handleArchivedTouchStart}
              onTouchMove={handleArchivedTouchMove}
              className="border-b-2 border-sky-500/30 bg-muted/35 animate-in slide-in-from-top-3 duration-200"
            >
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border/50 bg-sky-500/10">
                <div className="flex items-center gap-2">
                  <Archive className="h-4 w-4 text-sky-500" />
                  <span className="text-sm font-bold">Archived Chats ({archivedConversations.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setArchivedPanelOpen(false)}
                  className="inline-flex items-center gap-1 rounded-full bg-background/80 px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground border border-border/60"
                >
                  <ArrowUp className="h-3 w-3" /> Swipe up to close
                </button>
              </div>

              {archivedConversations.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                  No archived chats. Use a chat&apos;s ⋯ menu to archive conversations.
                </p>
              ) : (
                archivedConversations.map((c) => renderChatRow(c, true))
              )}
            </div>
          )}

          {/* Collapsible Telegram Status Carousel */}
          {activeTab === "chats" && (
            <div
              className={`transition-all duration-250 ease-out overflow-hidden ${
                headerShrunk
                  ? "max-h-0 opacity-0 pointer-events-none"
                  : "max-h-40 opacity-100"
              }`}
            >
              <StoriesCarousel
                onSelectUserForChat={(userId, initialMessage) => {
                  startConversationMutation.mutate({ target: userId, prefill: initialMessage });
                }}
              />
            </div>
          )}

          {activeTab === "chats" && (
            <div>
              {/* Collapsible WhatsApp Filter Chips (All / Unread / Groups hide on swipe-up scroll just like WhatsApp) */}
              <div
                data-no-drawer-swipe="true"
                className={`transition-all duration-250 ease-out overflow-hidden ${
                  headerShrunk
                    ? "max-h-0 opacity-0 pointer-events-none border-b-0"
                    : "max-h-14 opacity-100 border-b border-border/40"
                }`}
              >
                <div className="flex items-center gap-1.5 px-3 py-2 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "unread", label: "Unread", count: totalUnreadCount },
                    { id: "groups", label: "Groups" },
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
              </div>

              {/* Live Contact Recommendations when typing in Search Bar */}
              {searchQuery.trim().length > 0 && filteredContactFriends.length > 0 && (
                <div className="border-b border-border/50 bg-emerald-500/5 px-3.5 py-2 space-y-1.5">
                  <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Recommended Friends from Contacts
                  </p>
                  {filteredContactFriends.slice(0, 4).map((friend) => (
                    <button
                      key={friend.user_id}
                      type="button"
                      onClick={() => startConversationMutation.mutate({ target: friend.user_id })}
                      className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 hover:bg-muted/60 text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar className="h-8 w-8">
                          {friend.avatar_url && <AvatarImage src={friend.avatar_url} alt={friend.display_name} />}
                          <AvatarFallback className="bg-emerald-500/15 text-xs text-emerald-600 font-bold">
                            {friend.display_name.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{friend.display_name}</p>
                          <p className="text-[11px] text-muted-foreground truncate">@{friend.username || "student"}</p>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-emerald-600">Chat</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Exact @username prompt hint when searching in Chats */}
              {searchQuery.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    handleExactUsernameSubmit(searchQuery);
                    setActiveTab("directory");
                  }}
                  className="flex w-full items-center justify-between border-b border-border/40 bg-primary/5 px-3.5 py-2 text-xs text-primary hover:bg-primary/10"
                >
                  <span>
                    Look up exact username <strong>@{searchQuery.trim().replace(/^@/, "")}</strong>
                  </span>
                  <span className="font-semibold">Search →</span>
                </button>
              )}

              {/* Ephemeral CampusHub Official Rollout Channel (pops in only when an active rollout/admin update is live, auto-expires after 24-48h) */}
              {chatFilter === "all" && !searchQuery.trim() && activeOfficialBroadcasts.length > 0 && (() => {
                const latest = activeOfficialBroadcasts[0];
                const hrsLeft = Math.max(
                  1,
                  Math.ceil((new Date(latest.expiresAt).getTime() - Date.now()) / (60 * 60 * 1000)),
                );
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (user?.id) {
                        const nextSeen = Array.from(
                          new Set([...seenOfficialIds, ...activeOfficialBroadcasts.map((b) => b.id)]),
                        );
                        setSeenOfficialIds(nextSeen);
                        saveIdSet(`campushub_seen_official:${user.id}`, nextSeen);
                      }
                      setOfficialChannelOpen(true);
                    }}
                    className="flex w-full items-center gap-3 px-3.5 py-3 border-b border-border/40 bg-emerald-500/5 hover:bg-emerald-500/10 transition-colors text-left"
                  >
                    <div className="relative shrink-0">
                      <div className="h-12 w-12 rounded-full bg-gradient-to-tr from-primary via-emerald-600 to-teal-500 flex items-center justify-center text-white font-bold shadow-xs">
                        <ShieldCheck className="h-6 w-6" />
                      </div>
                      {hasUnreadOfficial && (
                        <span className="absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-background animate-pulse" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className="truncate text-[15px] font-bold">CampusHub Official</p>
                          <BadgeCheck className="w-4 h-4 text-primary shrink-0" />
                        </div>
                        <Badge variant="secondary" className="text-[10px] py-0 px-1.5 shrink-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          Update · {hrsLeft}h left
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-foreground/85 font-medium mt-0.5">
                        {latest.title}
                      </p>
                    </div>
                  </button>
                );
              })()}

              {/* WhatsApp Chat Rows */}
              {filteredConversations.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <MessageSquarePlus className="mx-auto mb-2 h-10 w-10 text-muted-foreground/50" />
                  <p className="font-semibold text-foreground">
                    {chatFilter === "unread" ? "No unread chats" : "No chats yet"}
                  </p>
                  <p className="text-xs mt-1">
                    {chatFilter === "unread"
                      ? "Every message has been read."
                      : "Sync contacts or enter a friend's exact @username to start chatting."}
                  </p>
                  {chatFilter !== "unread" && (
                    <Button
                      size="sm"
                      variant="hero"
                      className="mt-3 rounded-full text-xs gap-1.5"
                      onClick={() => setNewChatDialogOpen(true)}
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Find Friends
                    </Button>
                  )}
                </div>
              ) : (
                filteredConversations.map((conversation) => renderChatRow(conversation, false))
              )}
            </div>
          )}

          {/* FRIENDS / PRIVACY-FIRST DISCOVERY TAB */}
          {activeTab === "directory" && (
            <div className="p-3">
              {renderFriendDiscoveryBody(searchQuery, setSearchQuery)}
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
              Select a conversation on the left, sync your phone contacts, or enter an exact @username.
            </p>
            <Button variant="hero" className="mt-4 gap-1.5 rounded-full" onClick={() => setNewChatDialogOpen(true)}>
              <UserPlus className="h-4 w-4" />
              Find Friends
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
                        <UserCheck className="h-3.5 w-3.5" /> Friends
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

      {/* PRIVACY-FIRST NEW CHAT / CONTACT FRIENDS / EXACT USERNAME DIALOG */}
      <Dialog open={newChatDialogOpen} onOpenChange={setNewChatDialogOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md rounded-2xl p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" /> Find Friends to Chat
            </DialogTitle>
            <DialogDescription>
              Sync contacts to match phone numbers, or enter a friend&apos;s exact @username and press Enter.
            </DialogDescription>
          </DialogHeader>

          <div className="py-1">
            {renderFriendDiscoveryBody(userSearchTerm, setUserSearchTerm)}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setNewChatDialogOpen(false)}>
              Close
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
            {activeOfficialBroadcasts.map((item) => {
              const hrsLeft = Math.max(
                1,
                Math.ceil((new Date(item.expiresAt).getTime() - Date.now()) / (60 * 60 * 1000)),
              );
              return (
                <div key={item.id} className="p-3.5 rounded-xl border border-primary/20 bg-primary/5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-semibold text-xs flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                      {item.title}
                    </h4>
                    <span className="text-[10px] text-muted-foreground">Auto-hides in {hrsLeft}h</span>
                  </div>
                  {item.body && (
                    <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                      {item.body}
                    </p>
                  )}
                  {item.ctaUrl && (
                    <Button
                      size="sm"
                      variant="link"
                      className="h-auto p-0 text-xs text-primary"
                      onClick={() => window.open(item.ctaUrl!, "_blank")}
                    >
                      {item.ctaText || "View Rollout Details"} →
                    </Button>
                  )}
                </div>
              );
            })}

            <Button
              size="sm"
              variant="secondary"
              className="w-full text-xs"
              onClick={() => {
                if (user?.id) {
                  const nextDismissed = Array.from(
                    new Set([...dismissedOfficialIds, ...activeOfficialBroadcasts.map((b) => b.id)]),
                  );
                  setDismissedOfficialIds(nextDismissed);
                  saveIdSet(`campushub_dismissed_official:${user.id}`, nextDismissed);
                }
                setOfficialChannelOpen(false);
                toast.info("Official rollout tucked away until the next update.");
              }}
            >
              Got it — Hide until next announcement
            </Button>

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
