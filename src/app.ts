import { Hono } from "hono";
import { matchedRoutes } from "hono/route";
import { fail, type Env } from "./http.ts";
import { PERMISSIONS, type Role } from "./permissions.ts";
import { readAccessToken } from "./tokens.ts";
import { isAuthorizationActive, isPartnerTokenActive } from "./queries.ts";
import { auth } from "./routes/auth.ts";
import { authorizations } from "./routes/authorizations.ts";
import { oauth } from "./routes/oauth.ts";
import { orders } from "./routes/orders.ts";
import { admin } from "./routes/admin.ts";
import { restaurants } from "./routes/restaurants.ts";
import { users } from "./routes/users.ts";

export const app = new Hono<Env>();

const RATE_LIMIT = 60;
const WINDOW_MS = 60_000;

const hits = new Map<string, { count: number; resetAt: number }>();
app.use("*", async (c, next) => {
  const ip = c.env?.incoming?.socket?.remoteAddress ?? "unknown";
  const now = Date.now();
  let entry = hits.get(ip);
  if (!entry || entry.resetAt <= now)
    hits.set(ip, (entry = { count: 0, resetAt: now + WINDOW_MS }));
  if (++entry.count > RATE_LIMIT) {
    c.header("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
    return fail(
      c,
      429,
      "RATE_LIMITED",
      `Limite de ${RATE_LIMIT} requêtes par minute atteinte, réessayez plus tard`,
    );
  }
  await next();
});

app.use("*", async (c, next) => {
  const route = matchedRoutes(c)
    .filter((r) => r.method !== "ALL")
    .at(-1);
  const rule = route && PERMISSIONS[`${route.method} ${route.path}`];
  if (rule === "public") return next();

  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    c.header("WWW-Authenticate", "Bearer");
    return fail(
      c,
      401,
      "UNAUTHENTICATED",
      "Jeton manquant : en-tête Authorization: Bearer <jeton>",
    );
  }
  const user = await readAccessToken(header.slice("Bearer ".length));
  if (
    !user ||
    (user.role === "partner" && !isPartnerTokenActive(user.id)) ||
    (user.role === "app" && !isAuthorizationActive(user.id))
  ) {
    c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
    return fail(c, 401, "INVALID_TOKEN", "Jeton invalide ou expiré");
  }
  if (route && !rule?.includes(user.role as Role))
    return fail(
      c,
      403,
      "FORBIDDEN",
      "Votre rôle ne permet pas d'utiliser cette route",
    );
  c.set("user", user);
  await next();
});

app.onError((err, c) => {
  if (err instanceof SyntaxError)
    return fail(
      c,
      400,
      "INVALID_JSON",
      "Le corps de la requête n'est pas un JSON valide",
    );
  console.error(err);
  return fail(c, 500, "INTERNAL_ERROR", "Erreur interne");
});

app.notFound((c) =>
  fail(c, 404, "ROUTE_NOT_FOUND", "Cette route n'existe pas"),
);

// Routes
app.route("/v1/admin", admin);
app.route("/v1/auth", auth);
app.route("/v1/authorizations", authorizations);
app.route("/v1/oauth", oauth);
app.route("/v1/orders", orders);
app.route("/v1/restaurants", restaurants);
app.route("/v1/users", users);
