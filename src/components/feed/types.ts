export interface FeedAuthor {
  id: string;
  name: string;
  handle: string;
  avatar: string;
  avatarUrl?: string | null;
  verified: boolean;
}

export interface FeedPost {
  id: string;
  userId: string;
  author: FeedAuthor;
  type: string;
  content: string;
  time: string;
  createdAt: string;
  likes: number;
  comments: number;
  reposts: number;
  views: number;
  isLiked: boolean;
  isBookmarked: boolean;
  isReposted: boolean;
  images: string[];
  videoUrl?: string;
  linkUrl?: string;
  location?: string;
  hashtags: string[];
  quotedPostId?: string | null;
  quotedPost?: FeedPost | null;
  pollOptions?: string[];
}

export interface ThreadComment {
  id: string;
  user_id: string;
  parent_comment_id: string | null;
  content: string;
  likes_count: number;
  created_at: string;
  author: string;
  handle: string;
  avatar: string;
  avatarUrl?: string | null;
  verified: boolean;
}

export const formatXTime = (value: string | Date): string => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "now";

  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return `${Math.max(1, diffSec)}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;

  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const POLL_MARKER_RE = /\n?\[poll:([^\]]+)\]\s*$/;

export const encodePollInContent = (content: string, pollOptions: string[]): string => {
  const cleanOptions = pollOptions.map((o) => o.trim().replace(/[|\]]/g, "")).filter(Boolean);
  if (cleanOptions.length < 2) return content.trim();
  return `${content.trim()}\n[poll:${cleanOptions.join("|")}]`;
};

export const extractPollFromContent = (rawContent: string): { cleanContent: string; pollOptions: string[] } => {
  const match = rawContent.match(POLL_MARKER_RE);
  if (!match) {
    return { cleanContent: rawContent, pollOptions: [] };
  }
  const options = match[1]
    .split("|")
    .map((o) => o.trim())
    .filter(Boolean);
  return {
    cleanContent: rawContent.replace(POLL_MARKER_RE, "").trim(),
    pollOptions: options.length >= 2 ? options : [],
  };
};

export const QUOTE_URL_PREFIX = "campushub://quote/";

export const parseQuoteIdFromLink = (linkUrl?: string | null): string | null => {
  if (!linkUrl || !linkUrl.startsWith(QUOTE_URL_PREFIX)) return null;
  return linkUrl.slice(QUOTE_URL_PREFIX.length).trim() || null;
};
