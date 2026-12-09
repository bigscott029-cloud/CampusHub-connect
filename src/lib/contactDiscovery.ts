/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import { PeopleSearchResult } from "@/components/messages/chatTypes";

const CONTACT_FRIENDS_KEY = "campushub:contact_friends:";
const CONTACT_PERMISSION_KEY = "campushub:contact_permission:";

export const normalizePhoneTail10 = (raw: string): string => {
  const digits = raw.replace(/\D+/g, "");
  if (digits.length < 7) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
};

export const getSavedContactFriends = (userId: string): PeopleSearchResult[] => {
  try {
    const raw = localStorage.getItem(`${CONTACT_FRIENDS_KEY}${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveContactFriends = (userId: string, friends: PeopleSearchResult[]) => {
  try {
    localStorage.setItem(`${CONTACT_FRIENDS_KEY}${userId}`, JSON.stringify(friends));
  } catch {
    // ignore storage errors
  }
};

export const hasContactPermission = (userId: string): boolean => {
  try {
    return localStorage.getItem(`${CONTACT_PERMISSION_KEY}${userId}`) === "granted";
  } catch {
    return false;
  }
};

export const setContactPermission = (userId: string, granted: boolean) => {
  try {
    localStorage.setItem(`${CONTACT_PERMISSION_KEY}${userId}`, granted ? "granted" : "denied");
  } catch {
    // ignore
  }
};

export const isDeviceContactPickerSupported = (): boolean => {
  return typeof navigator !== "undefined" && "contacts" in navigator && typeof (navigator as any).contacts?.select === "function";
};

/**
 * Prompts the device Contacts Picker API (when supported) and returns normalized phone numbers.
 */
export const pickDeviceContactPhones = async (): Promise<string[]> => {
  if (!isDeviceContactPickerSupported()) {
    throw new Error("Device contact picker is unavailable on this browser.");
  }
  const contacts: Array<{ name?: string[]; tel?: string[] }> = await (navigator as any).contacts.select(
    ["name", "tel"],
    { multiple: true },
  );
  const phones: string[] = [];
  for (const c of contacts ?? []) {
    for (const tel of c.tel ?? []) {
      const cleaned = tel.trim();
      if (cleaned) phones.push(cleaned);
    }
  }
  return Array.from(new Set(phones));
};

/**
 * Matches a list of phone numbers against registered CampusHub profiles without exposing other users.
 */
export const matchPhoneNumbersOnPlatform = async (
  currentUserId: string,
  rawPhones: string[],
): Promise<PeopleSearchResult[]> => {
  const tails = Array.from(new Set(rawPhones.map(normalizePhoneTail10).filter(Boolean)));
  if (!tails.length) return [];

  const { data: rpcData, error: rpcError } = await (supabase as any).rpc("match_contacts_by_phone", {
    phone_numbers: tails,
  });

  if (!rpcError && Array.isArray(rpcData)) {
    return rpcData.map((p: any) => ({
      user_id: p.user_id,
      display_name: p.display_name,
      username: p.username,
      avatar_url: p.avatar_url,
      user_type: p.user_type,
      friendship_status: null,
      friendship_id: null,
    }));
  }

  // Fallback query when RPC migration is not yet pushed: filter strictly by exact phone suffixes
  const tailFilters = tails.slice(0, 25).map((t) => `phone_number.ilike.%${t}`).join(",");
  const { data: fallback, error: fbError } = await (supabase as any)
    .from("profiles")
    .select("user_id, display_name, username, avatar_url, user_type, phone_number")
    .neq("user_id", currentUserId)
    .or(tailFilters)
    .limit(30);

  if (fbError) throw fbError;

  const tailSet = new Set(tails);
  return (fallback ?? [])
    .filter((p: any) => tailSet.has(normalizePhoneTail10(p.phone_number || "")))
    .map((p: any) => ({
      user_id: p.user_id,
      display_name: p.display_name,
      username: p.username,
      avatar_url: p.avatar_url,
      user_type: p.user_type,
      friendship_status: null,
      friendship_id: null,
    }));
};

/**
 * Privacy-strict exact username lookup (only matches exact @username, never returns full user lists).
 */
export const lookupByExactUsername = async (
  currentUserId: string,
  rawInput: string,
): Promise<PeopleSearchResult[]> => {
  const handle = rawInput.trim().replace(/^@/, "");
  if (!handle) return [];

  const { data: rpcData, error: rpcError } = await (supabase as any).rpc(
    "find_user_by_exact_username",
    { exact_username: handle },
  );

  if (!rpcError && Array.isArray(rpcData)) {
    return rpcData.map((p: any) => ({
      user_id: p.user_id,
      display_name: p.display_name,
      username: p.username,
      avatar_url: p.avatar_url,
      user_type: p.user_type,
      friendship_status: null,
      friendship_id: null,
    }));
  }

  const { data: fallback, error: fbError } = await (supabase as any)
    .from("profiles")
    .select("user_id, display_name, username, avatar_url, user_type")
    .neq("user_id", currentUserId)
    .ilike("username", handle)
    .limit(5);

  if (fbError) throw fbError;

  const lower = handle.toLowerCase();
  return (fallback ?? [])
    .filter((p: any) => (p.username || "").toLowerCase() === lower)
    .map((p: any) => ({
      user_id: p.user_id,
      display_name: p.display_name,
      username: p.username,
      avatar_url: p.avatar_url,
      user_type: p.user_type,
      friendship_status: null,
      friendship_id: null,
    }));
};
