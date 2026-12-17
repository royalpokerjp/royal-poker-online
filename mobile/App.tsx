import 'react-native-url-polyfill/auto';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';
import GameTableScreen from './GameTableScreen';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anon = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
const storage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key)
};
const supabase: SupabaseClient | null = url && anon ? createClient(url, anon, {
  auth: { storage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false }
}) : null;

type Profile = { display_name: string; role: 'player' | 'admin' };
type PokerTable = { id: string; name: string; status: 'waiting' | 'playing' | 'paused'; max_players: number; is_open: boolean; max_entry_chips: number; max_rebuy_chips: number };
type Seat = { user_id: string; seat_no: number; stack: number; profiles?: { display_name?: string } | null };
type SeatReservation = { id: string; table_id: string; user_id: string; requested_seat_no: number; requested_chips: number; status: 'queued' | 'funded'; allocated_chips?: number | null; profiles?: { display_name?: string } | null };
const gold = '#D8B65C';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('準備中…');
  const [tables, setTables] = useState<PokerTable[]>([]);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [reservations, setReservations] = useState<SeatReservation[]>([]);
  const [myReservation, setMyReservation] = useState<SeatReservation | null>(null);
  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const [joinChips, setJoinChips] = useState('10000');
  const [entryCapInput, setEntryCapInput] = useState('20000');
  const [rebuyCapInput, setRebuyCapInput] = useState('20000');
  const [rebuyChips, setRebuyChips] = useState('5000');
  const [liveState, setLiveState] = useState('接続待ち');
  const [showGame, setShowGame] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsLoading, setTermsLoading] = useState(false);
  const [termsAtBottom, setTermsAtBottom] = useState(false);

  useEffect(() => {
    if (!supabase) { setMessage('Supabase設定が必要です。'); return; }
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setMessage(error.message);
      setSession(data.session);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let alive = true;
    async function loadProfile() {
      if (!supabase || !session?.user) { setProfile(null); return; }
      const { data, error } = await supabase.from('profiles').select('display_name,role').eq('id', session.user.id).maybeSingle();
      if (!alive) return;
      if (error) { setMessage('プロフィール取得エラー：' + error.message); return; }
      setProfile(data as Profile | null);
      setMessage(data ? 'ログインしています' : 'プロフィールが見つかりません。管理者に確認してください。');
    }
    loadProfile();
    return () => { alive = false; };
  }, [session]);


  useEffect(() => {
    let alive = true;
    async function checkConsent() {
      setTermsAtBottom(false);
      if (!supabase || !session?.user) { setTermsAccepted(false); return; }
      setTermsLoading(true);
      const { data, error } = await supabase.from('terms_consents').select('id').eq('user_id', session.user.id).eq('terms_version', '2026-12-17-v1').eq('accepted', true).maybeSingle();
      if (alive) { setTermsAccepted(!error && !!data); setTermsLoading(false); }
    }
    checkConsent();
    return () => { alive = false; };
  }, [session]);

  async function acceptTerms() {
    if (!supabase) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage', { body: { action: 'record_consent', termsVersion: '2026-12-17-v1', accepted: true } });
    setBusy(false);
    if (error || data?.error) { Alert.alert('同意を保存できません', error?.message ?? data?.error); return; }
    setTermsAccepted(true);
  }

  useEffect(() => {
    if (!supabase || !session?.user || !profile || !termsAccepted) {
      setTables([]); setSeats([]); setSelectedTable(null); return;
    }
    let active = true;
    let channel: any = null;
    async function loadSeats(tableId: string) {
      const { data, error } = await supabase!.from('table_seats')
        .select('user_id,seat_no,stack,profiles(display_name)')
        .eq('table_id', tableId).order('seat_no');
      if (!active) return;
      if (error) { setLiveState('座席取得エラー：' + error.message); return; }
      setSeats((data ?? []) as unknown as Seat[]);
      const { data: rq } = await supabase!.from('join_requests').select('id,table_id,user_id,requested_seat_no,requested_chips,status,allocated_chips,profiles(display_name)').eq('table_id', tableId).in('status', ['queued','funded']).order('requested_at');
      if (!active) return;
      const pending = (rq ?? []) as unknown as SeatReservation[];
      if (profile?.role === 'admin') setReservations(pending);
      setMyReservation(pending.find(r => r.user_id === session!.user.id) ?? null);
    }
    async function loadLobby() {
      const { data: access, error: accessError } = await supabase!.rpc('has_app_access');
      if (!active) return;
      if (accessError || access !== true) { setLiveState('招待の有効化を確認できません'); return; }
      const { data, error } = await supabase!.from('tables').select('id,name,status,max_players,is_open,max_entry_chips,max_rebuy_chips').order('created_at');
      if (!active) return;
      if (error) { setLiveState('ロビー取得エラー：' + error.message); return; }
      const allTables = (data ?? []) as PokerTable[];
      const list = profile?.role === 'admin' ? allTables : allTables.filter(t => t.is_open);
      setTables(list);
      const chosen = selectedTable && list.some(t => t.id === selectedTable) ? selectedTable : list[0]?.id ?? null;
      if (chosen !== selectedTable) setSelectedTable(chosen);
      if (chosen) await loadSeats(chosen);
      setLiveState('リアルタイム接続中');
    }
    loadLobby();
    channel = supabase.channel('royal-lobby-' + session.user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables' }, () => { loadLobby(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_seats' }, () => {
        if (selectedTable) loadSeats(selectedTable); else loadLobby();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'join_requests' }, () => {
        if (selectedTable) loadSeats(selectedTable); else loadLobby();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hands' }, () => setLiveState('対戦テーブルに更新があります'))
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') setLiveState('リアルタイム接続中');
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setLiveState('通信を再接続中…');
      });
    return () => { active = false; if (channel) supabase!.removeChannel(channel); };
  }, [session, profile?.role, selectedTable, termsAccepted]);

  async function requestSeat(tableId: string, seatNo: number) {
    const chips = Number(joinChips);
    const cap = Number(tables.find(t => t.id === tableId)?.max_entry_chips ?? 50000);
    if (!Number.isInteger(chips) || chips < 5000 || chips > cap || chips % 5000 !== 0) { Alert.alert('参加チップ数', `このテーブルの参加上限は${cap.toLocaleString()}チップです。`); return; }
    if (!supabase) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage', { body: { action: 'request_join', tableId, seatNo, amount: chips } });
    setBusy(false);
    if (!error && !data?.error) setSelectedSeat(null);
    Alert.alert(error || data?.error ? '参加予約できません' : '参加予約を受け付けました',
      error?.message ?? data?.error ?? '現在のハンド終了後、選択したポジションで次のハンドから参加します。');
  }

  async function grantFreeChips(requestId: string) {
    if (!supabase || profile?.role !== 'admin') return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage', { body: { action: 'grant_free_chips', requestId, chips: reservations.find(r => r.id === requestId)?.requested_chips } });
    setBusy(false);
    if (error || data?.error) Alert.alert('チップを配布できません', error?.message ?? data?.error);
    else { Alert.alert('無料チップを配布しました', '申請されたチップ数を無料配布しました。次のハンド開始時に予約席へ参加します。'); if (selectedTable) { const { data: rq } = await supabase.from('join_requests').select('id,table_id,user_id,requested_seat_no,requested_chips,status,allocated_chips,profiles(display_name)').eq('table_id', selectedTable).in('status', ['queued','funded']).order('requested_at'); setReservations((rq ?? []) as unknown as SeatReservation[]); } }
  }

  async function requestRebuy(tableId: string) {
    const amount = Number(rebuyChips);
    const cap = Number(tables.find(t => t.id === tableId)?.max_rebuy_chips ?? 50000);
    if (!Number.isInteger(amount) || amount < 5000 || amount > cap || amount % 5000 !== 0) { Alert.alert('リバイ申請', `このテーブルのリバイ上限は${cap.toLocaleString()}チップです。`); return; }
    if (!supabase) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage', { body: { action: 'request_rebuy', tableId, amount } });
    setBusy(false);
    if (error || data?.error) Alert.alert('リバイ申請できません', error?.message ?? data?.error);
    else Alert.alert('リバイ申請を送信しました', `${amount.toLocaleString()}チップの申請を管理者に送りました。承認後に反映されます。`);
  }

  async function setTableOpen(tableId: string, isOpen: boolean) {
    if (!supabase || profile?.role !== 'admin') return;
    const entryCap = Number(entryCapInput), rebuyCap = Number(rebuyCapInput);
    if (isOpen && ![entryCap, rebuyCap].every(n => Number.isInteger(n) && n >= 5000 && n <= 50000 && n % 5000 === 0)) {
      Alert.alert('上限設定', '参加・リバイ上限は5,000〜50,000の5,000刻みで設定してください。'); return;
    }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage', { body: { action: 'set_table_open', tableId, isOpen, maxEntryChips: entryCap, maxRebuyChips: rebuyCap } });
    setBusy(false);
    if (error || data?.error) Alert.alert('変更できません', error?.message ?? data?.error);
    else Alert.alert(isOpen ? 'テーブルを公開しました' : 'クローズしました', isOpen ? `参加上限 ${entryCap.toLocaleString()} / リバイ上限 ${rebuyCap.toLocaleString()} チップ` : 'このテーブルは参加できません。');
  }

  async function leaveTable(tableId: string) {
    if (!supabase) return;
    Alert.alert('退席しますか？', '現在のチップ数を履歴に記録し、テーブル上のチップは消去します。', [
      { text: 'キャンセル', style: 'cancel' },
      { text: '退席する', style: 'destructive', onPress: async () => {
        setBusy(true);
        const { data, error } = await supabase!.functions.invoke('manage', { body: { action: 'leave_table', tableId } });
        setBusy(false);
        if (error || data?.error) Alert.alert('退席できません', error?.message ?? data?.error);
        else Alert.alert('退席しました', '退席時のチップ数を記録しました。');
      }}
    ]);
  }


  async function signIn() {
    if (!supabase) return setMessage('Supabase設定がありません。');
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    setMessage(error ? 'ログイン失敗：' + error.message : 'ログインしました');
  }
  async function signUp() {
    if (!supabase) return setMessage('Supabase設定がありません。');
    if (password.length < 8) return setMessage('パスワードは8文字以上にしてください。');
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { display_name: displayName.trim() || 'Player' } } });
    setBusy(false);
    setMessage(error ? '登録失敗：' + error.message : data.session ? '招待を確認しました。アカウントを作成しました。' : '招待を確認して登録しました。確認メールを認証後、ログインしてください。');
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    setMessage(error ? error.message : 'ログアウトしました');
  }


  if (session && profile && !termsAccepted) return <SafeAreaView style={s.safe}><StatusBar barStyle="light-content"/><ScrollView contentContainerStyle={s.page} onScroll={({nativeEvent}) => { const {contentOffset, layoutMeasurement, contentSize} = nativeEvent; if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 24) setTermsAtBottom(true); }} scrollEventThrottle={100}><Text style={s.brand}>ROYAL <Text style={{color:gold}}>POKER</Text></Text><View style={s.panel}><Text style={s.section}>利用目的・運営管理権限に関する確認</Text><Text style={s.heading}>初回利用規約への同意</Text><Text style={s.body}>本サービスは、テキサスホールデムに係る戦略的思考能力、確率論的判断能力及び意思決定能力の研鑽を目的とする非換金型の競技練習環境です。ゲーム内ポイントはゲーム進行にのみ用いられ、現金その他の財産的価値を有せず、換金・譲渡・売買・賞金との交換はできません。</Text><Text style={s.body}>金銭その他の財産上の利益を賭ける行為、利用者間での賭けの合意、賞金その他の経済的利益との連動を禁止します。利用者は適用法令及び公序良俗を遵守しなければなりません。</Text><Text style={s.body}>公平性・競技環境の健全性・不正行為の抑止及びシステム監査のため、運営管理者には全テーブルの進行状況、全参加者の非公開手札を含む配布カード、各ハンドの操作・ベット履歴及び勝率情報を閲覧する特別管理権限が付与されます。この権限は監査目的に限定され、勝敗の恣意的操作を認めるものではありません。</Text><Text style={s.body}>ログイン情報、ハンド・カード・アクション履歴、チップ増減、リバイ申請及び承認履歴、退席時残高、管理者による閲覧・設定変更履歴、同意日時及び規約バージョンを運営・不正防止・監査の目的で記録します。</Text><Text style={s.body}>退席時にはその時点のゲーム内ポイントを履歴として記録したうえでテーブル上から消去します。記録数量は返還・換金・再交付を請求する権利を生じさせません。不正操作、共謀、複数アカウントの不正利用その他公平性を毀損する行為は禁止されます。</Text><Text style={s.message}>規約バージョン：2026-12-17-v1。内容を確認し、同意する場合のみ次へ進んでください。</Text><Text style={s.message}>{termsAtBottom ? "規約の末尾まで確認しました。" : "同意するには、規約を最後までスクロールしてください。"}</Text><TouchableOpacity style={s.button} disabled={busy || termsLoading || !termsAtBottom} onPress={acceptTerms}><Text style={s.buttonText}>内容を確認し同意する</Text></TouchableOpacity><TouchableOpacity style={s.secondary} onPress={signOut}><Text style={s.secondaryText}>同意せずログアウト</Text></TouchableOpacity></View></ScrollView></SafeAreaView>;

  if (showGame && selectedTable) return <GameTableScreen tableName={tables.find(t => t.id === selectedTable)?.name ?? 'ROYAL TABLE 01'} onBack={() => setShowGame(false)} />;

  return <SafeAreaView style={s.safe}>
    <StatusBar barStyle="light-content" />
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.kicker}>OPEN TEXAS HOLD’EM</Text>
      <Text style={s.brand}>ROYAL <Text style={{color:gold}}>POKER</Text></Text>
      <Text style={s.tagline}>勝負を、気品あるテーブルで。</Text>
      <View style={s.panel}>
        <Text style={s.section}>ROYAL ACCOUNT</Text>
        {session ? <>
          <Text style={s.heading}>ログイン中</Text>
          <Text style={s.body}>{session.user.email}</Text>
          <Text style={s.role}>権限：{profile?.role ?? '確認中'}</Text>
          {profile?.role === 'admin' && <Text style={s.admin}>ADMIN CONTROL</Text>}
          <TouchableOpacity style={s.button} onPress={signOut}><Text style={s.buttonText}>ログアウト</Text></TouchableOpacity>
        </> : <>
          <Text style={s.heading}>アカウント / ログイン</Text>
          <TextInput style={s.input} placeholder="メールアドレス" placeholderTextColor="#888" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail}/>
          <TextInput style={s.input} placeholder="パスワード" placeholderTextColor="#888" secureTextEntry value={password} onChangeText={setPassword}/>
          <TextInput style={s.input} placeholder="表示名（新規登録時）" placeholderTextColor="#888" value={displayName} onChangeText={setDisplayName}/>

          <TouchableOpacity style={s.button} disabled={busy} onPress={signIn}>{busy ? <ActivityIndicator color="#111"/> : <Text style={s.buttonText}>ログイン</Text>}</TouchableOpacity>
          <TouchableOpacity style={s.secondary} disabled={busy} onPress={signUp}><Text style={s.secondaryText}>新規登録</Text></TouchableOpacity>
        </>}
        <Text style={s.message}>{message}</Text>
      </View>
      {session && profile && <View style={s.panel}>
        <Text style={s.section}>LIVE TABLE LOBBY</Text>
        <Text style={s.heading}>テーブル一覧</Text>
        <Text style={s.live}>{liveState}</Text>
        {tables.length === 0 ? <Text style={s.message}>{profile.role === 'admin' ? 'テーブルがありません。' : '現在オンラインのテーブルはありません。管理者が公開するまでお待ちください。'}</Text> : tables.map(table => <View key={table.id}>
          <TouchableOpacity style={[s.tableRow, selectedTable === table.id && s.tableRowActive]} onPress={() => { setSelectedTable(table.id); setSelectedSeat(null); setEntryCapInput(String(table.max_entry_chips ?? 50000)); setRebuyCapInput(String(table.max_rebuy_chips ?? 50000)); setJoinChips(String(Math.min(10000, table.max_entry_chips ?? 50000))); setRebuyChips(String(Math.min(5000, table.max_rebuy_chips ?? 50000))); }}>
            <View style={{flex:1}}><Text style={s.tableName}>{table.name}</Text><Text style={s.tableMeta}>{table.is_open ? 'オープン' : 'クローズ'} · {table.status === 'waiting' ? '待機中' : table.status === 'playing' ? '対戦中' : '一時停止'} · {table.max_players} MAX</Text><Text style={s.tableMeta}>参加上限 {Number(table.max_entry_chips ?? 50000).toLocaleString()} / リバイ上限 {Number(table.max_rebuy_chips ?? 50000).toLocaleString()}</Text></View>
            <Text style={s.seatCount}>{selectedTable === table.id ? seats.length : '—'}/{table.max_players}</Text>
          </TouchableOpacity>
          {profile.role === 'admin' && <View style={s.capPanel}><Text style={s.section}>TABLE CHIP LIMITS</Text><Text style={s.tableMeta}>参加チップ上限</Text><View style={s.chipChoices}>{[5000,10000,15000,20000,25000,30000,35000,40000,45000,50000].map(n=><TouchableOpacity key={'e'+n} onPress={()=>setEntryCapInput(String(n))} style={[s.chipChoice,Number(entryCapInput)===n&&s.seatSelected]}><Text style={s.secondaryText}>{n.toLocaleString()}</Text></TouchableOpacity>)}</View><Text style={s.tableMeta}>リバイチップ上限</Text><View style={s.chipChoices}>{[5000,10000,15000,20000,25000,30000,35000,40000,45000,50000].map(n=><TouchableOpacity key={'r'+n} onPress={()=>setRebuyCapInput(String(n))} style={[s.chipChoice,Number(rebuyCapInput)===n&&s.seatSelected]}><Text style={s.secondaryText}>{n.toLocaleString()}</Text></TouchableOpacity>)}</View><TouchableOpacity style={s.button} disabled={busy} onPress={()=>setTableOpen(table.id,!table.is_open)}><Text style={s.buttonText}>{table.is_open?'このテーブルをクローズ':'上限を保存してオンラインにする'}</Text></TouchableOpacity></View>}
        </View>)}
        {selectedTable && <>
          <Text style={s.section}>SEATS · REALTIME</Text>
          <View style={s.seatGrid}>{Array.from({length:tables.find(t=>t.id===selectedTable)?.max_players ?? 9},(_,i)=>{const seat=seats.find(x=>x.seat_no===i+1);return <TouchableOpacity key={i} disabled={!!seat || !tables.find(t=>t.id===selectedTable)?.is_open} onPress={()=>setSelectedSeat(i+1)} style={[s.seat,selectedSeat===i+1&&s.seatSelected,!!seat&&s.seatOccupied]}><Text style={s.seatNo}>SEAT {i+1}</Text><Text style={s.seatPlayer}>{seat?.profiles?.display_name ?? (selectedSeat===i+1?'選択中':'空席')}</Text><Text style={s.seatStack}>{seat ? Number(seat.stack).toLocaleString()+' chips' : '選択可能'}</Text></TouchableOpacity>;})}</View>
          {tables.find(t => t.id === selectedTable)?.is_open ? <><Text style={s.message}>参加チップ数を選択してください（このテーブルの上限 {Number(tables.find(t=>t.id===selectedTable)?.max_entry_chips ?? 50000).toLocaleString()}・5,000刻み）。管理者の承認後、次のハンド開始時に着席します。</Text><View style={s.chipChoices}>{[5000,10000,15000,20000,25000,30000,35000,40000,45000,50000].filter(n=>n<=Number(tables.find(t=>t.id===selectedTable)?.max_entry_chips ?? 50000)).map(n=><TouchableOpacity key={n} onPress={()=>setJoinChips(String(n))} style={[s.chipChoice,Number(joinChips)===n&&s.seatSelected]}><Text style={s.secondaryText}>{n.toLocaleString()}</Text></TouchableOpacity>)}</View><TouchableOpacity style={s.button} disabled={busy || selectedSeat===null} onPress={() => selectedSeat!==null && requestSeat(selectedTable,selectedSeat)}><Text style={s.buttonText}>{selectedSeat===null?'ポジションを選択':'SEAT '+selectedSeat+' で参加予約'}</Text></TouchableOpacity></> : <Text style={s.message}>このテーブルはオフラインです。管理者がオンラインにすると選択できます。</Text>}
          {myReservation && myReservation.table_id === selectedTable && <Text style={s.message}>予約状況：SEAT {myReservation.requested_seat_no} · {myReservation.status === 'funded' ? '無料チップ配布済み。次のハンドから参加します。' : '管理者の無料チップ配布待ち'}</Text>}
          {profile.role === 'admin' && reservations.filter(r => r.table_id === selectedTable).length > 0 && <View style={{marginTop:18}}><Text style={s.section}>SEAT RESERVATIONS · ADMIN</Text>{reservations.filter(r => r.table_id === selectedTable).map(r => <View key={r.id} style={s.tableRow}><View style={{flex:1}}><Text style={s.tableName}>{r.profiles?.display_name ?? 'Player'} · SEAT {r.requested_seat_no}</Text><Text style={s.tableMeta}>{r.status === 'funded' ? Number(r.allocated_chips ?? 0).toLocaleString()+' chips 配布済み' : '希望 '+Number(r.requested_chips).toLocaleString()+' chips · 無料配布の承認待ち'}</Text></View>{r.status === 'queued' && <TouchableOpacity style={s.button} disabled={busy} onPress={() => grantFreeChips(r.id)}><Text style={s.buttonText}>{Number(r.requested_chips).toLocaleString()} 無料配布を承認</Text></TouchableOpacity>}</View>)}</View>}
          <TouchableOpacity style={s.secondary} onPress={() => setShowGame(true)}><Text style={s.secondaryText}>ゲーム画面デザインを確認</Text></TouchableOpacity>
          {seats.some(x => x.user_id === session.user.id) && <View style={s.capPanel}><Text style={s.section}>REBUY REQUEST</Text><Text style={s.tableMeta}>リバイ額を選択（上限 {Number(tables.find(t=>t.id===selectedTable)?.max_rebuy_chips ?? 50000).toLocaleString()} チップ）</Text><View style={s.chipChoices}>{[5000,10000,15000,20000,25000,30000,35000,40000,45000,50000].filter(n=>n<=Number(tables.find(t=>t.id===selectedTable)?.max_rebuy_chips ?? 50000)).map(n=><TouchableOpacity key={'b'+n} onPress={()=>setRebuyChips(String(n))} style={[s.chipChoice,Number(rebuyChips)===n&&s.seatSelected]}><Text style={s.secondaryText}>{n.toLocaleString()}</Text></TouchableOpacity>)}</View><TouchableOpacity style={s.button} disabled={busy} onPress={()=>requestRebuy(selectedTable)}><Text style={s.buttonText}>リバイを申請する</Text></TouchableOpacity><TouchableOpacity style={s.secondary} disabled={busy} onPress={() => leaveTable(selectedTable)}><Text style={s.secondaryText}>退席する（チップを記録して消去）</Text></TouchableOpacity></View>}
        </>}
      </View>}
      {!session && <View style={s.panel}><Text style={s.section}>OPEN TABLE</Text><Text style={s.heading}>誰でもアカウント登録できます</Text><Text style={s.body}>テーブルは管理者がオンラインにした場合のみ参加できます。</Text></View>}
      <Text style={s.footer}>FREE PLAY CHIPS ONLY</Text>
    </ScrollView>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  safe:{flex:1,backgroundColor:'#080807'}, page:{padding:22,paddingTop:36,paddingBottom:60},
  kicker:{color:gold,letterSpacing:4,textAlign:'center',fontSize:11,fontWeight:'700'},
  brand:{color:'#F4E8C5',fontSize:38,letterSpacing:3,textAlign:'center',marginTop:18,fontWeight:'300'},
  tagline:{color:'#B9B4A8',textAlign:'center',marginTop:12,marginBottom:28,fontSize:14},
  panel:{backgroundColor:'#12120F',borderColor:'#393326',borderWidth:1,borderRadius:20,padding:20,marginBottom:18},
  section:{color:gold,letterSpacing:3,fontSize:11,fontWeight:'700',marginBottom:12},
  heading:{color:'#F4E8C5',fontSize:20,fontWeight:'700',marginBottom:12},
  body:{color:'#DDD',fontSize:15,marginBottom:10}, role:{color:gold,marginBottom:16},
  admin:{color:gold,fontWeight:'800',fontSize:18,marginBottom:16},
  input:{backgroundColor:'#080807',borderWidth:1,borderColor:'#6A5830',borderRadius:10,color:'#FFF',padding:14,marginTop:10},
  button:{backgroundColor:gold,borderRadius:10,padding:15,alignItems:'center',marginTop:14},
  buttonText:{color:'#111',fontWeight:'800'},secondary:{borderColor:gold,borderWidth:1,borderRadius:10,padding:14,alignItems:'center',marginTop:10},
  secondaryText:{color:gold,fontWeight:'700'},message:{color:'#AAA',fontSize:12,marginTop:14},
  table:{backgroundColor:'#064B3B',borderColor:gold,borderWidth:5,borderRadius:120,minHeight:230,alignItems:'center',justifyContent:'center',padding:20,marginTop:8},
  tableLabel:{color:'#D7C68F',letterSpacing:2,fontSize:11},pot:{color:'#FFF',fontSize:23,fontWeight:'800',marginTop:22},cards:{color:'#FFF',fontSize:21,marginVertical:20},
  live:{color:'#8BCB9B',fontSize:12,marginBottom:12},
  tableRow:{flexDirection:'row',alignItems:'center',backgroundColor:'#080807',borderColor:'#393326',borderWidth:1,borderRadius:12,padding:14,marginBottom:8},
  tableRowActive:{borderColor:gold},tableName:{color:'#F4E8C5',fontWeight:'700',fontSize:16},tableMeta:{color:'#AAA',fontSize:12,marginTop:4},seatCount:{color:gold,fontWeight:'800',fontSize:16},
  seatGrid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',marginTop:6},
  chipChoices:{flexDirection:'row',flexWrap:'wrap',gap:8,marginTop:10},capPanel:{backgroundColor:'#17160F',borderColor:'#51452B',borderWidth:1,borderRadius:12,padding:12,marginBottom:12},chipChoice:{width:'18%',minWidth:58,backgroundColor:'#080807',borderColor:'#51452B',borderWidth:1,borderRadius:8,padding:9,alignItems:'center'},
  seat:{width:'31.5%',backgroundColor:'#080807',borderColor:'#51452B',borderWidth:1,borderRadius:10,padding:8,marginBottom:8,minHeight:72}, seatSelected:{borderColor:gold,borderWidth:2,backgroundColor:'#292313'},seatOccupied:{opacity:0.55},
  seatNo:{color:gold,fontSize:9,letterSpacing:1},seatPlayer:{color:'#F4E8C5',fontSize:12,fontWeight:'700',marginTop:5},seatStack:{color:'#AAA',fontSize:10,marginTop:3},
  footer:{color:'#8C8060',letterSpacing:4,textAlign:'center',fontSize:10,marginTop:8}
});
