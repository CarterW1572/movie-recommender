import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Supabase client with the secret key. BYPASSES row-level security.
 * Only for trusted server jobs such as the nightly TMDB sync — never for user requests.
 */
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
