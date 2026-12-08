/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Film,
  Flame,
  Heart,
  Loader2,
  MessageCircle,
  Plus,
  Search,
  Send,
  Share2,
  TrendingUp,
  UserCheck,
  UserPlus,
  Verified,
  X,
} from "lucide-react";
import { toast } from "sonner";

import PostComposer from "@/components/feed/PostComposer";
import XPostCard from "@/components/feed/XPostCard";
import {
  FeedPost,
  ThreadComment,
  extractPollFromContent,
  formatXTime,
  parseQuoteIdFromLink,
} from "@/components/feed/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { formatCompactNumber, formatRelativeTime } from "@/lib/utils";

type FeedTab = "foryou" | "following" | "trending" | "reels" | "bookmarks";

const REPOST_STORAGE_KEY = "campushub:reposted_ids";

const loadSavedReposts = (): Set<string> => {
  try {
    const raw = localStorage.getItem(REPOST_STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
};

const Feed = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<FeedTab>("foryou");
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [pageLimit, setPageLimit] = useState(30);
  const [newPostsCount, setNewPostsCount] = useState(0);

  const [repostedIds, setRepostedIds] = useState<Set<string>>(loadSavedReposts);
  const [composeModalOpen, setComposeModalOpen] = useState(false);
  const [quotedPost, setQuotedPost] = useState<FeedPost | null>(null);

  const [threadOpen, setThreadOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState<FeedPost | null>(null);
  const [newComment, setNewComment] = useState("");
  const [replyingTo, setReplyingTo] = useState<ThreadComment | null>(null);

  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number>(0);

  const [pullDistance, setPullDistance] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const pullStartRef = useRef<{ x: number; y: number } | null>(null);
  const isRefreshingRef = useRef(false);

  const triggerFeedRefresh = useCallback(async () => {
    if (isRefreshingRef.current) return;
    isRefreshingRef.current = true;
    setIsRefreshing(true);
    setPullDistance(0);
    setIsPulling(false);
    setNewPostsCount(0);

    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["feed-posts"] }),
        queryClient.invalidateQueries({ queryKey: ["user-following", user?.id] }),
        new Promise((resolve) => setTimeout(resolve, 680)),
      ]);
    } finally {
      isRefreshingRef.current = false;
      setIsRefreshing(false);
    }
  }, [queryClient, user?.id]);

  useEffect(() => {
    const onRefreshEvent = () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
      void triggerFeedRefresh();
    };
    window.addEventListener("campushub:refresh-feed", onRefreshEvent);
    return () => window.removeEventListener("campushub:refresh-feed", onRefreshEvent);
  }, [triggerFeedRefresh]);

  // Following list from Supabase
  const followingQuery = useQuery({
    queryKey: ["user-following", user?.id],
    enabled: Boolean(user),
    queryFn: async (): Promise<string[]> => {
      if (!user) return [];
      const { data, error } = await supabase
        .from("follows")
        .select("following_id")
        .eq("follower_id", user.id);
      if (error) throw error;
      return (data ?? []).map((row) => row.following_id);
    },
  });

  const followingIds = useMemo(() => new Set(followingQuery.data ?? []), [followingQuery.data]);

  const postsQuery = useQuery({
    queryKey: ["feed-posts", user?.id, pageLimit],
    queryFn: async (): Promise<FeedPost[]> => {
      const { data: posts, error } = await supabase
        .from("posts")
        .select(
          "id, user_id, content, images, video_url, link_url, location, hashtags, post_type, likes_count, comments_count, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(pageLimit);

      if (error) throw error;

      const rows = posts ?? [];
      const quotedIds = Array.from(
        new Set(rows.map((p) => parseQuoteIdFromLink(p.link_url)).filter(Boolean) as string[]),
      );
      const missingQuoteIds = quotedIds.filter((qid) => !rows.some((r) => r.id === qid));

      let extraQuotedRows: any[] = [];
      if (missingQuoteIds.length > 0) {
        const { data: qData } = await supabase
          .from("posts")
          .select(
            "id, user_id, content, images, video_url, link_url, location, hashtags, post_type, likes_count, comments_count, created_at",
          )
          .in("id", missingQuoteIds);
        extraQuotedRows = qData ?? [];
      }

      const allRows = [...rows, ...extraQuotedRows];
      const userIds = Array.from(new Set(allRows.map((post) => post.user_id)));
      const postIds = rows.map((post) => post.id);

      const [{ data: profiles }, { data: likedRows }, { data: bookmarkedRows }] = await Promise.all([
        userIds.length
          ? (supabase as any)
              .from("profiles")
              .select("user_id, display_name, username, avatar_url, verified_badge")
              .in("user_id", userIds)
          : Promise.resolve({ data: [] }),
        user && postIds.length
          ? supabase.from("post_likes").select("post_id").eq("user_id", user.id).in("post_id", postIds)
          : Promise.resolve({ data: [] }),
        user && postIds.length
          ? (supabase as any).from("post_bookmarks").select("post_id").eq("user_id", user.id).in("post_id", postIds)
          : Promise.resolve({ data: [] }),
      ]);

      const profileMap = new Map((profiles ?? []).map((profile: any) => [profile.user_id, profile]));
      const liked = new Set((likedRows ?? []).map((row: any) => row.post_id));
      const bookmarked = new Set((bookmarkedRows ?? []).map((row: any) => row.post_id));

      const mapRow = (post: any): FeedPost => {
        const profile = profileMap.get(post.user_id);
        const name = profile?.display_name || "Campus Member";
        const handleBase =
          profile?.username || name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 18) || "student";
        const { cleanContent, pollOptions } = extractPollFromContent(post.content || "");
        const quoteId = parseQuoteIdFromLink(post.link_url);
        const seedViews = Math.max(
          12,
          (post.likes_count ?? 0) * 14 + (post.comments_count ?? 0) * 23 + ((post.id.charCodeAt(0) % 9) + 3) * 7,
        );

        return {
          id: post.id,
          userId: post.user_id,
          author: {
            id: post.user_id,
            name,
            handle: `@${handleBase}`,
            avatar: name.charAt(0).toUpperCase(),
            avatarUrl: profile?.avatar_url || null,
            verified: Boolean(profile?.verified_badge),
          },
          type: post.post_type || "gist",
          content: cleanContent,
          time: formatXTime(post.created_at),
          createdAt: post.created_at,
          likes: post.likes_count ?? 0,
          comments: post.comments_count ?? 0,
          reposts: repostedIds.has(post.id) ? 1 : 0,
          views: seedViews,
          isLiked: liked.has(post.id),
          isBookmarked: bookmarked.has(post.id),
          isReposted: repostedIds.has(post.id),
          images: post.images ?? [],
          videoUrl: post.video_url || undefined,
          linkUrl: quoteId ? undefined : post.link_url || undefined,
          location: post.location || undefined,
          hashtags: post.hashtags ?? [],
          quotedPostId: quoteId,
          pollOptions,
        };
      };

      const allMappedMap = new Map<string, FeedPost>();
      for (const r of allRows) {
        allMappedMap.set(r.id, mapRow(r));
      }

      return rows.map((r) => {
        const mapped = allMappedMap.get(r.id)!;
        if (mapped.quotedPostId && allMappedMap.has(mapped.quotedPostId)) {
          mapped.quotedPost = allMappedMap.get(mapped.quotedPostId) || null;
        }
        return mapped;
      });
    },
  });

  // Realtime new posts banner (X "Show N new posts" pill)
  useEffect(() => {
    const channel = supabase
      .channel("feed-live-posts")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "posts" },
        (payload) => {
          if (payload.new?.user_id !== user?.id) {
            setNewPostsCount((c) => c + 1);
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // Handle ?quote=<postId>, ?post=<postId>, or ?tab=<tabName> deep links
  useEffect(() => {
    const tabParam = searchParams.get("tab") as FeedTab | null;
    if (tabParam && ["foryou", "following", "trending", "reels", "bookmarks"].includes(tabParam)) {
      setActiveTab(tabParam);
      searchParams.delete("tab");
      setSearchParams(searchParams, { replace: true });
      return;
    }

    const quoteId = searchParams.get("quote");
    const postId = searchParams.get("post");
    if (quoteId && postsQuery.data?.length) {
      const target = postsQuery.data.find((p) => p.id === quoteId);
      if (target) {
        setQuotedPost(target);
        setComposeModalOpen(true);
        searchParams.delete("quote");
        setSearchParams(searchParams, { replace: true });
      }
    } else if (postId && postsQuery.data?.length) {
      const target = postsQuery.data.find((p) => p.id === postId);
      if (target) {
        setSelectedPost(target);
        setThreadOpen(true);
        searchParams.delete("post");
        setSearchParams(searchParams, { replace: true });
      }
    }
  }, [searchParams, setSearchParams, postsQuery.data]);

  // Infinite scroll trigger near bottom
  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && (postsQuery.data?.length ?? 0) >= pageLimit && !postsQuery.isFetching) {
          setPageLimit((prev) => prev + 25);
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [postsQuery.data?.length, postsQuery.isFetching, pageLimit]);

  const commentsQuery = useQuery({
    queryKey: ["post-comments", selectedPost?.id],
    enabled: Boolean(selectedPost?.id && threadOpen),
    queryFn: async (): Promise<ThreadComment[]> => {
      const { data: comments, error } = await (supabase as any)
        .from("post_comments")
        .select("id, user_id, parent_comment_id, content, likes_count, created_at")
        .eq("post_id", selectedPost?.id)
        .order("created_at", { ascending: true });

      if (error) throw error;

      const userIds = Array.from(new Set((comments ?? []).map((comment: any) => comment.user_id)));
      const { data: profiles } = userIds.length
        ? await (supabase as any)
            .from("profiles")
            .select("user_id, display_name, username, avatar_url, verified_badge")
            .in("user_id", userIds)
        : { data: [] };
      const profileMap = new Map((profiles ?? []).map((profile: any) => [profile.user_id, profile]));

      return (comments ?? []).map((comment: any) => {
        const prof = profileMap.get(comment.user_id);
        const author = prof?.display_name || "Campus Member";
        const handleBase =
          prof?.username || author.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 16) || "student";
        return {
          ...comment,
          author,
          handle: `@${handleBase}`,
          avatar: author.charAt(0).toUpperCase(),
          avatarUrl: prof?.avatar_url || null,
          verified: Boolean(prof?.verified_badge),
        };
      });
    },
  });

  const suggestedAccountsQuery = useQuery({
    queryKey: ["suggested-accounts", user?.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("user_id, display_name, username, avatar_url, verified_badge")
        .neq("user_id", user?.id ?? "00000000-0000-0000-0000-000000000000")
        .order("popularity_points", { ascending: false })
        .limit(4);

      if (error) throw error;
      return data ?? [];
    },
  });

  // Optimistic Like Mutation
  const likeMutation = useMutation({
    mutationFn: async (post: FeedPost) => {
      if (!user) throw new Error("Please sign in to like posts.");
      if (post.isLiked) {
        const { error } = await supabase
          .from("post_likes")
          .delete()
          .eq("post_id", post.id)
          .eq("user_id", user.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("post_likes").insert({ post_id: post.id, user_id: user.id });
        if (error) throw error;
      }
    },
    onMutate: async (targetPost) => {
      await queryClient.cancelQueries({ queryKey: ["feed-posts", user?.id, pageLimit] });
      const prev = queryClient.getQueryData<FeedPost[]>(["feed-posts", user?.id, pageLimit]);
      queryClient.setQueryData<FeedPost[]>(["feed-posts", user?.id, pageLimit], (old) =>
        (old ?? []).map((p) =>
          p.id === targetPost.id
            ? {
                ...p,
                isLiked: !p.isLiked,
                likes: Math.max(0, p.likes + (p.isLiked ? -1 : 1)),
              }
            : p,
        ),
      );
      return { prev };
    },
    onError: (error, _post, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(["feed-posts", user?.id, pageLimit], ctx.prev);
      }
      toast.error(error.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["feed-posts"] }),
  });

  // Optimistic Bookmark Mutation
  const bookmarkMutation = useMutation({
    mutationFn: async (post: FeedPost) => {
      if (!user) throw new Error("Please sign in to bookmark posts.");
      if (post.isBookmarked) {
        const { error } = await (supabase as any)
          .from("post_bookmarks")
          .delete()
          .eq("post_id", post.id)
          .eq("user_id", user.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any)
          .from("post_bookmarks")
          .insert({ post_id: post.id, user_id: user.id });
        if (error) throw error;
      }
    },
    onMutate: async (targetPost) => {
      await queryClient.cancelQueries({ queryKey: ["feed-posts", user?.id, pageLimit] });
      const prev = queryClient.getQueryData<FeedPost[]>(["feed-posts", user?.id, pageLimit]);
      queryClient.setQueryData<FeedPost[]>(["feed-posts", user?.id, pageLimit], (old) =>
        (old ?? []).map((p) => (p.id === targetPost.id ? { ...p, isBookmarked: !p.isBookmarked } : p)),
      );
      return { prev };
    },
    onSuccess: (_data, post) => {
      toast.success(post.isBookmarked ? "Removed from Bookmarks" : "Added to your Bookmarks");
    },
    onError: (error, _post, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(["feed-posts", user?.id, pageLimit], ctx.prev);
      }
      toast.error(error.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["feed-posts"] }),
  });

  // Real Supabase Follow / Unfollow Mutation
  const followMutation = useMutation({
    mutationFn: async (targetUserId: string) => {
      if (!user) throw new Error("Please sign in to follow accounts.");
      if (followingIds.has(targetUserId)) {
        const { error } = await supabase
          .from("follows")
          .delete()
          .eq("follower_id", user.id)
          .eq("following_id", targetUserId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("follows")
          .insert({ follower_id: user.id, following_id: targetUserId });
        if (error) throw error;
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["user-following", user?.id] }),
    onError: (error) => toast.error(error.message),
  });

  const deletePostMutation = useMutation({
    mutationFn: async (postId: string) => {
      if (!user) return;
      const { error } = await supabase.from("posts").delete().eq("id", postId).eq("user_id", user.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Post deleted");
      queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const commentMutation = useMutation({
    mutationFn: async () => {
      if (!user || !selectedPost || !newComment.trim()) return;
      const { error } = await (supabase as any).from("post_comments").insert({
        post_id: selectedPost.id,
        user_id: user.id,
        parent_comment_id: replyingTo?.id ?? null,
        content: newComment.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setNewComment("");
      setReplyingTo(null);
      queryClient.invalidateQueries({ queryKey: ["post-comments", selectedPost?.id] });
      queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const posts = useMemo(() => {
    const raw = postsQuery.data ?? [];
    return raw.map((p) => ({
      ...p,
      isReposted: repostedIds.has(p.id),
      reposts: repostedIds.has(p.id) ? 1 : 0,
    }));
  }, [postsQuery.data, repostedIds]);

  const filteredPosts = useMemo(() => {
    let base = posts;

    if (activeTab === "following") {
      base = posts.filter((p) => followingIds.has(p.userId) || p.userId === user?.id);
    } else if (activeTab === "trending") {
      base = [...posts].sort((a, b) => b.likes * 2 + b.comments * 3 - (a.likes * 2 + a.comments * 3));
    } else if (activeTab === "reels") {
      base = posts.filter((p) => Boolean(p.videoUrl));
    } else if (activeTab === "bookmarks") {
      base = posts.filter((p) => p.isBookmarked);
    }

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (p) =>
        p.content.toLowerCase().includes(q) ||
        p.author.name.toLowerCase().includes(q) ||
        p.author.handle.toLowerCase().includes(q) ||
        p.hashtags.some((h) => h.toLowerCase().includes(q)),
    );
  }, [posts, activeTab, followingIds, user?.id, searchQuery]);

  const trendingTopics = useMemo(() => {
    const counts = new Map<string, number>();
    posts.forEach((post) => {
      [...post.hashtags, ...Array.from(post.content.matchAll(/#(\w+)/g)).map((match) => match[1])].forEach((tag) => {
        const clean = tag.trim();
        if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1);
      });
    });

    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([tag, count]) => ({ tag, count: formatCompactNumber(count) }));
  }, [posts]);

  const handleRepost = (post: FeedPost) => {
    setRepostedIds((prev) => {
      const next = new Set(prev);
      if (next.has(post.id)) {
        next.delete(post.id);
        toast("Repost removed");
      } else {
        next.add(post.id);
        toast.success("Reposted to your feed!");
      }
      try {
        localStorage.setItem(REPOST_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleQuote = (post: FeedPost) => {
    setQuotedPost(post);
    setComposeModalOpen(true);
  };

  const handleShare = async (post: FeedPost) => {
    const shareUrl = `${window.location.origin}/feed?post=${post.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${post.author.name} on CampusHub`,
          text: post.content.slice(0, 120),
          url: shareUrl,
        });
        return;
      } catch {
        // user cancelled or unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Post link copied to clipboard");
    } catch {
      toast.info(shareUrl);
    }
  };

  const handleShowNewPosts = () => {
    setNewPostsCount(0);
    queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openThread = (post: FeedPost) => {
    setSelectedPost(post);
    setReplyingTo(null);
    setThreadOpen(true);
  };

  const PULL_THRESHOLD = 60;

  const handleFeedTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (isRefreshingRef.current || window.scrollY > 4) {
      pullStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (touch) {
      pullStartRef.current = { x: touch.clientX, y: touch.clientY };
    }
  };

  const handleFeedTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!pullStartRef.current || isRefreshingRef.current) return;
    if (window.scrollY > 4) {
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
      setPullDistance(Math.min(96, (dy - 8) * 0.48));
    } else {
      setIsPulling(false);
      setPullDistance(0);
    }
  };

  const handleFeedTouchEnd = () => {
    pullStartRef.current = null;
    if (isRefreshingRef.current) return;
    if (pullDistance >= PULL_THRESHOLD) {
      void triggerFeedRefresh();
    } else {
      setIsPulling(false);
      setPullDistance(0);
    }
  };

  const handlePrimaryTabClick = (tab: "foryou" | "following") => {
    if (activeTab === tab) {
      if (window.scrollY > 24) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        void triggerFeedRefresh();
      }
      return;
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const topComments = useMemo(
    () => (commentsQuery.data ?? []).filter((c) => !c.parent_comment_id),
    [commentsQuery.data],
  );
  const repliesByParent = useMemo(() => {
    const map = new Map<string, ThreadComment[]>();
    for (const c of commentsQuery.data ?? []) {
      if (c.parent_comment_id) {
        const list = map.get(c.parent_comment_id) ?? [];
        list.push(c);
        map.set(c.parent_comment_id, list);
      }
    }
    return map;
  }, [commentsQuery.data]);

  return (
    <div className="mx-auto flex w-full max-w-[1040px] min-w-0 justify-center lg:gap-6">
      {/* MAIN X-STYLE HOME FEED COLUMN */}
      <section
        onTouchStart={handleFeedTouchStart}
        onTouchMove={handleFeedTouchMove}
        onTouchEnd={handleFeedTouchEnd}
        onTouchCancel={handleFeedTouchEnd}
        className="w-full max-w-[600px] min-w-0 md:border-x border-border/60 min-h-screen bg-background"
      >
        {/* Sticky Blurred X Feed Header (respects iOS top safe area) */}
        <div className="sticky top-[env(safe-area-inset-top)] md:top-0 z-30 border-b border-border/60 bg-background/85 backdrop-blur-xl">
          {/* Primary X 2-Tab Bar: For You | Following + Mobile Search Trigger */}
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => handlePrimaryTabClick("foryou")}
              className="relative flex-1 py-3 text-center text-sm font-semibold transition-colors hover:bg-muted/40"
            >
              <span className={activeTab === "foryou" ? "text-foreground font-bold" : "text-muted-foreground"}>
                For you
              </span>
              {activeTab === "foryou" && (
                <span className="absolute bottom-0 left-1/2 h-1 w-14 -translate-x-1/2 rounded-full bg-primary" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handlePrimaryTabClick("following")}
              className="relative flex-1 py-3 text-center text-sm font-semibold transition-colors hover:bg-muted/40"
            >
              <span className={activeTab === "following" ? "text-foreground font-bold" : "text-muted-foreground"}>
                Following
              </span>
              {activeTab === "following" && (
                <span className="absolute bottom-0 left-1/2 h-1 w-16 -translate-x-1/2 rounded-full bg-primary" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              className="lg:hidden flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground shrink-0"
              aria-label="Search feed"
            >
              {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
            </button>
          </div>

          {/* Secondary Compact Discovery Strip (Trending / Reels / Bookmarks) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-border/40 px-3 py-1.5">
            {(
              [
                { id: "foryou", label: "All Feed" },
                { id: "trending", label: "Trending", icon: Flame },
                { id: "reels", label: "Reels", icon: Film },
                { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              const Icon = "icon" in item ? item.icon : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-colors shrink-0 ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {Icon && <Icon className="h-3 w-3" />}
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Mobile Search Input Bar */}
          {mobileSearchOpen && (
            <div className="lg:hidden border-t border-border/50 px-3 py-2 bg-background">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search posts, #hashtags, or people..."
                  className="pl-9 rounded-full bg-muted/60 border-none h-9"
                />
              </div>
            </div>
          )}
        </div>

        {/* Animated CampusHub Logo Pull-to-Refresh Dropdown */}
        <div
          aria-hidden={!isRefreshing && pullDistance === 0}
          style={{
            height: isRefreshing ? 74 : pullDistance,
          }}
          className={`flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-primary/5 to-transparent ${
            isPulling ? "" : "transition-[height] duration-300 ease-out"
          } ${isRefreshing || pullDistance > 6 ? "border-b border-border/50" : ""}`}
        >
          <div className="relative flex flex-col items-center justify-center gap-1">
            {isRefreshing && (
              <span className="absolute inset-0 -m-2 rounded-full bg-primary/15 blur-md animate-pulse pointer-events-none" />
            )}
            <img
              src="/hub-refresh-logo.png"
              alt="Refreshing CampusHub"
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
              className={`relative h-10 w-auto object-contain select-none drop-shadow-sm ${
                isRefreshing ? "animate-hub-refresh" : ""
              }`}
            />
            {(isRefreshing || pullDistance >= 28) && (
              <span className="text-[10px] font-semibold tracking-wide text-muted-foreground">
                {isRefreshing
                  ? "Refreshing feed..."
                  : pullDistance >= PULL_THRESHOLD
                    ? "Release to refresh"
                    : "Pull to refresh"}
              </span>
            )}
          </div>
        </div>

        {/* Realtime "Show N new posts" X Banner */}
        {newPostsCount > 0 && (
          <button
            type="button"
            onClick={handleShowNewPosts}
            className="w-full border-b border-border/60 py-2.5 text-center text-sm font-medium text-primary hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
          >
            <ArrowUp className="h-4 w-4" />
            Show {newPostsCount} new {newPostsCount === 1 ? "post" : "posts"}
          </button>
        )}

        {/* Inline X Composer (Tablet/Desktop + easily accessible at top on mobile too) */}
        <div className="hidden sm:block border-b border-border/60 px-4 py-3">
          <PostComposer
            onPostCreated={() => queryClient.invalidateQueries({ queryKey: ["feed-posts"] })}
          />
        </div>

        {/* Feed Stream */}
        <div className="w-full min-w-0">
          {postsQuery.isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-2 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <p className="text-sm">Loading feed...</p>
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="px-6 py-16 text-center space-y-3">
              <p className="text-base font-bold text-foreground">
                {activeTab === "following"
                  ? "Your Following feed is quiet"
                  : activeTab === "bookmarks"
                  ? "No saved bookmarks yet"
                  : activeTab === "reels"
                  ? "No video reels posted yet"
                  : "No posts match right now"}
              </p>
              <p className="text-sm text-muted-foreground max-w-xs mx-auto">
                {activeTab === "following"
                  ? "Follow fellow students from For you or Who to follow to see their posts here."
                  : activeTab === "bookmarks"
                  ? "Tap the bookmark icon on any post to save it here for later."
                  : "Be the first to share what's happening on campus."}
              </p>
              {activeTab !== "foryou" ? (
                <Button variant="outline" size="sm" className="rounded-full" onClick={() => setActiveTab("foryou")}>
                  Browse For you
                </Button>
              ) : (
                <Button size="sm" className="rounded-full" onClick={() => setComposeModalOpen(true)}>
                  Create first post
                </Button>
              )}
            </div>
          ) : (
            <>
              {filteredPosts.map((post) => (
                <XPostCard
                  key={post.id}
                  post={post}
                  currentUserId={user?.id}
                  isFollowingAuthor={followingIds.has(post.userId)}
                  onLike={(p) => likeMutation.mutate(p)}
                  onBookmark={(p) => bookmarkMutation.mutate(p)}
                  onRepost={handleRepost}
                  onQuote={handleQuote}
                  onOpenThread={openThread}
                  onToggleFollow={(authorId) => followMutation.mutate(authorId)}
                  onDeletePost={(id) => deletePostMutation.mutate(id)}
                  onHashtagClick={(tag) => navigate(`/trending/${tag}`)}
                  onShare={handleShare}
                  onOpenLightbox={(imgs, idx) => {
                    setLightboxImages(imgs);
                    setLightboxIndex(idx);
                  }}
                />
              ))}
              <div ref={loadMoreRef} className="py-6 text-center text-xs text-muted-foreground">
                {postsQuery.isFetching ? "Loading more posts..." : "You're all caught up"}
              </div>
            </>
          )}
        </div>
      </section>

      {/* DESKTOP RIGHT RAIL (X Search + What's Happening + Who to Follow) */}
      <aside className="hidden lg:flex lg:w-[330px] shrink-0 flex-col gap-4 sticky top-4 self-start">
        {/* Search Input */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            className="pl-10 rounded-full bg-muted/60 border-border/50 focus-visible:ring-primary"
          />
        </div>

        {/* What's Happening */}
        <Card className="rounded-2xl border-border/60 bg-muted/20 shadow-none">
          <CardHeader className="pb-2 pt-4 px-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              <h3 className="font-display font-bold text-base">What's happening</h3>
            </div>
          </CardHeader>
          <CardContent className="px-2 pb-3 space-y-0.5">
            {trendingTopics.length > 0 ? (
              trendingTopics.map((topic, index) => (
                <button
                  key={topic.tag}
                  type="button"
                  onClick={() => navigate(`/trending/${topic.tag}`)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/60"
                >
                  <div>
                    <p className="text-[11px] text-muted-foreground">#{index + 1} · Trending on Campus</p>
                    <p className="text-sm font-bold text-foreground">#{topic.tag}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{topic.count} posts</span>
                </button>
              ))
            ) : (
              <p className="px-3 py-3 text-xs text-muted-foreground">
                No trending hashtags yet. Use #hashtag in a post to start a trend!
              </p>
            )}
          </CardContent>
        </Card>

        {/* Who to Follow */}
        <Card className="rounded-2xl border-border/60 bg-muted/20 shadow-none">
          <CardHeader className="pb-2 pt-4 px-4">
            <h3 className="font-display font-bold text-base">Who to follow</h3>
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-3.5">
            {(suggestedAccountsQuery.data ?? []).map((account: any) => {
              const name = account.display_name || "Campus Member";
              const handleBase =
                account.username || name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 16) || "student";
              const isFollowed = followingIds.has(account.user_id);

              return (
                <div key={account.user_id} className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="h-9 w-9 shrink-0">
                      {account.avatar_url && <AvatarImage src={account.avatar_url} alt={name} />}
                      <AvatarFallback className="bg-primary/15 text-xs font-bold text-primary">
                        {name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <p className="text-sm font-bold truncate">{name}</p>
                        {account.verified_badge && <Verified className="h-3.5 w-3.5 fill-primary text-primary shrink-0" />}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">@{handleBase}</p>
                    </div>
                  </div>
                  <Button
                    variant={isFollowed ? "outline" : "default"}
                    size="sm"
                    className="rounded-full h-8 px-3.5 text-xs font-bold shrink-0"
                    onClick={() => followMutation.mutate(account.user_id)}
                  >
                    {isFollowed ? (
                      <><UserCheck className="mr-1 h-3.5 w-3.5" />Following</>
                    ) : (
                      <><UserPlus className="mr-1 h-3.5 w-3.5" />Follow</>
                    )}
                  </Button>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </aside>

      {/* X-STYLE MOBILE FLOATING '+' COMPOSE BUTTON */}
      <Button
        type="button"
        onClick={() => {
          setQuotedPost(null);
          setComposeModalOpen(true);
        }}
        className="sm:hidden fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-30 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-xl hover:bg-primary/90 active:scale-95 transition-transform"
        size="icon"
        aria-label="New post"
      >
        <Plus className="h-6 w-6" />
      </Button>

      {/* COMPOSE / QUOTE POST MODAL */}
      <Dialog
        open={composeModalOpen}
        onOpenChange={(open) => {
          setComposeModalOpen(open);
          if (!open) setQuotedPost(null);
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg rounded-2xl p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle className="text-base">{quotedPost ? "Quote Post" : "New Post"}</DialogTitle>
          </DialogHeader>
          <PostComposer
            autoFocus
            quotedPost={quotedPost}
            onClearQuote={() => setQuotedPost(null)}
            placeholder={quotedPost ? "Add a comment..." : "What is happening?!"}
            onPostCreated={() => {
              setComposeModalOpen(false);
              setQuotedPost(null);
              queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
            }}
          />
        </DialogContent>
      </Dialog>

      {/* X-STYLE POST THREAD & NESTED REPLIES MODAL */}
      <Dialog open={threadOpen} onOpenChange={setThreadOpen}>
        <DialogContent className="flex max-h-[88vh] w-[calc(100vw-1rem)] sm:max-w-xl flex-col rounded-2xl p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle>Post</DialogTitle>
          </DialogHeader>
          {selectedPost && (
            <ScrollArea className="flex-1 pr-2">
              <div className="space-y-4">
                <div className="flex gap-3 min-w-0">
                  <Avatar className="h-10 w-10 shrink-0">
                    {selectedPost.author.avatarUrl && (
                      <AvatarImage src={selectedPost.author.avatarUrl} alt={selectedPost.author.name} />
                    )}
                    <AvatarFallback className="bg-primary/15 text-primary font-bold">
                      {selectedPost.author.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-sm font-bold">{selectedPost.author.name}</span>
                      {selectedPost.author.verified && <Verified className="h-4 w-4 fill-primary text-primary" />}
                      <span className="text-xs text-muted-foreground">{selectedPost.author.handle}</span>
                      <span className="text-xs text-muted-foreground">· {selectedPost.time}</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-relaxed break-words [overflow-wrap:anywhere]">
                      {selectedPost.content}
                    </p>
                    {selectedPost.images[0] && (
                      <img
                        src={selectedPost.images[0]}
                        alt="Post media"
                        className="mt-2.5 max-h-72 w-full rounded-2xl object-cover border border-border/50"
                      />
                    )}
                    {selectedPost.videoUrl && (
                      <video
                        controls
                        playsInline
                        src={selectedPost.videoUrl}
                        className="mt-2.5 max-h-72 w-full rounded-2xl bg-black"
                      />
                    )}

                    {/* Thread quick stats bar */}
                    <div className="mt-3 flex items-center gap-4 border-y border-border/50 py-2 text-xs text-muted-foreground">
                      <span><strong className="text-foreground">{selectedPost.comments}</strong> Replies</span>
                      <span><strong className="text-foreground">{selectedPost.likes}</strong> Likes</span>
                      <span><strong className="text-foreground">{formatCompactNumber(selectedPost.views)}</strong> Views</span>
                      <button
                        type="button"
                        onClick={() => likeMutation.mutate(selectedPost)}
                        className={`ml-auto inline-flex items-center gap-1 font-medium ${selectedPost.isLiked ? "text-rose-500" : ""}`}
                      >
                        <Heart className={`h-4 w-4 ${selectedPost.isLiked ? "fill-current" : ""}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleShare(selectedPost)}
                        className="inline-flex items-center gap-1"
                      >
                        <Share2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Reply Input */}
                <div className="space-y-2">
                  {replyingTo && (
                    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground">
                      <span>Replying to <strong className="text-foreground">{replyingTo.handle}</strong></span>
                      <button type="button" onClick={() => setReplyingTo(null)} className="hover:text-foreground">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Input
                      placeholder={replyingTo ? `Reply to ${replyingTo.handle}...` : "Post your reply"}
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && commentMutation.mutate()}
                      className="flex-1 rounded-full"
                    />
                    <Button
                      size="sm"
                      className="rounded-full px-4"
                      onClick={() => commentMutation.mutate()}
                      disabled={!newComment.trim() || commentMutation.isPending}
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                {/* Nested Comments List */}
                <div className="space-y-3 pt-1">
                  {commentsQuery.isLoading ? (
                    <p className="text-sm text-muted-foreground">Loading replies...</p>
                  ) : topComments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No replies yet. Start the conversation.</p>
                  ) : (
                    topComments.map((comment) => {
                      const children = repliesByParent.get(comment.id) ?? [];
                      return (
                        <div key={comment.id} className="space-y-2 border-b border-border/40 pb-3">
                          <div className="flex gap-2.5">
                            <Avatar className="h-8 w-8 shrink-0">
                              {comment.avatarUrl && <AvatarImage src={comment.avatarUrl} alt={comment.author} />}
                              <AvatarFallback className="bg-muted text-xs">{comment.avatar}</AvatarFallback>
                            </Avatar>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                <span className="font-bold text-foreground">{comment.author}</span>
                                {comment.verified && <Verified className="h-3.5 w-3.5 fill-primary text-primary" />}
                                <span className="text-muted-foreground">{comment.handle}</span>
                                <span className="text-muted-foreground">· {formatRelativeTime(comment.created_at)}</span>
                              </div>
                              <p className="mt-0.5 text-sm break-words [overflow-wrap:anywhere]">{comment.content}</p>
                              <button
                                type="button"
                                onClick={() => setReplyingTo(comment)}
                                className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                              >
                                <MessageCircle className="h-3 w-3" /> Reply
                              </button>
                            </div>
                          </div>

                          {children.length > 0 && (
                            <div className="ml-8 space-y-2 border-l-2 border-border/60 pl-3">
                              {children.map((reply) => (
                                <div key={reply.id} className="flex gap-2">
                                  <CornerDownRight className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-1" />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 text-xs">
                                      <span className="font-semibold">{reply.author}</span>
                                      <span className="text-muted-foreground">{reply.handle}</span>
                                      <span className="text-muted-foreground">· {formatRelativeTime(reply.created_at)}</span>
                                    </div>
                                    <p className="text-sm break-words [overflow-wrap:anywhere]">{reply.content}</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>

      {/* FULL-SCREEN IMAGE LIGHTBOX */}
      <Dialog open={lightboxImages.length > 0} onOpenChange={(open) => !open && setLightboxImages([])}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-3xl border-none bg-black/95 p-2 sm:p-4 text-white">
          <div className="relative flex items-center justify-center min-h-[260px] max-h-[82vh]">
            {lightboxImages[lightboxIndex] && (
              <img
                src={lightboxImages[lightboxIndex]}
                alt="Expanded media"
                className="max-h-[78vh] w-auto max-w-full rounded-xl object-contain"
              />
            )}
            {lightboxImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setLightboxIndex((i) => (i - 1 + lightboxImages.length) % lightboxImages.length)}
                  className="absolute left-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxIndex((i) => (i + 1) % lightboxImages.length)}
                  className="absolute right-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Feed;
