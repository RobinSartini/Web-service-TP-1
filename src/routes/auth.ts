import { Hono } from 'hono';
import * as q from '../queries.ts';
import { hashPassword } from '../db.ts';
import { fail, type Env } from '../http.ts';

type RegisterBody = { firstName?: unknown; email?: unknown; phone?: unknown; password?: unknown } | null;

export const auth = new Hono<Env>();

auth.post('/register', async (c) => {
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
