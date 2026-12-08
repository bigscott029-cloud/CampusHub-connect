import { describe, expect, it } from "vitest";
import {
  encodePollInContent,
  extractPollFromContent,
  formatXTime,
  parseQuoteIdFromLink,
  QUOTE_URL_PREFIX,
} from "@/components/feed/types";

describe("X Feed helpers", () => {
  it("encodes and extracts poll options cleanly", () => {
    const encoded = encodePollInContent("Best study spot?", ["Main Library", "Engineering Hall", ""]);
    const { cleanContent, pollOptions } = extractPollFromContent(encoded);
    expect(cleanContent).toBe("Best study spot?");
    expect(pollOptions).toEqual(["Main Library", "Engineering Hall"]);
  });

  it("ignores poll marker when fewer than 2 options", () => {
    const encoded = encodePollInContent("Just text", ["Only one"]);
    expect(encoded).toBe("Just text");
    expect(extractPollFromContent(encoded).pollOptions).toEqual([]);
  });

  it("parses quote post IDs from link_url", () => {
    expect(parseQuoteIdFromLink(`${QUOTE_URL_PREFIX}abc-123`)).toBe("abc-123");
    expect(parseQuoteIdFromLink("https://example.com")).toBeNull();
  });

  it("formats compact X timestamps", () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    expect(formatXTime(fiveMinutesAgo)).toBe("5m");
  });
});
