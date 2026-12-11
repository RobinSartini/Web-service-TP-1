export type Role = "client" | "livreur" | "admin" | "partner";

const ALL: Role[] = ["client", "livreur", "admin"];

// Keyed by Hono's "METHOD path". A route missing here is refused (403); a test checks every route has an entry.
export const PERMISSIONS: Record<string, Role[] | "public"> = {
  "POST /v1/auth/register": "public",
  "POST /v1/auth/login": "public",
  "GET /v1/orders": ALL,
  "GET /v1/orders/:id{[0-9]+}": ALL,
  "PATCH /v1/orders/:id{[0-9]+}": ["livreur", "admin"],
  "POST /v1/orders/:id{[0-9]+}/payments": ["client"],
  "GET /v1/restaurants": ALL,
  "POST /v1/restaurants/:id{[0-9]+}/orders": ["client"],
  "GET /v1/restaurants/:id{[0-9]+}/orders": ["partner", "admin"],
  "GET /v1/users/:id{[0-9]+}": ALL,
  "PATCH /v1/users/:id{[0-9]+}": ALL,
  "GET /v1/admin/orders": ["admin"],
  "POST /v1/admin/partner-tokens": ["admin"],
  "DELETE /v1/admin/partner-tokens/:id{[0-9]+}": ["admin"],
};
