import { Hono } from "hono";
import * as q from "../queries.ts";
import { fail, type Env } from "../http.ts";

export const users = new Hono<Env>();

users.get("/:id{[0-9]+}", (c) => {
  const user = q.findUser(Number(c.req.param("id")));
  return user
    ? c.json({
        id: user.id,
        firstName: user.first_name,
        createdAt: user.created_at,
      })
    : fail(c, 404, "USER_NOT_FOUND", "Aucun utilisateur avec cet identifiant");
});
