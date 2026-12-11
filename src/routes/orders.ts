import { Hono, type Context } from "hono";
import * as q from "../queries.ts";
import type { Payment } from "../queries.ts";
import { fail, type Env } from "../http.ts";
import type { AuthUser } from "../tokens.ts";
import { parseStatusUpdate } from "../validation.ts";

const PAGE_DEFAULT = 20;
const PAGE_MAX = 100;

export const orders = new Hono<Env>();

export function getOrder(id: number, user: AuthUser) {
  const o = q.findOrder(id, user);
  if (!o) return undefined;
  const items = q.findOrderItems(id);
  return {
    id: o.id,
    status: o.status,
    restaurant: { id: o.restaurant_id, name: o.restaurant_name },
    user: { id: o.user_id, firstName: o.first_name },
    items: items.map((i) => ({
      dishId: i.dish_id,
      name: i.name,
      quantity: i.quantity,
      unitPriceCents: i.unit_price_cents,
    })),
    discountCents: o.discount_cents,
    promoCode: o.promo_code,
    totalCents: o.total_cents,
    createdAt: o.created_at,
  };
}

export function pageParams(c: Context<Env>) {
  const limit = Math.min(
    Math.max(Number.parseInt(c.req.query("limit") ?? "") || PAGE_DEFAULT, 1),
    PAGE_MAX,
  );
  const cursor = Number.parseInt(c.req.query("cursor") ?? "") || 0;
  return { limit, cursor };
}

export function listOrdersPage(c: Context<Env>) {
  const { limit, cursor } = pageParams(c);
  const rows = q.listOrders(cursor, limit, c.get("user"));
  return c.json({
    data: rows.map((r) => ({
      id: r.id,
      status: r.status,
      restaurantId: r.restaurant_id,
      userId: r.user_id,
      totalCents: r.total_cents,
      createdAt: r.created_at,
    })),
    nextCursor: rows.length === limit ? rows[rows.length - 1].id : null,
  });
}

orders.get("/", listOrdersPage);

orders.get("/:id{[0-9]+}", (c) => {
  const order = getOrder(Number(c.req.param("id")), c.get("user"));
  return order
    ? c.json(order)
    : fail(c, 404, "ORDER_NOT_FOUND", "Aucune commande avec cet identifiant");
});

const paymentJson = (p: Payment) => ({
  id: p.id,
  orderId: p.order_id,
  amountCents: p.amount_cents,
  status: "succeeded",
  createdAt: p.created_at,
});

orders.post("/:id{[0-9]+}/payments", (c) => {
  const orderId = Number(c.req.param("id"));
  const key = c.req.header("Idempotency-Key");
  if (!key)
    return fail(
      c,
      400,
      "IDEMPOTENCY_KEY_REQUIRED",
      "L'en-tête Idempotency-Key est obligatoire",
    );

  // Ownership first: otherwise someone else's Idempotency-Key would replay their payment to us.
  const order = q.findOwnOrderForPayment(orderId, c.get("user").id);
  if (!order)
    return fail(
      c,
      404,
      "ORDER_NOT_FOUND",
      "Aucune commande avec cet identifiant",
    );

  const existing = q.findPaymentByKey(key);
  if (existing) {
    if (existing.order_id !== orderId)
      return fail(
        c,
        422,
        "IDEMPOTENCY_KEY_REUSED",
        "Cette clé a déjà servi pour une autre commande",
      );
    return c.json(paymentJson(existing), 201);
  }

  if (order.status === "paid")
    return fail(c, 409, "ORDER_ALREADY_PAID", "Cette commande est déjà payée");

  return c.json(
    paymentJson(q.insertPayment(orderId, key, order.total_cents)),
    201,
  );
});

orders.patch("/:id{[0-9]+}", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user");
  if (!q.findOrder(id, user))
    return fail(c, 404, "ORDER_NOT_FOUND", "Aucune commande avec cet identifiant");

  const input = parseStatusUpdate(await c.req.json());
  if ("error" in input)
    return fail(c, 422, input.error.code, input.error.message);
  if (input.status !== "delivered" || !q.markDelivered(id))
    return fail(
      c,
      409,
      "INVALID_STATUS_TRANSITION",
      "Seule une commande payée peut passer à « delivered »",
    );

  return c.json(getOrder(id, user));
});
