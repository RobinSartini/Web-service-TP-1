import { Hono, type Context } from "hono";
import { html } from "hono/html";
import { randomBytes } from "node:crypto";
import * as q from "../queries.ts";
import { fail, type Env } from "../http.ts";
import { PARTNER_TOKEN_TTL_SECONDS, signAppToken } from "../tokens.ts";
import { parseLogin } from "../validation.ts";
import { checkCredentials } from "./auth.ts";

export const oauth = new Hono<Env>();

// Apps allowed to ask a client for consent, each with the only address its code may be sent to.
// shortcut: registered in code, move to a table when partners sign up on their own.
export const APPS: Record<string, { name: string; redirectUri: string }> = {
  statresto: { name: "StatResto", redirectUri: "http://localhost:4000/callback" },
};

const CODE_TTL_MS = 60_000;
// shortcut: in-memory, per process, lost on restart; with several servers, move to a shared store.
const codes = new Map<string, { app: string; userId: number; expiresAt: number }>();

type Request = { clientId: string; redirectUri: string; state: string };

// Checked before anything is shown or redirected: a code never goes to an address the app did not register.
function readRequest(params: Record<string, unknown>): Request | undefined {
  const { client_id, redirect_uri, state = "" } = params;
  const app = typeof client_id === "string" ? APPS[client_id] : undefined;
  if (!app || redirect_uri !== app.redirectUri) return undefined;
  if (typeof state !== "string" || state.length > 200) return undefined;
  return { clientId: client_id as string, redirectUri: app.redirectUri, state };
}

const invalidRequest = (c: Context<Env>) =>
  fail(c, 400, "INVALID_CLIENT", "client_id inconnu ou redirect_uri différente de celle enregistrée");

function redirectBack(c: Context<Env>, r: Request, params: Record<string, string>) {
  const url = new URL(r.redirectUri);
  for (const [k, v] of Object.entries({ ...params, state: r.state }))
    if (v) url.searchParams.set(k, v);
  return c.redirect(url.toString(), 302);
}

// hono/html escapes every ${} value, so a crafted state cannot inject markup.
function consentPage(c: Context<Env>, r: Request, error = "", status: 200 | 401 | 429 = 200) {
  // A consent page in someone else's frame could be clicked without the client seeing it.
  c.header("X-Frame-Options", "DENY");
  // form-action also covers the redirect after submitting, hence the app's registered origin.
  c.header("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${new URL(r.redirectUri).origin}; frame-ancestors 'none'`);
  const app = APPS[r.clientId].name;
  return c.html(
    html`<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Miamzy · Autoriser ${app}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #f6f4f0; color: #222; display: grid; place-items: center; min-height: 100vh; margin: 0 }
  form { background: #fff; padding: 2rem; border-radius: 8px; width: min(24rem, 90vw); box-shadow: 0 1px 4px #0002 }
  h1 { font-size: 1.25rem; margin: 0 0 .5rem } ul { padding-left: 1.2rem } label { display: block; margin-top: .75rem }
  input { width: 100%; padding: .5rem; box-sizing: border-box; margin-top: .25rem }
  .error { color: #b00020 } .buttons { display: flex; gap: .75rem; margin-top: 1.25rem } button { flex: 1; padding: .6rem; font-size: 1rem }
  button[value=allow] { background: #1f6f43; color: #fff; border: 0; border-radius: 4px }
</style></head>
<body>
<form method="post" action="/v1/oauth/authorize">
  <h1>${app} souhaite lire vos commandes</h1>
  <p>Si vous acceptez, ${app} pourra :</p>
  <ul><li>lire la liste et le détail de vos commandes</li></ul>
  <p>Elle ne pourra ni commander, ni payer, ni voir votre e-mail ou votre téléphone. Vous pourrez retirer cet accès à tout moment.</p>
  ${error ? html`<p class="error" role="alert">${error}</p>` : ""}
  <label>E-mail Miamzy <input name="email" type="email" autocomplete="username" required></label>
  <label>Mot de passe <input name="password" type="password" autocomplete="current-password" required></label>
  <input type="hidden" name="client_id" value="${r.clientId}">
  <input type="hidden" name="redirect_uri" value="${r.redirectUri}">
  <input type="hidden" name="state" value="${r.state}">
  <div class="buttons">
    <button type="submit" name="decision" value="deny" formnovalidate>Refuser</button>
    <button type="submit" name="decision" value="allow">Autoriser</button>
  </div>
</form>
</body>
</html>`,
    status,
  );
}

oauth.get("/authorize", (c) => {
  const r = readRequest(c.req.query());
  return r ? consentPage(c, r) : invalidRequest(c);
});

oauth.post("/authorize", async (c) => {
  const form = await c.req.parseBody();
  const r = readRequest(form);
  if (!r) return invalidRequest(c);
  if (form.decision !== "allow") return redirectBack(c, r, { error: "access_denied" });

  const login = parseLogin({ email: form.email, password: form.password });
  if ("error" in login) return consentPage(c, r, "E-mail ou mot de passe incorrect", 401);
  const ip = c.env?.incoming?.socket?.remoteAddress ?? "unknown";
  const { account, retryAfter } = checkCredentials(login.email, login.password, ip);
  if (retryAfter) {
    c.header("Retry-After", String(retryAfter));
    return consentPage(c, r, "Trop d'échecs de connexion pour ce compte, réessayez plus tard", 429);
  }
  if (!account) return consentPage(c, r, "E-mail ou mot de passe incorrect", 401);

  const now = Date.now();
  for (const [k, v] of codes) if (v.expiresAt <= now) codes.delete(k);
  const code = randomBytes(32).toString("base64url");
  codes.set(code, { app: r.clientId, userId: account.id, expiresAt: now + CODE_TTL_MS });
  return redirectBack(c, r, { code });
});

oauth.post("/token", async (c) => {
  const { code, client_id, redirect_uri } = (await c.req.json()) ?? {};
  const r = readRequest({ client_id, redirect_uri });
  const grant = typeof code === "string" ? codes.get(code) : undefined;
  // Single use: the code is gone even when the rest of the request is wrong.
  if (grant) codes.delete(code);
  if (!r || !grant || grant.app !== r.clientId || grant.expiresAt <= Date.now())
    return fail(c, 400, "INVALID_GRANT", "Code inconnu, expiré, déjà utilisé ou émis pour une autre application");

  const id = q.insertAuthorization(grant.app, grant.userId);
  return c.json({
    accessToken: await signAppToken(id, grant.userId),
    tokenType: "Bearer",
    expiresIn: PARTNER_TOKEN_TTL_SECONDS,
  });
});
