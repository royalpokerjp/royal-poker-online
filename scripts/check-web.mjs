import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const bettingSql = readFileSync(new URL("../supabase/migrations/202612230004_server_betting_engine.sql", import.meta.url), "utf8");
const streetSql = readFileSync(new URL("../supabase/migrations/202612240004_atomic_street_progression.sql", import.meta.url), "utf8");
const settlementSql = readFileSync(new URL("../supabase/migrations/202612240003_settlement_lifecycle_and_rake.sql", import.meta.url), "utf8");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const uniqueIds = new Set(ids);
assert.equal(uniqueIds.size, ids.length, "index.html contains duplicate IDs");

const optionalIds = new Set(["dealBtn", "yourCards", "yourStack", "accountQuickPanel"]);
const references = [...js.matchAll(/\$\([\x27"]([^\x27"]+)[\x27"]\)/g)].map((match) => match[1]);
const missing = [...new Set(references.filter((id) => !uniqueIds.has(id) && !optionalIds.has(id)))];
assert.deepEqual(missing, [], "app.js references missing HTML IDs");

assert.match(js, /(?:const refresh=async\(session\)=>\{|async function refresh\(session\)\{)/);
assert.equal(js.includes("\\n    currentUser"), false, "auth refresh contains escaped source newlines");
assert.match(bettingSql, /street_committed<\(select current_bet from public\.hand_betting_state/);
assert.doesNotMatch(bettingSql, /pending_count[\s\S]{0,300}street_committed<b\.current_bet/);
assert.match(streetSql, /min_raise=b\.big_blind/);
assert.doesNotMatch(streetSql, /min_raise=big_blind/);
assert.match(settlementSql, /create table if not exists public\.hand_rake_ledger/);
assert.match(settlementSql, /insert into public\.hand_rake_ledger/);
console.log("Web source checks passed.");
