export interface ConversationView {
  id: string;
  otherUserId: string;
  name: string;
  handle: string;
  userType?: string;
  avatarUrl?: string | null;
  bio?: string | null;
  universityName?: string | null;
  lastMessage: string;
  lastMessageAt: string;
  lastMessageIsMine: boolean;
  lastMessageIsRead: boolean;
  time: string;
  unread: number;
  isOnline?: boolean;
  presenceState?: "online" | "recent" | "offline";
  presenceLabel?: string;
  lastActiveAt?: string | null;
}

export interface MessageView {
  id: string;
  sender_id: string;
  content: string;
  created_at: string;
  expires_at?: string | null;
  is_read?: boolean | null;
  view_once?: boolean | null;
  viewed_at?: string | null;
  reference_id?: string | null;
  reference_type?: string | null;
  saved_by?: string[] | null;
}

export interface PeopleSearchResult {
  user_id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
  user_type?: string | null;
  friendship_status: string | null;
  friendship_id: string | null;
}

export interface ParsedMessage {
  replyHeader: string | null;
  forwardHeader: string | null;
  mediaUrl: string | null;
  mediaKind: "image" | "video" | null;
  body: string;
}

const MEDIA_IMG_RE = /^\[media:image\]\(([^)]+)\)\n?/;
const MEDIA_VID_RE = /^\[media:video\]\(([^)]+)\)\n?/;
const REPLY_PREFIX_RE = /^(?:↩️|\[Status Reply\]|\[Post Reply\]|\[Replied to Status\]:|Replying to:)\s*([^\n]+)\n?/;
const FORWARD_PREFIX_RE = /^↪\s*Forwarded from ([^\n]+)\n?/;

export const encodeChatMessage = (opts: {
  text: string;
  replyTo?: { authorName: string; snippet: string } | null;
  forwardedFrom?: string | null;
  mediaUrl?: string | null;
  mediaKind?: "image" | "video" | null;
}): string => {
  const parts: string[] = [];
  if (opts.forwardedFrom) {
    parts.push(`↪ Forwarded from ${opts.forwardedFrom}`);
  } else if (opts.replyTo) {
    const cleanSnippet = opts.replyTo.snippet.replace(/\s+/g, " ").slice(0, 70);
    parts.push(`↩️ ${opts.replyTo.authorName}: ${cleanSnippet}`);
  }
  if (opts.mediaUrl && opts.mediaKind) {
    parts.push(`[media:${opts.mediaKind}](${opts.mediaUrl})`);
  }
  if (opts.text.trim()) {
    parts.push(opts.text.trim());
  }
  return parts.join("\n");
};

export const parseChatMessage = (raw: string): ParsedMessage => {
  let rest = raw || "";
  let forwardHeader: string | null = null;
  let replyHeader: string | null = null;
  let mediaUrl: string | null = null;
  let mediaKind: "image" | "video" | null = null;

  const fwdMatch = rest.match(FORWARD_PREFIX_RE);
  if (fwdMatch) {
    forwardHeader = fwdMatch[1].trim();
    rest = rest.slice(fwdMatch[0].length);
  }

  const replyMatch = rest.match(REPLY_PREFIX_RE);
  if (replyMatch) {
    replyHeader = replyMatch[1].trim();
    rest = rest.slice(replyMatch[0].length);
  }

  const imgMatch = rest.match(MEDIA_IMG_RE);
  if (imgMatch) {
    mediaKind = "image";
    mediaUrl = imgMatch[1].trim();
    rest = rest.slice(imgMatch[0].length);
  } else {
    const vidMatch = rest.match(MEDIA_VID_RE);
    if (vidMatch) {
      mediaKind = "video";
      mediaUrl = vidMatch[1].trim();
      rest = rest.slice(vidMatch[0].length);
    }
  }

  return {
    replyHeader,
    forwardHeader,
    mediaUrl,
    mediaKind,
    body: rest.trim(),
  };
};

export const formatMessagePreview = (raw: string): string => {
  const parsed = parseChatMessage(raw);
  if (parsed.mediaKind === "image") return parsed.body ? `📷 ${parsed.body}` : "📷 Photo";
  if (parsed.mediaKind === "video") return parsed.body ? `🎥 ${parsed.body}` : "🎥 Video";
  if (parsed.forwardHeader) return `↪ ${parsed.body || "Forwarded message"}`;
  return parsed.body || raw;
};

export const formatClockTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

export const formatChatListTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "New";
  const now = new Date();
  const diffDays = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      86400000,
  );
  if (diffDays === 0) return formatClockTime(iso);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
};

export const formatDateDivider = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Today";
  const now = new Date();
  const diffDays = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      86400000,
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
};
