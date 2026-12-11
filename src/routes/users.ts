import { Hono } from "hono";
import * as q from "../queries.ts";
import { fail, type Env } from "../http.ts";
import { parseProfileUpdate } from "../validation.ts";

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

users.patch("/:id{[0-9]+}", async (c) => {
  const id = Number(c.req.param("id"));
  if (c.get("user").id !== id)
    return fail(c, 404, "USER_NOT_FOUND", "Aucun utilisateur avec cet identifiant");

  const input = parseProfileUpdate(await c.req.json());
  if ("error" in input)
    return fail(c, 422, input.error.code, input.error.message);

  q.updateProfile(id, input.firstName, input.phone);
  const u = q.findAccount(id);
  return c.json({
    id: u.id,
    firstName: u.first_name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    createdAt: u.created_at,
  });
});
