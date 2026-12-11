import { Hono } from "hono";
import * as q from "../queries.ts";
import { fail, type Env } from "../http.ts";
import { APPS } from "./oauth.ts";

// The consents the token's user gave; the user always comes from the token, never from the URL.
export const authorizations = new Hono<Env>();

authorizations.get("/", (c) =>
  c.json({
    data: q.listAuthorizations(c.get("user").id).map((a) => ({
      id: a.id,
      app: APPS[a.app]?.name ?? a.app,
      createdAt: a.created_at,
      revokedAt: a.revoked_at,
    })),
  }),
);

authorizations.delete("/:id{[0-9]+}", (c) =>
  q.revokeAuthorization(Number(c.req.param("id")), c.get("user").id)
    ? c.body(null, 204)
    : fail(c, 404, "AUTHORIZATION_NOT_FOUND", "Aucun accord avec cet identifiant"),
);
