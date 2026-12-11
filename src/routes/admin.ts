import { Hono } from "hono";
import * as q from "../queries.ts";
import { fail, type Env } from "../http.ts";
import { PARTNER_TOKEN_TTL_SECONDS, signPartnerToken } from "../tokens.ts";
import { parseNewPartnerToken } from "../validation.ts";
import { listOrdersPage } from "./orders.ts";

export const admin = new Hono<Env>();

admin.get("/orders", listOrdersPage);

admin.post("/partner-tokens", async (c) => {
  const input = parseNewPartnerToken(await c.req.json());
  if ("error" in input)
    return fail(c, 422, input.error.code, input.error.message);
  if (!q.restaurantExists(input.restaurantId))
    return fail(
      c,
      422,
      "INVALID_RESTAURANT",
      "restaurantId doit être l'identifiant d'un restaurant",
    );

  const id = q.insertPartnerToken(input.partner, input.restaurantId);
  return c.json(
    {
      id,
      partner: input.partner,
      restaurantId: input.restaurantId,
      accessToken: await signPartnerToken(id, input.restaurantId),
      tokenType: "Bearer",
      expiresIn: PARTNER_TOKEN_TTL_SECONDS,
    },
    201,
  );
});

admin.delete("/partner-tokens/:id{[0-9]+}", (c) =>
  q.revokePartnerToken(Number(c.req.param("id")))
    ? c.body(null, 204)
    : fail(
        c,
        404,
        "PARTNER_TOKEN_NOT_FOUND",
        "Aucun jeton partenaire avec cet identifiant",
      ),
);
