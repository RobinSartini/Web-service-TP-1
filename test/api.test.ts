import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const seedPassword = randomBytes(16).toString('hex');
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.SEED_PASSWORD = seedPassword;
const { app } = await import('../src/app.ts');
const { db } = await import('../src/db.ts');
const { signAccessToken } = await import('../src/tokens.ts');

const clientToken = await signAccessToken({ id: 1, role: 'client' });

let ipCounter = 0;
const raw = (path: string, init: RequestInit = {}, ip = `10.0.0.${++ipCounter}`) =>
  app.request(path, init, { incoming: { socket: { remoteAddress: ip } } } as never);
const call = (path: string, init: RequestInit = {}, ip?: string) =>
  raw(path, { ...init, headers: { Authorization: `Bearer ${clientToken}`, ...(init.headers as Record<string, string>) } }, ip);
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const dishOf = (restaurantId: number) => db.prepare('SELECT id, price_cents FROM dishes WHERE restaurant_id = ? LIMIT 1').get(restaurantId) as { id: number; price_cents: number };

test('double paiement : 3 envois avec la même clé = 1 seul paiement, 3 réponses identiques', async () => {
  const responses: Response[] = [];
  for (let i = 0; i < 3; i++) responses.push(await post('/v1/orders/1/payments', {}, { 'Idempotency-Key': 'cle-test-1' }));
  const bodies = await Promise.all(responses.map((r) => r.json()));
  assert.deepEqual(responses.map((r) => r.status), [201, 201, 201]);
  assert.deepEqual(bodies[1], bodies[0]);
  assert.deepEqual(bodies[2], bodies[0]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payments WHERE order_id = 1').get()?.n, 1);

  const other = await post('/v1/orders/19/payments', {}, { 'Idempotency-Key': 'cle-test-2' });
  assert.equal(other.status, 201);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM payments WHERE idempotency_key NOT LIKE 'seed-%'").get()?.n, 2);

  const noKey = await post('/v1/orders/3/payments', {});
  assert.equal(noKey.status, 400);
  assert.equal((await noKey.json()).error.code, 'IDEMPOTENCY_KEY_REQUIRED');
});

test('liste plafonnée : 100 000 demandés, jamais plus de 100, et page suivante', async () => {
  const big = await (await call('/v1/orders?limit=100000')).json();
  assert.equal(big.data.length, 100);

  const first = await (await call('/v1/orders')).json();
  assert.equal(first.data.length, 20);
  const next = await (await call(`/v1/orders?cursor=${first.nextCursor}`)).json();
  assert.ok(next.data[0].id > first.data.at(-1).id);

  const negative = await (await call('/v1/orders?limit=-5')).json();
  assert.equal(negative.data.length, 1);
});

test('profil sans fuite : ni e-mail, ni téléphone, ni mot de passe, même via une commande', async () => {
  const profile = await (await call('/v1/users/1')).json();
  assert.deepEqual(Object.keys(profile).sort(), ['createdAt', 'firstName', 'id']);

  const order = await (await call('/v1/orders/1')).json();
  assert.deepEqual(Object.keys(order.user).sort(), ['firstName', 'id']);
});

test('404 sur une commande inexistante, au format d\'erreur commun', async () => {
  const res = await call('/v1/orders/999999');
  assert.equal(res.status, 404);
  assert.deepEqual(Object.keys(await res.json()), ['error']);
});

test('erreurs de création : JSON illisible = 400, panier vide = 422, même forme', async () => {
  const badJson = await post('/v1/restaurants/1/orders', '{ pas du json');
  assert.equal(badJson.status, 400);
  const empty = await post('/v1/restaurants/1/orders', { items: [] });
  assert.equal(empty.status, 422);
  for (const body of [await badJson.json(), await empty.json()]) {
    assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message']);
  }
});

test('création : 201 + Location, et le code promo réduit le prix sans changer la commande normale', async () => {
  const dish = dishOf(1);
  const items = [{ dishId: dish.id, quantity: 2 }];

  const normal = await post('/v1/restaurants/1/orders', { items });
  assert.equal(normal.status, 201);
  assert.match(normal.headers.get('Location') ?? '', /^\/v1\/orders\/\d+$/);
  const normalBody = await normal.json();
  assert.equal(normalBody.totalCents, dish.price_cents * 2);
  assert.equal(normalBody.discountCents, 0);

  const promo = await (await post('/v1/restaurants/1/orders', { items, promoCode: 'BIENVENUE10' })).json();
  assert.equal(promo.totalCents, dish.price_cents * 2 - Math.round(dish.price_cents * 2 * 0.1));

  const unknown = await post('/v1/restaurants/1/orders', { items, promoCode: 'FAUX' });
  assert.equal(unknown.status, 422);
  assert.equal((await post('/v1/restaurants/1/orders', { items, promoCode: 'toString' })).status, 422);
});

test('rate limit : 429 avec Retry-After au-delà de 60/min sans bloquer un autre client', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 70; i++) statuses.push((await call('/v1/orders/1', {}, '1.2.3.4')).status);
  assert.equal(statuses.filter((s) => s === 200).length, 60);
  assert.equal(statuses.filter((s) => s === 429).length, 10);

  const blocked = await call('/v1/orders/1', {}, '1.2.3.4');
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);

  const other = await call('/v1/orders/1', {}, '5.6.7.8');
  assert.equal(other.status, 200);
});

