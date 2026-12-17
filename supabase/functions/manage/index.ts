// Supabase Edge Function: secure management actions for ROYAL POKER.
// Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as Edge Function secrets.
// All actual game mutations must be server-authoritative; never trust client chip amounts.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("Authorization");
  if (!url || !key || !auth) return reply({ error: "Server configuration or authorization missing" }, 401);

  const adminClient = createClient(url, key, { auth: { persistSession: false } });
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return reply({ error: "Unauthorized" }, 401);

  let body: { action?: string; inviteUses?: number; inviteExpiresAt?: string | null; smallBlind?: number; bigBlind?: number; rakeBasisPoints?: number; tableId?: string; amount?: number; requestId?: string; termsVersion?: string; accepted?: boolean; isOpen?: boolean };
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON" }, 400); }

  const { data: profile } = await adminClient.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";

  if (body.action === "create_invitation") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    const maxUses = Number(body.inviteUses ?? 1);
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100) return reply({ error: "inviteUses must be 1-100" }, 400);
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const code = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
    const codeHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const expiresAt = body.inviteExpiresAt ? new Date(body.inviteExpiresAt) : null;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) return reply({ error: "Invalid invite expiry" }, 400);
    const { data, error } = await adminClient.from("invitation_codes").insert({
      code_hash: codeHash, max_uses: maxUses, created_by: user.id,
      expires_at: expiresAt?.toISOString() ?? null
    }).select("id,max_uses,expires_at,created_at").single();
    if (error) return reply({ error: error.message }, 500);
    await adminClient.from("admin_audit_logs").insert({
      admin_id: user.id, event_type: "invitation_created",
      details: { invitation_id: data.id, max_uses: maxUses, expires_at: data.expires_at }
    });
    return reply({ ok: true, invitation: data, code });
  }

  if (body.action === "set_table_open") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.tableId || typeof body.isOpen !== "boolean") return reply({ error: "tableId and isOpen required" }, 400);
    const { data, error } = await adminClient.from("tables").update({ is_open: body.isOpen }).eq("id", body.tableId).select("id,name,is_open").single();
    if (error) return reply({ error: error.message }, 500);
    await adminClient.from("admin_audit_logs").insert({ admin_id: user.id, table_id: body.tableId, event_type: body.isOpen ? "table_opened" : "table_closed", details: { is_open: body.isOpen } });
    return reply({ ok: true, table: data });
  }

  if (body.action === "leave_table") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    const { data, error } = await adminClient.rpc("leave_table", { p_table_id: body.tableId, p_user_id: user.id });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true, exit: data?.[0] ?? null, message: "Exit chips were recorded and removed from the table." });
  }

  if (body.action === "update_settings") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    const sb = Number(body.smallBlind), bb = Number(body.bigBlind), rake = Number(body.rakeBasisPoints ?? 0);
    if (!Number.isSafeInteger(sb) || !Number.isSafeInteger(bb) || sb < 1 || bb <= sb) return reply({ error: "Blind values invalid" }, 400);
    if (!Number.isInteger(rake) || rake < 0 || rake > 1000) return reply({ error: "Rake must be 0-1000 basis points (0-10%)" }, 400);
    const { data: old } = await adminClient.from("game_settings").select("*").eq("id", true).single();
    const { error } = await adminClient.from("game_settings").update({ small_blind: sb, big_blind: bb, rake_basis_points: rake, updated_at: new Date().toISOString(), updated_by: user.id }).eq("id", true);
    if (error) return reply({ error: error.message }, 500);
    await adminClient.from("admin_audit_logs").insert({ admin_id: user.id, event_type: "settings_updated", details: { before: old, after: { small_blind: sb, big_blind: bb, rake_basis_points: rake } } });
    return reply({ ok: true });
  }

  if (body.action === "request_join" || body.action === "request_rebuy") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    if (body.action === "request_rebuy" && !(Number(body.amount) < 5000 || Number(body.amount) > 50000 || Number(body.amount) % 5000 !== 0)) return reply({ error: "Invalid rebuy amount" }, 400);
    const tableCheck = await adminClient.from("tables").select("id,is_open").eq("id", body.tableId).maybeSingle();
    if (!tableCheck.data) return reply({ error: "Table not found" }, 404);
    if (body.action === "request_join" && tableCheck.data.is_open !== true) return reply({ error: "This table is closed by the administrator." }, 403);
    const table = body.action === "request_join" ? "join_requests" : "rebuy_requests";
    const row = body.action === "request_join" ? { user_id: user.id, table_id: body.tableId } : { user_id: user.id, table_id: body.tableId, amount: Number(body.amount) };
    const { data, error } = await adminClient.from(table).insert(row).select().single();
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, request: data });
  }

  if (body.action === "decide_join" || body.action === "decide_rebuy") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.requestId || typeof body.accepted !== "boolean") return reply({ error: "requestId and accepted boolean required" }, 400);
    const table = body.action === "decide_join" ? "join_requests" : "rebuy_requests";
    const { data: request, error: readError } = await adminClient.from(table).select("*").eq("id", body.requestId).eq("status", "pending").single();
    if (readError || !request) return reply({ error: "Pending request not found" }, 404);
    const { data, error } = await adminClient.from(table).update({ status: body.accepted ? "approved" : "denied", decided_at: new Date().toISOString(), decided_by: user.id }).eq("id", body.requestId).select().single();
    if (error) return reply({ error: error.message }, 500);
    await adminClient.from("admin_audit_logs").insert({ admin_id: user.id, event_type: body.action, target_user_id: request.user_id, table_id: request.table_id, details: { request_id: request.id, accepted: !!body.accepted, amount: request.amount ?? null } });
    // Seat allocation and chip credit must be performed by a separate transactional RPC before production.
    return reply({ ok: true, request: data, note: "Approval recorded; seat/chip ledger transaction still needs production RPC." });
  }

  if (body.action === "record_consent") {
    if (!body.termsVersion || body.accepted !== true) return reply({ error: "Explicit acceptance and termsVersion required" }, 400);
    const { data, error } = await adminClient.from("terms_consents").upsert({ user_id: user.id, terms_version: body.termsVersion, accepted: true }, { onConflict: "user_id,terms_version" }).select().single();
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, consent: data });
  }

  return reply({ error: "Unsupported action" }, 400);
});
