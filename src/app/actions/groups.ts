"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isGroupId, MAX_GUEST_LIKES, MAX_MEMBERS } from "@/lib/groups";
import { ensureMovieInCatalog } from "@/lib/movies";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };
export type GroupFormState = { error?: string; done?: number };

/** Create a group (with the creator as its first member) and open it. */
export async function createGroup(_prev: GroupFormState, formData: FormData): Promise<GroupFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 1 || name.length > 50) return { error: "Give the group a name (up to 50 characters)." };

  const supabase = await createClient();
  const { data: group, error } = await supabase
    .from("groups")
    .insert({ owner_id: user.id, name })
    .select("id")
    .single();
  if (error || !group) return { error: "Couldn't create the group. Try again." };

  const { error: memberError } = await supabase
    .from("group_members")
    .insert({ group_id: group.id, user_id: user.id });
  if (memberError) {
    await supabase.from("groups").delete().eq("id", group.id);
    return { error: "Couldn't create the group. Try again." };
  }
  redirect(`/groups/${group.id}`);
}

export async function deleteGroup(groupId: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isGroupId(groupId)) return { ok: false, error: "Invalid group." };

  const supabase = await createClient();
  const { error } = await supabase.from("groups").delete().eq("id", groupId).eq("owner_id", user.id);
  if (error) return { ok: false, error: "Couldn't delete the group. Try again." };
  redirect("/groups");
}

export async function setRequireAllServices(groupId: string, requireAll: boolean): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isGroupId(groupId)) return { ok: false, error: "Invalid group." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("groups")
    .update({ require_all_services: requireAll === true })
    .eq("id", groupId)
    .eq("owner_id", user.id);
  if (error) return { ok: false, error: "Couldn't save that. Try again." };
  return { ok: true };
}

/** Number of members in a group the user owns, or null if it isn't theirs. */
async function memberCount(supabase: Awaited<ReturnType<typeof createClient>>, groupId: string) {
  const { count, error } = await supabase
    .from("group_members")
    .select("id", { count: "exact", head: true })
    .eq("group_id", groupId);
  return error ? null : (count ?? 0);
}

/** Add a registered user to the group by username. */
export async function addMember(_prev: GroupFormState, formData: FormData): Promise<GroupFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const groupId = formData.get("groupId");
  const username = String(formData.get("username") ?? "").trim().replace(/^@/, "");
  if (!isGroupId(groupId)) return { error: "Invalid group." };
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return { error: "That isn't a valid username." };

  const supabase = await createClient();
  const count = await memberCount(supabase, groupId);
  if (count === null) return { error: "Couldn't load the group. Try again." };
  if (count >= MAX_MEMBERS) return { error: `Groups can have up to ${MAX_MEMBERS} people.` };

  // Usernames are unique ignoring case; escape _ so ILIKE matches it literally.
  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .ilike("username", username.replace(/_/g, "\\_"))
    .maybeSingle();
  if (!profile) return { error: `No one is called @${username}.` };

  const { error } = await supabase.from("group_members").insert({ group_id: groupId, user_id: profile.id });
  if (error) {
    return {
      error: error.code === "23505" ? `@${username} is already in this group.` : "Couldn't add them. Try again.",
    };
  }
  refresh();
  return { done: Date.now() };
}

/** Add a guest (someone without an account) by name. */
export async function addGuest(_prev: GroupFormState, formData: FormData): Promise<GroupFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const groupId = formData.get("groupId");
  const name = String(formData.get("guestName") ?? "").trim();
  if (!isGroupId(groupId)) return { error: "Invalid group." };
  if (name.length < 1 || name.length > 30) return { error: "Enter a name (up to 30 characters)." };

  const supabase = await createClient();
  const count = await memberCount(supabase, groupId);
  if (count === null) return { error: "Couldn't load the group. Try again." };
  if (count >= MAX_MEMBERS) return { error: `Groups can have up to ${MAX_MEMBERS} people.` };

  const { error } = await supabase.from("group_members").insert({ group_id: groupId, guest_name: name });
  if (error) return { error: "Couldn't add the guest. Try again." };
  refresh();
  return { done: Date.now() };
}

/** Remove a member (anyone but the owner). */
export async function removeMember(memberId: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isGroupId(memberId)) return { ok: false, error: "Invalid member." };

  // RLS only returns members of the user's own groups.
  const supabase = await createClient();
  const { data: member } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("id", memberId)
    .maybeSingle();
  if (!member) return { ok: false, error: "Couldn't find that member." };
  if (member.user_id === user.id) return { ok: false, error: "You can't remove yourself." };

  const { error } = await supabase.from("group_members").delete().eq("id", memberId);
  if (error) return { ok: false, error: "Couldn't remove them. Try again." };
  refresh();
  return { ok: true };
}

/** Add a movie a guest likes (from TMDB search). */
export async function addGuestLike(memberId: string, movieId: number): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isGroupId(memberId) || !Number.isInteger(movieId) || movieId <= 0) {
    return { ok: false, error: "Invalid request." };
  }

  const supabase = await createClient();
  const { count } = await supabase
    .from("guest_likes")
    .select("movie_id", { count: "exact", head: true })
    .eq("member_id", memberId);
  if ((count ?? 0) >= MAX_GUEST_LIKES) {
    return { ok: false, error: `Up to ${MAX_GUEST_LIKES} movies per guest.` };
  }

  if (!(await ensureMovieInCatalog(movieId))) {
    return { ok: false, error: "Couldn't load that movie from TMDB. Try again." };
  }
  const { error } = await supabase
    .from("guest_likes")
    .upsert({ member_id: memberId, movie_id: movieId }, { ignoreDuplicates: true });
  if (error) return { ok: false, error: "Couldn't save that. Try again." };
  refresh();
  return { ok: true };
}

export async function removeGuestLike(memberId: string, movieId: number): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in again." };
  if (!isGroupId(memberId) || !Number.isInteger(movieId)) return { ok: false, error: "Invalid request." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("guest_likes")
    .delete()
    .eq("member_id", memberId)
    .eq("movie_id", movieId);
  if (error) return { ok: false, error: "Couldn't remove that. Try again." };
  refresh();
  return { ok: true };
}
