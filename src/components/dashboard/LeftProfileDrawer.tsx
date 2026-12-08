/* eslint-disable @typescript-eslint/no-explicit-any */
import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  User,
  Bookmark,
  Users,
  Wrench,
  BookOpen,
  Home,
  Bot,
  Settings,
  LogOut,
  Moon,
  Sun,
  Flame,
  Phone,
  Ghost,
  Compass,
  Trophy,
  Megaphone,
  LayoutDashboard,
  Verified,
} from "lucide-react";
import { useTheme } from "next-themes";
import {
  Sheet,
  SheetContent,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from "@/hooks/useAuth";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

interface LeftProfileDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenAI?: () => void;
  onOpenAdModal?: () => void;
}

export const LeftProfileDrawer = ({
  open,
  onOpenChange,
  onOpenAI,
  onOpenAdModal,
}: LeftProfileDrawerProps) => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const profileQuery = useQuery({
    queryKey: ["left-drawer-profile", user?.id],
    enabled: Boolean(user) && open,
    queryFn: async () => {
      if (!user) return null;
      const [{ data: profile }, { count: followingCount }, { count: followersCount }] = await Promise.all([
        (supabase as any)
          .from("profiles")
          .select("display_name, username, avatar_url, user_type, verified_badge, experience_points, universities(name)")
          .eq("user_id", user.id)
          .maybeSingle(),
        supabase.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", user.id),
        supabase.from("follows").select("id", { count: "exact", head: true }).eq("following_id", user.id),
      ]);
      return {
        ...profile,
        followingCount: followingCount ?? 0,
        followersCount: followersCount ?? 0,
      };
    },
  });

  const profile = profileQuery.data;
  const displayName = profile?.display_name || user?.user_metadata?.display_name || "Campus Student";
  const username =
    profile?.username ||
    user?.user_metadata?.username ||
    user?.email?.split("@")[0] ||
    "user";
  const avatarUrl = profile?.avatar_url || (user?.user_metadata?.avatar_url as string | undefined);
  const universityName = profile?.universities?.name || "Nigerian Institution";
  const xp = profile?.experience_points || 120;
  const streakDays = Math.max(1, Math.min(30, Math.floor((xp / 50) % 30) + 1));

  const handleNavigate = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  // Swipe left inside drawer to close smoothly like X
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (touch) {
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = Math.abs(touch.clientY - touchStartRef.current.y);
    if (dx < -55 && dy < 35) {
      touchStartRef.current = null;
      onOpenChange(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        className="w-[84vw] max-w-[320px] p-0 flex flex-col bg-background/95 backdrop-blur-2xl border-r border-border/70 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
      >
        {/* X-Style Profile Header */}
        <div className="px-5 pt-5 pb-4 border-b border-border/50 bg-gradient-to-b from-primary/10 to-transparent">
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={() => handleNavigate("/profile")}
              className="rounded-full focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <Avatar className="h-12 w-12 border-2 border-primary/30 shadow-sm">
                {avatarUrl && <AvatarImage src={avatarUrl} alt={displayName} />}
                <AvatarFallback className="bg-primary/20 text-primary font-bold text-base">
                  {displayName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </button>

            <Badge
              variant="outline"
              className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1 text-[11px] font-semibold py-0.5 px-2"
            >
              <Flame className="w-3 h-3 fill-amber-500 text-amber-500" />
              {streakDays}d Streak
            </Badge>
          </div>

          <button
            type="button"
            onClick={() => handleNavigate("/profile")}
            className="text-left block w-full"
          >
            <div className="flex items-center gap-1">
              <h2 className="font-display font-bold text-base text-foreground truncate">
                {displayName}
              </h2>
              {profile?.verified_badge && <Verified className="h-4 w-4 fill-primary text-primary shrink-0" />}
            </div>
            <p className="text-xs text-muted-foreground truncate">@{username}</p>
          </button>

          <p className="text-[11px] text-muted-foreground/85 mt-1.5 truncate">
            {universityName}
          </p>

          {/* X-Style Following / Followers / XP Metrics */}
          <div className="flex items-center gap-4 mt-3 pt-3 border-t border-border/40 text-xs">
            <div>
              <span className="font-bold text-foreground">{profile?.followingCount ?? 0}</span>{" "}
              <span className="text-muted-foreground">Following</span>
            </div>
            <div>
              <span className="font-bold text-foreground">{profile?.followersCount ?? 0}</span>{" "}
              <span className="text-muted-foreground">Followers</span>
            </div>
            <div className="ml-auto">
              <span className="font-bold text-primary">{xp}</span>{" "}
              <span className="text-muted-foreground">XP</span>
            </div>
          </div>
        </div>

        {/* Scrollable X-Style Navigation + Compressed Hub Utilities */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          <button
            type="button"
            onClick={() => handleNavigate("/profile")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <User className="w-5 h-5 text-foreground/80" />
            <span>Profile</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/feed?tab=bookmarks")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <Bookmark className="w-5 h-5 text-blue-500" />
            <span>Bookmarks</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/dashboard")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <LayoutDashboard className="w-5 h-5 text-primary" />
            <span>Overview &amp; Cup</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/explore")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <Compass className="w-5 h-5 text-purple-500" />
            <span>Explore Reels</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/anonymous")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <Ghost className="w-5 h-5 text-pink-500" />
            <span>Anonymous Zone</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/groups")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <Users className="w-5 h-5 text-emerald-500" />
            <span>Campus Groups</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/hostel")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <Home className="w-5 h-5 text-sky-500" />
            <span>Hostels &amp; Roommates</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/marketplace?category=services")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <Wrench className="w-5 h-5 text-amber-500" />
            <span>Services Near Me</span>
            <Badge variant="secondary" className="ml-auto text-[10px] py-0">New</Badge>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/academic")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <BookOpen className="w-5 h-5 text-teal-500" />
            <span>Academic Tools</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate("/reputation")}
            className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-[15px] font-semibold transition-colors text-foreground"
          >
            <Trophy className="w-5 h-5 text-amber-500" />
            <span>Reputation &amp; Earnings</span>
          </button>

          <div className="pt-2 my-2 border-t border-border/50 space-y-1.5">
            {onOpenAdModal && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onOpenAdModal();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-sm font-semibold text-amber-600 dark:text-amber-400 transition-colors"
              >
                <Megaphone className="w-4 h-4" />
                <span>Promote Ad Campaign</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onOpenAI?.();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-sm font-semibold text-primary transition-colors"
            >
              <Bot className="w-4 h-4" />
              <span>Campus AI Assistant</span>
            </button>
          </div>

          <div className="pt-2 my-2 border-t border-border/50 space-y-1">
            <button
              type="button"
              onClick={() => handleNavigate("/settings")}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted/70 text-sm font-medium transition-colors text-foreground"
            >
              <Settings className="w-4 h-4 text-muted-foreground" />
              <span>Settings &amp; Privacy</span>
            </button>

            <a
              href="https://wa.me/2348051454564?text=Hello%20CampusHub%20Support,%20I%20need%20assistance"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-emerald-500/10 text-sm font-medium text-emerald-600 dark:text-emerald-400 transition-colors"
            >
              <Phone className="w-4 h-4" />
              <span>Support: 08051454564</span>
            </a>
          </div>
        </div>

        {/* Footer: Theme Toggle & Sign Out */}
        <div className="p-3.5 border-t border-border/50 bg-background/80 flex items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="text-xs text-muted-foreground gap-1.5"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{theme === "dark" ? "Light" : "Dark"}</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              onOpenChange(false);
              await signOut();
              navigate("/login");
            }}
            className="text-xs text-destructive hover:bg-destructive/10 gap-1.5"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default LeftProfileDrawer;