test('transaction en échec : ROLLBACK, la base reste utilisable', async () => {
  const { insertPayment } = await import('../src/queries.ts');
  insertPayment(10, 'cle-rollback-1', 100);
  // order_id est UNIQUE dans payments : le 2e paiement de la commande 10 échoue
  assert.throws(() => insertPayment(10, 'cle-rollback-2', 100));
  assert.equal(db.isTransaction, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payments WHERE order_id = 10').get()?.n, 1);
  assert.equal((await post('/v1/orders/37/payments', {}, { 'Idempotency-Key': 'cle-rollback-3' })).status, 201);
});

test('inscription : rôle forcé à client, mot de passe jamais renvoyé ni lisible en base', async () => {
  const res = await post('/v1/auth/register', { firstName: 'Mallory', email: 'mallory@evil.test', phone: '06 11 22 33 44', password: 'un-mot-de-passe-long', role: 'admin' });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.role, 'client');
  assert.deepEqual(Object.keys(body).sort(), ['createdAt', 'email', 'firstName', 'id', 'role']);
  const row = db.prepare('SELECT role, password_hash FROM users WHERE id = ?').get(body.id) as { role: string; password_hash: string };
  assert.equal(row.role, 'client');
  assert.ok(!row.password_hash.includes('un-mot-de-passe-long'));

  const again = await post('/v1/auth/register', { firstName: 'Mallory', email: 'MALLORY@evil.test', phone: '0611223344', password: 'un-mot-de-passe-long' });
  assert.equal(again.status, 409);
  const weak = await post('/v1/auth/register', { firstName: 'Bob', email: 'bob@evil.test', phone: '0611223344', password: 'court' });
  assert.equal(weak.status, 422);

  const roles = db.prepare('SELECT role, COUNT(*) AS n FROM users WHERE id <= 20 GROUP BY role ORDER BY role').all();
  assert.deepEqual(roles.map((r) => [r.role, r.n]), [['admin', 1], ['client', 18], ['livreur', 1]]);
});

const login = (email: string, password: string) =>
  raw('/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });

test('connexion : bons identifiants = 200 et un jeton HS256 de 15 min au plus', async () => {
  const res = await login('user1@miamzy.test', seedPassword);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.tokenType, 'Bearer');
  const [header, payload] = body.accessToken.split('.').slice(0, 2).map((part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()));
  assert.equal(header.alg, 'HS256');
  assert.ok(payload.exp - payload.iat <= 900);
  assert.deepEqual(Object.keys(payload).sort(), ['exp', 'iat', 'role', 'sub']);

  const withToken = await raw('/v1/users/1', { headers: { Authorization: `Bearer ${body.accessToken}` } });
  assert.equal(withToken.status, 200);
});

test('connexion : même 401 que le compte existe ou non', async () => {
  const wrongPassword = await login('user1@miamzy.test', 'mauvais');
  const unknownEmail = await login('personne@miamzy.test', 'mauvais');
  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  assert.deepEqual(await wrongPassword.json(), await unknownEmail.json());
});

test('sans jeton, jeton expiré ou illisible : 401 sur toutes les routes du TP 1', async () => {
  const expired = await signAccessToken({ id: 1, role: 'client' }, -10);
  const countRows = () => db.prepare('SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM payments) AS n').get()?.n;
  const before = countRows();
  const routes: [string, string][] = [
    ['GET', '/v1/orders'], ['GET', '/v1/orders/1'], ['POST', '/v1/restaurants/1/orders'],
    ['POST', '/v1/orders/1/payments'], ['GET', '/v1/users/1'],
  ];
  for (const [method, path] of routes) {
    for (const auth of [undefined, `Bearer ${expired}`, 'Bearer pas.un.jeton']) {
      const res = await raw(path, { method, headers: auth ? { Authorization: auth } : {} });
      assert.equal(res.status, 401, `${method} ${path} avec ${auth ?? 'aucun jeton'}`);
    }
  }
  assert.equal(countRows(), before);
});

