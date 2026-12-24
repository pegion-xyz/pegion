import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BRAND } from "@/config/brand";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" || e.name === "test" ? [] : files(join(dir, e.name))) : /\.(tsx?|css|md)$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [join(dir, e.name)] : []));
const all = [...files("src"), ...files("seller-kit"), "README.md"].filter(existsSync).map((f) => [f, readFileSync(f, "utf8").replace(/\s+/g, " ")] as const);

test("no text promises that a credit can never be matched to a payment", () => {
  const absolute = /cannot (match|link|trace|connect|tell which|know which|see which)|can(not|'t) be (matched|linked|traced)|can never (match|link|know|see|be matched)|no way to (link|match|know)|\b(anonymous|untraceable|unlinkable|unlinkability)\b|link (between|from) [^.]{0,60}(is cut|has been deleted)|hides you|not tied to|will not see it/i;
  for (const [f, text] of all) assert.doesNotMatch(text, absolute, f);
});

test("the main claim is followed by its limit", () => {
  assert.equal(BRAND.slogan, "Pay in USDG on Robinhood Chain, then show up without your wallet. The credit proves it is valid, not which payment it came from.");
  const near = /not which payment it came from\. With few buyers, the seller can still guess\./;
  assert.match(BRAND.description, near);
  for (const f of [join("src", "app", "page.tsx"), "README.md"]) assert.match(all.find(([x]) => x === f)![1], near, f);
});

test("the number of hours in the text is the number in the kit", () => {
  assert.match(readFileSync("seller-kit/src/signer.ts", "utf8"), /marginSec: options\.marginSec \?\? 4 \* 3600/);
  for (const [f, text] of all) assert.doesNotMatch(text, /30 minutes (before|earlier)/, f);
});
