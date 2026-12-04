"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  addGuest,
  addGuestLike,
  addMember,
  createGroup,
  deleteGroup,
  removeGuestLike,
  removeMember,
  setRequireAllServices,
  type GroupFormState,
} from "@/app/actions/groups";
import { searchMovies } from "@/app/actions/movies";
import type { GroupMember } from "@/lib/groups";
import type { MovieCard } from "@/lib/movies";

const input =
  "min-w-0 flex-1 rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";
const primary =
  "rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-60";
const small = "text-xs text-zinc-500 hover:underline disabled:opacity-60";

function Alert({ error }: { error?: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-red-600">
      {error}
    </p>
  );
}

export function CreateGroupForm() {
  const [state, action, pending] = useActionState<GroupFormState, FormData>(createGroup, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input name="name" required maxLength={50} placeholder="Friday Movie Night" aria-label="Group name" className={input} />
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Creating…" : "Create group"}
        </button>
      </div>
      <Alert error={state.error} />
    </form>
  );
}

/** Add-by-username and add-guest forms; each clears itself after a success. */
export function AddPeopleForms({ groupId, full }: { groupId: string; full: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <OneFieldForm
        groupId={groupId}
        action={addMember}
        name="username"
        label="Add by username"
        placeholder="@alex"
        button="Add"
        disabled={full}
      />
      <OneFieldForm
        groupId={groupId}
        action={addGuest}
        name="guestName"
        label="Add a guest (no account)"
        placeholder="Jordan"
        button="Add guest"
        disabled={full}
      />
    </div>
  );
}

function OneFieldForm({
  groupId,
  action,
  name,
  label,
  placeholder,
  button,
  disabled,
}: {
  groupId: string;
  action: (prev: GroupFormState, formData: FormData) => Promise<GroupFormState>;
  name: string;
  label: string;
  placeholder: string;
  button: string;
  disabled: boolean;
}) {
  const [state, formAction, pending] = useActionState<GroupFormState, FormData>(action, {});
  const formRef = useRef<HTMLFormElement>(null);
  // The result the user has typed over since; its error is no longer shown.
  const [editedSince, setEditedSince] = useState<GroupFormState | null>(null);
  useEffect(() => {
    if (state.done) formRef.current?.reset();
  }, [state.done]);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-1 text-sm">
      <input type="hidden" name="groupId" value={groupId} />
      <label htmlFor={`${name}-input`}>{label}</label>
      <div className="flex gap-2">
        <input
          id={`${name}-input`}
          name={name}
          required
          maxLength={30}
          placeholder={placeholder}
          disabled={disabled}
          onChange={() => setEditedSince(state)}
          className={input}
        />
        <button type="submit" disabled={pending || disabled} className={primary}>
          {pending ? "Adding…" : button}
        </button>
      </div>
      <Alert error={editedSince === state ? null : state.error} />
    </form>
  );
}

export function MemberList({ members }: { members: GroupMember[] }) {
  return (
    <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {members.map((m) => (
        <MemberRow key={m.id} member={m} />
      ))}
    </ul>
  );
}

function MemberRow({ member }: { member: GroupMember }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <li className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span>
          {member.isGuest ? member.name : `@${member.name}`}
          <span className="text-sm text-zinc-500">
            {member.isOwner ? " (you)" : member.isGuest ? " (guest)" : ""}
          </span>
        </span>
        {!member.isOwner && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await removeMember(member.id);
                if (!res.ok) setError(res.error);
              })
            }
            className={small}
          >
            Remove
          </button>
        )}
      </div>
      {member.isGuest && <GuestLikes member={member} />}
      <Alert error={error} />
    </li>
  );
}

/** A guest's liked movies, with TMDB search to add more. */
function GuestLikes({ member }: { member: GroupMember }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MovieCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [saving, startSave] = useTransition();
  const latest = useRef("");

  // Search 300ms after typing stops.
  useEffect(() => {
    const q = query.trim();
    latest.current = q;
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      startSearch(async () => {
        const found = await searchMovies(q);
        if (latest.current === q) setResults(found.slice(0, 6));
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const liked = new Set(member.likes.map((m) => m.id));

  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="text-zinc-500">
        {member.likes.length
          ? `Movies ${member.name} likes:`
          : `Add a few movies ${member.name} likes so picks fit their taste.`}
      </p>
      {member.likes.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {member.likes.map((m) => (
            <li key={m.id} className="flex items-center gap-1 rounded-full bg-zinc-100 py-1 pl-3 pr-2 dark:bg-zinc-900">
              {m.title}
              {m.year && <span className="text-zinc-500"> ({m.year})</span>}
              <button
                type="button"
                disabled={saving}
                aria-label={`Remove ${m.title}`}
                onClick={() =>
                  startSave(async () => {
                    const res = await removeGuestLike(member.id, m.id);
                    setError(res.ok ? null : res.error);
                  })
                }
                className="px-1 text-zinc-500 hover:text-foreground"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value.trim().length < 2) setResults([]);
        }}
        placeholder={`Search for a movie ${member.name} likes…`}
        aria-label={`Search movies ${member.name} likes`}
        className={input}
      />
      {query.trim().length >= 2 && (
        <ul className="flex flex-col">
          {searching && results.length === 0 && <li className="text-zinc-500">Searching…</li>}
          {results.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-1">
              <span className="truncate">
                {m.title} {m.year && <span className="text-zinc-500">({m.year})</span>}
              </span>
              {liked.has(m.id) ? (
                <span className="text-xs text-zinc-500">Added</span>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    startSave(async () => {
                      const res = await addGuestLike(member.id, m.id);
                      setError(res.ok ? null : res.error);
                    })
                  }
                  className="text-xs underline disabled:opacity-60"
                >
                  + Add
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Alert error={error} />
    </div>
  );
}

export function GroupSettings({ groupId, requireAll }: { groupId: string; requireAll: boolean }) {
  const [value, setValue] = useState(requireAll);
  const [error, setError] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();

  async function change(next: boolean) {
    setValue(next);
    setError(null);
    const res = await setRequireAllServices(groupId, next);
    if (!res.ok) {
      setValue(!next);
      setError(res.error);
    }
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium">Movies must be on…</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="requireAll" checked={!value} onChange={() => change(false)} />
          a service anyone in the group has
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="requireAll" checked={value} onChange={() => change(true)} />
          a service everyone (with an account) has
        </label>
      </fieldset>
      <button
        type="button"
        disabled={deleting}
        onClick={() => {
          if (!confirm("Delete this group? Its past picks stay in your history.")) return;
          startDelete(async () => {
            const res = await deleteGroup(groupId);
            if (res && !res.ok) setError(res.error);
          });
        }}
        className="self-start text-red-600 hover:underline disabled:opacity-60"
      >
        {deleting ? "Deleting…" : "Delete group"}
      </button>
      <Alert error={error} />
    </div>
  );
}
