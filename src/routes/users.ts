import { Hono } from "hono";
import * as q from "../queries.ts";
import { fail, type Env } from "../http.ts";

export const users = new Hono<Env>();

users.get("/:id{[0-9]+}", (c) => {
  const id = Number(c.req.param("id"));
  const me = c.get("user");
  // A 403 would confirm the account exists.
  const user = me.role === "admin" || me.id === id ? q.findUser(id) : undefined;
  return user
    ? c.json({
        id: user.id,
        firstName: user.first_name,
        createdAt: user.created_at,
      })
    : fail(c, 404, "USER_NOT_FOUND", "Aucun utilisateur avec cet identifiant");
});
