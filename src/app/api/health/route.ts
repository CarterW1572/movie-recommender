import { connection } from "next/server";
import { runHealthChecks } from "@/lib/health";

export async function GET() {
  await connection(); // always run at request time, never prerender
  const checks = await runHealthChecks();
  const ok = checks.every((c) => c.ok);
  return Response.json({ ok, checks }, { status: ok ? 200 : 503 });
}
