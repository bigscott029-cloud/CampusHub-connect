import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export const GLOBAL_PRESENCE_CHANNEL = "campushub:global-presence";
export const RECENT_OFFLINE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes -> "Last seen Xm ago"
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

/**
 * Publishes this signed-in user's live presence while the app is visible/active,
 * untracks cleanly on swipe-out/hide, and refreshes profiles.last_active_at.
 */
export const usePresenceHeartbeat = (userId?: string | null) => {
  useEffect(() => {
    if (!userId) return;

    const stampLastActive = async () => {
      try {
        await supabase
          .from("profiles")
          .update({ last_active_at: new Date().toISOString() })
          .eq("user_id", userId);
      } catch {
        // non-fatal if offline
      }
    };

    const channel = supabase.channel(GLOBAL_PRESENCE_CHANNEL, {
      config: { presence: { key: userId } },
    });

    let subscribed = false;

    const syncTrack = () => {
      if (!subscribed) return;
      if (document.visibilityState === "visible") {
        void channel.track({ user_id: userId, online_at: new Date().toISOString() });
        void stampLastActive();
      } else {
        void channel.untrack();
        void stampLastActive();
      }
    };

    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        subscribed = true;
        syncTrack();
      }
    });

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void stampLastActive();
      }
    }, ACTIVE_HEARTBEAT_MS);

    const onVisibility = () => syncTrack();
    const onPageHide = () => {
      void channel.untrack();
      void stampLastActive();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      void channel.untrack();
      void stampLastActive();
      void supabase.removeChannel(channel);
    };
  }, [userId]);
};

/**
 * Subscribes to the shared Realtime Presence channel and returns a live Set<string> of online user IDs.
 */
export const useLiveOnlineUsers = (enabled = true): Set<string> => {
  const [onlineIds, setOnlineIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!enabled) return;

    const channel = supabase.channel(GLOBAL_PRESENCE_CHANNEL);

    const updateFromState = () => {
      const state = channel.presenceState<Record<string, unknown>>();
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
      setOnlineIds(ids);
    };

    channel
      .on("presence", { event: "sync" }, updateFromState)
      .on("presence", { event: "join" }, updateFromState)
      .on("presence", { event: "leave" }, updateFromState)
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled]);

  return onlineIds;
};
