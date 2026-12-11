import { Hono } from 'hono';
import { fail, type Env } from './http.ts';
import { auth } from './routes/auth.ts';
import { orders } from './routes/orders.ts';
import { restaurants } from './routes/restaurants.ts';
import { users } from './routes/users.ts';

export const app = new Hono<Env>();

const RATE_LIMIT = 60;
const WINDOW_MS = 60_000;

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

// Les routes sont montées en dernier : un app.use() déclaré après elles ne les protégerait pas
app.route('/v1/auth', auth);
app.route('/v1/orders', orders);
app.route('/v1/restaurants', restaurants);
app.route('/v1/users', users);
