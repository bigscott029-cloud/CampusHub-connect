import { describe, expect, it, beforeEach } from "vitest";
import {
  computeUnreadByConversation,
  setReadCursor,
  clearManualUnread,
} from "@/lib/chatReadState";
import {
  encodeChatMessage,
  formatMessagePreview,
  parseChatMessage,
} from "@/components/messages/chatTypes";
import { normalizePhoneTail10 } from "@/lib/contactDiscovery";

describe("Real-time per-chat unread count sync", () => {
  const userId = "user-1";

  beforeEach(() => {
    localStorage.clear();
  });

  it("totals unread messages across chats (e.g. 10 chats = 12 msgs) and decrements immediately when a chat is opened", () => {
    const rows = [
      { conversation_id: "c1", created_at: "2026-12-07T10:00:00Z", is_read: false },
      { conversation_id: "c1", created_at: "2026-12-07T10:01:00Z", is_read: false },
      { conversation_id: "c2", created_at: "2026-12-07T10:02:00Z", is_read: false },
      { conversation_id: "c2", created_at: "2026-12-07T10:03:00Z", is_read: false },
      ...Array.from({ length: 8 }, (_, idx) => ({
        conversation_id: `c${idx + 3}`,
        created_at: `2026-12-07T10:0${idx}:00Z`,
        is_read: false,
      })),
    ];

    const initial = computeUnreadByConversation(rows, userId);
    expect(initial.total).toBe(12);
    expect(initial.perChat.get("c1")).toBe(2);
    expect(initial.perChat.get("c2")).toBe(2);

    // User opens chat c1 (which had 2 unread messages)
    setReadCursor(userId, "c1", "2026-12-07T10:01:00Z");
    clearManualUnread(userId, "c1");

    const afterOneOpened = computeUnreadByConversation(rows, userId);
    expect(afterOneOpened.total).toBe(10);
    expect(afterOneOpened.perChat.get("c1")).toBeUndefined();

    // New incoming message arrives in c1 later -> becomes unread (1)
    const withNewMsg = [
      ...rows,
      { conversation_id: "c1", created_at: "2026-12-07T10:05:00Z", is_read: false },
    ];
    const afterNewMsg = computeUnreadByConversation(withNewMsg, userId);
    expect(afterNewMsg.perChat.get("c1")).toBe(1);
    expect(afterNewMsg.total).toBe(11);
  });
});

describe("Telegram message encoding & parsing", () => {
  it("encodes and parses reply + media messages cleanly", () => {
    const encoded = encodeChatMessage({
      text: "Check this photo!",
      replyTo: { authorName: "Ada", snippet: "Send the lecture notes" },
      mediaUrl: "https://example.com/notes.jpg",
      mediaKind: "image",
    });

    const parsed = parseChatMessage(encoded);
    expect(parsed.replyHeader).toContain("Ada: Send the lecture notes");
    expect(parsed.mediaKind).toBe("image");
    expect(parsed.mediaUrl).toBe("https://example.com/notes.jpg");
    expect(parsed.body).toBe("Check this photo!");
    expect(formatMessagePreview(encoded)).toBe("📷 Check this photo!");
  });

  it("encodes and parses forwarded messages", () => {
    const encoded = encodeChatMessage({
      text: "Exam moved to Friday",
      forwardedFrom: "Tunde",
    });
    const parsed = parseChatMessage(encoded);
    expect(parsed.forwardHeader).toBe("Tunde");
    expect(parsed.body).toBe("Exam moved to Friday");
  });

  it("normalizes Nigerian and international phone formats consistently", () => {
    expect(normalizePhoneTail10("+234 805 145 4564")).toBe("8051454564");
    expect(normalizePhoneTail10("0805-145-4564")).toBe("8051454564");
    expect(normalizePhoneTail10("123")).toBe("");
  });
});
