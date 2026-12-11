import { Hono } from "hono";
import * as q from "../queries.ts";
import type { Dish } from "../queries.ts";
import { fail, type Env } from "../http.ts";
import { parseNewOrder } from "../validation.ts";
import { getOrder } from "./orders.ts";

const PROMOS: Record<string, number> = { BIENVENUE10: 10 };

export const restaurants = new Hono<Env>();

restaurants.post("/:id{[0-9]+}/orders", async (c) => {
  const restaurantId = Number(c.req.param("id"));
  if (!q.restaurantExists(restaurantId))
    return fail(
      c,
      404,
      "RESTAURANT_NOT_FOUND",
      "Aucun restaurant avec cet identifiant",
    );

  const input = parseNewOrder(await c.req.json());
  if ("error" in input)
    return fail(c, 422, input.error.code, input.error.message);

  if (!q.userExists(input.userId))
    return fail(
      c,
      422,
      "INVALID_USER",
      "userId doit être l'identifiant d'un utilisateur existant",
    );
  const percent =
    input.promoCode !== undefined && Object.hasOwn(PROMOS, input.promoCode)
      ? PROMOS[input.promoCode]
      : 0;
  if (input.promoCode !== undefined && !percent)
    return fail(
      c,
      422,
      "INVALID_PROMO_CODE",
      `Le code promo "${input.promoCode}" n'existe pas`,
    );

  const lines: { dish: Dish; quantity: number }[] = [];
  for (const { dishId, quantity } of input.items) {
    const dish = q.findDish(dishId, restaurantId);
    if (!dish)
      return fail(
        c,
        422,
        "INVALID_DISH",
        `Le plat ${dishId} n'existe pas dans ce restaurant`,
      );
    lines.push({ dish, quantity });
  }

  const subtotal = lines.reduce(
    (sum, l) => sum + l.dish.price_cents * l.quantity,
    0,
  );
  const discount = Math.round((subtotal * percent) / 100);

  const orderId = q.insertOrder(
    input.userId,
    restaurantId,
    subtotal - discount,
    discount,
    input.promoCode ?? null,
    lines,
  );

  c.header("Location", `/v1/orders/${orderId}`);
  return c.json(getOrder(orderId), 201);
});
