// Supabase Edge Function: secure management actions for ROYAL POKER.
// Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as Edge Function secrets.
// All actual game mutations must be server-authoritative; never trust client chip amounts.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluateBestHand, compareHands, buildSidePots, distributePotLayers, uncalledRefunds } from "./poker_engine.ts";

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
  // Preserve the signed-in user JWT for RPCs that must enforce auth.uid() and RLS.
  const userClient = createClient(url, key, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const accessToken = auth.replace(/^Bearer\s+/i, "");
  const { data: { user }, error: userError } = await adminClient.auth.getUser(accessToken);
  if (userError || !user) return reply({ error: "Unauthorized" }, 401);

  let body: { action?: string; inviteUses?: number; inviteExpiresAt?: string | null; smallBlind?: number; bigBlind?: number; rakeBasisPoints?: number; tableId?: string; seatNo?: number; amount?: number; requestId?: string; snapshotId?: string; termsVersion?: string; accepted?: boolean; isOpen?: boolean; chips?: number; maxEntryChips?: number; maxRebuyChips?: number; turnSeconds?: number; extensionSeconds?: number; approvedAmount?: number; handId?: string; pokerAction?: string; raiseTo?: number };
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON" }, 400); }

  const { data: profile } = await adminClient.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (body.action !== "record_consent") {
    const { data: currentConsent, error: consentError } = await adminClient.from("terms_consents")
      .select("id").eq("user_id", user.id).eq("terms_version", "2026-12-23-v1").eq("accepted", true).maybeSingle();
    if (consentError) return reply({ error: "Terms consent could not be verified" }, 500);
    if (!currentConsent) return reply({ error: "本サービスの利用前に最新の利用規約への同意が必要です。" }, 403);
  }


  if (body.action === "update_display_name") {
    const displayName = String((body as any).displayName ?? "").trim();
    if (!displayName || displayName.length > 20) return reply({ error: "表示名は1〜20文字で入力してください。" }, 400);
    const { data, error } = await adminClient.from("profiles").update({ display_name: displayName }).eq("id", user.id).select("display_name,role").single();
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, profile: data });
  }

  if (body.action === "admin_get_requests") {
    const { data, error } = await userClient.rpc("admin_get_requests");
    if (error) return reply({ error: error.message, code: error.code ?? null }, error.code === "42501" ? 403 : 500);
    const { data: recoveries, error: recoveryError } = await adminClient.from("chip_recovery_snapshots")
      .select("id,user_id,table_id,seat_no,chips,requested_at,profiles(display_name),tables(name)")
      .eq("status", "requested").order("requested_at", {ascending:true});
    if (recoveryError) return reply({ error: recoveryError.message }, 500);
    return reply({ ...data, recoveries: recoveries ?? [] });
  }

  if (body.action === "admin_get_exit_logs") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    const { data, error } = await adminClient.from("table_exit_logs")
      .select("id,user_id,table_id,chips_at_exit,exited_at,profiles(display_name),tables(name)")
      .order("exited_at", { ascending: false }).limit(200);
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, logs: data ?? [] });
  }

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
    const turnSeconds = Number(body.turnSeconds ?? 20), extensionSeconds = Number(body.extensionSeconds ?? 20);
    const smallBlind = Number(body.smallBlind ?? 100), bigBlind = Number(body.bigBlind ?? 200), rakeBasisPoints = Number(body.rakeBasisPoints ?? 500);
    if (!Number.isSafeInteger(smallBlind) || !Number.isSafeInteger(bigBlind) || smallBlind < 1 || bigBlind <= smallBlind) return reply({ error: "ブラインド設定が正しくありません。" }, 400);
    if (!Number.isInteger(rakeBasisPoints) || rakeBasisPoints < 0 || rakeBasisPoints > 1000) return reply({ error: "レーキ率は0〜10%で設定してください。" }, 400);
    if (![maxEntry, maxRebuy].every(n => Number.isInteger(n) && n >= 5000 && n <= 50000 && n % 5000 === 0)) return reply({ error: "参加・リバイ上限は5,000〜50,000の5,000刻みで設定してください。" }, 400);
    if (![0,20,30,45,60].includes(turnSeconds)) return reply({ error: "持ち時間は20・30・45・60秒または無制限から選択してください。" }, 400);
    if (![-1,0,5,10,20,30].includes(extensionSeconds)) return reply({ error: "延長時間は0・5・10・20・30秒または無制限から選択してください。" }, 400);
    const { data, error } = await adminClient.from("tables") .update({ is_open: body.isOpen, max_entry_chips: maxEntry, max_rebuy_chips: maxRebuy, turn_seconds: turnSeconds, extension_seconds: extensionSeconds, small_blind: smallBlind, big_blind: bigBlind, rake_basis_points: rakeBasisPoints }).eq("id", body.tableId).select("id,name,is_open,max_entry_chips,max_rebuy_chips,turn_seconds,extension_seconds,small_blind,big_blind,rake_basis_points").single();
    if (error) return reply({ error: error.message }, 500);
    if (!body.isOpen) {
      await adminClient.from("chip_recovery_snapshots").update({ status: "expired", decided_at: new Date().toISOString(), decided_by: user.id })
        .eq("table_id", body.tableId).in("status", ["available","requested"]);
      const { data: seats } = await adminClient.from("table_seats").select("user_id").eq("table_id", body.tableId);
      for (const seat of seats ?? []) await adminClient.rpc("leave_table", { p_table_id: body.tableId, p_user_id: seat.user_id });
      await adminClient.from("table_seats").delete().eq("table_id", body.tableId);
    }
    await adminClient.from("admin_audit_logs").insert({ admin_id: user.id, table_id: body.tableId, event_type: body.isOpen ? "table_opened" : "table_closed", details: { is_open: body.isOpen } });
    return reply({ ok: true, table: data });
  }

  if (body.action === "grant_free_chips") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.requestId) return reply({ error: "requestId required" }, 400);
    const amount = Number(body.chips);
    if (!Number.isSafeInteger(amount) || amount < 5000 || amount > 50000 || amount % 5000 !== 0) return reply({ error: "管理者の付与額は5,000〜50,000の5,000刻みで指定してください。" }, 400);
    const { data, error } = await adminClient.rpc("admin_fund_queued_seat", {
      p_request_id: body.requestId, p_admin_id: user.id, p_amount: amount
    });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true, result: data, message: "無料チップを配布しました。次のハンド開始時に着席します。" });
  }

  if (body.action === "heartbeat") {
    const { data: seat, error } = await adminClient.from("table_seats").update({ last_seen_at: new Date().toISOString(), presence_status: "active" })
      .eq("user_id", user.id).eq("table_id", body.tableId).select("table_id").maybeSingle();
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, seated: !!seat });
  }

  if (body.action === "resume_seat") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    const { data: table, error: tableError } = await adminClient.from("tables")
      .select("id,name,is_open,max_players").eq("id", body.tableId).maybeSingle();
    if (tableError) return reply({ error: tableError.message }, 500);
    if (!table?.is_open) return reply({ error: "このテーブルは現在オフラインです。" }, 403);
    const { data: snapshot, error: snapshotError } = await adminClient.from("chip_recovery_snapshots")
      .select("id,table_id,seat_no,chips,status").eq("user_id", user.id).eq("table_id", body.tableId)
      .eq("status", "available").order("captured_at", {ascending:false}).limit(1).maybeSingle();
    if (snapshotError) return reply({ error: snapshotError.message }, 500);
    if (!snapshot) return reply({ error: "復帰できる保存チップが見つかりません。テーブルを更新してください。" }, 404);
    const { data: existing, error: existingError } = await adminClient.from("table_seats")
      .select("table_id,seat_no,stack").eq("user_id", user.id).maybeSingle();
    if (existingError) return reply({ error: existingError.message }, 500);
    let seat = existing;
    if (existing) {
      if (existing.table_id !== body.tableId) return reply({ error: "別のテーブルに着席中です。" }, 409);
      const { data: refreshed, error: refreshError } = await adminClient.from("table_seats")
        .update({ last_seen_at: new Date().toISOString(), presence_status: "active" })
        .eq("user_id", user.id).eq("table_id", body.tableId)
        .select("table_id,seat_no,stack").single();
      if (refreshError) return reply({ error: refreshError.message }, 500);
      seat = refreshed;
    } else {
      const { data: occupied, error: occupiedError } = await adminClient.from("table_seats")
        .select("user_id").eq("table_id", body.tableId).eq("seat_no", snapshot.seat_no).maybeSingle();
      if (occupiedError) return reply({ error: occupiedError.message }, 500);
      if (occupied) return reply({ error: "保存していた席は現在使用中です。管理者に席の調整を依頼してください。" }, 409);
      const { data: restored, error: restoreError } = await adminClient.from("table_seats")
        .insert({ table_id: body.tableId, user_id: user.id, seat_no: snapshot.seat_no, stack: snapshot.chips, last_seen_at: new Date().toISOString(), presence_status: "active" })
        .select("table_id,seat_no,stack").single();
      if (restoreError) return reply({ error: restoreError.message }, 500);
      seat = restored;
    }
    const { error: markError } = await adminClient.from("chip_recovery_snapshots")
      .update({ status: "restored", decided_at: new Date().toISOString(), decided_by: user.id })
      .eq("id", snapshot.id).eq("status", "available");
    if (markError) return reply({ error: markError.message }, 500);
    return reply({ ok: true, seat, table, recovered: true });
  }

  if (body.action === "save_pause_snapshot") {
    const { data: seat, error } = await adminClient.from("table_seats").select("table_id,seat_no,stack")
      .eq("user_id", user.id).eq("table_id", body.tableId).maybeSingle();
    if (error) return reply({ error: error.message }, 500);
    if (!seat) return reply({ ok: true, saved: false, message: "現在の着席情報はありません。" });
    const { data: activeHand } = await adminClient.from("hands").select("id").eq("table_id", seat.table_id)
      .in("status", ["dealing","preflop","flop","turn","river","showdown"]).is("ended_at", null).limit(1).maybeSingle();
    if (activeHand) return reply({ ok: true, saved: false, activeHand: true, message: "ハンド進行中のため、終了後に保存します。" });
    const { data: existing } = await adminClient.from("chip_recovery_snapshots").select("id")
      .eq("user_id", user.id).eq("status", "available").order("captured_at", {ascending:false}).limit(1).maybeSingle();
    if (existing) return reply({ ok: true, saved: true, snapshotId: existing.id, message: "前回の保存残高があります。" });
    const { data: snapshot, error: saveError } = await adminClient.from("chip_recovery_snapshots")
      .insert({ user_id: user.id, table_id: seat.table_id, seat_no: seat.seat_no, chips: seat.stack, status: "available" })
      .select("id,chips,table_id,seat_no").single();
    if (saveError) return reply({ error: saveError.message }, 500);
    const { error: leaveError } = await adminClient.rpc("leave_table", { p_table_id: seat.table_id, p_user_id: user.id });
    if (leaveError) {
      await adminClient.from("chip_recovery_snapshots").delete().eq("id", snapshot.id);
      return reply({ error: leaveError.message }, 409);
    }
    return reply({ ok: true, saved: true, snapshot, message: "離席時のチップ残高を保存しました。" });
  }

  if (body.action === "get_chip_recovery") {
    const { data, error } = await adminClient.from("chip_recovery_snapshots").select("id,table_id,seat_no,chips,status,captured_at,tables(name)")
      .eq("user_id", user.id).in("status", ["available","requested"]).order("captured_at", {ascending:false}).limit(1).maybeSingle();
    if (error) return reply({ error: error.message }, 500);
    return reply({ snapshot: data ?? null });
  }

  if (body.action === "request_chip_recovery") {
    if (!body.snapshotId) return reply({ error: "snapshotId required" }, 400);
    const { data, error } = await adminClient.from("chip_recovery_snapshots").update({ status: "requested", requested_at: new Date().toISOString() })
      .eq("id", body.snapshotId).eq("user_id", user.id).eq("status", "available")
      .select("id,chips,table_id,seat_no").maybeSingle();
    if (error) return reply({ error: error.message }, 500);
    if (!data) return reply({ error: "申請できる保存残高がありません。すでに申請済みか、処理済みです。" }, 409);
    return reply({ ok: true, message: "保存チップの復帰申請を送信しました。" });
  }

  if (body.action === "decide_chip_recovery") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.snapshotId || typeof body.accepted !== "boolean") return reply({ error: "snapshotId and accepted required" }, 400);
    const { data: snapshot, error: snapshotError } = await adminClient.from("chip_recovery_snapshots").select("*")
      .eq("id", body.snapshotId).eq("status", "requested").maybeSingle();
    if (snapshotError) return reply({ error: snapshotError.message }, 500);
    if (!snapshot) return reply({ error: "申請が見つからないか、処理済みです。" }, 404);
    if (body.accepted) {
      const { data: table } = await adminClient.from("tables").select("is_open,max_players").eq("id", snapshot.table_id).maybeSingle();
      if (!table?.is_open) return reply({ error: "対象テーブルがオフラインです。先にオンラインにしてください。" }, 409);
      const { data: existingSeat } = await adminClient.from("table_seats").select("user_id").eq("user_id", snapshot.user_id).maybeSingle();
      if (existingSeat) return reply({ error: "このプレイヤーはすでに別のテーブルに着席しています。" }, 409);
      const { data: occupied } = await adminClient.from("table_seats").select("user_id").eq("table_id", snapshot.table_id).eq("seat_no", snapshot.seat_no).maybeSingle();
      if (occupied) return reply({ error: "保存時の席は現在使用中です。席を空けてから再度承認してください。" }, 409);
      const { error: insertError } = await adminClient.from("table_seats").insert({
        table_id: snapshot.table_id, user_id: snapshot.user_id, seat_no: snapshot.seat_no, stack: snapshot.chips
      });
      if (insertError) return reply({ error: insertError.message }, 409);
    }
    const { error: updateError } = await adminClient.from("chip_recovery_snapshots").update({
      status: body.accepted ? "restored" : "rejected", decided_at: new Date().toISOString(), decided_by: user.id
    }).eq("id", snapshot.id).eq("status", "requested");
    if (updateError) return reply({ error: updateError.message }, 500);
    return reply({ ok: true, message: body.accepted ? "保存チップを復元しました。" : "復帰申請を拒否しました。" });
  }

  if (body.action === "cleanup_stale_seats") {
    const { data, error } = await adminClient.rpc("cleanup_stale_table_seats");
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, markedAway: Number(data ?? 0) });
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

  if (body.action === "admin_direct_join") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    const tableResult = await adminClient.from("tables")
      .select("id,is_open,max_players,max_entry_chips").eq("id", body.tableId).maybeSingle();
    const table = tableResult.data;
    if (tableResult.error) return reply({ error: tableResult.error.message }, 500);
    if (!table) return reply({ error: "Table not found" }, 404);
    if (table.is_open !== true) return reply({ error: "先にこのテーブルをオンラインにしてください。" }, 403);
    const seatNo = Number(body.seatNo), amount = Number(body.amount);
    const maxPlayers = Number(table.max_players ?? 9), cap = Number(table.max_entry_chips ?? 50000);
    if (!Number.isInteger(seatNo) || seatNo < 1 || seatNo > maxPlayers) return reply({ error: "有効な席を選択してください。" }, 400);
    if (!Number.isInteger(amount) || amount < 5000 || amount > cap || amount % 5000 !== 0) return reply({ error: "参加チップ数がテーブル上限を超えています。" }, 400);
    const { data: existingSeat, error: existingError } = await adminClient.from("table_seats")
      .select("table_id,seat_no").eq("user_id", user.id).maybeSingle();
    if (existingError) return reply({ error: existingError.message }, 500);
    if (existingSeat) {
      if (existingSeat.table_id === body.tableId) return reply({ ok: true, already_seated: true, seat_no: existingSeat.seat_no });
      return reply({ error: "別のテーブルに参加中です。先に退席してください。" }, 409);
    }
    const { data: recovery, error: recoveryError } = await adminClient.from("chip_recovery_snapshots")
      .select("id,chips,status").eq("user_id", user.id).eq("status", "available")
      .order("captured_at", {ascending:false}).limit(1).maybeSingle();
    if (recoveryError) return reply({ error: recoveryError.message }, 500);
    const entryStack = recovery ? Number(recovery.chips) : amount;
    const { data: occupied, error: occupiedError } = await adminClient.from("table_seats")
      .select("user_id").eq("table_id", body.tableId).eq("seat_no", seatNo).maybeSingle();
    if (occupiedError) return reply({ error: occupiedError.message }, 500);
    if (occupied) return reply({ error: "その席はすでに使用されています。別の席を選択してください。" }, 409);
    const { data: seated, error: insertError } = await adminClient.from("table_seats")
      .insert({ table_id: body.tableId, user_id: user.id, seat_no: seatNo, stack: entryStack })
      .select("table_id,user_id,seat_no,stack").single();
    if (insertError) return reply({ error: insertError.message }, 409);
    if (recovery) {
      const { error: recoveryUpdateError } = await adminClient.from("chip_recovery_snapshots")
        .update({ status: "restored", decided_at: new Date().toISOString(), decided_by: user.id })
        .eq("id", recovery.id).eq("status", "available");
      if (recoveryUpdateError) {
        await adminClient.from("table_seats").delete().eq("table_id", body.tableId).eq("user_id", user.id);
        return reply({ error: recoveryUpdateError.message }, 500);
      }
    }
    return reply({ ok: true, seated, recovered: !!recovery, message: recovery ? "保存していたチップ残高を復元して参加しました。" : "管理者として直接参加しました。" });
  }

  if (body.action === "request_join" || body.action === "request_rebuy") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    const tableCheck = await adminClient.from("tables").select("id,is_open,max_entry_chips,max_rebuy_chips").eq("id", body.tableId).maybeSingle();
    if (!tableCheck.data) return reply({ error: "Table not found" }, 404);
    if (body.action === "request_join") {
      // Give an actionable message when this user already occupies any table.
      const { data: existingSeat, error: existingSeatError } = await adminClient
        .from("table_seats").select("table_id,seat_no").eq("user_id", user.id).maybeSingle();
      if (existingSeatError) return reply({ error: existingSeatError.message }, 500);
      if (existingSeat) {
        const { data: seatedTable, error: seatedTableError } = await adminClient
          .from("tables").select("name").eq("id", existingSeat.table_id).maybeSingle();
        if (seatedTableError) return reply({ error: seatedTableError.message }, 500);
        const seatedTableName = seatedTable?.name || "参加中のテーブル";
        const seatLabel = existingSeat.seat_no ? `のSeat ${existingSeat.seat_no}` : "";
        const message = existingSeat.table_id === body.tableId
          ? `すでに${seatedTableName}${seatLabel}に座っています。`
          : `現在、${seatedTableName}${seatLabel}に参加しています。別のテーブルへ参加するには、先に現在のテーブルから退出してください。`;
        return reply({ ok: false, already_seated: true, message });
      }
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
    if (isAdmin) {
      // Admins never wait for approval. If a previous attempt left a pending row,
      // resolve that row directly; otherwise create an internal row and approve it atomically.
      let requestId = pending?.id ?? null;
      let createdForDirectApproval = false;
      if (!requestId) {
        const { data: request, error: insertError } = await adminClient.from("rebuy_requests")
          .insert({ user_id: user.id, table_id: body.tableId, amount: rebuyAmount })
          .select("id").single();
        if (insertError) return reply({ error: insertError.message }, 500);
        requestId = request.id;
        createdForDirectApproval = true;
      }
      const { data: result, error: approveError } = await adminClient.rpc("admin_decide_rebuy", {
        p_request_id: requestId, p_accepted: true, p_admin_id: user.id, p_approved_amount: rebuyAmount
      });
      if (approveError) {
        if (createdForDirectApproval) await adminClient.from("rebuy_requests").delete().eq("id", requestId).eq("status", "pending");
        return reply({ error: approveError.message }, 400);
      }
      return reply({ ok: true, admin_direct: true, result, message: "管理者リバイを反映しました。" });
    }
    if (pending) return reply({ error: "承認待ちのリバイ申請があります。申請一覧を更新して状態を確認してください。" }, 409);
    const { data, error } = await adminClient.from("rebuy_requests").insert({ user_id: user.id, table_id: body.tableId, amount: rebuyAmount }).select().single();
    if (error) return reply({ error: error.message }, 500);
    await adminClient.from("admin_audit_logs").insert({ admin_id: user.id, event_type: "rebuy_requested", target_user_id: user.id, table_id: body.tableId, details: { request_id: data.id, amount: rebuyAmount, table_limit: rebuyCap } });
    return reply({ ok: true, request: data });
  }

  if (body.action === "decide_join" || body.action === "decide_rebuy") {
    if (body.action === "decide_join") return reply({ error: "Seat reservation is approved through free-chip allocation." }, 400);
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    if (!body.requestId || typeof body.accepted !== "boolean") return reply({ error: "requestId and accepted boolean required" }, 400);
    const approvedAmount = body.approvedAmount == null ? null : Number(body.approvedAmount);
    if (body.accepted &&
        (approvedAmount === null || !Number.isSafeInteger(approvedAmount) || approvedAmount < 5000 || approvedAmount > 50000 || approvedAmount % 5000 !== 0)) {
      return reply({ error: "リバイ承認額は5,000〜50,000の5,000刻みで指定してください。" }, 400);
    }
    const { data, error } = await adminClient.rpc("admin_decide_rebuy", {
      p_request_id: body.requestId, p_accepted: body.accepted, p_admin_id: user.id,
      p_approved_amount: body.accepted ? approvedAmount : null
    });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true, result: data });
  }

  if (body.action === "player_ready") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    const { data: table, error: tableError } = await adminClient.from("tables")
      .select("is_open").eq("id", body.tableId).maybeSingle();
    if (tableError) return reply({ error: tableError.message }, 500);
    if (!table?.is_open) return reply({ error: "このテーブルは現在閉じています。" }, 403);

    const { data: seat, error: seatError } = await adminClient.from("table_seats").select("user_id")
      .eq("table_id", body.tableId).eq("user_id", user.id).maybeSingle();
    if (seatError) return reply({ error: seatError.message }, 500);
    let queuedForNextHand = false;
    if (!seat) {
      // A funded reservation is allowed to mark readiness now, but must not be
      // inserted into table_seats during an active hand. reserve_hand_start()
      // activates funded seats at the hand boundary before selecting participants.
      const { data: fundedRequest, error: fundedError } = await adminClient.from("join_requests")
        .select("id,status,requested_seat_no,allocated_chips,funded_at")
        .eq("table_id", body.tableId).eq("user_id", user.id)
        .in("status", ["funded","seated"])
        .order("funded_at", { ascending: false }).limit(1).maybeSingle();
      if (fundedError) return reply({ error: fundedError.message }, 500);
      if (!fundedRequest) return reply({ error: "管理者の参加承認とチップ配布が完了してから、ハンドに参加できます。" }, 403);
      // A previously approved player can have a historical "seated" request
      // after leaving (the seat row is intentionally deleted). Re-queue that
      // same funded allocation only after the player explicitly presses Ready.
      if (fundedRequest.status === "seated") {
        const { error: requeueError } = await adminClient.from("join_requests")
          .update({ status: "funded", decided_at: null })
          .eq("id", fundedRequest.id).eq("status", "seated");
        if (requeueError) return reply({ error: requeueError.message }, 500);
      }
      queuedForNextHand = true;
    }

    const { error } = await adminClient.from("hand_ready_players").upsert(
      { table_id: body.tableId, user_id: user.id }, { onConflict: "table_id,user_id" }
    );
    if (error) return reply({ error: error.message }, 500);
    const { count, error: countError } = await adminClient.from("hand_ready_players")
      .select("user_id", { count: "exact", head: true }).eq("table_id", body.tableId);
    if (countError) return reply({ error: countError.message }, 500);
    const { data: activeHand, error: activeHandError } = await adminClient.from("hands").select("id")
      .eq("table_id", body.tableId).in("status", ["dealing","preflop","flop","turn","river","showdown"])
      .is("ended_at", null).limit(1).maybeSingle();
    if (activeHandError) return reply({ error: activeHandError.message }, 500);
    return reply({ ok: true, readyCount: count ?? 0, shouldStart: (count ?? 0) >= 2 && !activeHand, handInProgress: !!activeHand, queuedForNextHand, message: queuedForNextHand ? "次のハンドから参加します。現在のハンドには途中参加しません。" : "参加準備ができました。" });
  }

  if (body.action === "start_hand") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    if (!isAdmin) {
      const { data: ready } = await adminClient.from("hand_ready_players").select("user_id")
        .eq("table_id", body.tableId).eq("user_id", user.id).maybeSingle();
      if (!ready) return reply({ error: "参加準備を完了したプレイヤーのみ開始できます。" }, 403);
    }
    // The SQL RPC locks the table row and reserves exactly one hand transactionally.
    const { data: reservation, error: reserveError } = await adminClient.rpc("reserve_hand_start", {
      p_table_id: body.tableId
    });
    if (reserveError) {
      // Two ready players can request the first hand at almost the same time.
      // The table lock lets only one reserve it; the other caller should join
      // that already-created hand instead of surfacing a false "no response" error.
      const { data: existingHand, error: existingHandError } = await adminClient.from("hands")
        .select("id,hand_no,status").eq("table_id", body.tableId)
        .in("status", ["dealing","preflop","flop","turn","river","showdown"])
        .is("ended_at", null).order("started_at", { ascending: false }).limit(1).maybeSingle();
      if (existingHandError) return reply({ error: existingHandError.message }, 500);
      if (existingHand) return reply({
        ok: true, alreadyStarted: true,
        hand: { id: existingHand.id, hand_no: existingHand.hand_no, status: existingHand.status },
        message: "ハンドはすでに開始されています。現在のハンドに同期します。"
      });
      return reply({ error: reserveError.message }, 409);
    }
    const reserved = Array.isArray(reservation) ? reservation[0] : reservation;
    if (!reserved?.hand_id || !Array.isArray(reserved.player_ids) || reserved.player_ids.length < 2) {
      return reply({ error: "ハンド開始に必要なプレイヤー情報を取得できません。" }, 500);
    }
    const ranks = ["A","K","Q","J","10","9","8","7","6","5","4","3","2"], suits = ["♠","♥","♦","♣"];
    const deck = suits.flatMap(s => ranks.map(r => r + s));
    for (let i = deck.length - 1; i > 0; i--) {
      const random = new Uint32Array(1); crypto.getRandomValues(random);
      const j = random[0] % (i + 1); [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const privateCards = reserved.player_ids.map((id: string) => ({ hand_id: reserved.hand_id, user_id: id, hole_cards: [deck.pop(), deck.pop()] }));
    const board = [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()];
    const { error: secretError } = await adminClient.from("hand_server_secrets").insert({
      hand_id: reserved.hand_id, deck, board_cards: board
    });
    if (secretError) {
      await adminClient.from("hands").update({ status: "cancelled", ended_at: new Date().toISOString() }).eq("id", reserved.hand_id);
      return reply({ error: secretError.message }, 500);
    }
    const { error: privateError } = await adminClient.from("hand_private_cards").insert(privateCards);
    if (privateError) {
      await adminClient.from("hands").update({ status: "cancelled", ended_at: new Date().toISOString() }).eq("id", reserved.hand_id);
      return reply({ error: privateError.message }, 500);
    }
    const { data: betting, error: bettingError } = await adminClient.rpc("initialize_hand_betting", { p_hand_id: reserved.hand_id });
    if (bettingError) {
      await adminClient.from("hands").update({ status: "cancelled", ended_at: new Date().toISOString() }).eq("id", reserved.hand_id);
      return reply({ error: bettingError.message }, 500);
    }
    const { error: deadlineError } = await adminClient.rpc("apply_table_turn_deadline", { p_hand_id: reserved.hand_id });
    if (deadlineError) return reply({ error: deadlineError.message }, 500);
    return reply({
      ok: true,
      hand: { id: reserved.hand_id, hand_no: reserved.hand_no, status: "preflop" },
      players: privateCards.length,
      message: "参加準備が揃ったため、ハンドを開始しました。"
    });
  }

  if (body.action === "extend_turn") {
    if (!body.handId) return reply({ error: "handId required" }, 400);
    const { data, error } = await userClient.rpc("extend_hand_turn", { p_hand_id: body.handId, p_user_id: user.id });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok:true, result:data });
  }

  if (body.action === "timeout_turn") {
    if (!body.handId) return reply({ error: "handId required" }, 400);
    if (!isAdmin) {
      const { data: participant } = await adminClient.from("hand_player_state").select("user_id")
        .eq("hand_id", body.handId).eq("user_id", user.id).maybeSingle();
      if (!participant) return reply({ error: "このハンドの参加者のみ時間切れ処理を実行できます。" }, 403);
    }
    const { data, error } = await adminClient.rpc("timeout_fold_hand_turn", { p_hand_id: body.handId });
    if (error) return reply({ error: error.message }, 409);
    const { error: deadlineError } = await adminClient.rpc("apply_table_turn_deadline", { p_hand_id: body.handId });
    if (deadlineError) return reply({ error: deadlineError.message }, 500);
    return reply({ ok:true, result:data });
  }

  if (body.action === "get_hand_positions") {
    if (!body.handId) return reply({ error: "handId required" }, 400);
    const { data: hand, error: handError } = await adminClient.from("hands")
      .select("id,table_id,status,actor_user_id").eq("id", body.handId).maybeSingle();
    if (handError || !hand) return reply({ error: handError?.message || "Hand not found" }, 404);
    if (!isAdmin) {
      const { data: participant, error: participantError } = await adminClient.from("hand_player_state")
        .select("user_id").eq("hand_id", body.handId).eq("user_id", user.id).maybeSingle();
      if (participantError) return reply({ error: participantError.message }, 500);
      if (!participant) return reply({ error: "このハンドの参加者のみ確認できます。" }, 403);
    }
    const [{ data: betting, error: bettingError }, { data: states, error: statesError }] = await Promise.all([
      adminClient.from("hand_betting_state").select("dealer_seat,small_blind,big_blind,current_bet,min_raise,actor_user_id").eq("hand_id", body.handId).maybeSingle(),
      adminClient.from("hand_player_state").select("user_id,seat_no,street_committed,total_committed,folded,all_in").eq("hand_id", body.handId).order("seat_no")
    ]);
    if (bettingError || statesError) return reply({ error: bettingError?.message || statesError?.message }, 500);
    const seatNumbers = (states ?? []).map((row: any) => Number(row.seat_no)).filter((n: number) => Number.isInteger(n)).sort((a: number,b: number) => a-b);
    const dealerSeat = Number(betting?.dealer_seat);
    const nextSeat = (from: number) => seatNumbers.filter((n: number) => n !== from)
      .sort((a: number,b: number) => ((a-from+9)%9)-((b-from+9)%9))[0] ?? null;
    let smallBlindSeat: number | null = null, bigBlindSeat: number | null = null;
    if (seatNumbers.length === 2) { smallBlindSeat = dealerSeat; bigBlindSeat = nextSeat(dealerSeat); }
    else if (seatNumbers.length >= 3) { smallBlindSeat = nextSeat(dealerSeat); bigBlindSeat = smallBlindSeat == null ? null : nextSeat(smallBlindSeat); }
    const playerBets=(states??[]).map((p:any)=>({user_id:p.user_id,seat_no:Number(p.seat_no),street_committed:Number(p.street_committed??0),total_committed:Number(p.total_committed??0),folded:!!p.folded,all_in:!!p.all_in}));
    const sidePots=buildSidePots(playerBets.map((p:any)=>({userId:p.user_id,committed:p.total_committed,folded:p.folded})));
    return reply({ ok: true, seatNumbers, dealerSeat, smallBlindSeat, bigBlindSeat, playerBets, sidePots, actorUserId: betting?.actor_user_id ?? hand.actor_user_id ?? null, betting: { current_bet: Number(betting?.current_bet ?? 0), min_raise: Number(betting?.min_raise ?? 200), actor_user_id: betting?.actor_user_id ?? hand.actor_user_id ?? null } });
  }

  if (body.action === "submit_action") {
    if (!body.handId || !["fold","check","call","bet","raise","all_in"].includes(body.pokerAction ?? "")) {
      return reply({ error: "handId and a valid pokerAction are required" }, 400);
    }
    const amount = body.raiseTo == null ? 0 : Number(body.raiseTo);
    if (!Number.isSafeInteger(amount) || amount < 0) return reply({ error: "Invalid raise amount" }, 400);
    const { data, error } = await userClient.rpc("submit_hand_action", {
      p_hand_id: body.handId, p_user_id: user.id, p_action: body.pokerAction, p_amount: amount
    });
    if (error) return reply({ error: error.message }, 400);
    const { error: deadlineError } = await adminClient.rpc("apply_table_turn_deadline", { p_hand_id: body.handId });
    if (deadlineError) return reply({ error: deadlineError.message }, 500);
    return reply({ ok: true, result: data });
  }

  if (body.action === "advance_street") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    if (!isAdmin) {
      const { data: seat } = await adminClient.from("table_seats").select("user_id")
        .eq("table_id", body.tableId).eq("user_id", user.id).maybeSingle();
      if (!seat) return reply({ error: "このテーブルの参加者のみ進行できます。" }, 403);
    }
    const { data: hand, error } = await adminClient.from("hands").select("id,status")
      .eq("table_id", body.tableId).in("status", ["preflop","flop","turn","river"])
      .is("ended_at", null).order("started_at", { ascending: false }).limit(1).maybeSingle();
    if (error) return reply({ error: error.message }, 500);
    if (!hand) return reply({ error: "進行中のハンドがありません。" }, 404);
    const { data, error: advanceError } = await adminClient.rpc("advance_hand_street", {
      p_hand_id: hand.id, p_expected_status: hand.status
    });
    if (advanceError) return reply({ error: advanceError.message }, 409);
    const { error: deadlineError } = await adminClient.rpc("apply_table_turn_deadline", { p_hand_id: hand.id });
    if (deadlineError) return reply({ error: deadlineError.message }, 500);
    return reply({ ok: true, ...data });
  }

  if (body.action === "settle_hand") {
    if (!body.handId) return reply({ error: "handId required" }, 400);
    const { data: hand, error: handError } = await adminClient.from("hands")
      .select("id,table_id,status,pot").eq("id",body.handId).maybeSingle();
    if (handError || !hand) return reply({ error: handError?.message || "Hand not found" }, 404);
    if (hand.status === "complete") {
      const { data: existingSettlement } = await adminClient.from("hand_settlements").select("payouts").eq("hand_id",hand.id).maybeSingle();
      return reply({ ok:true, handId:hand.id, alreadySettled:true, payouts:existingSettlement?.payouts ?? {} });
    }
    if (hand.status !== "showdown") return reply({ error: "Hand is not at showdown" }, 409);
    if (!isAdmin) {
      const { data: participant } = await adminClient.from("hand_player_state").select("user_id")
        .eq("hand_id", hand.id).eq("user_id", user.id).maybeSingle();
      if (!participant) return reply({ error: "このハンドの参加者のみ精算できます。" }, 403);
    }
    const { data: states, error: stateError } = await adminClient.from("hand_player_state")
      .select("user_id,seat_no,total_committed,folded").eq("hand_id",hand.id).order("seat_no");
    if (stateError || !states?.length) return reply({ error: stateError?.message || "Hand state missing" }, 500);
    const { data: cards, error: cardsError } = await adminClient.from("hand_private_cards")
      .select("user_id,hole_cards").eq("hand_id",hand.id);
    if (cardsError) return reply({ error: cardsError.message }, 500);
    const { data: secret, error: secretError } = await adminClient.from("hand_server_secrets")
      .select("board_cards").eq("hand_id",hand.id).single();
    if (secretError || !secret) return reply({ error: secretError?.message || "Deck missing" }, 500);
    const board = Array.isArray(secret.board_cards) ? secret.board_cards : [];
    const live = states.filter((p:any)=>!p.folded);
    if (!live.length) return reply({ error: "No eligible players" }, 500);
    const ranks: Record<string,any> = {};
    if (live.length > 1) {
      if (board.length !== 5) return reply({ error: "Community board is incomplete" }, 409);
      for (const p of live) {
        const hole = cards?.find((x:any)=>x.user_id===p.user_id)?.hole_cards;
        if (!Array.isArray(hole) || hole.length!==2) return reply({ error: "Player cards missing" }, 500);
        ranks[p.user_id] = evaluateBestHand([...hole,...board]);
      }
    }
    const bets = states.map((p:any)=>({userId:p.user_id,committed:Number(p.total_committed),folded:p.folded}));
    const refunds = uncalledRefunds(bets);
    const layers = buildSidePots(bets);
    const { data: tableSettings } = await adminClient.from("tables").select("rake_basis_points").eq("id",hand.table_id).maybeSingle();
    const rakeBps = Math.max(0,Math.min(1000,Number(tableSettings?.rake_basis_points ?? 500)));
    const netLayers = layers.map(layer=>({...layer,amount:Math.max(0,layer.amount-Math.floor(layer.amount*rakeBps/10000))}));
    let payouts:Record<string,number> = {};
    if (live.length===1) {
      const winner=live[0].user_id;
      payouts[winner]=netLayers.reduce((sum,p)=>sum+p.amount,0);
    } else {
      payouts=distributePotLayers(netLayers,ranks,states.map((p:any)=>p.user_id));
    }
    for (const [id,amount] of Object.entries(refunds)) payouts[id]=(payouts[id]||0)+amount;
    const { data: settlement, error: settlementError } = await adminClient.rpc("apply_hand_payouts", { p_hand_id: hand.id, p_payouts: payouts });
    if (settlementError) return reply({ error: settlementError.message },409);
    return reply({ ok:true, handId:hand.id, payouts, settlement, rake: Number(hand.pot||0)-Object.values(payouts).reduce((a,b)=>a+b,0), board });
  }

  if (body.action === "get_hand_result") {
    if (!body.tableId) return reply({ error: "tableId required" }, 400);
    const cutoff = new Date(Date.now() - 120000).toISOString();
    const { data: hand, error: handError } = await adminClient.from("hands")
      .select("id,table_id,hand_no,status,pot,community_cards,ended_at")
      .eq("table_id", body.tableId).eq("status", "complete").gte("ended_at", cutoff)
      .order("ended_at", { ascending: false }).limit(1).maybeSingle();
    if (handError) return reply({ error: handError.message }, 500);
    if (!hand) return reply({ ok: true, result: null });
    const { data: states, error: stateError } = await adminClient.from("hand_player_state")
      .select("user_id,seat_no,folded").eq("hand_id", hand.id).order("seat_no");
    if (stateError) return reply({ error: stateError.message }, 500);
    if (!(states ?? []).some((p: any) => p.user_id === user.id)) return reply({ ok: true, result: null });
    const [{ data: settlement, error: settlementError }, { data: cards, error: cardsError }] = await Promise.all([
      adminClient.from("hand_settlements").select("payouts").eq("hand_id", hand.id).maybeSingle(),
      adminClient.from("hand_private_cards").select("user_id,hole_cards").eq("hand_id", hand.id)
    ]);
    if (settlementError || cardsError) return reply({ error: settlementError?.message || cardsError?.message }, 500);
    const ids = (states ?? []).map((p: any) => p.user_id);
    const { data: profiles, error: profilesError } = await adminClient.from("profiles")
      .select("id,display_name").in("id", ids);
    if (profilesError) return reply({ error: profilesError.message }, 500);
    const payouts = settlement?.payouts && typeof settlement.payouts === "object" ? settlement.payouts : {};
    const players = (states ?? []).map((p: any) => {
      const payout = Number(payouts[p.user_id] ?? 0);
      const cardRow = (cards ?? []).find((c: any) => c.user_id === p.user_id);
      return {
        userId: p.user_id,
        displayName: (profiles ?? []).find((x: any) => x.id === p.user_id)?.display_name ?? "Player",
        folded: !!p.folded,
        cards: p.folded ? [] : (Array.isArray(cardRow?.hole_cards) ? cardRow.hole_cards : []),
        payout,
        result: p.folded ? "LOSE" : payout > 0 ? "WIN" : "LOSE"
      };
    });
    return reply({ ok: true, result: {
      handId: hand.id, handNo: hand.hand_no, pot: hand.pot,
      board: Array.isArray(hand.community_cards) ? hand.community_cards : [],
      players
    }});
  }

  if (body.action === "admin_view_hand_cards") {
    if (!isAdmin) return reply({ error: "Admin only" }, 403);
    let handQuery = adminClient.from("hands")
      .select("id,table_id,hand_no,status,pot,community_cards,started_at")
      .in("status", ["dealing","preflop","flop","turn","river","showdown"]).is("ended_at", null);
    if (body.handId) handQuery = handQuery.eq("id", body.handId);
    else if (body.tableId) handQuery = handQuery.eq("table_id", body.tableId);
    const { data: hand, error: handError } = await handQuery
      .order("started_at", { ascending: false }).limit(1).maybeSingle();
    if (handError) return reply({ error: handError.message }, 500);
    if (!hand) return reply({ ok: true, hand: null, message: "現在進行中のハンドはありません。" });
    const { data: cardRows, error: cardsError } = await adminClient.from("hand_private_cards")
      .select("user_id,hole_cards,profiles(display_name)").eq("hand_id", hand.id);
    if (cardsError) return reply({ error: cardsError.message }, 500);
    const { data: secret, error: secretError } = await adminClient.from("hand_server_secrets")
      .select("board_cards").eq("hand_id", hand.id).maybeSingle();
    if (secretError) return reply({ error: secretError.message }, 500);
    const { data: playerStates, error: playerStatesError } = await adminClient.from("hand_player_state")
      .select("user_id,folded").eq("hand_id", hand.id);
    if (playerStatesError) return reply({ error: playerStatesError.message }, 500);
    const players: any[] = (cardRows ?? []).map((row: any) => ({
      userId: row.user_id,
      displayName: row.profiles?.display_name ?? "Player",
      cards: Array.isArray(row.hole_cards) ? row.hole_cards : [],
      folded: !!(playerStates ?? []).find((state: any) => state.user_id === row.user_id)?.folded
    }));
    const board = Array.isArray(secret?.board_cards) ? secret.board_cards : [];
    let bestRank: any = null;
    if (board.length === 5) {
      for (const player of players) {
        if (player.folded || player.cards.length !== 2) continue;
        try {
          player.handRank = evaluateBestHand([...player.cards, ...board]);
          player.handLabel = player.handRank.label;
          if (!bestRank || compareHands(player.handRank, bestRank) > 0) bestRank = player.handRank;
        } catch (_error) { player.handRank = null; }
      }
      for (const player of players) {
        player.result = player.folded ? "LOSE" : !player.handRank ? "判定中" : compareHands(player.handRank, bestRank) === 0 ? "WIN" : "LOSE";
      }
    } else {
      for (const player of players) { player.result = "判定中"; player.handLabel = "カード待ち"; }
    }
    return reply({
      ok: true, hand: { id: hand.id, handNo: hand.hand_no, status: hand.status, pot: hand.pot },
      communityCards: Array.isArray(hand.community_cards) ? hand.community_cards : [],
      futureCommunityCards: board,
      players,
      message: "管理者専用の全カード・先読み・勝敗予測を表示しています。閲覧記録は保存していません。"
    });
  }

  if (body.action === "record_consent") {
    if (body.termsVersion !== "2026-12-23-v1" || body.accepted !== true) return reply({ error: "Explicit acceptance for the current terms version is required" }, 400);
    const { data, error } = await adminClient.from("terms_consents").upsert({ user_id: user.id, terms_version: body.termsVersion, accepted: true }, { onConflict: "user_id,terms_version" }).select().single();
    if (error) return reply({ error: error.message }, 500);
    return reply({ ok: true, consent: data });
  }

  return reply({ error: "Unsupported action" }, 400);
});
