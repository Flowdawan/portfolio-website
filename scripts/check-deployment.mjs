// Checks the live site: one canonical address, all files in place, a proper 404
// and, right after a deployment, that visitors get exactly the build in dist/.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const canonical = "https://deflow.at/";
let failed = false;

function report(okay, text) {
  console.log(`${okay ? "PASS" : "FAIL"} ${text}`);
  if (!okay) failed = true;
}

async function check(name, test) {
  try {
    await test();
  } catch (error) {
    report(false, `${name}: ${error.message}`);
  }
}

async function get(start) {
  const chain = [start];
  for (;;) {
    const url = chain.at(-1);
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { "user-agent": "deflow-deployment-check/2.0" },
    });
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) {
      return { response, url, redirects: chain.length - 1, type: response.headers.get("content-type") ?? "" };
    }
    const next = new URL(location, url).href;
    if (chain.includes(next)) throw new Error(`redirect loop: ${[...chain, next].join(" -> ")}`);
    if (chain.length > 10) throw new Error(`more than 10 redirects: ${chain.join(" -> ")}`);
    chain.push(next);
  }
}

const file = (path, ...types) =>
  check(path, async () => {
    const wanted = new URL(path, canonical).href;
    const { response, url, type } = await get(wanted);
    report(response.status === 200 && url === wanted && types.some((t) => type.includes(t)), `${path} [${response.status}] ${type}`);
  });

for (const start of ["http://deflow.at/", canonical, "http://www.deflow.at/", "https://www.deflow.at/"]) {
  await check(start, async () => {
    const { response, url, redirects } = await get(start);
    report(response.status === 200 && url === canonical, `${start} -> ${url} [${response.status}] (${redirects} redirects)`);
  });
}

await Promise.all([
  file("/robots.txt", "text/plain"),
  file("/sitemap.xml", "application/xml"),
  file("/og.jpg", "image/jpeg"),
  file("/icon-192.png", "image/png"),
  file("/publickey_deflow.asc", "text/plain", "application/pgp-keys"),
]);

await check("PGP key", async () => {
  const body = async (path) => Buffer.from(await (await get(new URL(path, canonical).href)).response.arrayBuffer());
  const [key, sum] = await Promise.all([body("/publickey_deflow.asc"), body("/sha256sum.txt")]);
  report(createHash("sha256").update(key).digest("hex") === sum.toString().trim(), "the PGP key matches its published checksum");
});

const assetsOf = (html) => [...new Set(html.match(/\/_app\/[\w.@-]+\.(?:js|css|woff2)/g) ?? [])].sort();

await check("page", async () => {
  const html = await (await get(canonical)).response.text();
  const assets = assetsOf(html);
  report(assets.length > 0, `the page names ${assets.length} assets`);
  // Cloudflare would replace every mail address with "[email protected]" otherwise.
  report(!html.includes("cf_email"), "mail addresses are delivered as written");
  if (existsSync("dist/index.html")) {
    report(assets.join() === assetsOf(readFileSync("dist/index.html", "utf8")).join(), "the live page belongs to the build in dist/");
  }
  const types = { js: "javascript", css: "text/css", woff2: "font/woff2" };
  await Promise.all(assets.map((path) => file(path, types[path.split(".").at(-1)])));
});

await check("404", async () => {
  const { response } = await get(new URL("/there-is-no-such-page", canonical).href);
  report(response.status === 404 && (await response.text()).includes("fell out"), `unknown addresses get our own 404 [${response.status}]`);
});

if (failed) process.exitCode = 1;
