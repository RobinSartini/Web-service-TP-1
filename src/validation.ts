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

export function parseRegister(
  body: unknown,
): Result<{
  firstName: string;
  email: string;
  phone: string;
  password: string;
}> {
  const { firstName, email, phone, password } = obj(body);
  if (
    typeof firstName !== "string" ||
    !firstName.trim() ||
    firstName.length > 50
  )
    return invalid(
      "INVALID_FIRST_NAME",
      "firstName doit être une chaîne de 1 à 50 caractères",
    );
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )
    return invalid(
      "INVALID_EMAIL",
      "email doit être une adresse e-mail valide",
    );
  if (typeof phone !== "string" || !/^[0-9 +]{6,20}$/.test(phone))
    return invalid(
      "INVALID_PHONE",
      "phone doit contenir de 6 à 20 chiffres, espaces ou +",
    );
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
