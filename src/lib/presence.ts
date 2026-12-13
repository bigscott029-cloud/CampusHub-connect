import { useEffect, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export const GLOBAL_PRESENCE_CHANNEL = "campushub:global-presence";
export const RECENT_OFFLINE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes -> "last seen Xm ago"
export const ACTIVE_HEARTBEAT_MS = 45 * 1000; // 45s heartbeat

export type PresenceState = "online" | "recent" | "offline";

export interface PresenceInfo {
  state: PresenceState;
  label: string;
}

/**
 * Resolves a user's presence using live Supabase Realtime Presence + last_active_at fallback:
 *  - Connected now (or heartbeat < 90s): Online / Active
 *  - Briefly offline (within 2-5 min window): Last seen Xm ago (no green active dot)
 *  - Offline longer than 5 minutes: Offline
 */
export const resolvePresenceStatus = (
  userId: string,
  liveOnlineIds: Set<string>,
  lastActiveAt?: string | null,
): PresenceInfo => {
  if (liveOnlineIds.has(userId)) {
    return { state: "online", label: "Active now" };
  }

  if (lastActiveAt) {
    const ts = new Date(lastActiveAt).getTime();
    if (!Number.isNaN(ts)) {
      const diffMs = Math.max(0, Date.now() - ts);
      if (diffMs < 90 * 1000) {
        return { state: "online", label: "Active now" };
      }
      if (diffMs <= RECENT_OFFLINE_WINDOW_MS) {
        const mins = Math.max(1, Math.floor(diffMs / 60_000));
        return { state: "recent", label: `last seen ${mins}m ago` };
      }
    }
  }

  return { state: "offline", label: "Offline" };
};

// Shared ref-counted singleton channel so heartbeat & online-users listeners never collide or double-subscribe.
let sharedChannel: RealtimeChannel | null = null;
let sharedUserId: string | null = null;
let isSubscribed = false;
let refCount = 0;
let cachedOnlineIds = new Set<string>();
const presenceListeners = new Set<(ids: Set<string>) => void>();

const extractOnlineIds = (ch: RealtimeChannel): Set<string> => {
  const state = ch.presenceState<Record<string, unknown>>();
  const ids = new Set<string>();
  for (const key of Object.keys(state)) {
    if (key) ids.add(key);
    const entries = state[key];
    if (Array.isArray(entries)) {
      for (const item of entries) {
        if (item && typeof item.user_id === "string") {
          ids.add(item.user_id);
        }
      }
    }
  }
  return ids;
};

const notifyListeners = () => {
  if (!sharedChannel) return;
  cachedOnlineIds = extractOnlineIds(sharedChannel);
  presenceListeners.forEach((cb) => cb(cachedOnlineIds));
};

const acquirePresenceChannel = (userId?: string | null) => {
  const desiredKey = userId || "anon";
  if (sharedChannel && sharedUserId && userId && sharedUserId !== desiredKey) {
    const old = sharedChannel;
    sharedChannel = null;
    isSubscribed = false;
    void supabase.removeChannel(old);
  }

  if (!sharedChannel) {
    sharedUserId = desiredKey;
    const ch = supabase.channel(GLOBAL_PRESENCE_CHANNEL, {
      config: { presence: { key: desiredKey } },
    });
    sharedChannel = ch;
    isSubscribed = false;
    ch.on("presence", { event: "sync" }, notifyListeners)
      .on("presence", { event: "join" }, notifyListeners)
      .on("presence", { event: "leave" }, notifyListeners)
      .subscribe((status) => {
        if (sharedChannel !== ch) return;
        if (status === "SUBSCRIBED") {
          isSubscribed = true;
          if (sharedUserId && sharedUserId !== "anon" && document.visibilityState === "visible") {
            void ch.track({ user_id: sharedUserId, online_at: new Date().toISOString() });
          }
          notifyListeners();
        } else if (status === "CLOSED" || status === "CHANNEL_ERROR") {
          isSubscribed = false;
        }
      });
  }

  refCount += 1;
  return sharedChannel;
};

const releasePresenceChannel = () => {
  refCount = Math.max(0, refCount - 1);
  if (refCount === 0 && sharedChannel) {
    const old = sharedChannel;
    sharedChannel = null;
    sharedUserId = null;
    isSubscribed = false;
    cachedOnlineIds = new Set();
    void old.untrack();
    void supabase.removeChannel(old);
  }
};

/**
 * Publishes this signed-in user's live presence while the app is visible/active,
 * untracks cleanly on swipe-out/hide, and throttles profiles.last_active_at updates.
 */
export const usePresenceHeartbeat = (userId?: string | null) => {
  useEffect(() => {
    if (!userId) return;

    let lastStampAt = 0;
    const stampLastActive = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastStampAt < 25_000) return;
      lastStampAt = now;
      try {
        await supabase
          .from("profiles")
          .update({ last_active_at: new Date(now).toISOString() })
          .eq("user_id", userId);
      } catch {
        // non-fatal if offline
      }
    };

    const ch = acquirePresenceChannel(userId);

    const syncTrack = () => {
      if (!isSubscribed || sharedChannel !== ch) return;
      if (document.visibilityState === "visible") {
        void ch.track({ user_id: userId, online_at: new Date().toISOString() });
        void stampLastActive(false);
      } else {
        void ch.untrack();
        void stampLastActive(true);
      }
    };

    // Defer first DB heartbeat slightly so initial page data loads without contention
    const bootTimer = window.setTimeout(() => {
      if (document.visibilityState === "visible") {
        syncTrack();
        void stampLastActive(true);
      }
    }, 1200);

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void stampLastActive(true);
      }
    }, ACTIVE_HEARTBEAT_MS);

    const onVisibility = () => syncTrack();
    const onPageHide = () => {
      void ch.untrack();
      void stampLastActive(true);
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearTimeout(bootTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      void ch.untrack();
      void stampLastActive(true);
      releasePresenceChannel();
    };
  }, [userId]);
};

/**
 * Subscribes to the shared Realtime Presence channel and returns a live Set<string> of online user IDs.
 */
export const useLiveOnlineUsers = (enabled = true): Set<string> => {
  const [onlineIds, setOnlineIds] = useState<Set<string>>(() => cachedOnlineIds);

  useEffect(() => {
    if (!enabled) return;

    const listener = (ids: Set<string>) => setOnlineIds(ids);
    presenceListeners.add(listener);
    acquirePresenceChannel();
    setOnlineIds(cachedOnlineIds);

    return () => {
      presenceListeners.delete(listener);
      releasePresenceChannel();
    };
  }, [enabled]);

  return onlineIds;
};
