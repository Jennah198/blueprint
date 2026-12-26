import { authConfigured, getSession } from "@/lib/server/session";

/** GET → who is signed in (the GitHub login only; the token never leaves the server). */
export async function GET(req: Request) {
  const s = getSession(req);
  return Response.json(
    { configured: authConfigured(), user: s ? { login: s.login } : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
