// Shape checks only (no database). Each parser returns only the expected fields, so extra ones like "role" are dropped.

type Invalid = { error: { code: string; message: string } };
type Result<T> = T | Invalid;

const invalid = (code: string, message: string): Invalid => ({
  error: { code, message },
});
const obj = (body: unknown) =>
  typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)
    : {};

const isFirstName = (v: unknown): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= 50;
const INVALID_FIRST_NAME = invalid(
  "INVALID_FIRST_NAME",
  "firstName doit être une chaîne de 1 à 50 caractères",
);

const isPhone = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9 +]{6,20}$/.test(v);
const INVALID_PHONE = invalid(
  "INVALID_PHONE",
  "phone doit contenir de 6 à 20 chiffres, espaces ou +",
);

export function parseRegister(
  body: unknown,
): Result<{
  firstName: string;
  email: string;
  phone: string;
  password: string;
}> {
  const { firstName, email, phone, password } = obj(body);
  if (!isFirstName(firstName)) return INVALID_FIRST_NAME;
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )
    return invalid(
      "INVALID_EMAIL",
      "email doit être une adresse e-mail valide",
    );
  if (!isPhone(phone)) return INVALID_PHONE;
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 128
  )
    return invalid(
      "INVALID_PASSWORD",
      "password doit contenir de 12 à 128 caractères",
    );
  return {
    firstName: firstName.trim(),
    email: email.toLowerCase(),
    phone,
    password,
  };
}

const MAX_ORDER_LINES = 20;

export function parseNewOrder(
  body: unknown,
): Result<{
  items: { dishId: number; quantity: number }[];
  promoCode?: string;
}> {
  const { items, promoCode } = obj(body);
  if (!Array.isArray(items) || items.length === 0)
    return invalid(
      "EMPTY_CART",
      'items doit contenir au moins un plat : [{ "dishId": 1, "quantity": 2 }]',
    );
  if (items.length > MAX_ORDER_LINES)
    return invalid(
      "TOO_MANY_ITEMS",
      `items contient au plus ${MAX_ORDER_LINES} lignes`,
    );
  if (promoCode !== undefined && typeof promoCode !== "string")
    return invalid(
      "INVALID_PROMO_CODE",
      `Le code promo "${promoCode}" n'existe pas`,
    );

  const lines: { dishId: number; quantity: number }[] = [];
  for (const item of items) {
    const { dishId, quantity } = obj(item);
    if (!Number.isInteger(dishId))
      return invalid(
        "INVALID_DISH",
        `Le plat ${dishId} n'existe pas dans ce restaurant`,
      );
    if (
      !Number.isInteger(quantity) ||
      (quantity as number) < 1 ||
      (quantity as number) > 50
    )
      return invalid(
        "INVALID_QUANTITY",
        "quantity doit être un entier entre 1 et 50",
      );
    lines.push({ dishId: dishId as number, quantity: quantity as number });
  }
  return { items: lines, promoCode };
}

export function parseLogin(
  body: unknown,
): Result<{ email: string; password: string }> {
  const { email, password } = obj(body);
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    typeof password !== "string" ||
    password.length > 128
  )
    return invalid(
      "INVALID_LOGIN_BODY",
      "email et password doivent être des chaînes",
    );
  return { email: email.toLowerCase(), password };
}

export const ORDER_STATUSES = ["pending", "paid", "delivered"] as const;

export function parseStatusUpdate(
  body: unknown,
): Result<{ status: (typeof ORDER_STATUSES)[number] }> {
  const { status } = obj(body);
  if (!ORDER_STATUSES.includes(status as never))
    return invalid(
      "INVALID_STATUS",
      `status doit valoir ${ORDER_STATUSES.join(", ")}`,
    );
  return { status: status as (typeof ORDER_STATUSES)[number] };
}

export function parseNewPartnerToken(
  body: unknown,
): Result<{ partner: string; restaurantId: number }> {
  const { partner, restaurantId } = obj(body);
  if (typeof partner !== "string" || !partner.trim() || partner.length > 50)
    return invalid(
      "INVALID_PARTNER",
      "partner doit être une chaîne de 1 à 50 caractères",
    );
  if (!Number.isInteger(restaurantId) || (restaurantId as number) < 1)
    return invalid(
      "INVALID_RESTAURANT",
      "restaurantId doit être l'identifiant d'un restaurant",
    );
  return { partner: partner.trim(), restaurantId: restaurantId as number };
}

export function parseSearch(q: unknown): Result<{ q: string }> {
  const text = typeof q === "string" ? q.trim() : "";
  if (!text || text.length > 50)
    return invalid("INVALID_QUERY", "q doit contenir de 1 à 50 caractères");
  return { q: text };
}

export function parseProfileUpdate(
  body: unknown,
): Result<{ firstName?: string; phone?: string }> {
  const { firstName, phone } = obj(body);
  if (firstName !== undefined && !isFirstName(firstName))
    return INVALID_FIRST_NAME;
  if (phone !== undefined && !isPhone(phone)) return INVALID_PHONE;
  return { firstName: firstName?.trim(), phone };
}
