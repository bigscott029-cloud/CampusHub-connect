import { useState, useRef, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { SidebarProvider } from "@/components/ui/sidebar";
import DashboardSidebar from "@/components/dashboard/DashboardSidebar";
import CampusAIButton from "@/components/ai/CampusAIButton";
import { ShieldAlert, Megaphone, X, Bell } from "lucide-react";
import AdaptiveBottomNav from "@/components/dashboard/AdaptiveBottomNav";
import LeftProfileDrawer from "@/components/dashboard/LeftProfileDrawer";
import NotificationOverlay from "@/components/dashboard/NotificationOverlay";
import AdPlacementModal from "@/components/ads/AdPlacementModal";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from "@/hooks/useAuth";
import useInactivityLogout from "@/hooks/useInactivityLogout";
import { supabase } from "@/integrations/supabase/client";
import { fetchUnreadMessagesTotal, UNREAD_SYNC_EVENT } from "@/lib/chatReadState";

const DashboardLayout = () => {
  const { user, isEmailVerified, gracePeriodDaysRemaining } = useAuth();
  const location = useLocation();
  const isFeedPage = location.pathname === "/feed";
  useInactivityLogout();
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [adModalOpen, setAdModalOpen] = useState(false);
  const [hideBanner, setHideBanner] = useState(false);
  const [headerVisible, setHeaderVisible] = useState(true);

  const lastScrollY = useRef(0);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const displayName = user?.user_metadata?.display_name || user?.email?.split("@")[0] || "U";
  const avatarUrl = user?.user_metadata?.avatar_url as string | undefined;

  // Unread notifications count
  const notifCountQuery = useQuery({
    queryKey: ["header-unread-notifs", user?.id],
    enabled: Boolean(user),
    refetchInterval: 25000,
    queryFn: async () => {
      if (!user) return 0;
      const { count } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("is_read", false);
      return count ?? 0;
    },
  });

  const unreadNotifs = notifCountQuery.data ?? 0;
  const unreadMessagesNavQuery = useQuery({
    queryKey: ["bottom-nav-unread", user?.id],
    enabled: Boolean(user),
    queryFn: async () => (user ? fetchUnreadMessagesTotal(user.id) : 0),
  });
  const totalBellCount = unreadNotifs + (unreadMessagesNavQuery.data ?? 0);

  // Realtime sync for header notifications & unread messages
  useEffect(() => {
    if (!user?.id) return;
    const syncUnread = () => unreadMessagesNavQuery.refetch();
    const channel = supabase
      .channel(`header-notifs-realtime-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        () => notifCountQuery.refetch(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages" },
        syncUnread,
      )
      .subscribe();
    window.addEventListener(UNREAD_SYNC_EVENT, syncUnread);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener(UNREAD_SYNC_EVENT, syncUnread);
    };
  }, [user?.id, notifCountQuery, unreadMessagesNavQuery]);

  // Hide-on-scroll-down, reveal-on-scroll-up (used for non-feed mobile pages)
  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      if (currentScrollY > 70) {
        if (currentScrollY > lastScrollY.current && currentScrollY - lastScrollY.current > 12) {
          setHeaderVisible(false);
        } else if (lastScrollY.current - currentScrollY > 12) {
          setHeaderVisible(true);
        }
      } else {
        setHeaderVisible(true);
      }
      lastScrollY.current = currentScrollY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // X-Style Swipe-Right to Open Profile Drawer (starts past Safari's 20px edge-back zone)
  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, video, .no-scrollbar, [data-no-drawer-swipe]")) {
        touchStartX.current = null;
        touchStartY.current = null;
        return;
      }

      if (touch.clientX >= 18 && touch.clientX <= window.innerWidth * 0.5) {
        touchStartX.current = touch.clientX;
        touchStartY.current = touch.clientY;
      } else {
        touchStartX.current = null;
        touchStartY.current = null;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (touchStartX.current !== null && touchStartY.current !== null) {
        const deltaX = e.touches[0].clientX - touchStartX.current;
        const deltaY = Math.abs(e.touches[0].clientY - touchStartY.current);
        if (deltaX > 60 && deltaY < 28) {
          setLeftDrawerOpen(true);
          touchStartX.current = null;
          touchStartY.current = null;
        } else if (deltaY > 30 || deltaX < -20) {
          touchStartX.current = null;
          touchStartY.current = null;
        }
      }
    };

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
    };
  }, []);

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full max-w-full bg-background overflow-x-clip pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        {/* iOS Status Bar / Notch Safe-Area Backdrop */}
        <div className="md:hidden fixed top-0 left-0 right-0 h-[env(safe-area-inset-top)] bg-background/85 backdrop-blur-xl z-50 pointer-events-none" />

        <DashboardSidebar />
        <main className="flex-1 flex flex-col min-w-0 w-full max-w-full overflow-x-clip pt-[env(safe-area-inset-top)] md:pt-0">
          {/* Mobile Top Header (X-Style: Profile Avatar Left, Logo Center, Bell Right) */}
          <header
            className={`md:hidden h-14 border-b border-border/50 flex items-center justify-between px-3.5 bg-background/90 backdrop-blur-xl z-40 transition-transform duration-300 ${
              isFeedPage
                ? "relative"
                : `sticky top-[env(safe-area-inset-top)] ${headerVisible ? "translate-y-0" : "-translate-y-full"}`
            }`}
          >
            {/* Left: X-style Profile Avatar Trigger + Place Ad */}
            <div className="flex items-center gap-2 z-10">
              <button
                type="button"
                onClick={() => setLeftDrawerOpen(true)}
                className="rounded-full active:scale-95 transition-transform focus:outline-none focus:ring-2 focus:ring-primary/50"
                aria-label="Open profile menu"
              >
                <Avatar className="h-8 w-8 border border-border/70">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt={displayName} />}
                  <AvatarFallback className="bg-primary/15 text-primary text-xs font-bold">
                    {displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              </button>
              <button
                type="button"
                onClick={() => setAdModalOpen(true)}
                className="text-[11px] font-semibold text-amber-500 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded-full flex items-center gap-1 hover:bg-amber-500/20 active:scale-95 transition-all"
              >
                <Megaphone className="w-3 h-3" /> Place Ad
              </button>
            </div>

            {/* Center: CampusHUB Logo */}
            <div className="absolute left-1/2 -translate-x-1/2 flex items-center pointer-events-none">
              <img
                src="/CampusHub-logo.png"
                alt="CampusHub"
                className="h-7 w-auto max-w-[125px] object-contain drop-shadow-sm"
              />
            </div>

            {/* Right: Notification Bell Button */}
            <div className="flex items-center gap-1 z-10">
              <button
                type="button"
                onClick={() => setNotificationsOpen(true)}
                className="relative p-2 text-muted-foreground hover:text-foreground rounded-full hover:bg-muted/60 active:scale-95 transition-all"
                title="Notifications"
              >
                <Bell className="w-5 h-5" />
                {totalBellCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white ring-2 ring-background tabular-nums">
                    {totalBellCount > 99 ? "99+" : totalBellCount}
                  </span>
                )}
              </button>
            </div>
          </header>

          {/* Soft Onboarding Grace Period Warning Banner */}
          {!isEmailVerified && !hideBanner && (
            <div className="bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-amber-500/10 border-b border-amber-500/30 px-4 py-2 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                <span>
                  <strong>7-Day Grace Period:</strong> You have{" "}
                  <span className="font-bold underline">{gracePeriodDaysRemaining} days</span> to verify your email. Need instant help?{" "}
                  <a
                    href="https://wa.me/2348051454564?text=Hello%20CampusHub%20Support,%20please%20help%20me%20verify%20my%20account"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-bold text-emerald-600 dark:text-emerald-400"
                  >
                    WhatsApp 08051454564
                  </a>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setHideBanner(true)}
                className="p-1 rounded-md hover:bg-amber-500/20 text-muted-foreground hover:text-foreground shrink-0 ml-2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main Page Area with bottom safe-area clearance */}
          <div
            className={`flex-1 w-full max-w-full min-w-0 overflow-x-clip pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-8 ${
              isFeedPage ? "px-0 sm:px-4 md:px-6 md:py-4" : "px-3 sm:px-4 md:p-6 lg:p-8"
            }`}
          >
            <Outlet />
          </div>

          <CampusAIButton />

          {/* Adaptive Mobile 5-Item Bottom Navigation (Zero Hamburger Menu) */}
          <AdaptiveBottomNav />

          {/* X-Style Left Swipe Drawer (Compresses all Profile + Hub Utilities) */}
          <LeftProfileDrawer
            open={leftDrawerOpen}
            onOpenChange={setLeftDrawerOpen}
            onOpenAdModal={() => setAdModalOpen(true)}
            onOpenAI={() => {
              const btn = document.querySelector('button[title*="AI"]') as HTMLButtonElement | null;
              btn?.click();
            }}
          />

          {/* Notification Overlay Sheet */}
          <NotificationOverlay
            open={notificationsOpen}
            onOpenChange={setNotificationsOpen}
          />

          {/* Ad Placement & Sponsorship Modal */}
          <AdPlacementModal open={adModalOpen} onOpenChange={setAdModalOpen} />
        </main>
      </div>
    </SidebarProvider>
  );
};

export default DashboardLayout;
