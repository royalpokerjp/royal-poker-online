import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const ids = [...html.matchAll(/\\bid="([^"]+)"/g)].map((match) => match[1]);
const uniqueIds = new Set(ids);
assert.equal(uniqueIds.size, ids.length, "index.html contains duplicate IDs");

const optionalIds = new Set(["dealBtn"]);
const references = [...js.matchAll(/\\$\\(['"]([^'"]+)['"]\\)/g)].map((match) => match[1]);
const missing = [...new Set(references.filter((id) => !uniqueIds.has(id) && !optionalIds.has(id)))];
assert.deepEqual(missing, [], `app.js references missing HTML IDs: ${missing.join(", ")}`);

assert.match(js, /const refresh=async\\(session\\)=>\\{/);
assert.doesNotMatch(js, /\\\\n\\s+currentUser/, "auth refresh must not contain escaped source newlines");
console.log("Web source checks passed.");
