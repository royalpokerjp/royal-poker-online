import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const uniqueIds = new Set(ids);
assert.equal(uniqueIds.size, ids.length, "index.html contains duplicate IDs");

const optionalIds = new Set(["dealBtn"]);
const references = [...js.matchAll(/\$\([\x27"]([^\x27"]+)[\x27"]\)/g)].map((match) => match[1]);
const missing = [...new Set(references.filter((id) => !uniqueIds.has(id) && !optionalIds.has(id)))];
assert.deepEqual(missing, [], "app.js references missing HTML IDs");

assert.match(js, /const refresh=async\(session\)=>\{/);
assert.equal(js.includes("\\n    currentUser"), false, "auth refresh contains escaped source newlines");
console.log("Web source checks passed.");
