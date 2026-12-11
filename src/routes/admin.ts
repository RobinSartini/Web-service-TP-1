import { Hono } from "hono";
import type { Env } from "../http.ts";
import { listOrdersPage } from "./orders.ts";

export const admin = new Hono<Env>();

admin.get("/orders", listOrdersPage);