test('jetons falsifiés : rôle modifié, sans signature, autre clé = 401, rien de modifié', async () => {
  const { sign } = await import('hono/jwt');
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const [header, payload, signature] = clientToken.split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());

  const forged = {
    roleChanged: `${header}.${b64({ ...claims, role: 'admin' })}.${signature}`,
    unsigned: `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, role: 'admin' })}.`,
    otherKey: await sign({ ...claims, role: 'admin' }, 'another-secret-that-is-also-32-chars-long', 'HS256'),
  };

  const paymentsBefore = db.prepare('SELECT COUNT(*) AS n FROM payments').get()?.n;
  for (const [name, token] of Object.entries(forged)) {
    const read = await raw('/v1/orders', { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(read.status, 401, name);
    assert.equal((await read.json()).error.code, 'INVALID_TOKEN', name);
    const write = await raw('/v1/orders/5/payments', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': `forged-${name}` } });
    assert.equal(write.status, 401, name);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payments').get()?.n, paymentsBefore);
});

test('chacun ses commandes : deux clients, mêmes requêtes, chacun ne voit que les siennes', async () => {
  const tokens = { 1: clientToken, 2: await signAccessToken({ id: 2, role: 'client' }) };
  const as = (me: 1 | 2, path: string, init: RequestInit = {}) =>
    raw(path, { ...init, headers: { Authorization: `Bearer ${tokens[me]}`, ...(init.headers as Record<string, string>) } });
  const ownerOf = (orderId: number) => (db.prepare('SELECT user_id FROM orders WHERE id = ?').get(orderId) as { user_id: number }).user_id;
  const notFound = await (await as(1, '/v1/orders/999999')).json();

  for (const [me, other] of [[1, 2], [2, 1]] as const) {
    const list = await (await as(me, '/v1/orders?limit=100')).json();
    assert.ok(list.data.length > 0);
    assert.ok(list.data.every((o: { userId: number }) => o.userId === me));

    const otherOrder = db.prepare('SELECT id FROM orders WHERE user_id = ? LIMIT 1').get(other) as { id: number };
    const read = await as(me, `/v1/orders/${otherOrder.id}`);
    assert.equal(read.status, 404);
    assert.deepEqual(await read.json(), notFound);

    const profile = await as(me, `/v1/users/${other}`);
    assert.equal(profile.status, 404);
    assert.equal((await as(me, `/v1/users/${me}`)).status, 200);

    const before = db.prepare('SELECT COUNT(*) AS n FROM payments').get()?.n;
    const pay = await as(me, `/v1/orders/${otherOrder.id}/payments`, { method: 'POST', headers: { 'Idempotency-Key': `vol-${me}` } });
    assert.equal(pay.status, 404);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payments').get()?.n, before);
    assert.equal(ownerOf(otherOrder.id), other);
  }
});

test('paiement : la clé d\'idempotence d\'un autre client ne rejoue pas son paiement', async () => {
  const victimOrder = (db.prepare("SELECT id FROM orders WHERE user_id = 2 AND status = 'pending' LIMIT 1").get() as { id: number }).id;
  const victim = await signAccessToken({ id: 2, role: 'client' });
  const paid = await raw(`/v1/orders/${victimOrder}/payments`, { method: 'POST', headers: { Authorization: `Bearer ${victim}`, 'Idempotency-Key': 'cle-de-la-victime' } });
  assert.equal(paid.status, 201);

  const replay = await post(`/v1/orders/${victimOrder}/payments`, {}, { 'Idempotency-Key': 'cle-de-la-victime' });
  assert.equal(replay.status, 404);
  assert.ok(!('amountCents' in (await replay.json())));
});

test('création : la commande appartient au client du jeton, même si le corps dit autre chose', async () => {
  const res = await post('/v1/restaurants/1/orders', { userId: 2, items: [{ dishId: dishOf(1).id, quantity: 1 }] });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).user.id, 1);
});

test('livreur et admin : le livreur ne voit que ses livraisons, l\'admin voit tout', async () => {
  const courier = await signAccessToken({ id: 19, role: 'livreur' });
  const admin = await signAccessToken({ id: 20, role: 'admin' });
  const get = (token: string, path: string) => raw(path, { headers: { Authorization: `Bearer ${token}` } });

  const delivered = db.prepare('SELECT id FROM orders WHERE courier_id = 19 LIMIT 1').get() as { id: number };
  const notDelivered = db.prepare('SELECT id FROM orders WHERE courier_id IS NULL LIMIT 1').get() as { id: number };
  assert.equal((await get(courier, `/v1/orders/${delivered.id}`)).status, 200);
  assert.equal((await get(courier, `/v1/orders/${notDelivered.id}`)).status, 404);
  const courierIds = (await (await get(courier, '/v1/orders?limit=100')).json()).data.map((o: { id: number }) => o.id);
  const outsideScope = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE id IN (SELECT value FROM json_each(?)) AND courier_id IS NOT 19').get(JSON.stringify(courierIds))?.n;
  assert.equal(outsideScope, 0);

  assert.equal((await get(admin, `/v1/orders/${notDelivered.id}`)).status, 200);
  assert.equal((await get(admin, '/v1/users/2')).status, 200);
});

test('refus par défaut : chaque route déclarée a une règle dans PERMISSIONS, et inversement', async () => {
  const { PERMISSIONS } = await import('../src/permissions.ts');
  const declared = app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`).sort();
  assert.deepEqual(declared, Object.keys(PERMISSIONS).sort());
});

test('route admin : admin 200 avec les commandes de tous, client et livreur 403, sans jeton 401', async () => {
  const as = async (role: 'client' | 'livreur' | 'admin', id: number) =>
    raw('/v1/admin/orders?limit=50', { headers: { Authorization: `Bearer ${await signAccessToken({ id, role })}` } });

  const asAdmin = await as('admin', 20);
  assert.equal(asAdmin.status, 200);
  const owners = new Set((await asAdmin.json()).data.map((o: { userId: number }) => o.userId));
  assert.ok(owners.size > 1);

  for (const res of [await as('client', 1), await as('livreur', 19)]) {
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, 'FORBIDDEN');
  }
  assert.equal((await raw('/v1/admin/orders')).status, 401);
});

test('statut : le livreur passe sa commande payée à « delivered », le client non', async () => {
  const courier = await signAccessToken({ id: 19, role: 'livreur' });
  const client = await signAccessToken({ id: 1, role: 'client' });
  const patch = (token: string, id: number, body: unknown) =>
    raw(`/v1/orders/${id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const statusOf = (id: number) => (db.prepare('SELECT status FROM orders WHERE id = ?').get(id) as { status: string }).status;

  const ownPaid = (db.prepare("SELECT id FROM orders WHERE user_id = 1 AND status = 'pending' LIMIT 1").get() as { id: number }).id;
  db.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(ownPaid);
  const byClient = await patch(client, ownPaid, { status: 'delivered' });
  assert.equal(byClient.status, 403);
  assert.equal(statusOf(ownPaid), 'paid');

  const delivery = (db.prepare("SELECT id FROM orders WHERE courier_id = 19 AND status = 'paid' LIMIT 1").get() as { id: number }).id;
  const byCourier = await patch(courier, delivery, { status: 'delivered' });
  assert.equal(byCourier.status, 200);
  assert.equal((await byCourier.json()).status, 'delivered');
  assert.equal(statusOf(delivery), 'delivered');

  assert.equal((await patch(courier, ownPaid, { status: 'delivered' })).status, 404);
  const pending = (db.prepare("SELECT id FROM orders WHERE courier_id = 19 AND status = 'pending' LIMIT 1").get() as { id: number }).id;
  assert.equal((await patch(courier, pending, { status: 'delivered' })).status, 409);
  assert.equal(statusOf(pending), 'pending');
  assert.equal((await patch(courier, pending, { status: 'teleported' })).status, 422);
});

test('rôles : un livreur ne crée ni ne paie de commande', async () => {
  const courier = await signAccessToken({ id: 19, role: 'livreur' });
  const headers = { Authorization: `Bearer ${courier}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'livreur-paie' };
  const before = db.prepare('SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM payments) AS n').get()?.n;
  const create = await raw('/v1/restaurants/1/orders', { method: 'POST', headers, body: JSON.stringify({ items: [{ dishId: dishOf(1).id, quantity: 1 }] }) });
  const pay = await raw('/v1/orders/1/payments', { method: 'POST', headers });
  assert.deepEqual([create.status, pay.status], [403, 403]);
  assert.equal(db.prepare('SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM payments) AS n').get()?.n, before);
});

test('force brute : après 5 échecs, 429 + Retry-After, même avec le bon mot de passe, et rien du mot de passe dans les logs', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const email = 'user3@miamzy.test';

  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) statuses.push((await login(email, `essai-${i}`)).status);
  const blocked = await login(email, seedPassword);
  assert.deepEqual([...statuses, blocked.status], [401, 401, 401, 401, 401, 429]);
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
  assert.equal((await blocked.json()).error.code, 'TOO_MANY_LOGIN_ATTEMPTS');

  const logs = warn.mock.calls.map((call) => String(call.arguments[0]));
  assert.equal(logs.filter((l) => l.includes('"login_failed"')).length, 5);
  assert.ok(logs.every((l) => !l.includes('essai-') && !l.includes(seedPassword)));
});

test('force brute : un e-mail inconnu se bloque pareil, et un succès remet le compteur à zéro', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const runSix = async (email: string, last: string) => {
    const out: number[] = [];
    for (let i = 0; i < 5; i++) out.push((await login(email, 'mauvais')).status);
    out.push((await login(email, last)).status);
    return out;
  };
  assert.deepEqual(await runSix('fantome@miamzy.test', 'mauvais'), [401, 401, 401, 401, 401, 429]);

  for (let i = 0; i < 4; i++) await login('user4@miamzy.test', 'mauvais');
  assert.equal((await login('user4@miamzy.test', seedPassword)).status, 200);
  assert.equal((await login('user4@miamzy.test', 'mauvais')).status, 401);
});

test('profil : envoyer "role": "admin" ne change pas le rôle, seuls firstName et phone sont modifiables', async () => {
  const me = await signAccessToken({ id: 7, role: 'client' });
  const patch = (id: number, body: unknown) =>
    raw(`/v1/users/${id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${me}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const row = (id: number) => ({ ...db.prepare('SELECT first_name, email, phone, role, password_hash FROM users WHERE id = ?').get(id) }) as Record<string, string>;
  const before = row(7);

  const res = await patch(7, { firstName: 'Lina', role: 'admin', email: 'pirate@evil.test', password: 'nouveau-mot-de-passe', id: 20 });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.role, 'client');
  assert.equal(body.firstName, 'Lina');
  assert.deepEqual(row(7), { ...before, first_name: 'Lina' });

  assert.equal((await patch(7, { role: 'admin' })).status, 200);
  assert.equal(row(7).role, 'client');

  const other = row(8);
  assert.equal((await patch(8, { firstName: 'Pirate' })).status, 404);
  assert.deepEqual(row(8), other);

  for (const bad of [{ firstName: '' }, { firstName: 42 }, { phone: 'pas-un-numero' }]) {
    assert.equal((await patch(7, bad)).status, 422, JSON.stringify(bad));
  }
  assert.equal(row(7).first_name, 'Lina');
});

test('commande : quantité négative, nulle ou trop de lignes = 422, rien de créé', async () => {
  const dishId = dishOf(1).id;
  const countOrders = () => db.prepare('SELECT COUNT(*) AS n FROM orders').get()?.n;
  const before = countOrders();
  for (const items of [[{ dishId, quantity: -3 }], [{ dishId, quantity: 0 }], [{ dishId, quantity: 1.5 }], Array(21).fill({ dishId, quantity: 1 })]) {
    const res = await post('/v1/restaurants/1/orders', { items });
    assert.equal(res.status, 422);
  }
  assert.equal((await (await post('/v1/restaurants/1/orders', { items: [{ dishId, quantity: -3 }] })).json()).error.code, 'INVALID_QUANTITY');
  assert.equal(countOrders(), before);
});

test('commande : le prix, la remise et le statut envoyés par le client sont ignorés', async () => {
  const dish = dishOf(1);
  const res = await post('/v1/restaurants/1/orders', {
    items: [{ dishId: dish.id, quantity: 2, unitPriceCents: 1 }],
    totalCents: 1, discountCents: 99999, status: 'paid',
  });
  assert.equal(res.status, 201);
  const order = await res.json();
  assert.equal(order.totalCents, dish.price_cents * 2);
  assert.equal(order.discountCents, 0);
  assert.equal(order.items[0].unitPriceCents, dish.price_cents);
  assert.equal(order.status, 'pending');
  const saved = db.prepare('SELECT total_cents, status FROM orders WHERE id = ?').get(order.id) as { total_cents: number; status: string };
  assert.deepEqual({ ...saved }, { total_cents: dish.price_cents * 2, status: 'pending' });
});

test('statut de commande inconnu = 422, la commande ne change pas', async () => {
  const courier = await signAccessToken({ id: 19, role: 'livreur' });
  const order = db.prepare("SELECT id, status FROM orders WHERE courier_id = 19 AND status = 'paid' LIMIT 1").get() as { id: number; status: string };
  for (const status of ['teleported', 'PAID', '', null, 3]) {
    const res = await raw(`/v1/orders/${order.id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${courier}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
    assert.equal(res.status, 422, String(status));
    assert.equal((await res.json()).error.code, 'INVALID_STATUS');
  }
  assert.equal((db.prepare('SELECT status FROM orders WHERE id = ?').get(order.id) as { status: string }).status, 'paid');
});

test('recherche : ?q=piz renvoie les pizzerias, sans tenir compte de la casse', async () => {
  const search = async (q: string) => (await (await call(`/v1/restaurants?q=${encodeURIComponent(q)}`)).json()).data as { id: number; name: string; city: string }[];
  const expected = (db.prepare("SELECT id FROM restaurants WHERE lower(name) LIKE '%piz%' ORDER BY id").all() as { id: number }[]).map((r) => r.id);
  assert.ok(expected.length >= 3);

  for (const q of ['piz', 'PIZ', '  Piz  ']) {
    const data = await search(q);
    assert.deepEqual(data.map((r) => r.id), expected, q);
    assert.ok(data.every((r) => /piz/i.test(r.name)));
    assert.deepEqual(Object.keys(data[0]).sort(), ['city', 'id', 'name']);
  }
});

test('recherche : une injection SQL ou un joker LIKE ne renvoie rien, la table est intacte', async () => {
  const search = (q: string) => call(`/v1/restaurants?q=${encodeURIComponent(q)}`);
  const total = () => db.prepare('SELECT COUNT(*) AS n FROM restaurants').get()?.n;
  assert.equal(total(), 20);

  for (const q of ["' OR '1'='1", "%' OR 1=1 --", "x'; DROP TABLE restaurants; --", '%', '_', '\\']) {
    const res = await search(q);
    assert.equal(res.status, 200, q);
    assert.deepEqual((await res.json()).data, [], q);
  }
  assert.equal(total(), 20);

  for (const q of ['', '   ', 'a'.repeat(51)]) {
    const res = await search(q);
    assert.equal(res.status, 422, JSON.stringify(q));
    assert.equal((await res.json()).error.code, 'INVALID_QUERY');
  }
  assert.equal((await call('/v1/restaurants')).status, 422);
  assert.equal((await raw('/v1/restaurants?q=piz')).status, 401);
});

test('secrets : sans clé de signature assez longue ni mot de passe du jeu de données, le serveur ne démarre pas', async () => {
  const { spawnSync } = await import('node:child_process');
  const { JWT_SECRET: _key, SEED_PASSWORD: _seed, ...baseEnv } = process.env;
  const start = (env: Record<string, string>) =>
    spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/app.ts')"], {
      cwd: new URL('..', import.meta.url),
      env: { ...baseEnv, DB_PATH: ':memory:', ...env },
      encoding: 'utf8',
    });
  const valid = { JWT_SECRET: randomBytes(32).toString('hex'), SEED_PASSWORD: seedPassword };

  assert.equal(start(valid).status, 0);
  const shortKey = start({ ...valid, JWT_SECRET: 'a'.repeat(31) });
  assert.notEqual(shortKey.status, 0);
  assert.match(shortKey.stderr, /JWT_SECRET must be set and at least 32 characters long/);
  const noSeedPassword = start({ JWT_SECRET: valid.JWT_SECRET });
  assert.notEqual(noSeedPassword.status, 0);
  assert.match(noSeedPassword.stderr, /SEED_PASSWORD must be set/);
});

const adminToken = await signAccessToken({ id: 20, role: 'admin' });
const issuePartnerToken = (body: unknown, token = adminToken) =>
  raw('/v1/admin/partner-tokens', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const asPartner = (token: string, path: string, init: RequestInit = {}) =>
  raw(path, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) } });

test('partenaire : l\'admin émet un jeton limité à la lecture des commandes d\'un restaurant', async () => {
  const res = await issuePartnerToken({ partner: 'StatResto', restaurantId: 5, role: 'admin' });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ['accessToken', 'expiresIn', 'id', 'partner', 'restaurantId', 'tokenType']);
  const claims = JSON.parse(Buffer.from(body.accessToken.split('.')[1], 'base64url').toString());
  assert.deepEqual(Object.keys(claims).sort(), ['exp', 'iat', 'restaurant_id', 'role', 'sub']);
  assert.deepEqual([claims.sub, claims.role, claims.restaurant_id], [String(body.id), 'partner', 5]);
  assert.equal(claims.exp - claims.iat, 30 * 24 * 3600);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM partner_tokens WHERE id = ? AND revoked_at IS NULL').get(body.id)?.n, 1);

  for (const bad of [{ restaurantId: 5 }, { partner: '', restaurantId: 5 }, { partner: 'X', restaurantId: '5' }, { partner: 'X', restaurantId: 999 }]) {
    assert.equal((await issuePartnerToken(bad)).status, 422, JSON.stringify(bad));
  }
  for (const role of ['client', 'livreur'] as const) {
    const res = await issuePartnerToken({ partner: 'X', restaurantId: 5 }, await signAccessToken({ id: role === 'client' ? 1 : 19, role }));
    assert.equal(res.status, 403);
  }
});

test('partenaire : 200 sur son restaurant sans donnée client, 403 sur un autre restaurant', async () => {
  const { accessToken } = await (await issuePartnerToken({ partner: 'StatResto', restaurantId: 5 })).json();

  const own = await asPartner(accessToken, '/v1/restaurants/5/orders?limit=100');
  assert.equal(own.status, 200);
  const page = await own.json();
  assert.equal(page.data.length, 100);
  assert.deepEqual(Object.keys(page.data[0]).sort(), ['createdAt', 'id', 'status', 'totalCents']);
  const ids = page.data.map((o: { id: number }) => o.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders WHERE id IN (SELECT value FROM json_each(?)) AND restaurant_id = 5').get(JSON.stringify(ids))?.n, ids.length);
  const next = await (await asPartner(accessToken, `/v1/restaurants/5/orders?cursor=${page.nextCursor}`)).json();
  assert.ok(next.data[0].id > ids.at(-1));

  for (const other of [6, 999]) {
    const res = await asPartner(accessToken, `/v1/restaurants/${other}/orders`);
    assert.equal(res.status, 403, String(other));
    assert.equal((await res.json()).error.code, 'FORBIDDEN');
  }

  const asAdmin = await asPartner(adminToken, '/v1/restaurants/6/orders');
  assert.equal(asAdmin.status, 200);
  for (const [id, role] of [[1, 'client'], [19, 'livreur']] as const) {
    assert.equal((await asPartner(await signAccessToken({ id, role }), '/v1/restaurants/5/orders')).status, 403);
  }
});

test('partenaire : créer, payer, livrer ou lire autre chose = 403, rien de modifié', async () => {
  const issued = await (await issuePartnerToken({ partner: 'StatResto', restaurantId: 5 })).json();
  const t = issued.accessToken;
  const order = db.prepare("SELECT id FROM orders WHERE restaurant_id = 5 AND status = 'pending' LIMIT 1").get() as { id: number };
  const countRows = () => db.prepare('SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM payments) + (SELECT COUNT(*) FROM partner_tokens) AS n').get()?.n;
  const before = countRows();

  const attempts: [string, string, unknown?][] = [
    ['POST', '/v1/restaurants/5/orders', { items: [{ dishId: dishOf(5).id, quantity: 1 }] }],
    ['POST', `/v1/orders/${order.id}/payments`],
    ['PATCH', `/v1/orders/${order.id}`, { status: 'delivered' }],
    ['GET', '/v1/orders'],
    ['GET', `/v1/orders/${order.id}`],
    ['GET', `/v1/users/${issued.id}`],
    ['PATCH', `/v1/users/${issued.id}`, { firstName: 'Pirate' }],
    ['GET', '/v1/admin/orders'],
    ['POST', '/v1/admin/partner-tokens', { partner: 'Moi', restaurantId: 6 }],
    ['DELETE', `/v1/admin/partner-tokens/${issued.id}`],
  ];
  for (const [method, path, body] of attempts) {
    const res = await asPartner(t, path, { method, headers: { 'Idempotency-Key': `partenaire-${path}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(res.status, 403, `${method} ${path}`);
  }
  assert.equal(countRows(), before);
  assert.equal((db.prepare('SELECT status FROM orders WHERE id = ?').get(order.id) as { status: string }).status, 'pending');
});

test('partenaire : révoquer un jeton coupe ce partenaire seulement, un jeton jamais émis est refusé', async () => {
  const a = await (await issuePartnerToken({ partner: 'StatResto', restaurantId: 5 })).json();
  const b = await (await issuePartnerToken({ partner: 'ChiffresPlus', restaurantId: 6 })).json();
  assert.equal((await asPartner(a.accessToken, '/v1/restaurants/5/orders')).status, 200);

  const revoke = (id: number, token = adminToken) => raw(`/v1/admin/partner-tokens/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  const revoked = await revoke(a.id);
  assert.equal(revoked.status, 204);
  assert.equal((await revoke(a.id)).status, 204);
  assert.equal((await revoke(999999)).status, 404);
  assert.equal((await revoke(b.id, clientToken)).status, 403);

  const refused = await asPartner(a.accessToken, '/v1/restaurants/5/orders');
  assert.equal(refused.status, 401);
  assert.equal((await refused.json()).error.code, 'INVALID_TOKEN');
  assert.equal((await asPartner(b.accessToken, '/v1/restaurants/6/orders')).status, 200);

  const { sign } = await import('hono/jwt');
  const now = Math.floor(Date.now() / 1000);
  const neverIssued = await sign({ sub: '999999', role: 'partner', restaurant_id: 5, iat: now, exp: now + 60 }, process.env.JWT_SECRET ?? '', 'HS256');
  assert.equal((await asPartner(neverIssued, '/v1/restaurants/5/orders')).status, 401);
});

test('jetons : bonne clé mais autre algorithme, ou jeton partenaire expiré = 401, rien de modifié', async () => {
  const { sign } = await import('hono/jwt');
  const secret = process.env.JWT_SECRET ?? '';
  const now = Math.floor(Date.now() / 1000);
  const issued = await (await issuePartnerToken({ partner: 'StatResto', restaurantId: 5 })).json();
  const forged = {
    hs512Admin: await sign({ sub: '20', role: 'admin', iat: now, exp: now + 60 }, secret, 'HS512'),
    expiredPartner: await sign({ sub: String(issued.id), role: 'partner', restaurant_id: 5, iat: now - 120, exp: now - 60 }, secret, 'HS256'),
  };
  const countTokens = () => db.prepare('SELECT COUNT(*) AS n FROM partner_tokens').get()?.n;
  const before = countTokens();

  for (const [name, token] of Object.entries(forged)) {
    const read = await asPartner(token, '/v1/restaurants/5/orders');
    assert.equal(read.status, 401, name);
    assert.equal((await read.json()).error.code, 'INVALID_TOKEN', name);
    const write = await asPartner(token, '/v1/admin/partner-tokens', { method: 'POST', body: JSON.stringify({ partner: 'Pirate', restaurantId: 6 }) });
    assert.equal(write.status, 401, name);
  }
  assert.equal(countTokens(), before);
});

test('injection SQL hors recherche : dans l\'e-mail de connexion ou l\'identifiant de l\'URL, refusée, table users intacte', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const users = () => db.prepare('SELECT COUNT(*) AS n FROM users').get()?.n;
  const before = users();

  for (const email of ["' OR '1'='1", "user20@miamzy.test' --", "' UNION SELECT 1, 'admin', '' --"]) {
    const res = await login(email, "' OR '1'='1");
    assert.equal(res.status, 401, email);
    assert.ok(!('accessToken' in (await res.json())), email);
  }
  for (const path of ['/v1/users/2 OR 1=1', '/v1/orders/2 OR 1=1', "/v1/users/1; DROP TABLE users; --"]) {
    const res = await call(path.replaceAll(' ', '%20'));
    assert.equal(res.status, 404, path);
  }
  assert.equal(users(), before);
});

const REDIRECT = 'http://localhost:4000/callback';
const consent = (form: Record<string, string>) =>
  raw('/v1/oauth/authorize', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() });
const exchange = (body: unknown) =>
  raw('/v1/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const codeFor = async (email: string) => {
  const res = await consent({ client_id: 'statresto', redirect_uri: REDIRECT, state: 's1', decision: 'allow', email, password: seedPassword });
  assert.equal(res.status, 302);
  return new URL(res.headers.get('Location') ?? '').searchParams.get('code') ?? '';
};
const appTokenFor = async (email: string) =>
  (await (await exchange({ code: await codeFor(email), client_id: 'statresto', redirect_uri: REDIRECT })).json()).accessToken as string;
const countAuthorizations = () => db.prepare('SELECT COUNT(*) AS n FROM authorizations').get()?.n;

test('écran d\'autorisation : la page demande l\'accord, refuse une application ou une adresse de retour inconnue', async () => {
  const page = await raw(`/v1/oauth/authorize?client_id=statresto&redirect_uri=${encodeURIComponent(REDIRECT)}&state=${encodeURIComponent('"><script>alert(1)</script>')}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('Content-Type') ?? '', /text\/html/);
  assert.equal(page.headers.get('X-Frame-Options'), 'DENY');
  const body = await page.text();
  for (const text of ['StatResto souhaite lire vos commandes', '>Refuser<', '>Autoriser<']) assert.ok(body.includes(text), text);
  assert.ok(!body.includes('<script>'));

  for (const query of ['client_id=inconnue&redirect_uri=' + encodeURIComponent(REDIRECT), 'client_id=statresto&redirect_uri=' + encodeURIComponent('https://evil.test/vol')]) {
    const res = await raw(`/v1/oauth/authorize?${query}`);
    assert.equal(res.status, 400, query);
    assert.equal((await res.json()).error.code, 'INVALID_CLIENT');
  }
  const before = countAuthorizations();
  const stolen = await consent({ client_id: 'statresto', redirect_uri: 'https://evil.test/vol', decision: 'allow', email: 'user6@miamzy.test', password: seedPassword });
  assert.equal(stolen.status, 400);
  assert.equal(stolen.headers.get('Location'), null);
  assert.equal(countAuthorizations(), before);
});

test('écran d\'autorisation : Refuser renvoie access_denied, un mauvais mot de passe ne donne aucun code', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const before = countAuthorizations();
  const denied = await consent({ client_id: 'statresto', redirect_uri: REDIRECT, state: 's1', decision: 'deny' });
  assert.equal(denied.status, 302);
  assert.equal(denied.headers.get('Location'), `${REDIRECT}?error=access_denied&state=s1`);

  const wrong = await consent({ client_id: 'statresto', redirect_uri: REDIRECT, decision: 'allow', email: 'user6@miamzy.test', password: 'mauvais' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('Location'), null);
  assert.ok((await wrong.text()).includes('E-mail ou mot de passe incorrect'));
  assert.equal(countAuthorizations(), before);
});

test('écran d\'autorisation : Autoriser donne un jeton qui lit les commandes de ce client, et rien d\'autre', async () => {
  const code = await codeFor('user6@miamzy.test');
  const res = await exchange({ code, client_id: 'statresto', redirect_uri: REDIRECT });
  assert.equal(res.status, 200);
  const { accessToken } = await res.json();
  const claims = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString());
  assert.deepEqual(Object.keys(claims).sort(), ['exp', 'iat', 'role', 'sub', 'user_id']);
  assert.deepEqual([claims.role, claims.user_id], ['app', 6]);

  assert.equal((await exchange({ code, client_id: 'statresto', redirect_uri: REDIRECT })).status, 400);
  const burned = await codeFor('user6@miamzy.test');
  assert.equal((await exchange({ code: burned, client_id: 'statresto', redirect_uri: 'https://evil.test/vol' })).status, 400);
  assert.equal((await exchange({ code: burned, client_id: 'statresto', redirect_uri: REDIRECT })).status, 400);

  const list = await (await asPartner(accessToken, '/v1/orders?limit=100')).json();
  assert.ok(list.data.length > 0);
  assert.ok(list.data.every((o: { userId: number }) => o.userId === 6));
  const own = db.prepare("SELECT id FROM orders WHERE user_id = 6 AND status = 'pending' LIMIT 1").get() as { id: number };
  const other = db.prepare('SELECT id FROM orders WHERE user_id = 9 LIMIT 1').get() as { id: number };
  assert.equal((await asPartner(accessToken, `/v1/orders/${own.id}`)).status, 200);
  assert.equal((await asPartner(accessToken, `/v1/orders/${other.id}`)).status, 404);

  const countRows = () => db.prepare('SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM payments) + (SELECT COUNT(*) FROM authorizations) AS n').get()?.n;
  const before = countRows();
  const attempts: [string, string, unknown?][] = [
    ['POST', '/v1/restaurants/1/orders', { items: [{ dishId: dishOf(1).id, quantity: 1 }] }],
    ['POST', `/v1/orders/${own.id}/payments`],
    ['PATCH', `/v1/orders/${own.id}`, { status: 'delivered' }],
    ['GET', '/v1/users/6'],
    ['PATCH', '/v1/users/6', { firstName: 'Pirate' }],
    ['GET', '/v1/authorizations'],
    ['DELETE', `/v1/authorizations/${claims.sub}`],
    ['GET', '/v1/admin/orders'],
    ['GET', '/v1/restaurants/1/orders'],
  ];
  for (const [method, path, body] of attempts) {
    const res = await asPartner(accessToken, path, { method, headers: { 'Idempotency-Key': `app-${path}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(res.status, 403, `${method} ${path}`);
  }
  assert.equal(countRows(), before);
  assert.equal((db.prepare('SELECT status FROM orders WHERE id = ?').get(own.id) as { status: string }).status, 'pending');
});

test('écran d\'autorisation : le client révoque son accord, le jeton est refusé, un autre client ne peut pas le révoquer', async () => {
  const first = await appTokenFor('user6@miamzy.test');
  const second = await appTokenFor('user6@miamzy.test');
  const idOf = (token: string) => Number(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub);
  const as = async (userId: number, path: string, method = 'GET') =>
    raw(path, { method, headers: { Authorization: `Bearer ${await signAccessToken({ id: userId, role: 'client' })}` } });

  const mine = (await (await as(6, '/v1/authorizations')).json()).data;
  const entry = mine.find((a: { id: number }) => a.id === idOf(first));
  assert.deepEqual([entry.app, entry.revokedAt], ['StatResto', null]);
  assert.deepEqual((await (await as(9, '/v1/authorizations')).json()).data, []);

  assert.equal((await as(9, `/v1/authorizations/${idOf(first)}`, 'DELETE')).status, 404);
  assert.equal((await asPartner(first, '/v1/orders')).status, 200);

  assert.equal((await as(6, `/v1/authorizations/${idOf(first)}`, 'DELETE')).status, 204);
  const refused = await asPartner(first, '/v1/orders');
  assert.equal(refused.status, 401);
  assert.equal((await refused.json()).error.code, 'INVALID_TOKEN');
  assert.equal((await asPartner(second, '/v1/orders')).status, 200);
  assert.ok((await (await as(6, '/v1/authorizations')).json()).data.find((a: { id: number }) => a.id === idOf(first)).revokedAt);
  assert.equal((await as(6, '/v1/authorizations/999999', 'DELETE')).status, 404);
});
