const $=id=>document.getElementById(id);let seconds=30,extensions=5,timerId=null,active=false,stack=10000,pot=300;const suits=['♠','♥','♦','♣'],ranks=['A','K','Q','J','10','9','8','7','6','5','4','3','2'];function card(){return{s:suits[Math.floor(Math.random()*4)],r:ranks[Math.floor(Math.random()*ranks.length)]}}function cardEl(c){const d=document.createElement('span');d.className='card'+(['♥','♦'].includes(c.s)?' red':'');d.textContent=c.r+c.s;return d}function toast(t){const el=$('toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2400)}function renderCards(){const hole=$('yourCards');hole.replaceChildren(cardEl(card()),cardEl(card()));$('community').replaceChildren(...Array.from({length:5},()=>cardEl(card())))}function setActions(on){['foldBtn','callBtn','raiseBtn','allinBtn','extendBtn'].forEach(id=>$(id).disabled=!on);$('extendBtn').disabled=!on||extensions===0}function updateTimer(){$('timer').textContent=seconds;$('timerBar').style.width=(seconds/30*100)+'%';$('extensionCount').textContent=extensions}function startTimer(){clearInterval(timerId);seconds=30;updateTimer();timerId=setInterval(()=>{seconds--;updateTimer();if(seconds<=0){clearInterval(timerId);active=false;setActions(false);$('turnState').textContent='TIME OUT';$('handStatus').textContent='時間切れ（デモ）';toast('持ち時間が終了しました')}},1000)}function deal(){active=true;pot=300;$('pot').textContent=pot.toLocaleString();renderCards();$('turnState').textContent='YOUR TURN';$('handStatus').textContent='あなたのアクションです';$('raiseBox').hidden=true;setActions(true);startTimer()}function action(name){if(!active)return;clearInterval(timerId);active=false;setActions(false);$('turnState').textContent='WAITING';$('handStatus').textContent=name+' を選択しました（デモ）';$('raiseBox').hidden=true;toast(name+' を選択')}$('dealBtn').addEventListener('click',deal);$('foldBtn').addEventListener('click',()=>action('FOLD'));$('callBtn').addEventListener('click',()=>{stack=Math.max(0,stack-200);$('yourStack').textContent=stack.toLocaleString();$('pot').textContent=(pot+200).toLocaleString();action('CALL')});$('allinBtn').addEventListener('click',()=>{stack=0;$('yourStack').textContent='0';action('ALL-IN')});$('raiseBtn').addEventListener('click',()=>{$('raiseBox').hidden=!$('raiseBox').hidden});$('raiseRange').addEventListener('input',e=>$('raiseValue').textContent=Number(e.target.value).toLocaleString());$('confirmRaise').addEventListener('click',()=>{const n=Number($('raiseRange').value);stack=Math.max(0,stack-n);$('yourStack').textContent=stack.toLocaleString();$('pot').textContent=(pot+n).toLocaleString();action('RAISE '+n.toLocaleString())});$('extendBtn').addEventListener('click',()=>{if(!active||extensions<1)return;extensions--;seconds+=30;updateTimer();$('extendBtn').disabled=extensions===0;toast('持ち時間を30秒延長しました')});$('joinBtn').addEventListener('click',()=>toast('参加申請機能はサーバー接続後に有効になります'));$('rebuyBtn').addEventListener('click',()=>toast('リバイ申請機能はサーバー接続後に有効になります'));$('soundBtn').addEventListener('click',()=>toast('効果音は今後追加予定です'));if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));updateTimer();
let blinds={small:100,big:200};
$('saveBlindBtn').addEventListener('click',()=>{const small=Number($('smallBlindInput').value),big=Number($('bigBlindInput').value);if(!Number.isInteger(small)||!Number.isInteger(big)||small<1||big<=small){$('blindStatus').textContent='入力エラー：1以上の整数で、ビッグブラインドはスモールより大きくしてください。';return;}blinds={small,big};const label=small.toLocaleString()+' / '+big.toLocaleString();$('blindDisplay').textContent=label;$('rulesBlindDisplay').textContent=label;$('blindStatus').textContent='設定を画面に反映しました：'+label+'（デモ。サーバー保存は未接続）';toast('ブラインドを '+label+' に変更しました');});

(async function initRoyalAuth(){
  const status=$('authStatus'), profileLabel=$('authProfile'), signIn=$('signInBtn'), signUp=$('signUpBtn'), signOut=$('signOutBtn');
  const setStatus=(message)=>{status.textContent=message;};
  if(!window.supabase?.createClient || !window.ROYAL_POKER_SUPABASE_URL || !window.ROYAL_POKER_SUPABASE_PUBLISHABLE_KEY){
    setStatus('Supabase設定を読み込めません。ページを再読み込みしてください。'); return;
  }
  const client=window.supabase.createClient(window.ROYAL_POKER_SUPABASE_URL,window.ROYAL_POKER_SUPABASE_PUBLISHABLE_KEY);
  const refresh=async(session)=>{
    if(!session?.user){profileLabel.textContent='未ログイン';signIn.hidden=false;signUp.hidden=false;signOut.hidden=true;return;}
    signIn.hidden=true;signUp.hidden=true;signOut.hidden=false;
    const {data,error}=await client.from('profiles').select('display_name,role').eq('id',session.user.id).maybeSingle();
    if(error){profileLabel.textContent='ログイン中。プロフィール取得待ち：'+error.message;return;}
    profileLabel.textContent='ログイン中：'+(data?.display_name||session.user.email)+' / 権限：'+(data?.role||'未作成');
    setStatus('Supabaseにログインしています。');
  };
  signIn.addEventListener('click',async()=>{
    const email=$('authEmail').value.trim(),password=$('authPassword').value;
    if(!email||!password){setStatus('メールアドレスとパスワードを入力してください。');return;}
    signIn.disabled=true;setStatus('ログイン中…');
    const {data,error}=await client.auth.signInWithPassword({email,password});
    signIn.disabled=false;
    if(error){setStatus('ログインできません：'+error.message);return;}
    await refresh(data.session);
  });
  signUp.addEventListener('click',async()=>{
    const email=$('authEmail').value.trim(),password=$('authPassword').value,display_name=$('authDisplayName').value.trim()||'Player';
    if(!email||password.length<8){setStatus('メールアドレスと8文字以上のパスワードを入力してください。');return;}
    signUp.disabled=true;setStatus('アカウント作成中…');
    const {data,error}=await client.auth.signUp({email,password,options:{data:{display_name}}});
    signUp.disabled=false;
    if(error){setStatus('登録できません：'+error.message);return;}
    if(!data.session){setStatus('確認メールを送信しました。メール内のリンクで認証してからログインしてください。');return;}
    await refresh(data.session);
  });
  signOut.addEventListener('click',async()=>{const {error}=await client.auth.signOut();if(error){setStatus('ログアウトできません：'+error.message);return;}profileLabel.textContent='未ログイン';setStatus('ログアウトしました。');});
  const {data:{session}}=await client.auth.getSession();await refresh(session);
  client.auth.onAuthStateChange((_event,nextSession)=>{refresh(nextSession);});
})();
