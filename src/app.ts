import { Hono, type Context } from 'hono';
import type { HttpBindings } from '@hono/node-server';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import * as q from './queries.ts';
import { hashPassword } from './db.ts';
import type { Dish, Payment } from './queries.ts';

export const app = new Hono<{ Bindings: HttpBindings }>();

const RATE_LIMIT = 60;
const WINDOW_MS = 60_000;
const PAGE_DEFAULT = 20;
const PAGE_MAX = 100;
const PROMOS: Record<string, number> = { BIENVENUE10: 10 };

type RegisterBody = { firstName?: unknown; email?: unknown; phone?: unknown; password?: unknown } | null;
type NewOrderBody = { userId?: number; items?: { dishId?: number; quantity?: number }[]; promoCode?: string } | null;

const fail = (c: Context, status: ContentfulStatusCode, code: string, message: string) =>
  c.json({ error: { code, message } }, status);

const hits = new Map<string, { count: number; resetAt: number }>();
app.use('*', async (c, next) => {
  const ip = c.env?.incoming?.socket?.remoteAddress ?? 'unknown';
  const now = Date.now();
  let entry = hits.get(ip);
  if (!entry || entry.resetAt <= now) hits.set(ip, (entry = { count: 0, resetAt: now + WINDOW_MS }));
  if (++entry.count > RATE_LIMIT) {
    c.header('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
    return fail(c, 429, 'RATE_LIMITED', `Limite de ${RATE_LIMIT} requêtes par minute atteinte, réessayez plus tard`);
  }
  await next();
});

app.onError((err, c) => {
  if (err instanceof SyntaxError) return fail(c, 400, 'INVALID_JSON', 'Le corps de la requête n\'est pas un JSON valide');
  console.error(err);
  return fail(c, 500, 'INTERNAL_ERROR', 'Erreur interne');
});

app.notFound((c) => fail(c, 404, 'ROUTE_NOT_FOUND', 'Cette route n\'existe pas'));

function getOrder(id: number) {
  const o = q.findOrder(id);
  if (!o) return undefined;
  const items = q.findOrderItems(id);
  return {
    id: o.id,
    status: o.status,
    restaurant: { id: o.restaurant_id, name: o.restaurant_name },
    user: { id: o.user_id, firstName: o.first_name },
    items: items.map((i) => ({ dishId: i.dish_id, name: i.name, quantity: i.quantity, unitPriceCents: i.unit_price_cents })),
    discountCents: o.discount_cents,
    promoCode: o.promo_code,
    totalCents: o.total_cents,
    createdAt: o.created_at,
  };
}

app.get('/v1/orders', (c) => {
  const limit = Math.min(Math.max(parseInt(c.req.query('limit') ?? '') || PAGE_DEFAULT, 1), PAGE_MAX);
  const cursor = parseInt(c.req.query('cursor') ?? '') || 0;
  const rows = q.listOrders(cursor, limit);
  return c.json({
    data: rows.map((r) => ({ id: r.id, status: r.status, restaurantId: r.restaurant_id, userId: r.user_id, totalCents: r.total_cents, createdAt: r.created_at })),
    nextCursor: rows.length === limit ? rows[rows.length - 1].id : null,
  });
});

app.get('/v1/orders/:id{[0-9]+}', (c) => {
  const order = getOrder(Number(c.req.param('id')));
  return order ? c.json(order) : fail(c, 404, 'ORDER_NOT_FOUND', 'Aucune commande avec cet identifiant');
});

app.post('/v1/restaurants/:id{[0-9]+}/orders', async (c) => {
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

const paymentJson = (p: Payment) => ({ id: p.id, orderId: p.order_id, amountCents: p.amount_cents, status: 'succeeded', createdAt: p.created_at });

app.post('/v1/orders/:id{[0-9]+}/payments', (c) => {
  const orderId = Number(c.req.param('id'));
  const key = c.req.header('Idempotency-Key');
  if (!key) return fail(c, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'L\'en-tête Idempotency-Key est obligatoire (un UUID généré par le client, réutilisé à chaque nouvel essai)');

  const existing = q.findPaymentByKey(key);
  if (existing) {
    if (existing.order_id !== orderId) return fail(c, 422, 'IDEMPOTENCY_KEY_REUSED', 'Cette clé a déjà servi pour une autre commande');
    return c.json(paymentJson(existing), 201);
  }

  const order = q.findOrderForPayment(orderId);
  if (!order) return fail(c, 404, 'ORDER_NOT_FOUND', 'Aucune commande avec cet identifiant');
  if (order.status === 'paid') return fail(c, 409, 'ORDER_ALREADY_PAID', 'Cette commande est déjà payée');

  return c.json(paymentJson(q.insertPayment(orderId, key, order.total_cents)), 201);
});

app.get('/v1/users/:id{[0-9]+}', (c) => {
  const user = q.findUser(Number(c.req.param('id')));
  return user ? c.json({ id: user.id, firstName: user.first_name, createdAt: user.created_at }) : fail(c, 404, 'USER_NOT_FOUND', 'Aucun utilisateur avec cet identifiant');
});

app.post('/v1/auth/register', async (c) => {
  // On ne lit que ces quatre champs : un "role" envoyé est ignoré
  const { firstName, email, phone, password } = (await c.req.json<RegisterBody>()) ?? {};
  if (typeof firstName !== 'string' || !firstName.trim() || firstName.length > 50) return fail(c, 422, 'INVALID_FIRST_NAME', 'firstName doit être une chaîne de 1 à 50 caractères');
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(c, 422, 'INVALID_EMAIL', 'email doit être une adresse e-mail valide');
  if (typeof phone !== 'string' || !/^[0-9 +]{6,20}$/.test(phone)) return fail(c, 422, 'INVALID_PHONE', 'phone doit contenir de 6 à 20 chiffres, espaces ou +');
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) return fail(c, 422, 'INVALID_PASSWORD', 'password doit contenir de 12 à 128 caractères');

  const id = q.insertClient(firstName.trim(), email.toLowerCase(), phone, hashPassword(password));
  if (!id) return fail(c, 409, 'EMAIL_TAKEN', 'Un compte existe déjà avec cet e-mail');
  const u = q.findAccount(id);
  return c.json({ id: u.id, firstName: u.first_name, email: u.email, role: u.role, createdAt: u.created_at }, 201);
});
