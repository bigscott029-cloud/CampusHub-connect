import { useEffect } from "react";
import { useLocation, NavLink } from "react-router-dom";
import {
  Home,
  MessageCircle,
  ShoppingBag,
  BookOpen,
  LayoutDashboard,
  PlusCircle,
  Compass,
  Search,
  Bell,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { fetchUnreadMessagesTotal, UNREAD_SYNC_EVENT } from "@/lib/chatReadState";

interface AdaptiveBottomNavProps {
  onOpenMore?: () => void;
}

interface NavItemConfig {
  title: string;
  url: string;
  icon: typeof Home;
}

export const AdaptiveBottomNav = (_props: AdaptiveBottomNavProps) => {
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const rawRole = user?.user_metadata?.user_type || "student";

  const userCategory =
    rawRole === "agent_trader" || rawRole === "trader" || rawRole === "agent"
      ? "trader_agent"
      : rawRole === "community" || rawRole === "regular"
      ? "community"
      : "student";

  // Exact unread message count across all chats, updated in real time
  const unreadMessagesQuery = useQuery({
    queryKey: ["bottom-nav-unread", user?.id],
    enabled: Boolean(user),
    queryFn: async () => (user ? fetchUnreadMessagesTotal(user.id) : 0),
  });

  useEffect(() => {
    if (!user?.id) return;

    const invalidateUnread = () => {
      queryClient.invalidateQueries({ queryKey: ["bottom-nav-unread", user.id] });
    };

    const channel = supabase
      .channel(`nav-unread-sync-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, invalidateUnread)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, invalidateUnread)
      .subscribe();

    window.addEventListener(UNREAD_SYNC_EVENT, invalidateUnread);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener(UNREAD_SYNC_EVENT, invalidateUnread);
    };
  }, [user?.id, queryClient]);

  const unreadCount = unreadMessagesQuery.data ?? 0;

  let personaNavItems: NavItemConfig[] = [];

  if (userCategory === "trader_agent") {
    personaNavItems = [
      { title: "Business", url: "/dashboard", icon: LayoutDashboard },
      { title: "Post Good", url: "/hostel/create", icon: PlusCircle },
      { title: "Inquiries", url: "/messages", icon: MessageCircle },
      { title: "Market", url: "/marketplace", icon: ShoppingBag },
      { title: "Alerts", url: "/notifications", icon: Bell },
    ];
  } else if (userCategory === "community") {
    personaNavItems = [
      { title: "Home", url: "/feed", icon: Home },
      { title: "Explore", url: "/explore", icon: Compass },
      { title: "Market", url: "/marketplace", icon: ShoppingBag },
      { title: "Chats", url: "/messages", icon: MessageCircle },
      { title: "Alerts", url: "/notifications", icon: Bell },
    ];
  } else {
    personaNavItems = [
      { title: "Home", url: "/feed", icon: Home },
      { title: "Explore", url: "/explore", icon: Search },
      { title: "Chats", url: "/messages", icon: MessageCircle },
      { title: "Market", url: "/marketplace", icon: ShoppingBag },
      { title: "Academic", url: "/academic", icon: BookOpen },
    ];
  }

  const isCurrentActive = (url: string) => {
    if (url === "/dashboard") return location.pathname === "/dashboard";
    return location.pathname.startsWith(url);
  };

  const handleItemClick = (url: string, active: boolean) => {
    if (url === "/feed" && active) {
      if (window.scrollY > 24) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        window.dispatchEvent(new CustomEvent("campushub:refresh-feed"));
      }
    } else if (url === "/messages") {
      if (active) {
        window.dispatchEvent(new CustomEvent("campushub:chats-tab-press"));
      } else {
        window.dispatchEvent(new CustomEvent("campushub:reset-chat-selection"));
      }
    } else if (active) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/90 backdrop-blur-xl border-t border-border/70 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
      <div className="grid grid-cols-5 items-center min-h-14 pt-1 max-w-lg mx-auto px-1">
        {personaNavItems.map((item) => {
          const active = isCurrentActive(item.url);
          const Icon = item.icon;
          const isMessages = item.url === "/messages";

          return (
            <NavLink
              key={item.title}
              to={item.url}
              onClick={() => handleItemClick(item.url, active)}
              className={`relative flex flex-col items-center justify-center h-full w-full py-1 text-center transition-all ${
                active
                  ? "text-primary font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <div className="relative">
                <div
                  className={`p-1 rounded-xl transition-colors ${
                    active ? "bg-primary/10 text-primary" : ""
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>

                {isMessages && unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1.5 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white shadow-sm ring-2 ring-background tabular-nums">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </div>

              <span className="text-[10px] tracking-tight mt-0.5 truncate max-w-[56px]">
                {item.title}
              </span>

              {active && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-primary" />
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
};

export default AdaptiveBottomNav;
