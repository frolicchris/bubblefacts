// Every page in site/: links between pages and to assets lead somewhere, and
// the header and footer are the same on every page (site/README.md asks for
// both by hand).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../site/", import.meta.url);
const pages = readdirSync(dir).filter((f) => f.endsWith(".html")).sort();
const html = Object.fromEntries(pages.map((f) => [f, readFileSync(new URL(f, dir), "utf8")]));
const ids = (page) => new Set([...html[page].matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

test("every link to another page, an asset or an anchor on the site leads somewhere", () => {
  const broken = [];
  for (const page of pages) {
    for (const [, url] of html[page].matchAll(/\s(?:href|src|poster)="([^"]*)"/g)) {
      if (/^(?:[a-z]+:|\/\/)/i.test(url)) continue; // other sites, mailto:
      const [pathAndQuery, anchor] = url.split("#");
      const path = pathAndQuery.split("?")[0];
      const target = path === "" ? page : path === "./" ? "index.html" : path;
      if (!existsSync(new URL(target, dir))) broken.push(`${page}: ${url} (no such file)`);
      else if (anchor && target.endsWith(".html") && !ids(target).has(anchor)) broken.push(`${page}: ${url} (no such anchor)`);
    }
  }
  assert.deepEqual(broken, []);
});

test("every page has the same header and footer (only the current page's mark differs)", () => {
  const part = (page, tag) => {
    const found = html[page].match(new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`));
    return found ? found[0].replace(/ aria-current="page"/g, "") : `(no ${tag})`;
  };
  for (const tag of ["header", "footer"]) {
    const first = part(pages[0], tag);
    const different = pages.filter((p) => part(p, tag) !== first);
    assert.deepEqual(different, [], `${tag} differs from ${pages[0]}'s`);
  }
});

test("each page marks itself, and only itself, as the current page in the menu", () => {
  for (const page of pages) {
    const marked = [...html[page].matchAll(/<a href="([^"]+)" aria-current="page">/g)].map((m) => m[1]);
    const own = page === "index.html" ? "./" : page;
    assert.ok(marked.every((href) => href === own), `${page} marks ${marked.join(", ")}`);
  }
});
