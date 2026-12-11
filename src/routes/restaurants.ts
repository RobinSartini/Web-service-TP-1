import { Hono } from 'hono';
import * as q from '../queries.ts';
import type { Dish } from '../queries.ts';
import { fail, type Env } from '../http.ts';
import { getOrder } from './orders.ts';

const PROMOS: Record<string, number> = { BIENVENUE10: 10 };

type NewOrderBody = { userId?: number; items?: { dishId?: number; quantity?: number }[]; promoCode?: string } | null;

export const restaurants = new Hono<Env>();

restaurants.post('/:id{[0-9]+}/orders', async (c) => {
  const restaurantId = Number(c.req.param('id'));
  if (!q.restaurantExists(restaurantId)) return fail(c, 404, 'RESTAURANT_NOT_FOUND', 'Aucun restaurant avec cet identifiant');

  const { userId, items, promoCode } = (await c.req.json<NewOrderBody>()) ?? {};
  if (!Number.isInteger(userId) || !q.userExists(userId!)) return fail(c, 422, 'INVALID_USER', 'userId doit être l\'identifiant d\'un utilisateur existant');
  if (!Array.isArray(items) || items.length === 0) return fail(c, 422, 'EMPTY_CART', 'items doit contenir au moins un plat : [{ "dishId": 1, "quantity": 2 }]');
  const percent = typeof promoCode === 'string' && Object.hasOwn(PROMOS, promoCode) ? PROMOS[promoCode] : 0;
  if (promoCode !== undefined && !percent) return fail(c, 422, 'INVALID_PROMO_CODE', `Le code promo "${promoCode}" n'existe pas`);

  const lines: { dish: Dish; quantity: number }[] = [];
  for (const item of items) {
    const dish = Number.isInteger(item?.dishId) ? q.findDish(item.dishId!, restaurantId) : undefined;
    if (!dish) return fail(c, 422, 'INVALID_DISH', `Le plat ${item?.dishId} n'existe pas dans ce restaurant`);
    const quantity = item.quantity;
    if (!Number.isInteger(quantity) || quantity! < 1 || quantity! > 50) return fail(c, 422, 'INVALID_QUANTITY', 'quantity doit être un entier entre 1 et 50');
    lines.push({ dish, quantity: quantity! });
  }

  const subtotal = lines.reduce((sum, l) => sum + l.dish.price_cents * l.quantity, 0);
  const discount = Math.round((subtotal * percent) / 100);

  const orderId = q.insertOrder(userId!, restaurantId, subtotal - discount, discount, promoCode ?? null, lines);

  c.header('Location', `/v1/orders/${orderId}`);
  return c.json(getOrder(orderId), 201);
});
