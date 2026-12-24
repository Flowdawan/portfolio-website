import { site } from "../content/site";

export const prerender = true;

export function GET() {
  const today = new Date().toISOString().slice(0, 10);
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${site.url}/</loc><lastmod>${today}</lastmod></url>
</urlset>
`,
    { headers: { "Content-Type": "application/xml" } },
  );
}
