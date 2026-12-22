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

  let body: { action?: string; inviteUses?: number; inviteExpiresAt?: string | null; smallBlind?: number; bigBlind?: number; rakeBasisPoints?: number; tableId?: string; seatNo?: number; amount?: number; requestId?: string; termsVersion?: string; accepted?: boolean; isOpen?: boolean; chips?: number; maxEntryChips?: number; maxRebuyChips?: number };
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
    const maxEntry = Number(body.maxEntryChips ?? 50000), maxRebuy = Number(body.maxRebuyChips ?? 50000);
    if (body.isOpen && (![maxEntry, maxRebuy].every(n => Number.isInteger(n) && n >= 5000 && n <= 50000 && n % 5000 === 0))) return reply({ error: "参加・リバイ上限は5,000〜50,000の5,000刻みで設定してください。" }, 400);
    const { data, error } = await adminClient.from("tables").update({ is_open: body.isOpen, max_entry_chips: maxEntry, max_rebuy_chips: maxRebuy }).eq("id", body.tableId).select("id,name,is_open,max_entry_chips,max_rebuy_chips").single();
    if (error) return reply({ error: error.message }, 500);
    await adminClient.from("admin_audit_logs").insert({ admin_id: user.id, table_id: body.tableId, event_type: body.isOpen ? "table_opened" : "table_closed", details: { is_open: body.isOpen } });
    return reply({ ok: true, table: data });
  }

  if (body.action === "grant_free_chips") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.requestId) return reply({ error: "requestId required" }, 400);
    const amount = Number(body.chips);
    if (!Number.isSafeInteger(amount) || amount < 1000 || amount > 1000000) return reply({ error: "チップは1,000〜1,000,000で指定してください。" }, 400);
    const { data, error } = await adminClient.rpc("admin_fund_queued_seat", {
      p_request_id: body.requestId, p_admin_id: user.id, p_amount: amount
    });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true, result: data, message: "無料チップを配布しました。次のハンド開始時に着席します。" });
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
    const tableCheck = await adminClient.from("tables").select("id,is_open,max_entry_chips,max_rebuy_chips").eq("id", body.tableId).maybeSingle();
    if (!tableCheck.data) return reply({ error: "Table not found" }, 404);
    if (body.action === "request_join") {
      const seatNo = Number(body.seatNo);
      const amount = Number(body.amount);
      const cap = Number(tableCheck.data.max_entry_chips ?? 50000);
      if (!Number.isInteger(amount) || amount < 5000 || amount > cap || amount % 5000 !== 0) return reply({ error: `参加チップ数は5,000〜テーブル上限 ${cap.toLocaleString()} の5,000刻みで選択してください。` }, 400);
      if (!Number.isInteger(seatNo) || seatNo < 1 || seatNo > 9) return reply({ error: "Choose a valid seat position (1-9)." }, 400);
      if (tableCheck.data.is_open !== true) return reply({ error: "This table is offline." }, 403);
      const { data, error } = await userClient.rpc("enqueue_table_seat", { p_table_id: body.tableId, p_user_id: user.id, p_seat_no: seatNo, p_chips: amount });
      if (error) return reply({ error: error.message }, 400);
      return reply({ ok: true, request: data });
    }
    const rebuyAmount = Number(body.amount), rebuyCap = Number(tableCheck.data.max_rebuy_chips ?? 50000);
    if (tableCheck.data.is_open !== true) return reply({ error: "このテーブルは現在オフラインです。" }, 403);
    if (!Number.isInteger(rebuyAmount) || rebuyAmount < 5000 || rebuyAmount > rebuyCap || rebuyAmount % 5000 !== 0) return reply({ error: `リバイ額は5,000〜テーブル上限 ${rebuyCap.toLocaleString()} の5,000刻みで選択してください。` }, 400);
    const { data: seat } = await adminClient.from("table_seats").select("user_id").eq("table_id", body.tableId).eq("user_id", user.id).maybeSingle();
    if (!seat) return reply({ error: "このテーブルに着席しているプレイヤーのみ申請できます。" }, 403);
    const { data: pending } = await adminClient.from("rebuy_requests").select("id").eq("table_id", body.tableId).eq("user_id", user.id).eq("status", "pending").maybeSingle();
    if (pending) return reply({ error: "承認待ちのリバイ申請があります。" }, 409);
    const { data, error } = await adminClient.from("rebuy_requests").insert({ user_id: user.id, table_id: body.tableId, amount: rebuyAmount }).select().single();
    if (error) return reply({ error: error.message }, 500);
    await adminClient.from("admin_audit_logs").insert({ admin_id: user.id, event_type: "rebuy_requested", target_user_id: user.id, table_id: body.tableId, details: { request_id: data.id, amount: rebuyAmount, table_limit: rebuyCap } });
    return reply({ ok: true, request: data });
  }

  if (body.action === "decide_join" || body.action === "decide_rebuy") {
    if (body.action === "decide_join") return reply({ error: "Seat reservation is approved through free-chip allocation." }, 400);
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.requestId || typeof body.accepted !== "boolean") return reply({ error: "requestId and accepted boolean required" }, 400);
    const rpc = body.action === "decide_join" ? "admin_decide_join" : "admin_decide_rebuy";
    const args = body.action === "decide_join"
      ? { p_request_id: body.requestId, p_accepted: body.accepted, p_admin_id: user.id }
      : { p_request_id: body.requestId, p_accepted: body.accepted, p_admin_id: user.id };
    const { data, error } = await adminClient.rpc(rpc, args);
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true, result: data });
  }

  if (body.action === "admin_view_hand_cards") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    // This read-only inspection intentionally writes no audit or player-visible record.
    const { data: hand, error: handError } = await adminClient
      .from("hands")
      .select("id,table_id,hand_no,status,community_cards,started_at")
      .in("status", ["dealing", "preflop", "flop", "turn", "river", "showdown"])
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (handError) return reply({ error: handError.message }, 500);
    if (!hand) return reply({ ok: true, hand: null, message: "現在進行中のハンドはありません。" });
    const { data: cardRows, error: cardsError } = await adminClient
      .from("hand_private_cards")
      .select("user_id,hole_cards,profiles(display_name)")
      .eq("hand_id", hand.id);
    if (cardsError) return reply({ error: cardsError.message }, 500);
    const players = (cardRows ?? []).map((row: any) => ({
      displayName: row.profiles?.display_name ?? "Player",
      cards: Array.isArray(row.hole_cards) ? row.hole_cards : []
    }));
    return reply({
      ok: true,
      hand: { id: hand.id, handNo: hand.hand_no, status: hand.status },
      communityCards: Array.isArray(hand.community_cards) ? hand.community_cards : [],
      players,
      message: "現在のハンドのカードを表示しています。閲覧記録は保存していません。"
    });
  }

  if (body.action === "record_consent") {
    if (!body.termsVersion || body.accepted !== true) return reply({ error: "Explicit acceptance and termsVersion required" }, 400);
    const { data, error } = await adminClient.from("terms_consents").upsert({ user_id: user.id, terms_version: body.termsVersion, accepted: true }, { onConflict: "user_id,terms_version" }).select().single();
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, consent: data });
  }

  return reply({ error: "Unsupported action" }, 400);
});
