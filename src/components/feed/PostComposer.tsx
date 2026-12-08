import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Image as ImageIcon,
  Video,
  Link2,
  Hash,
  MapPin,
  X,
  Upload,
  BarChart2,
  Smile,
  Globe,
  ChevronDown,
  Plus,
  Loader2,
  Verified,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { getProfileWithUniversity } from "@/lib/campus";
import { toast } from "sonner";
import {
  FeedPost,
  QUOTE_URL_PREFIX,
  encodePollInContent,
} from "@/components/feed/types";

interface PostComposerProps {
  onPostCreated?: () => void;
  quotedPost?: FeedPost | null;
  onClearQuote?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
}

const MAX_CHARS = 280;
const QUICK_EMOJIS = ["🔥", "😂", "❤️", "🙌", "🎓", "💯", "👀", "🚀", "😭", "✨"];

const PostComposer = ({
  onPostCreated,
  quotedPost,
  onClearQuote,
  placeholder = "What is happening?!",
  autoFocus = false,
}: PostComposerProps) => {
  const { user } = useAuth();
  const [content, setContent] = useState("");
  const [postType, setPostType] = useState<"gist" | "event" | "official">("gist");
  const [images, setImages] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [location, setLocation] = useState("");
  const [newHashtag, setNewHashtag] = useState("");
  const [isPosting, setIsPosting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [videoUrlInput, setVideoUrlInput] = useState("");

  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [showEmojiBar, setShowEmojiBar] = useState(false);

  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [videoDialogOpen, setVideoDialogOpen] = useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [hashtagDialogOpen, setHashtagDialogOpen] = useState(false);
  const [locationDialogOpen, setLocationDialogOpen] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const displayName = user?.user_metadata?.display_name || user?.email?.split("@")[0] || "U";
  const avatarUrl = user?.user_metadata?.avatar_url as string | undefined;

  const charCount = content.length;
  const remaining = MAX_CHARS - charCount;
  const progress = Math.min(1, charCount / MAX_CHARS);
  const strokeColor =
    remaining < 0 ? "text-destructive" : remaining <= 20 ? "text-amber-500" : "text-primary";

  const addHashtag = () => {
    const clean = newHashtag.trim().replace(/^#/, "");
    if (clean && !hashtags.includes(clean)) {
      setHashtags([...hashtags, clean]);
      setNewHashtag("");
    }
  };

  const removeHashtag = (tag: string) => {
    setHashtags(hashtags.filter((h) => h !== tag));
  };

  const handleImageUrlAdd = () => {
    if (imageUrlInput.trim() && images.length < 4) {
      setImages([...images, imageUrlInput.trim()]);
      setImageUrlInput("");
    }
  };

  const uploadToSupabaseStorage = async (file: File, folder: "images" | "videos"): Promise<string> => {
    if (!user) throw new Error("Sign in to upload media.");
    const ext = file.name.split(".").pop() || (folder === "images" ? "jpg" : "mp4");
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const path = `${user.id}/${folder}/${safeName}`;

    const { error } = await supabase.storage.from("post-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
    });
    if (error) throw error;

    const { data } = supabase.storage.from("post-media").getPublicUrl(path);
    return data.publicUrl;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: "image" | "video") => {
    const files = e.target.files;
    if (!files || !files.length) return;

    setIsUploading(true);
    try {
      if (type === "image") {
        const availableSlots = 4 - images.length;
        const picked = Array.from(files).slice(0, availableSlots);
        const uploadedUrls = await Promise.all(
          picked.map((file) => uploadToSupabaseStorage(file, "images")),
        );
        setImages((prev) => [...prev, ...uploadedUrls].slice(0, 4));
        toast.success(`${uploadedUrls.length} image${uploadedUrls.length > 1 ? "s" : ""} attached`);
      } else {
        const file = files[0];
        if (file.size > 40 * 1024 * 1024) {
          toast.error("Video must be under 40MB.");
          return;
        }
        const url = await uploadToSupabaseStorage(file, "videos");
        setVideoUrl(url);
        toast.success("Video attached");
      }
    } catch (err) {
      console.error("Media upload error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to upload media.");
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };

  const handlePost = async () => {
    const hasContent = Boolean(content.trim() || images.length > 0 || videoUrl || quotedPost);
    if (!hasContent || !user || remaining < 0) return;

    setIsPosting(true);
    try {
      const { profile } = await getProfileWithUniversity(user.id);

      const inlineTags = Array.from(content.matchAll(/#([a-zA-Z0-9_]+)/g)).map((m) => m[1]);
      const combinedTags = Array.from(new Set([...hashtags, ...inlineTags]));
      const finalContent = showPoll
        ? encodePollInContent(content, pollOptions)
        : content.trim();

      const resolvedLink = quotedPost
        ? `${QUOTE_URL_PREFIX}${quotedPost.id}`
        : linkUrl.trim() || null;

      const { error } = await supabase.from("posts").insert({
        user_id: user.id,
        university_id: profile?.university_id ?? null,
        content: finalContent || " ",
        images: images.filter((img) => img.startsWith("http")),
        video_url: videoUrl || null,
        link_url: resolvedLink,
        hashtags: combinedTags,
        location: location || null,
        post_type: postType,
      });

      if (error) throw error;

      toast.success("Posted to your campus feed!");
      setContent("");
      setPostType("gist");
      setImages([]);
      setVideoUrl("");
      setLinkUrl("");
      setHashtags([]);
      setLocation("");
      setShowPoll(false);
      setPollOptions(["", ""]);
      setShowEmojiBar(false);
      onClearQuote?.();
      onPostCreated?.();
    } catch (error) {
      console.error("Error posting:", error);
      toast.error("Failed to post. Please try again.");
    } finally {
      setIsPosting(false);
    }
  };

  const canPost =
    !isPosting &&
    !isUploading &&
    remaining >= 0 &&
    Boolean(content.trim() || images.length > 0 || videoUrl || quotedPost);

  return (
    <div className="flex gap-3 w-full min-w-0">
      <Avatar className="h-10 w-10 shrink-0">
        {avatarUrl && <AvatarImage src={avatarUrl} alt={displayName} />}
        <AvatarFallback className="bg-primary/15 text-primary font-semibold">
          {displayName.charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>

      <div className="flex-1 min-w-0">
        {/* X-style Audience / Category Pill */}
        <div className="mb-1.5 flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full border border-primary/35 px-2.5 py-0.5 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
              >
                <Globe className="h-3 w-3" />
                {postType === "gist" ? "Everyone" : postType === "event" ? "Campus Event" : "Official Notice"}
                <ChevronDown className="h-3 w-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => setPostType("gist")}>Everyone (Campus Feed)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPostType("event")}>Campus Event</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPostType("official")}>Official Notice</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <Textarea
          autoFocus={autoFocus}
          placeholder={placeholder}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={2}
          className="min-h-[68px] w-full resize-none border-none bg-transparent px-0 py-1.5 text-base leading-relaxed placeholder:text-muted-foreground/70 focus-visible:ring-0 focus-visible:ring-offset-0"
        />

        {/* Inline Quick Emoji Picker Bar */}
        {showEmojiBar && (
          <div className="mb-2 flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-border/60 bg-muted/40 px-2 py-1.5">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => setContent((prev) => prev + emoji)}
                className="rounded-lg px-2 py-1 text-base hover:bg-background active:scale-95 transition"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Inline Poll Builder */}
        {showPoll && (
          <div className="mb-3 rounded-2xl border border-border/70 bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">Poll Options</span>
              <button
                type="button"
                onClick={() => {
                  setShowPoll(false);
                  setPollOptions(["", ""]);
                }}
                className="text-xs text-destructive hover:underline"
              >
                Remove poll
              </button>
            </div>
            {pollOptions.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  placeholder={`Choice ${idx + 1}`}
                  value={opt}
                  maxLength={50}
                  onChange={(e) => {
                    const next = [...pollOptions];
                    next[idx] = e.target.value;
                    setPollOptions(next);
                  }}
                  className="h-9 bg-background"
                />
                {pollOptions.length > 2 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
            {pollOptions.length < 4 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full h-8 text-xs"
                onClick={() => setPollOptions([...pollOptions, ""])}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add choice
              </Button>
            )}
          </div>
        )}

        {/* Attached Media / Links / Tags Preview */}
        {(images.length > 0 || videoUrl || linkUrl || hashtags.length > 0 || location) && (
          <div className="mb-3 space-y-2.5">
            {images.length > 0 && (
              <div
                className={`grid gap-1.5 rounded-2xl overflow-hidden ${
                  images.length === 1 ? "grid-cols-1" : "grid-cols-2"
                }`}
              >
                {images.map((img, i) => (
                  <div key={`${img}-${i}`} className="relative group aspect-video bg-muted overflow-hidden rounded-xl">
                    <img src={img} alt="Upload preview" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setImages(images.filter((_, idx) => idx !== i))}
                      className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {videoUrl && (
              <div className="relative rounded-2xl overflow-hidden bg-black border border-border/50">
                <video src={videoUrl} controls playsInline className="w-full max-h-60 object-contain" />
                <button
                  type="button"
                  onClick={() => setVideoUrl("")}
                  className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {linkUrl && (
              <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2 text-xs">
                <Link2 className="h-4 w-4 text-primary shrink-0" />
                <span className="truncate flex-1">{linkUrl}</span>
                <button type="button" onClick={() => setLinkUrl("")} className="text-muted-foreground hover:text-foreground">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {hashtags.length > 0 && (
              <div className="flex gap-1.5 flex-wrap">
                {hashtags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="gap-1 rounded-full">
                    #{tag}
                    <X className="h-3 w-3 cursor-pointer" onClick={() => removeHashtag(tag)} />
                  </Badge>
                ))}
              </div>
            )}

            {location && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary">
                <MapPin className="h-3.5 w-3.5" />
                <span>{location}</span>
                <X className="h-3 w-3 cursor-pointer" onClick={() => setLocation("")} />
              </div>
            )}
          </div>
        )}

        {/* Quoted Post Card inside Composer */}
        {quotedPost && (
          <div className="relative mb-3 rounded-2xl border border-border/80 bg-muted/20 p-3 text-sm">
            {onClearQuote && (
              <button
                type="button"
                onClick={onClearQuote}
                className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-background/90 text-muted-foreground hover:text-foreground border"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <div className="flex items-center gap-1.5 text-xs mb-1 pr-6">
              <span className="font-bold truncate">{quotedPost.author.name}</span>
              {quotedPost.author.verified && <Verified className="h-3.5 w-3.5 fill-primary text-primary shrink-0" />}
              <span className="text-muted-foreground truncate">{quotedPost.author.handle}</span>
              <span className="text-muted-foreground">· {quotedPost.time}</span>
            </div>
            <p className="text-xs sm:text-sm text-foreground/90 line-clamp-3 break-words [overflow-wrap:anywhere]">
              {quotedPost.content}
            </p>
          </div>
        )}

        {/* Bottom Action Toolbar + Character Ring + Post Button */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
          <div className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar min-w-0">
            {/* Image Picker */}
            <Dialog open={imageDialogOpen} onOpenChange={setImageDialogOpen}>
              <DialogTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-full text-primary hover:bg-primary/10" title="Media">
                  <ImageIcon className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl">
                <DialogHeader>
                  <DialogTitle>Add Photos (up to 4)</DialogTitle>
                </DialogHeader>
                <Tabs defaultValue="device">
                  <TabsList className="w-full">
                    <TabsTrigger value="device" className="flex-1">
                      <Upload className="w-4 h-4 mr-1.5" />From Device
                    </TabsTrigger>
                    <TabsTrigger value="url" className="flex-1">
                      <Link2 className="w-4 h-4 mr-1.5" />Image URL
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="device" className="space-y-4 pt-2">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, "image")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={isUploading || images.length >= 4}
                      onClick={() => imageInputRef.current?.click()}
                    >
                      {isUploading ? (
                        <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Uploading...</>
                      ) : (
                        <><Upload className="w-4 h-4 mr-2" />Choose Images ({images.length}/4)</>
                      )}
                    </Button>
                  </TabsContent>
                  <TabsContent value="url" className="space-y-3 pt-2">
                    <div className="flex gap-2">
                      <Input
                        placeholder="https://example.com/photo.jpg"
                        value={imageUrlInput}
                        onChange={(e) => setImageUrlInput(e.target.value)}
                      />
                      <Button type="button" onClick={handleImageUrlAdd}>Add</Button>
                    </div>
                  </TabsContent>
                </Tabs>
                <Button type="button" onClick={() => setImageDialogOpen(false)}>Done</Button>
              </DialogContent>
            </Dialog>

            {/* Video Picker */}
            <Dialog open={videoDialogOpen} onOpenChange={setVideoDialogOpen}>
              <DialogTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-full text-primary hover:bg-primary/10" title="Video">
                  <Video className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl">
                <DialogHeader>
                  <DialogTitle>Add Video / Reel</DialogTitle>
                </DialogHeader>
                <Tabs defaultValue="device">
                  <TabsList className="w-full">
                    <TabsTrigger value="device" className="flex-1">
                      <Upload className="w-4 h-4 mr-1.5" />From Device
                    </TabsTrigger>
                    <TabsTrigger value="url" className="flex-1">
                      <Link2 className="w-4 h-4 mr-1.5" />Video URL
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="device" className="space-y-4 pt-2">
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, "video")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={isUploading}
                      onClick={() => videoInputRef.current?.click()}
                    >
                      {isUploading ? (
                        <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Uploading...</>
                      ) : (
                        <><Upload className="w-4 h-4 mr-2" />Choose Video (max 40MB)</>
                      )}
                    </Button>
                  </TabsContent>
                  <TabsContent value="url" className="space-y-3 pt-2">
                    <Label>Video URL</Label>
                    <div className="flex gap-2">
                      <Input
                        placeholder="https://example.com/clip.mp4"
                        value={videoUrlInput}
                        onChange={(e) => setVideoUrlInput(e.target.value)}
                      />
                      <Button
                        type="button"
                        onClick={() => {
                          setVideoUrl(videoUrlInput.trim());
                          setVideoDialogOpen(false);
                        }}
                      >
                        Add
                      </Button>
                    </div>
                  </TabsContent>
                </Tabs>
                <Button type="button" onClick={() => setVideoDialogOpen(false)}>Done</Button>
              </DialogContent>
            </Dialog>

            {/* Poll Toggle */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setShowPoll((v) => !v)}
              className={`h-8 w-8 rounded-full hover:bg-primary/10 ${showPoll ? "bg-primary/15 text-primary" : "text-primary"}`}
              title="Poll"
            >
              <BarChart2 className="h-4 w-4" />
            </Button>

            {/* Emoji Bar Toggle */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setShowEmojiBar((v) => !v)}
              className={`h-8 w-8 rounded-full hover:bg-primary/10 ${showEmojiBar ? "bg-primary/15 text-primary" : "text-primary"}`}
              title="Emoji"
            >
              <Smile className="h-4 w-4" />
            </Button>

            {/* Link */}
            <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
              <DialogTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-full text-primary hover:bg-primary/10" title="Link">
                  <Link2 className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl">
                <DialogHeader><DialogTitle>Attach Link</DialogTitle></DialogHeader>
                <div className="space-y-4">
                  <Input placeholder="https://example.com" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
                  <Button type="button" className="w-full" onClick={() => setLinkDialogOpen(false)}>Done</Button>
                </div>
              </DialogContent>
            </Dialog>

            {/* Hashtag */}
            <Dialog open={hashtagDialogOpen} onOpenChange={setHashtagDialogOpen}>
              <DialogTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-full text-primary hover:bg-primary/10" title="Tag">
                  <Hash className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl">
                <DialogHeader><DialogTitle>Add Hashtags</DialogTitle></DialogHeader>
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <Input
                      placeholder="e.g. UNILAG, Freshers"
                      value={newHashtag}
                      onChange={(e) => setNewHashtag(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && addHashtag()}
                    />
                    <Button type="button" onClick={addHashtag}>Add</Button>
                  </div>
                  <Button type="button" className="w-full" onClick={() => setHashtagDialogOpen(false)}>Done</Button>
                </div>
              </DialogContent>
            </Dialog>

            {/* Location */}
            <Dialog open={locationDialogOpen} onOpenChange={setLocationDialogOpen}>
              <DialogTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-full text-primary hover:bg-primary/10" title="Location">
                  <MapPin className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-2xl">
                <DialogHeader><DialogTitle>Add Campus Location</DialogTitle></DialogHeader>
                <div className="space-y-4">
                  <Input placeholder="e.g., Main Library, Faculty of Science" value={location} onChange={(e) => setLocation(e.target.value)} />
                  <Button type="button" className="w-full" onClick={() => setLocationDialogOpen(false)}>Done</Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {charCount > 0 && (
              <div className="flex items-center gap-1.5">
                <svg className="h-5 w-5 -rotate-90" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-muted/60" />
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeDasharray={56.5}
                    strokeDashoffset={56.5 * (1 - progress)}
                    className={strokeColor}
                  />
                </svg>
                {remaining <= 20 && (
                  <span className={`text-xs font-semibold tabular-nums ${strokeColor}`}>{remaining}</span>
                )}
              </div>
            )}

            <Button
              type="button"
              size="sm"
              disabled={!canPost}
              onClick={handlePost}
              className="rounded-full px-4 font-bold bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {isPosting ? "Posting..." : "Post"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PostComposer;
