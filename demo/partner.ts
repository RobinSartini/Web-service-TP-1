// Demo only: the StatResto partner app, to walk through the consent screen in a browser.
// Run the API (npm start), then this (npm run demo:partner), and open http://localhost:4000.
import { Hono } from "hono";
import { html } from "hono/html";
import { serve } from "@hono/node-server";
import { randomBytes } from "node:crypto";

const API = "http://localhost:3000/v1";
const REDIRECT_URI = "http://localhost:4000/callback";
// shortcut: one visitor at a time, kept in memory; a real partner keeps these per session.
let expectedState = "";
let token = "";

const page = (body: unknown) =>
  html`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>StatResto</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:.4rem;text-align:left}a.button{display:inline-block;background:#1f4f8f;color:#fff;padding:.6rem 1rem;border-radius:4px;text-decoration:none}</style>
</head><body><h1>StatResto</h1>${body}</body></html>`;

const app = new Hono();

app.get("/", (c) => {
  expectedState = randomBytes(16).toString("base64url");
  const url = `${API}/oauth/authorize?client_id=statresto&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&state=${expectedState}`;
  return c.html(page(html`<p>Analysez vos dépenses Miamzy.</p><a class="button" href="${url}">Connecter mon compte Miamzy</a>`));
});

app.get("/callback", async (c) => {
  const { code, error, state } = c.req.query();
  // The state proves this answer follows our own request, not a link someone else made us open.
  if (!state || state !== expectedState) return c.html(page(html`<p>Réponse inattendue, recommencez depuis <a href="/">l'accueil</a>.</p>`), 400);
  if (error) return c.html(page(html`<p>Vous avez refusé : StatResto n'a accès à rien. <a href="/">Recommencer</a></p>`));
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, client_id: "statresto", redirect_uri: REDIRECT_URI }),
  });
  if (!res.ok) return c.html(page(html`<p>Code refusé par Miamzy (${res.status}).</p>`), 502);
  token = (await res.json()).accessToken;
  return c.redirect("/orders");
});

app.get("/orders", async (c) => {
  const res = await fetch(`${API}/orders?limit=10`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return c.html(page(html`<p>Miamzy refuse l'accès (${res.status}) : l'accord a été retiré. <a href="/">Demander à nouveau</a></p>`), 403);
  const { data } = await res.json();
  const rows = data.map((o: { id: number; status: string; totalCents: number; createdAt: string }) =>
    html`<tr><td>${o.id}</td><td>${o.status}</td><td>${(o.totalCents / 100).toFixed(2)} €</td><td>${o.createdAt.slice(0, 10)}</td></tr>`);
  return c.html(page(html`<p>Vos 10 premières commandes, lues avec votre accord :</p>
<table><tr><th>N°</th><th>Statut</th><th>Total</th><th>Date</th></tr>${rows}</table>
<p><a href="/orders">Relire</a></p>`));
});

serve({ fetch: app.fetch, port: 4000 }, () => console.log("StatResto (démo) sur http://localhost:4000"));
