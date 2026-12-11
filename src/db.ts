import { DatabaseSync } from "node:sqlite";
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

export const db = new DatabaseSync(process.env.DB_PATH ?? "miamzy.db");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    first_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('client', 'livreur', 'admin')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS restaurants (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS dishes (
    id INTEGER PRIMARY KEY,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
    name TEXT NOT NULL,
    price_cents INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    courier_id INTEGER REFERENCES users(id),
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
    status TEXT NOT NULL,
    total_cents INTEGER NOT NULL,
    discount_cents INTEGER NOT NULL DEFAULT 0,
    promo_code TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS order_items (
    order_id INTEGER NOT NULL REFERENCES orders(id),
    dish_id INTEGER NOT NULL REFERENCES dishes(id),
    quantity INTEGER NOT NULL,
    unit_price_cents INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
    idempotency_key TEXT NOT NULL UNIQUE,
    amount_cents INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS partner_tokens (
    id INTEGER PRIMARY KEY,
    partner TEXT NOT NULL,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
    created_at TEXT NOT NULL,
    revoked_at TEXT
  );
  CREATE TABLE IF NOT EXISTS authorizations (
    id INTEGER PRIMARY KEY,
    app TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    revoked_at TEXT
  );
`);

if (!db.prepare("SELECT 1 FROM users LIMIT 1").get()) seed();

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(
    scryptSync(password, salt, 32),
    Buffer.from(hash, "hex"),
  );
}

export function defineRoleBasedOnID(id: number) {
  if (id === 20) return "admin";
  if (id === 19) return "livreur";
  return "client";
}

function seed() {
  const seedPassword = process.env.SEED_PASSWORD ?? "";
  if (seedPassword.length < 12)
    throw new Error(
      "SEED_PASSWORD must be set and at least 12 characters long to seed an empty database",
    );
  const names = [
    "Léa",
    "Samir",
    "Tom",
    "Sarah",
    "Karim",
    "Inès",
    "Hugo",
    "Chloé",
    "Yanis",
    "Emma",
  ];
  const cities = ["Nantes", "Lyon", "Paris", "Lille"];
  const restaurantNames = [
    "Pizzeria Napoli",
    "Burger Factory",
    "Sushi Kaiten",
    "La Bella PIZZA",
    "Tacos Loco",
    "Le Bistrot Nantais",
    "Wok Express",
    "Pizzeria du Port",
    "Crêperie Ty Breizh",
    "Curry Palace",
    "Green Salad",
    "Le Petit Grill",
    "Ramen Shokudo",
    "Kebab du Marché",
    "Pizza Roma",
    "Poké Bowl Café",
    "La Trattoria",
    "Chez Fatou",
    "Saveurs du Liban",
    "Bagel Corner",
  ];
  const dishNames = ["Burger", "Pizza", "Salade", "Ramen", "Tacos"];
  const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
  const now = Date.now();

  db.exec("BEGIN");
  const addUser = db.prepare(
    "INSERT INTO users (id, first_name, email, phone, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  // Admins and couriers only come from the seed, never from the API.
  for (let i = 1; i <= 20; i++) {
    const role = defineRoleBasedOnID(i);
    addUser.run(
      i,
      pick(names),
      `user${i}@miamzy.test`,
      `06 00 00 00 ${String(i).padStart(2, "0")}`,
      hashPassword(seedPassword),
      role,
      new Date(now).toISOString(),
    );
  }

  const addResto = db.prepare("INSERT INTO restaurants VALUES (?, ?, ?)");

  const addDish = db.prepare(
    "INSERT INTO dishes (restaurant_id, name, price_cents) VALUES (?, ?, ?)",
  );
  for (let r = 1; r <= 20; r++) {
    addResto.run(r, restaurantNames[r - 1], pick(cities));
    for (const d of dishNames)
      addDish.run(r, d, 800 + Math.floor(Math.random() * 1200));
  }

  const dishesOf = db.prepare(
    "SELECT id, price_cents FROM dishes WHERE restaurant_id = ?",
  );
  type Dish = { id: number; price_cents: number };

  const addOrder = db.prepare(
    "INSERT INTO orders (user_id, courier_id, restaurant_id, status, total_cents, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );

  const addItem = db.prepare("INSERT INTO order_items VALUES (?, ?, ?, ?)");
  const addPayment = db.prepare(
    "INSERT INTO payments (order_id, idempotency_key, amount_cents, created_at) VALUES (?, ?, ?, ?)",
  );
  for (let o = 0; o < 5000; o++) {
    const restaurantId = 1 + (o % 20);
    const dish = pick(dishesOf.all(restaurantId) as Dish[]);
    const quantity = 1 + Math.floor(Math.random() * 3);
    const createdAt = new Date(now - (5000 - o) * 600_000).toISOString();
    // Orders belong to the 18 clients; courier 19 delivers one order in five, half of them already paid.
    const paid = o % 10 === 5;
    const { lastInsertRowid } = addOrder.run(
      1 + (o % 18),
      o % 5 === 0 ? 19 : null,
      restaurantId,
      paid ? "paid" : "pending",
      dish.price_cents * quantity,
      createdAt,
    );
    addItem.run(lastInsertRowid, dish.id, quantity, dish.price_cents);
    if (paid)
      addPayment.run(lastInsertRowid, `seed-${lastInsertRowid}`, dish.price_cents * quantity, createdAt);
  }
  db.exec("COMMIT");
}
