import type { APIRoute } from "astro";

const pages = import.meta.glob("./*.astro");

export const GET: APIRoute = ({ site }) => {
  if (!site) throw new Error("Se necesita la URL del sitio para generar el sitemap.");

  const urls = Object.keys(pages)
    .filter((page) => !page.endsWith("/404.astro"))
    .map((page) => page === "./index.astro" ? "/" : `/${page.slice(2, -6)}/`)
    .sort()
    .map((route) => `  <url><loc>${new URL(route, site).href}</loc></url>`)
    .join("\n");

  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};
