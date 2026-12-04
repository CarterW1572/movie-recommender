import "server-only";

export type CheckResult = {
  name: string;
  configured: boolean;
  ok: boolean;
  detail: string;
};

const TIMEOUT_MS = 5000;

async function ping(url: string, headers: Record<string, string>) {
  try {
    const res = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { ok: res.ok, detail: `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.name : "request failed",
    };
  }
}

async function check(
  name: string,
  required: (string | undefined)[],
  run: () => Promise<{ ok: boolean; detail: string }>,
): Promise<CheckResult> {
  if (required.some((v) => !v)) {
    return { name, configured: false, ok: false, detail: "env var missing" };
  }
  return { name, configured: true, ...(await run()) };
}

/**
 * Checks that each service is configured and reachable.
 * Only returns statuses — never key values.
 */
export async function runHealthChecks(): Promise<CheckResult[]> {
  const {
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabaseKey,
    SUPABASE_SECRET_KEY: supabaseSecret,
    TMDB_API_TOKEN: tmdbToken,
    OPENAI_API_KEY: openaiKey,
  } = process.env;

  return Promise.all([
    check("Supabase", [supabaseUrl, supabaseKey], () =>
      ping(`${supabaseUrl}/auth/v1/settings`, { apikey: supabaseKey! }),
    ),
    // An admin-only endpoint: succeeds only with a real secret (or service_role) key,
    // so a publishable key pasted into the wrong variable shows up here.
    check("Supabase secret key", [supabaseUrl, supabaseSecret], () =>
      ping(`${supabaseUrl}/auth/v1/admin/users?per_page=1`, {
        apikey: supabaseSecret!,
        Authorization: `Bearer ${supabaseSecret}`,
      }),
    ),
    check("TMDB", [tmdbToken], () =>
      ping("https://api.themoviedb.org/3/configuration", {
        Authorization: `Bearer ${tmdbToken}`,
      }),
    ),
    check("OpenAI", [openaiKey], () =>
      ping("https://api.openai.com/v1/models", {
        Authorization: `Bearer ${openaiKey}`,
      }),
    ),
  ]);
}
