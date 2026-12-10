import { Hono, type Context } from 'hono';
import type { HttpBindings } from '@hono/node-server';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { db } from './db.ts';

export const app = new Hono<{ Bindings: HttpBindings }>();

const RATE_LIMIT = 60;
const WINDOW_MS = 60_000;
const PAGE_DEFAULT = 20;
const PAGE_MAX = 100;
const PROMOS: Record<string, number> = { BIENVENUE10: 10 };

type Dish = { id: number; price_cents: number };
type Payment = { id: number; order_id: number; amount_cents: number; created_at: string };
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
  const o = db.prepare(`
    SELECT o.id, o.status, o.total_cents, o.discount_cents, o.promo_code, o.created_at,
           r.id AS restaurant_id, r.name AS restaurant_name, u.id AS user_id, u.first_name
    FROM orders o JOIN restaurants r ON r.id = o.restaurant_id JOIN users u ON u.id = o.user_id
    WHERE o.id = ?`).get(id);
  if (!o) return undefined;
  const items = db.prepare(`
    SELECT i.dish_id, d.name, i.quantity, i.unit_price_cents
    FROM order_items i JOIN dishes d ON d.id = i.dish_id WHERE i.order_id = ?`).all(id);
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
  const rows = db.prepare(`
    SELECT id, status, restaurant_id, user_id, total_cents, created_at
    FROM orders WHERE id > ? ORDER BY id LIMIT ?`).all(cursor, limit);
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
  if (!db.prepare('SELECT 1 FROM restaurants WHERE id = ?').get(restaurantId)) return fail(c, 404, 'RESTAURANT_NOT_FOUND', 'Aucun restaurant avec cet identifiant');

  const { userId, items, promoCode } = (await c.req.json<NewOrderBody>()) ?? {};
  if (!Number.isInteger(userId) || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId!)) return fail(c, 422, 'INVALID_USER', 'userId doit être l\'identifiant d\'un utilisateur existant');
  if (!Array.isArray(items) || items.length === 0) return fail(c, 422, 'EMPTY_CART', 'items doit contenir au moins un plat : [{ "dishId": 1, "quantity": 2 }]');
  const percent = typeof promoCode === 'string' && Object.hasOwn(PROMOS, promoCode) ? PROMOS[promoCode] : 0;
  if (promoCode !== undefined && !percent) return fail(c, 422, 'INVALID_PROMO_CODE', `Le code promo "${promoCode}" n'existe pas`);

  const dishOf = db.prepare('SELECT id, price_cents FROM dishes WHERE id = ? AND restaurant_id = ?');
  const lines: { dish: Dish; quantity: number }[] = [];
  for (const item of items) {
    const dish = Number.isInteger(item?.dishId) ? (dishOf.get(item.dishId!, restaurantId) as Dish | undefined) : undefined;
    if (!dish) return fail(c, 422, 'INVALID_DISH', `Le plat ${item?.dishId} n'existe pas dans ce restaurant`);
    const quantity = item.quantity;
    if (!Number.isInteger(quantity) || quantity! < 1 || quantity! > 50) return fail(c, 422, 'INVALID_QUANTITY', 'quantity doit être un entier entre 1 et 50');
    lines.push({ dish, quantity: quantity! });
  }

  const subtotal = lines.reduce((sum, l) => sum + l.dish.price_cents * l.quantity, 0);
  const discount = Math.round((subtotal * percent) / 100);

  db.exec('BEGIN');
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO orders (user_id, restaurant_id, status, total_cents, discount_cents, promo_code, created_at)
    VALUES (?, ?, 'pending', ?, ?, ?, ?)`).run(userId!, restaurantId, subtotal - discount, discount, promoCode ?? null, new Date().toISOString());
  const orderId = Number(lastInsertRowid);
  const addItem = db.prepare('INSERT INTO order_items VALUES (?, ?, ?, ?)');
  for (const l of lines) addItem.run(orderId, l.dish.id, l.quantity, l.dish.price_cents);
  db.exec('COMMIT');

  c.header('Location', `/v1/orders/${orderId}`);
  return c.json(getOrder(orderId), 201);
});

const paymentJson = (p: Payment) => ({ id: p.id, orderId: p.order_id, amountCents: p.amount_cents, status: 'succeeded', createdAt: p.created_at });

app.post('/v1/orders/:id{[0-9]+}/payments', (c) => {
  const orderId = Number(c.req.param('id'));
  const key = c.req.header('Idempotency-Key');
  if (!key) return fail(c, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'L\'en-tête Idempotency-Key est obligatoire (un UUID généré par le client, réutilisé à chaque nouvel essai)');

  const existing = db.prepare('SELECT * FROM payments WHERE idempotency_key = ?').get(key) as Payment | undefined;
  if (existing) {
    if (existing.order_id !== orderId) return fail(c, 422, 'IDEMPOTENCY_KEY_REUSED', 'Cette clé a déjà servi pour une autre commande');
    return c.json(paymentJson(existing), 201);
  }

  const order = db.prepare('SELECT id, status, total_cents FROM orders WHERE id = ?').get(orderId) as { status: string; total_cents: number } | undefined;
  if (!order) return fail(c, 404, 'ORDER_NOT_FOUND', 'Aucune commande avec cet identifiant');
  if (order.status === 'paid') return fail(c, 409, 'ORDER_ALREADY_PAID', 'Cette commande est déjà payée');

  db.exec('BEGIN');
  const { lastInsertRowid } = db.prepare('INSERT INTO payments (order_id, idempotency_key, amount_cents, created_at) VALUES (?, ?, ?, ?)')
    .run(orderId, key, order.total_cents, new Date().toISOString());
  db.prepare('UPDATE orders SET status = \'paid\' WHERE id = ?').run(orderId);
  db.exec('COMMIT');

  return c.json(paymentJson(db.prepare('SELECT * FROM payments WHERE id = ?').get(lastInsertRowid) as Payment), 201);
});

app.get('/v1/users/:id{[0-9]+}', (c) => {
  const user = db.prepare('SELECT id, first_name, created_at FROM users WHERE id = ?').get(Number(c.req.param('id')));
  return user ? c.json({ id: user.id, firstName: user.first_name, createdAt: user.created_at }) : fail(c, 404, 'USER_NOT_FOUND', 'Aucun utilisateur avec cet identifiant');
});
