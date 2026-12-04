import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { MovieCard } from "@/lib/movies";

export const MAX_MEMBERS = 8;
export const MAX_GUEST_LIKES = 10;

export type GroupSummary = { id: string; name: string; memberCount: number };

export type GroupMember = {
  id: string;
  /** Registered member's user id, or null for a guest. */
  userId: string | null;
  /** Username for registered members, guest name for guests. */
  name: string;
  isGuest: boolean;
  isOwner: boolean;
  /** Guests only: movies they like. */
  likes: MovieCard[];
};

export type Group = {
  id: string;
  name: string;
  requireAllServices: boolean;
  members: GroupMember[];
};

export function isGroupId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

/** The logged-in user's groups, newest first. */
export async function getMyGroups(userId: string): Promise<GroupSummary[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("groups")
    .select("id, name, group_members (count)")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    memberCount: (g.group_members as unknown as { count: number }[])[0]?.count ?? 0,
  }));
}

/** One of the user's groups with its members, or null if it isn't theirs. */
export async function getGroup(userId: string, groupId: string): Promise<Group | null> {
  if (!isGroupId(groupId)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("groups")
    .select(
      `id, name, require_all_services,
       group_members (id, user_id, guest_name, added_at,
         profiles (username),
         guest_likes (movies (id, title, release_date, poster_path)))`,
    )
    .eq("id", groupId)
    .eq("owner_id", userId)
    .maybeSingle();
  if (!data) return null;

  type Row = {
    id: string;
    user_id: string | null;
    guest_name: string | null;
    added_at: string;
    profiles: { username: string } | null;
    guest_likes: {
      movies: { id: number; title: string; release_date: string | null; poster_path: string | null } | null;
    }[];
  };

  // Owner first, then in the order they were added.
  const rows = (data.group_members as unknown as Row[]).sort(
    (a, b) =>
      Number(b.user_id === userId) - Number(a.user_id === userId) ||
      a.added_at.localeCompare(b.added_at),
  );
  const members: GroupMember[] = rows.map((m) => ({
    id: m.id,
    userId: m.user_id,
    name: m.user_id ? (m.profiles?.username ?? "unknown") : (m.guest_name ?? "Guest"),
    isGuest: !m.user_id,
    isOwner: m.user_id === userId,
    likes: m.guest_likes.flatMap((l) =>
      l.movies
        ? [
            {
              id: l.movies.id,
              title: l.movies.title,
              year: l.movies.release_date ? l.movies.release_date.slice(0, 4) : null,
              posterPath: l.movies.poster_path,
            },
          ]
        : [],
    ),
  }));

  return {
    id: data.id,
    name: data.name,
    requireAllServices: data.require_all_services,
    members,
  };
}
