import type { Context } from "hono";
import type { HttpBindings } from "@hono/node-server";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import type { AuthUser } from "./tokens.ts";

export type Env = { Bindings: HttpBindings; Variables: { user: AuthUser } };

export const fail = (
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
) => c.json({ error: { code, message } }, status);
