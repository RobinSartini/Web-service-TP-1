import { db } from './db.ts';

export type Dish = { id: number; price_cents: number };
export type Payment = { id: number; order_id: number; amount_cents: number; created_at: string };

// Revert the database to its previous state if an error occurs during the transaction
function transaction<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const findOrder = (id: number) => db.prepare(`
  SELECT o.id, o.status, o.total_cents, o.discount_cents, o.promo_code, o.created_at,
         r.id AS restaurant_id, r.name AS restaurant_name, u.id AS user_id, u.first_name
  FROM orders o JOIN restaurants r ON r.id = o.restaurant_id JOIN users u ON u.id = o.user_id
  WHERE o.id = ?`).get(id);

export const findOrderItems = (orderId: number) => db.prepare(`
  SELECT i.dish_id, d.name, i.quantity, i.unit_price_cents
  FROM order_items i JOIN dishes d ON d.id = i.dish_id WHERE i.order_id = ?`).all(orderId);

export const listOrders = (cursor: number, limit: number) => db.prepare(`
  SELECT id, status, restaurant_id, user_id, total_cents, created_at
  FROM orders WHERE id > ? ORDER BY id LIMIT ?`).all(cursor, limit);

export const restaurantExists = (id: number) => !!db.prepare('SELECT 1 FROM restaurants WHERE id = ?').get(id);

export const userExists = (id: number) => !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id);

export const findDish = (dishId: number, restaurantId: number) =>
  db.prepare('SELECT id, price_cents FROM dishes WHERE id = ? AND restaurant_id = ?').get(dishId, restaurantId) as Dish | undefined;

export function insertOrder(
  userId: number, restaurantId: number, totalCents: number, discountCents: number, promoCode: string | null,
  lines: { dish: Dish; quantity: number }[],
) {
  return transaction(() => {
    const { lastInsertRowid } = db.prepare(`
    INSERT INTO orders (user_id, restaurant_id, status, total_cents, discount_cents, promo_code, created_at)
    VALUES (?, ?, 'pending', ?, ?, ?, ?)`).run(userId, restaurantId, totalCents, discountCents, promoCode, new Date().toISOString());
    const orderId = Number(lastInsertRowid);
    const addItem = db.prepare('INSERT INTO order_items VALUES (?, ?, ?, ?)');
    for (const l of lines) addItem.run(orderId, l.dish.id, l.quantity, l.dish.price_cents);
    return orderId;
  });
}

export const findPaymentByKey = (key: string) =>
  db.prepare('SELECT * FROM payments WHERE idempotency_key = ?').get(key) as Payment | undefined;

export const findOrderForPayment = (id: number) =>
  db.prepare('SELECT id, status, total_cents FROM orders WHERE id = ?').get(id) as { status: string; total_cents: number } | undefined;

export function insertPayment(orderId: number, key: string, amountCents: number) {
  return transaction(() => {
    const { lastInsertRowid } = db.prepare('INSERT INTO payments (order_id, idempotency_key, amount_cents, created_at) VALUES (?, ?, ?, ?)')
      .run(orderId, key, amountCents, new Date().toISOString());
    db.prepare('UPDATE orders SET status = \'paid\' WHERE id = ?').run(orderId);
    return db.prepare('SELECT * FROM payments WHERE id = ?').get(lastInsertRowid) as Payment;
  });
}

export const findUser = (id: number) => db.prepare('SELECT id, first_name, created_at FROM users WHERE id = ?').get(id);

export function insertClient(firstName: string, email: string, phone: string, passwordHash: string) {
  const { changes, lastInsertRowid } = db.prepare(`
    INSERT INTO users (first_name, email, phone, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, 'client', ?) ON CONFLICT(email) DO NOTHING`).run(firstName, email, phone, passwordHash, new Date().toISOString());
  return changes ? Number(lastInsertRowid) : undefined;
}

export const findAccount = (id: number) =>
  db.prepare('SELECT id, first_name, email, role, created_at FROM users WHERE id = ?').get(id) as
    { id: number; first_name: string; email: string; role: string; created_at: string };

export const findCredentials = (email: string) =>
  db.prepare("SELECT id, role, password_hash FROM users WHERE email = ?").get(email) as
    | { id: number; role: string; password_hash: string }
    | undefined;
