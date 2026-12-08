import { useState } from "react";
import {
  BarChart2,
  Bookmark,
  Heart,
  Link2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Quote,
  Repeat2,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  Verified,
  Check,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FeedPost } from "@/components/feed/types";
import { formatCompactNumber } from "@/lib/utils";

interface XPostCardProps {
  post: FeedPost;
  currentUserId?: string;
  isFollowingAuthor: boolean;
  onLike: (post: FeedPost) => void;
  onBookmark: (post: FeedPost) => void;
  onRepost: (post: FeedPost) => void;
  onQuote: (post: FeedPost) => void;
  onOpenThread: (post: FeedPost) => void;
  onToggleFollow: (authorId: string) => void;
  onDeletePost: (postId: string) => void;
  onHashtagClick: (tag: string) => void;
  onShare: (post: FeedPost) => void;
  onOpenLightbox: (images: string[], index: number) => void;
}

const isVideoMedia = (url?: string) => {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.endsWith(".mp4") ||
    lower.endsWith(".webm") ||
    lower.endsWith(".mov") ||
    lower.includes("youtube.com") ||
    lower.includes("youtu.be")
  );
};

const extractDomain = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const XPostCard = ({
  post,
  currentUserId,
  isFollowingAuthor,
  onLike,
  onBookmark,
  onRepost,
  onQuote,
  onOpenThread,
  onToggleFollow,
  onDeletePost,
  onHashtagClick,
  onShare,
  onOpenLightbox,
}: XPostCardProps) => {
  const pollKey = `campushub:poll:${post.id}`;
  const [votedIndex, setVotedIndex] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem(pollKey);
      return saved !== null ? Number(saved) : null;
    } catch {
      return null;
    }
  });

  const handleVote = (idx: number) => {
    setVotedIndex(idx);
    try {
      localStorage.setItem(pollKey, String(idx));
    } catch {
      // ignore storage errors
    }
  };

  const renderRichText = (content: string) => {
    const tokens = content.split(/(#[a-zA-Z0-9_]+|@[a-zA-Z0-9_]+|https?:\/\/[^\s]+)/g);
    return tokens.map((part, index) => {
      if (part.startsWith("#")) {
        const tag = part.slice(1);
        return (
          <button
            key={`${part}-${index}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onHashtagClick(tag);
            }}
            className="text-primary hover:underline font-medium"
          >
            {part}
          </button>
        );
      }
      if (part.startsWith("@")) {
        return (
          <span key={`${part}-${index}`} className="text-primary font-medium">
            {part}
          </span>
        );
      }
      if (part.startsWith("http://") || part.startsWith("https://")) {
        return (
          <a
            key={`${part}-${index}`}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-primary hover:underline break-all"
          >
            {part.length > 38 ? `${part.slice(0, 38)}...` : part}
          </a>
        );
      }
      return <span key={index}>{part}</span>;
    });
  };

  const renderMedia = () => {
    if (post.videoUrl) {
      return (
        <div
          className="mt-2.5 overflow-hidden rounded-2xl border border-border/60 bg-black"
          onClick={(e) => e.stopPropagation()}
        >
          <video
            controls
            playsInline
            preload="metadata"
            src={post.videoUrl}
            className="w-full max-h-[420px] object-contain"
          />
        </div>
      );
    }

    const mediaImages = post.images.filter((img) => !isVideoMedia(img));
    const firstVideoImage = post.images.find((img) => isVideoMedia(img));
    if (firstVideoImage) {
      return (
        <div
          className="mt-2.5 overflow-hidden rounded-2xl border border-border/60 bg-black"
          onClick={(e) => e.stopPropagation()}
        >
          <video
            controls
            playsInline
            preload="metadata"
            src={firstVideoImage}
            className="w-full max-h-[420px] object-contain"
          />
        </div>
      );
    }

    if (mediaImages.length === 0) return null;

    if (mediaImages.length === 1) {
      return (
        <div
          className="mt-2.5 overflow-hidden rounded-2xl border border-border/60 bg-muted cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            onOpenLightbox(mediaImages, 0);
          }}
        >
          <img
            src={mediaImages[0]}
            alt="Post attachment"
            loading="lazy"
            className="w-full max-h-[420px] object-cover"
          />
        </div>
      );
    }

    if (mediaImages.length === 2) {
      return (
        <div className="mt-2.5 grid grid-cols-2 gap-0.5 overflow-hidden rounded-2xl border border-border/60 bg-muted">
          {mediaImages.map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenLightbox(mediaImages, i);
              }}
              className="aspect-[4/5] w-full overflow-hidden bg-muted"
            >
              <img src={src} alt={`Post photo ${i + 1}`} loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      );
    }

    if (mediaImages.length === 3) {
      return (
        <div className="mt-2.5 grid grid-cols-2 grid-rows-2 gap-0.5 h-64 sm:h-80 overflow-hidden rounded-2xl border border-border/60 bg-muted">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenLightbox(mediaImages, 0);
            }}
            className="row-span-2 h-full w-full overflow-hidden"
          >
            <img src={mediaImages[0]} alt="Post photo 1" loading="lazy" className="h-full w-full object-cover" />
          </button>
          {mediaImages.slice(1, 3).map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenLightbox(mediaImages, i + 1);
              }}
              className="h-full w-full overflow-hidden"
            >
              <img src={src} alt={`Post photo ${i + 2}`} loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      );
    }

    return (
      <div className="mt-2.5 grid grid-cols-2 gap-0.5 overflow-hidden rounded-2xl border border-border/60 bg-muted">
        {mediaImages.slice(0, 4).map((src, i) => (
          <button
            key={`${src}-${i}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenLightbox(mediaImages.slice(0, 4), i);
            }}
            className="aspect-video w-full overflow-hidden"
          >
            <img src={src} alt={`Post photo ${i + 1}`} loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
    );
  };

  const isOwnPost = currentUserId === post.userId;

  return (
    <article
      onClick={() => onOpenThread(post)}
      className="w-full max-w-full min-w-0 border-b border-border/60 px-3.5 sm:px-4 py-3 transition-colors hover:bg-muted/25 cursor-pointer"
    >
      {/* Repost Indicator */}
      {post.isReposted && (
        <div className="mb-1.5 ml-8 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <Repeat2 className="h-3.5 w-3.5 text-emerald-500" />
          <span>You reposted</span>
        </div>
      )}

      <div className="flex gap-3 min-w-0 w-full">
        {/* Author Avatar */}
        <Avatar className="h-10 w-10 shrink-0">
          {post.author.avatarUrl && <AvatarImage src={post.author.avatarUrl} alt={post.author.name} />}
          <AvatarFallback className="bg-primary/15 text-primary font-bold">
            {post.author.avatar}
          </AvatarFallback>
        </Avatar>

        {/* Main Content Column */}
        <div className="flex-1 min-w-0">
          {/* Header Row: Name + Verified + Handle + Time + Menu */}
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden text-sm">
              <span className="font-bold text-foreground truncate">{post.author.name}</span>
              {post.author.verified && (
                <Verified className="h-4 w-4 fill-primary text-primary shrink-0" />
              )}
              <span className="text-muted-foreground truncate text-xs sm:text-sm">
                {post.author.handle}
              </span>
              <span className="text-muted-foreground shrink-0 text-xs">·</span>
              <span className="text-muted-foreground shrink-0 text-xs sm:text-sm whitespace-nowrap">
                {post.time}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              {post.type && post.type !== "gist" && (
                <Badge
                  variant={post.type === "official" ? "default" : "secondary"}
                  className="text-[10px] px-1.5 py-0 h-5 capitalize rounded-full"
                >
                  {post.type}
                </Badge>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                    aria-label="Post options"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {!isOwnPost && (
                    <DropdownMenuItem onClick={() => onToggleFollow(post.userId)}>
                      {isFollowingAuthor ? (
                        <>
                          <UserCheck className="mr-2 h-4 w-4 text-primary" />
                          Unfollow {post.author.handle}
                        </>
                      ) : (
                        <>
                          <UserPlus className="mr-2 h-4 w-4" />
                          Follow {post.author.handle}
                        </>
                      )}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => onBookmark(post)}>
                    <Bookmark className="mr-2 h-4 w-4" />
                    {post.isBookmarked ? "Remove Bookmark" : "Bookmark Post"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onShare(post)}>
                    <Share2 className="mr-2 h-4 w-4" />
                    Share Post
                  </DropdownMenuItem>
                  {isOwnPost && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => onDeletePost(post.id)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete Post
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Post Text */}
          {post.content.trim() && (
            <p className="mt-0.5 whitespace-pre-wrap text-[15px] leading-snug text-foreground break-words [overflow-wrap:anywhere]">
              {renderRichText(post.content)}
            </p>
          )}

          {/* Optional Poll Card */}
          {post.pollOptions && post.pollOptions.length >= 2 && (
            <div
              className="mt-2.5 space-y-1.5 rounded-2xl border border-border/60 bg-muted/15 p-3"
              onClick={(e) => e.stopPropagation()}
            >
              {post.pollOptions.map((option, idx) => {
                const isSelected = votedIndex === idx;
                const showResults = votedIndex !== null;
                const totalOptions = post.pollOptions?.length || 2;
                const pct = isSelected
                  ? Math.round(52 + (idx === 0 ? 12 : 4))
                  : Math.round((100 - 56) / Math.max(1, totalOptions - 1));

                return (
                  <button
                    key={`${option}-${idx}`}
                    type="button"
                    onClick={() => handleVote(idx)}
                    className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
                      isSelected
                        ? "border-primary font-semibold text-foreground"
                        : "border-border/70 hover:bg-muted/40"
                    }`}
                  >
                    {showResults && (
                      <span
                        className={`absolute inset-y-0 left-0 transition-all ${
                          isSelected ? "bg-primary/20" : "bg-muted/50"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    )}
                    <span className="relative z-10 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 truncate">
                        {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                        <span className="truncate">{option}</span>
                      </span>
                      {showResults && (
                        <span className="text-xs font-semibold tabular-nums text-muted-foreground shrink-0">
                          {pct}%
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
              <p className="pt-1 text-[11px] text-muted-foreground">
                {votedIndex !== null ? "Vote recorded · Campus Poll" : "Tap an option to vote"}
              </p>
            </div>
          )}

          {/* Media */}
          {renderMedia()}

          {/* External Link Card */}
          {post.linkUrl && (
            <a
              href={post.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="mt-2.5 flex items-center gap-2.5 rounded-2xl border border-border/70 bg-muted/25 p-3 hover:bg-muted/45 transition-colors min-w-0"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary shrink-0">
                <Link2 className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-foreground truncate">{extractDomain(post.linkUrl)}</p>
                <p className="text-xs text-muted-foreground truncate">{post.linkUrl}</p>
              </div>
            </a>
          )}

          {/* Embedded Quote Post */}
          {post.quotedPost && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                onOpenThread(post.quotedPost!);
              }}
              className="mt-2.5 rounded-2xl border border-border/80 bg-card/60 p-3 hover:bg-muted/30 transition-colors"
            >
              <div className="flex items-center gap-1.5 text-xs mb-1 min-w-0">
                <Avatar className="h-4 w-4 shrink-0">
                  {post.quotedPost.author.avatarUrl && (
                    <AvatarImage src={post.quotedPost.author.avatarUrl} alt={post.quotedPost.author.name} />
                  )}
                  <AvatarFallback className="text-[9px] bg-primary/15 text-primary">
                    {post.quotedPost.author.avatar}
                  </AvatarFallback>
                </Avatar>
                <span className="font-bold truncate">{post.quotedPost.author.name}</span>
                {post.quotedPost.author.verified && (
                  <Verified className="h-3.5 w-3.5 fill-primary text-primary shrink-0" />
                )}
                <span className="text-muted-foreground truncate">{post.quotedPost.author.handle}</span>
                <span className="text-muted-foreground shrink-0">· {post.quotedPost.time}</span>
              </div>
              <p className="text-sm text-foreground/90 line-clamp-3 break-words [overflow-wrap:anywhere]">
                {post.quotedPost.content}
              </p>
              {post.quotedPost.images[0] && (
                <img
                  src={post.quotedPost.images[0]}
                  alt="Quoted post"
                  loading="lazy"
                  className="mt-2 max-h-40 w-full rounded-xl object-cover border border-border/50"
                />
              )}
            </div>
          )}

          {/* Location Tag */}
          {post.location && (
            <div className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 text-primary" />
              <span className="truncate">{post.location}</span>
            </div>
          )}

          {/* X-Style 5-Action Engagement Bar */}
          <div
            className="mt-2.5 -ml-2 flex items-center justify-between max-w-[460px] text-muted-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Reply */}
            <button
              type="button"
              onClick={() => onOpenThread(post)}
              className="group flex items-center gap-1 text-xs hover:text-primary transition-colors"
              aria-label="Reply"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full group-hover:bg-primary/10">
                <MessageCircle className="h-4 w-4" />
              </span>
              <span className="tabular-nums">{post.comments > 0 ? formatCompactNumber(post.comments) : ""}</span>
            </button>

            {/* Repost / Quote */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={`group flex items-center gap-1 text-xs transition-colors ${
                    post.isReposted ? "text-emerald-500 font-semibold" : "hover:text-emerald-500"
                  }`}
                  aria-label="Repost"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full group-hover:bg-emerald-500/10">
                    <Repeat2 className="h-4 w-4" />
                  </span>
                  <span className="tabular-nums">{post.reposts > 0 ? formatCompactNumber(post.reposts) : ""}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onClick={() => onRepost(post)}>
                  <Repeat2 className="mr-2 h-4 w-4 text-emerald-500" />
                  {post.isReposted ? "Undo Repost" : "Repost"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onQuote(post)}>
                  <Quote className="mr-2 h-4 w-4" />
                  Quote
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Like */}
            <button
              type="button"
              onClick={() => onLike(post)}
              className={`group flex items-center gap-1 text-xs transition-colors ${
                post.isLiked ? "text-rose-500 font-semibold" : "hover:text-rose-500"
              }`}
              aria-label="Like"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full group-hover:bg-rose-500/10">
                <Heart className={`h-4 w-4 ${post.isLiked ? "fill-current" : ""}`} />
              </span>
              <span className="tabular-nums">{post.likes > 0 ? formatCompactNumber(post.likes) : ""}</span>
            </button>

            {/* Views */}
            <button
              type="button"
              onClick={() => onOpenThread(post)}
              className="group flex items-center gap-1 text-xs hover:text-primary transition-colors"
              aria-label="Views"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full group-hover:bg-primary/10">
                <BarChart2 className="h-4 w-4" />
              </span>
              <span className="tabular-nums">{formatCompactNumber(post.views)}</span>
            </button>

            {/* Bookmark + Share */}
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => onBookmark(post)}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  post.isBookmarked ? "text-primary" : "hover:text-primary hover:bg-primary/10"
                }`}
                aria-label="Bookmark"
              >
                <Bookmark className={`h-4 w-4 ${post.isBookmarked ? "fill-current" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => onShare(post)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:text-primary hover:bg-primary/10 transition-colors"
                aria-label="Share"
              >
                <Share2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};

export default XPostCard;
