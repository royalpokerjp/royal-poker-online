import 'react-native-url-polyfill/auto';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';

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
const gold = '#D8B65C';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('準備中…');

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

  async function redeemPendingInvite() {
    if (!supabase) return false;
    const pending = await SecureStore.getItemAsync('royal_pending_invite');
    if (!pending) return true;
    const { data, error } = await supabase.rpc('redeem_invitation', { p_code: pending });
    if (error || data !== true) {
      setMessage(error ? '招待コード確認エラー：' + error.message : '招待コードが無効か、使用済みです。管理者に確認してください。');
      return false;
    }
    await SecureStore.deleteItemAsync('royal_pending_invite');
    setInviteCode('');
    return true;
  }

  async function signIn() {
    if (!supabase) return setMessage('Supabase設定がありません。');
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (!error) await redeemPendingInvite();
    setBusy(false);
    setMessage(error ? 'ログイン失敗：' + error.message : 'ログインしました');
  }
  async function signUp() {
    if (!supabase) return setMessage('Supabase設定がありません。');
    if (password.length < 8) return setMessage('パスワードは8文字以上にしてください。');
    if (inviteCode.trim().length < 8) return setMessage('有効な招待コードを入力してください。');
    await SecureStore.setItemAsync('royal_pending_invite', inviteCode.trim().toUpperCase());
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { display_name: displayName.trim() || 'Player', invite_code: inviteCode.trim().toUpperCase() } } });
    if (!error && data.session) await redeemPendingInvite();
    if (error) await SecureStore.deleteItemAsync('royal_pending_invite');
    setBusy(false);
    setMessage(error ? '登録失敗：' + error.message : data.session ? '招待を確認しました。アカウントを作成しました。' : '確認メールを送信しました。認証後、同じ端末でログインしてください。');
  }
  async function createInvitation() {
    if (!supabase || profile?.role !== 'admin') return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage', {
      body: { action: 'create_invitation', inviteUses: 1 }
    });
    setBusy(false);
    if (error || !data?.code) {
      Alert.alert('招待コードを発行できません', error?.message ?? data?.error ?? '管理者設定を確認してください。');
      return;
    }
    Alert.alert('招待コードを発行しました', data.code + '\n\nこのコードは一度だけ表示されます。招待する相手に安全な方法で共有してください。');
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    setMessage(error ? error.message : 'ログアウトしました');
  }

  return <SafeAreaView style={s.safe}>
    <StatusBar barStyle="light-content" />
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.kicker}>PRIVATE TEXAS HOLD’EM</Text>
      <Text style={s.brand}>ROYAL <Text style={{color:gold}}>POKER</Text></Text>
      <Text style={s.tagline}>勝負を、気品あるテーブルで。</Text>
      <View style={s.panel}>
        <Text style={s.section}>ROYAL ACCOUNT</Text>
        {session ? <>
          <Text style={s.heading}>ログイン中</Text>
          <Text style={s.body}>{session.user.email}</Text>
          <Text style={s.role}>権限：{profile?.role ?? '確認中'}</Text>
          {profile?.role === 'admin' && <><Text style={s.admin}>ADMIN CONTROL</Text><TouchableOpacity style={s.secondary} disabled={busy} onPress={createInvitation}><Text style={s.secondaryText}>招待コードを発行</Text></TouchableOpacity></>}
          <TouchableOpacity style={s.button} onPress={signOut}><Text style={s.buttonText}>ログアウト</Text></TouchableOpacity>
        </> : <>
          <Text style={s.heading}>アカウント / ログイン</Text>
          <TextInput style={s.input} placeholder="メールアドレス" placeholderTextColor="#888" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail}/>
          <TextInput style={s.input} placeholder="パスワード" placeholderTextColor="#888" secureTextEntry value={password} onChangeText={setPassword}/>
          <TextInput style={s.input} placeholder="表示名（新規登録時）" placeholderTextColor="#888" value={displayName} onChangeText={setDisplayName}/>
          <TextInput style={s.input} placeholder="招待コード（新規登録時）" placeholderTextColor="#888" autoCapitalize="characters" value={inviteCode} onChangeText={setInviteCode}/>
          <TouchableOpacity style={s.button} disabled={busy} onPress={signIn}>{busy ? <ActivityIndicator color="#111"/> : <Text style={s.buttonText}>ログイン</Text>}</TouchableOpacity>
          <TouchableOpacity style={s.secondary} disabled={busy} onPress={signUp}><Text style={s.secondaryText}>新規登録</Text></TouchableOpacity>
        </>}
        <Text style={s.message}>{message}</Text>
      </View>
      <View style={s.panel}>
        <Text style={s.section}>TABLE 01</Text>
        <Text style={s.heading}>9 MAX · BLINDS 100 / 200</Text>
        <View style={s.table}><Text style={s.tableLabel}>ROYAL TABLE</Text><Text style={s.pot}>POT 300</Text><Text style={s.cards}>A♠　K♥　Q♣</Text><Text style={s.tableLabel}>オンライン対戦機能は開発中</Text></View>
      </View>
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
  footer:{color:'#8C8060',letterSpacing:4,textAlign:'center',fontSize:10,marginTop:8}
});
