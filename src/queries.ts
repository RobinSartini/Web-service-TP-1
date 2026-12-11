import { db } from "./db.ts";
import type { AuthUser } from "./tokens.ts";

export type Dish = { id: number; price_cents: number };
export type Payment = {
  id: number;
  order_id: number;
  amount_cents: number;
  created_at: string;
};

// Revert the database to its previous state if an error occurs during the transaction
function transaction<T>(fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// Which orders a user may see. Fixed SQL per role, the id is always a bound parameter; unknown roles see nothing.
function orderScope(user: AuthUser): [string, number[]] {
  if (user.role === "admin") return ["1 = 1", []];
  if (user.role === "client") return ["o.user_id = ?", [user.id]];
  if (user.role === "livreur") return ["o.courier_id = ?", [user.id]];
  if (user.role === "app") return ["o.user_id = ?", [user.userId ?? 0]];
  return ["0 = 1", []];
}

export function findOrder(id: number, user: AuthUser) {
  const [scope, params] = orderScope(user);
  return db
    .prepare(
      `
  SELECT o.id, o.status, o.total_cents, o.discount_cents, o.promo_code, o.created_at,
         r.id AS restaurant_id, r.name AS restaurant_name, u.id AS user_id, u.first_name
  FROM orders o JOIN restaurants r ON r.id = o.restaurant_id JOIN users u ON u.id = o.user_id
  WHERE o.id = ? AND ${scope}`,
    )
    .get(id, ...params);
}

export const findOrderItems = (orderId: number) =>
  db
    .prepare(
      `
  SELECT i.dish_id, d.name, i.quantity, i.unit_price_cents
  FROM order_items i JOIN dishes d ON d.id = i.dish_id WHERE i.order_id = ?`,
    )
    .all(orderId);

export function listOrders(cursor: number, limit: number, user: AuthUser) {
  const [scope, params] = orderScope(user);
  return db
    .prepare(
      `
  SELECT o.id, o.status, o.restaurant_id, o.user_id, o.total_cents, o.created_at
  FROM orders o WHERE o.id > ? AND ${scope} ORDER BY o.id LIMIT ?`,
    )
    .all(cursor, ...params, limit);
}

export const listRestaurantOrders = (
  restaurantId: number,
  cursor: number,
  limit: number,
) =>
  db
    .prepare(
      "SELECT id, status, total_cents, created_at FROM orders WHERE restaurant_id = ? AND id > ? ORDER BY id LIMIT ?",
    )
    .all(restaurantId, cursor, limit) as {
    id: number;
    status: string;
    total_cents: number;
    created_at: string;
  }[];

export const searchRestaurants = (name: string, limit: number) =>
  db
    .prepare(
      "SELECT id, name, city FROM restaurants WHERE name LIKE '%' || ? || '%' ESCAPE '\\' ORDER BY id LIMIT ?",
    )
    .all(name.replace(/[\\%_]/g, "\\$&"), limit) as {
    id: number;
    name: string;
    city: string;
  }[];

export const restaurantExists = (id: number) =>
  !!db.prepare("SELECT 1 FROM restaurants WHERE id = ?").get(id);

export const findDish = (dishId: number, restaurantId: number) =>
  db
    .prepare(
      "SELECT id, price_cents FROM dishes WHERE id = ? AND restaurant_id = ?",
    )
    .get(dishId, restaurantId) as Dish | undefined;

export function insertOrder(
  userId: number,
  restaurantId: number,
  totalCents: number,
  discountCents: number,
  promoCode: string | null,
  lines: { dish: Dish; quantity: number }[],
) {
  return transaction(() => {
    const { lastInsertRowid } = db
      .prepare(
        `
    INSERT INTO orders (user_id, restaurant_id, status, total_cents, discount_cents, promo_code, created_at)
    VALUES (?, ?, 'pending', ?, ?, ?, ?)`,
      )
      .run(
        userId,
        restaurantId,
        totalCents,
        discountCents,
        promoCode,
        new Date().toISOString(),
      );
    const orderId = Number(lastInsertRowid);
    const addItem = db.prepare("INSERT INTO order_items VALUES (?, ?, ?, ?)");
    for (const l of lines)
      addItem.run(orderId, l.dish.id, l.quantity, l.dish.price_cents);
    return orderId;
  });
}

export const findPaymentByKey = (key: string) =>
  db.prepare("SELECT * FROM payments WHERE idempotency_key = ?").get(key) as
    | Payment
    | undefined;

export const findOwnOrderForPayment = (id: number, userId: number) =>
  db
    .prepare(
      "SELECT id, status, total_cents FROM orders WHERE id = ? AND user_id = ?",
    )
    .get(id, userId) as { status: string; total_cents: number } | undefined;

export function insertPayment(
  orderId: number,
  key: string,
  amountCents: number,
) {
  return transaction(() => {
    const { lastInsertRowid } = db
      .prepare(
        "INSERT INTO payments (order_id, idempotency_key, amount_cents, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(orderId, key, amountCents, new Date().toISOString());
    db.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(orderId);
    return db
      .prepare("SELECT * FROM payments WHERE id = ?")
      .get(lastInsertRowid) as Payment;
  });
}

export const findUser = (id: number) =>
  db
    .prepare("SELECT id, first_name, created_at FROM users WHERE id = ?")
    .get(id);

export function insertClient(
  firstName: string,
  email: string,
  phone: string,
  passwordHash: string,
) {
  const { changes, lastInsertRowid } = db
    .prepare(
      `
    INSERT INTO users (first_name, email, phone, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, 'client', ?) ON CONFLICT(email) DO NOTHING`,
    )
    .run(firstName, email, phone, passwordHash, new Date().toISOString());
  return changes ? Number(lastInsertRowid) : undefined;
}

export const findAccount = (id: number) =>
  db
    .prepare(
      "SELECT id, first_name, email, phone, role, created_at FROM users WHERE id = ?",
    )
    .get(id) as {
    id: number;
    first_name: string;
    email: string;
    phone: string;
    role: string;
    created_at: string;
  };

export const updateProfile = (
  id: number,
  firstName: string | undefined,
  phone: string | undefined,
) =>
  db
    .prepare(
      "UPDATE users SET first_name = COALESCE(?, first_name), phone = COALESCE(?, phone) WHERE id = ?",
    )
    .run(firstName ?? null, phone ?? null, id);

export const findCredentials = (email: string) =>
  db
    .prepare("SELECT id, role, password_hash FROM users WHERE email = ?")
    .get(email) as
    | { id: number; role: string; password_hash: string }
    | undefined;

// Conditional update: the status check and the write happen in one statement, so two couriers cannot race.
export const markDelivered = (id: number) =>
  db.prepare("UPDATE orders SET status = 'delivered' WHERE id = ? AND status = 'paid'").run(id).changes === 1;

export const insertPartnerToken = (partner: string, restaurantId: number) =>
  Number(
    db
      .prepare(
        "INSERT INTO partner_tokens (partner, restaurant_id, created_at) VALUES (?, ?, ?)",
      )
      .run(partner, restaurantId, new Date().toISOString()).lastInsertRowid,
  );

export const revokePartnerToken = (id: number) =>
  db
    .prepare(
      "UPDATE partner_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?",
    )
    .run(new Date().toISOString(), id).changes === 1;

export const isPartnerTokenActive = (id: number) =>
  !!db
    .prepare("SELECT 1 FROM partner_tokens WHERE id = ? AND revoked_at IS NULL")
    .get(id);

export const insertAuthorization = (app: string, userId: number) =>
  Number(
    db
      .prepare("INSERT INTO authorizations (app, user_id, created_at) VALUES (?, ?, ?)")
      .run(app, userId, new Date().toISOString()).lastInsertRowid,
  );

export const listAuthorizations = (userId: number) =>
  db
    .prepare(
      "SELECT id, app, created_at, revoked_at FROM authorizations WHERE user_id = ? ORDER BY id",
    )
    .all(userId) as { id: number; app: string; created_at: string; revoked_at: string | null }[];

// The user id is in the WHERE clause: revoking someone else's authorization changes nothing (404).
export const revokeAuthorization = (id: number, userId: number) =>
  db
    .prepare(
      "UPDATE authorizations SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND user_id = ?",
    )
    .run(new Date().toISOString(), id, userId).changes === 1;

export const isAuthorizationActive = (id: number) =>
  !!db
    .prepare("SELECT 1 FROM authorizations WHERE id = ? AND revoked_at IS NULL")
    .get(id);
