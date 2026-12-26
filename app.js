const $=id=>document.getElementById(id);
let seconds=20,extensions=5,timerId=null,active=false,stack=10000,pot=0,turnDuration=20,extensionDuration=20;
function makePlayingCard(card,faceUp=true){
  const el=document.createElement('span');
  if(!faceUp||!card){el.className='card back';el.setAttribute('aria-label','裏向きのカード');return el;}
  const match=String(card).match(/^(10|[2-9AJQK])([♠♥♦♣])$/);
  if(!match){el.className='card back';return el;}
  const rank=match[1],suit=match[2],red=suit==='♥'||suit==='♦';
  el.className='card playing-card'+(red?' red':'');
  el.setAttribute('aria-label',rank+suit);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 140');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
  const ink=red?'#b32632':'#171717';
  const corner=(x,y,rotate=false)=>{
    const g=document.createElementNS('http://www.w3.org/2000/svg','g');
    if(rotate)g.setAttribute('transform','translate(100 140) rotate(180)');
    const r=document.createElementNS('http://www.w3.org/2000/svg','text');
    r.setAttribute('x',String(x));r.setAttribute('y',String(y));r.setAttribute('text-anchor','middle');r.setAttribute('font-family','Georgia,serif');r.setAttribute('font-size','25');r.setAttribute('font-weight','700');r.setAttribute('fill',ink);r.textContent=rank;
    const s=document.createElementNS('http://www.w3.org/2000/svg','text');
    s.setAttribute('x',String(x));s.setAttribute('y',String(y+18));s.setAttribute('text-anchor','middle');s.setAttribute('font-size','18');s.setAttribute('fill',ink);s.textContent=suit;
    g.append(r,s);svg.appendChild(g);
  };
  corner(17,25);corner(17,25,true);
  const addSuit=(x,y,size=15)=>{
    const p=document.createElementNS('http://www.w3.org/2000/svg','text');
    p.setAttribute('x',String(x));p.setAttribute('y',String(y));p.setAttribute('text-anchor','middle');p.setAttribute('dominant-baseline','middle');p.setAttribute('font-family','Georgia,serif');p.setAttribute('font-size',String(size));p.setAttribute('fill',ink);p.textContent=suit;svg.appendChild(p);
  };
  if(rank==='A'){
    addSuit(50,72,48);
  }else if(['J','Q','K'].includes(rank)){
    const frame=document.createElementNS('http://www.w3.org/2000/svg','rect');
    frame.setAttribute('x','27');frame.setAttribute('y','25');frame.setAttribute('width','46');frame.setAttribute('height','90');frame.setAttribute('rx','5');frame.setAttribute('fill','#f1e4c8');frame.setAttribute('stroke','#b28a42');frame.setAttribute('stroke-width','2');svg.appendChild(frame);
    const head=document.createElementNS('http://www.w3.org/2000/svg','circle');head.setAttribute('cx','50');head.setAttribute('cy','53');head.setAttribute('r','12');head.setAttribute('fill','#e8c39a');head.setAttribute('stroke','#6b4c2b');head.setAttribute('stroke-width','2');svg.appendChild(head);
    const body=document.createElementNS('http://www.w3.org/2000/svg','path');body.setAttribute('d','M31 104 Q32 70 50 70 Q68 70 69 104 Z');body.setAttribute('fill',rank==='Q'?'#7e2532':rank==='K'?'#263d62':'#426044');body.setAttribute('stroke','#b28a42');body.setAttribute('stroke-width','3');svg.appendChild(body);
    const crown=document.createElementNS('http://www.w3.org/2000/svg','path');crown.setAttribute('d','M37 39 L33 27 L44 34 L50 23 L56 34 L67 27 L63 39 Z');crown.setAttribute('fill','#c7a04e');crown.setAttribute('stroke','#72501e');crown.setAttribute('stroke-width','1.5');svg.appendChild(crown);
    const center=document.createElementNS('http://www.w3.org/2000/svg','text');center.setAttribute('x','50');center.setAttribute('y','112');center.setAttribute('text-anchor','middle');center.setAttribute('font-size','13');center.setAttribute('font-weight','700');center.setAttribute('fill','#f5e6c7');center.textContent=suit;svg.appendChild(center);
  }else{
    const layouts={
      '2':[[50,43],[50,97]],
      '3':[[50,35],[50,70],[50,105]],
      '4':[[35,38],[65,38],[35,102],[65,102]],
      '5':[[35,35],[65,35],[50,70],[35,105],[65,105]],
      '6':[[35,30],[65,30],[35,70],[65,70],[35,110],[65,110]],
      '7':[[35,27],[65,27],[50,48],[35,70],[65,70],[35,113],[65,113]],
      '8':[[35,25],[65,25],[50,46],[35,65],[65,65],[50,94],[35,115],[65,115]],
      '9':[[35,25],[65,25],[35,48],[65,48],[50,70],[35,92],[65,92],[35,115],[65,115]],
      '10':[[35,22],[65,22],[35,45],[65,45],[50,58],[50,82],[35,95],[65,95],[35,118],[65,118]]
    };
    (layouts[rank]||[]).forEach(([x,y])=>addSuit(x,y,rank==='10'?13:16));
  }
  const ns='http://www.w3.org/2000/svg';
  const wrapper=document.createElement('span');wrapper.className='playing-card-art';wrapper.appendChild(svg);el.appendChild(wrapper);
  return el;
}
function showRoyalHandResult(result){
  let overlay=document.getElementById('handResultOverlay');
  if(!overlay){overlay=document.createElement('div');overlay.id='handResultOverlay';overlay.className='hand-result-overlay';document.body.appendChild(overlay);}
  overlay.replaceChildren();
  const dialog=document.createElement('section');dialog.className='hand-result-dialog';
  const close=document.createElement('button');close.type='button';close.className='hand-result-close';close.textContent='×';close.setAttribute('aria-label','閉じる');close.addEventListener('click',()=>{overlay.hidden=true;});
  const eyebrow=document.createElement('div');eyebrow.className='eyebrow';eyebrow.textContent='ROYAL POKER • RESULT';
  const title=document.createElement('h2');title.textContent='HAND #'+result.handNo+' 結果';
  const pot=document.createElement('p');pot.className='hand-result-pot';pot.textContent='POT '+Number(result.pot||0).toLocaleString();
  const boardTitle=document.createElement('div');boardTitle.className='hand-result-section-title';boardTitle.textContent='COMMUNITY CARDS';
  const board=document.createElement('div');board.className='hand-result-board';
  (result.board||[]).forEach(card=>board.appendChild(makePlayingCard(card,true)));
  const playersTitle=document.createElement('div');playersTitle.className='hand-result-section-title';playersTitle.textContent='PLAYERS';
  const players=document.createElement('div');players.className='hand-result-players';
  (result.players||[]).forEach(player=>{
    const row=document.createElement('div');row.className='hand-result-player'+(player.result==='WIN'?' is-winner':'');
    const identity=document.createElement('div');identity.className='hand-result-identity';
    const name=document.createElement('strong');name.textContent=player.displayName||'Player';
    const status=document.createElement('b');status.className='hand-result-status';status.textContent=player.result;
    identity.append(name,status);row.appendChild(identity);
    const cards=document.createElement('div');cards.className='hand-result-cards';
    if(player.folded){const hidden=document.createElement('span');hidden.className='hand-result-mucked';hidden.textContent='カード非公開';cards.appendChild(hidden);}
    else (player.cards||[]).forEach(card=>cards.appendChild(makePlayingCard(card,true)));
    const payout=document.createElement('small');payout.className='hand-result-payout';payout.textContent=Number(player.payout||0).toLocaleString()+' chips';
    row.append(cards,payout);players.appendChild(row);
  });
  dialog.append(close,eyebrow,title,pot,boardTitle,board,playersTitle,players);
  overlay.appendChild(dialog);overlay.hidden=false;
}
function toast(t){const el=$('toast');if(!el)return;el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2400)}
function setActions(on){['foldBtn','checkBtn','callBtn','raiseBtn','allinBtn','extendBtn','confirmRaise'].forEach(id=>{const e=$(id);if(e)e.disabled=!on});document.querySelectorAll('.quick-raise-btn,[data-raise-mult]').forEach(e=>{e.disabled=!on;});}
function updateTimer(){if($('timer'))$('timer').textContent=seconds===Infinity?'∞':seconds;if($('timerInline'))$('timerInline').textContent=seconds===Infinity?'∞':seconds;if($('timerBar'))$('timerBar').style.width=seconds===Infinity?'100%':typeof seconds==='number'?Math.max(0,Math.min(100,seconds/Math.max(1,turnDuration)*100))+'%':'0%';if($('extensionCount'))$('extensionCount').textContent=extensions}
let timeoutRequestInFlight=false,playerActionInFlight=false;
function startTimer(deadline){clearInterval(timerId);const tick=()=>{seconds=Math.max(0,Math.ceil((new Date(deadline).getTime()-Date.now())/1000));updateTimer();if(seconds<=0){clearInterval(timerId);setActions(false);if($('turnState'))$('turnState').textContent='TIME OUT';if(window.royalTimeoutTurn)window.royalTimeoutTurn();}};tick();if(seconds>0)timerId=setInterval(tick,500)}
async function submitServerAction(action,amount=0){
  if(playerActionInFlight)return;
  if(!window.royalPokerSubmitAction){toast('ログインしてテーブルに参加してください');return;}
  playerActionInFlight=true;clearInterval(timerId);seconds='—';updateTimer();setActions(false);
  if($('turnState'))$('turnState').textContent='ACTION PROCESSING';
  try{await window.royalPokerSubmitAction(action,amount);}
  catch(error){toast('操作エラー：'+(error?.message||String(error)));if(window.royalPokerRefreshHand)await window.royalPokerRefreshHand();}
  finally{playerActionInFlight=false;}
}
if($('foldBtn'))$('foldBtn').addEventListener('click',()=>submitServerAction('fold'));
if($('checkBtn'))$('checkBtn').addEventListener('click',()=>submitServerAction('check'));
if($('callBtn'))$('callBtn').addEventListener('click',()=>submitServerAction('call'));
if($('allinBtn'))$('allinBtn').addEventListener('click',()=>submitServerAction('all_in'));
if($('raiseBtn'))$('raiseBtn').addEventListener('click',()=>{$('raiseBox').hidden=!$('raiseBox').hidden});
if($('raiseRange'))$('raiseRange').addEventListener('input',e=>$('raiseValue').textContent=Number(e.target.value).toLocaleString());
if($('confirmRaise'))$('confirmRaise').addEventListener('click',()=>submitServerAction('raise',Number($('raiseRange').value)));
document.querySelectorAll('[data-raise-mult]').forEach(b=>b.addEventListener('click',()=>{const base=Number($('raiseRange').min||400);const v=Math.max(base,Math.ceil(base*Number(b.dataset.raiseMult)));$('raiseRange').value=String(v);$('raiseValue').textContent=v.toLocaleString();}));
document.querySelectorAll('.quick-raise-btn[data-mult]').forEach(b=>b.addEventListener('click',()=>{const range=$('raiseRange');const base=Number(range.min||400);const v=Math.max(base,Math.ceil(base*Number(b.dataset.mult)));range.value=String(v);$('raiseValue').textContent=v.toLocaleString();$('raiseBox').hidden=false;}));
/* Bottom navigation is handled once, by delegation after all panel functions are registered. */

$('accountQuickPanel')?.addEventListener('click',event=>{if(event.target.id==='accountQuickPanel')event.currentTarget.hidden=true;});
$('accountQuickPanel')?.querySelector('.account-quick-close')?.addEventListener('click',()=>{$('accountQuickPanel').hidden=true;});
$('accountQuickLogout')?.addEventListener('click',()=>{$('accountQuickPanel').hidden=true;$('signOutBtn')?.click();});
$('saveAccountNameBtn')?.addEventListener('click',async()=>{
  const input=$('accountDisplayName'),button=$('saveAccountNameBtn'),name=input.value.trim();
  if(name.length<1||name.length>20){$('accountNameStatus').textContent='表示名は1〜20文字で入力してください。';return;}
  button.disabled=true;$('accountNameStatus').textContent='保存しています…';
  try{
    const activeClient=window.royalPokerClient;
    if(!activeClient)throw new Error('ログイン情報を読み込めません。ページを再読み込みしてください。');
    const {data:authData,error:authError}=await activeClient.auth.getUser();
    if(authError||!authData?.user)throw new Error('ログイン状態を確認できません。再ログインしてください。');
    const {data:profile,error}=await activeClient.from('profiles').update({display_name:name}).eq('id',authData.user.id).select('display_name,role').single();
    if(error)throw new Error(error.message||'保存できませんでした');
    $('authProfile').textContent='ログイン中：'+profile.display_name+' / 権限：'+profile.role;
    $('accountQuickStatus').textContent=$('authProfile').textContent;
    $('accountNameStatus').textContent='表示名を保存しました。';
    document.querySelectorAll('[data-player-name]').forEach(el=>{el.textContent=profile.display_name;});
  }catch(error){$('accountNameStatus').textContent='保存できません：'+(error?.message||String(error));}
  finally{button.disabled=false;}
});
if($('profileMenuBtn'))$('profileMenuBtn').addEventListener('click',()=>{
 const panel=$('accountQuickPanel');
 if(!panel){setStatus('アカウント画面を読み込めません。再読み込みしてください。');return;}
 $('accountQuickStatus').textContent=$('authProfile')?.textContent||'ログイン状態を確認できません';
 const activeClient=window.royalPokerClient;
 if(activeClient){
   activeClient.auth.getUser().then(async({data})=>{
     if(!data?.user)return;
     const {data:profile}=await activeClient.from('profiles').select('display_name,role').eq('id',data.user.id).maybeSingle();
     if(profile?.display_name)$('accountDisplayName').value=profile.display_name;
     if(profile)$('accountQuickStatus').textContent='ログイン中：'+(profile.display_name||'Player')+' / 権限：'+(profile.role||'player');
   }).catch(()=>{});
 }
 $('accountNameStatus').textContent='';
 panel.hidden=false;
});

if($('extendBtn'))$('extendBtn').addEventListener('click',async()=>{if(!window.royalPokerExtendTurn){toast('ログインしてテーブルに参加してください');return}await window.royalPokerExtendTurn()});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
(async function initRoyalAuth(){
  if(!window.supabase?.createClient || !window.ROYAL_POKER_SUPABASE_URL || !window.ROYAL_POKER_SUPABASE_PUBLISHABLE_KEY){
    setStatus('Supabase設定を読み込めません。ページを再読み込みしてください。'); return;
  }
  const client=window.supabase.createClient(window.ROYAL_POKER_SUPABASE_URL,window.ROYAL_POKER_SUPABASE_PUBLISHABLE_KEY);
  window.royalPokerClient=client;
  const status=$('authStatus'), profileLabel=$('authProfile'), signIn=$('signInBtn'), signUp=$('signUpBtn'), signOut=$('signOutBtn');
  if(status)status.textContent='認証状態を確認しています…';
  const setStatus=(message)=>{if(status)status.textContent=message;};

  // Bind authentication controls immediately so later lobby setup cannot leave the login button inert.
  signIn.addEventListener('click',async()=>{
    const email=$('authEmail').value.trim(),password=$('authPassword').value;
    if(!email||!password){setStatus('メールアドレスとパスワードを入力してください。');return;}
    signIn.disabled=true;setStatus('ログイン中…');
    try{
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error)throw error;
      setStatus('ログインしました。アカウント情報を読み込んでいます…');
      if(data?.session)await refresh(data.session);
    }catch(error){setStatus('ログインできません：'+(error?.message||String(error)));}
    finally{signIn.disabled=false;}
  });
  signUp.addEventListener('click',async()=>{
    const email=$('authEmail').value.trim(),password=$('authPassword').value,display_name=$('authDisplayName').value.trim()||'Player';
    if(termsPanel.hidden){showTermsPanel();setStatus('登録前に規約全文を確認し、同意欄にチェックしてください。');return;}
    if(!termsCheckbox.checked){setStatus('規約全文を確認し、同意欄にチェックしてください。');return;}
    if(!email||password.length<8){setStatus('メールアドレスと8文字以上のパスワードを入力してください。');return;}
    signUp.disabled=true;setStatus('アカウント作成中…');
    try{
      const {data,error}=await client.auth.signUp({email,password,options:{emailRedirectTo:'https://royalpokerjp.github.io/royal-poker-online/',data:{display_name,royal_terms_version:TERMS_VERSION,royal_terms_accepted:true}}});
      if(error)throw error;
      if(!data.session){setStatus('確認メールを送信しました。メール認証後にログインしてください。');return;}
      await recordTermsConsent();
    }catch(error){setStatus('登録できません：'+(error?.message||String(error)));}
    finally{signUp.disabled=false;}
  });
  signOut.addEventListener('click',async()=>{const {error}=await client.auth.signOut();if(error){setStatus('ログアウトできません：'+error.message);return;}profileLabel.textContent='未ログイン';setStatus('ログアウトしました。');});
  window.addEventListener('error',event=>{if(status&&event.message)setStatus('画面エラー：'+event.message);});

  const adminCard=$('adminRequestsCard'), adminSettingsCard=$('adminSettingsCard'), adminTableCard=$('adminTableSettingsCard'), adminStatus=$('adminRequestsStatus'), adminList=$('adminRequestsList');
  let currentUser=null, realtimeChannel=null, tablesCache=[], currentHand=null, readyForCurrentHand=false, autoPlayEnabled=false, autoReadyInFlight=false, hasTermsConsent=false, isAdminUser=false, lastResultHandId=null, lastResultCheckAt=0;
  let currentSessionAccessToken=null, heartbeatTimer=null, handSyncTimer=null, lastCleanupAt=0, lastSeatRefreshAt=0;
  const TERMS_VERSION='2026-12-23-v1';
  let tableEntryRequested=false, approvedJoinTableId=null, seatedTableIdForUser=null;
  const setScreen=(screen)=>{
    const allowed=new Set(['login','lobby','table']);
    const next=allowed.has(screen)?screen:'login';
    document.body.dataset.screen=next;
    const visibility={
      hero:next==='login',
      authCard:next==='login',
      onlineLobby:next==='lobby',
      gameLayout:next==='table',
      gameBottomNav:next==='table'
    };
    const hero=document.querySelector('main > .hero');
    const auth=document.getElementById('authCard');
    const lobby=document.getElementById('onlineLobby');
    const game=document.querySelector('main > .game-layout');
    const nav=document.getElementById('gameBottomNav');
    if(hero)hero.hidden=!visibility.hero;
    if(auth)auth.hidden=!visibility.authCard;
    if(lobby)lobby.hidden=!visibility.onlineLobby;
    if(game)game.hidden=!visibility.gameLayout;
    if(nav)nav.hidden=!visibility.gameBottomNav;
    const adminLobbyTools=document.getElementById('adminLobbyTools');
    if(adminLobbyTools)adminLobbyTools.hidden=!(next==='lobby'&&isAdminUser);
    document.querySelectorAll('.admin-card').forEach(card=>{
      if(adminLobbyTools?.contains(card)||document.getElementById('tableMenuPanel')?.contains(card))return;
      card.hidden=true;
      card.classList.remove('screen-panel-open');
    });
    document.getElementById('tableMenuPanel')?.setAttribute('hidden','');
    document.getElementById('tableMenuBtn')?.setAttribute('aria-expanded','false');
  };
  setScreen('login');
  const termsPanel=$('termsConsentPanel'), termsCheckbox=$('termsConsentCheckbox');
  const showTermsPanel=()=>{termsPanel.hidden=false;termsPanel.scrollIntoView({behavior:'smooth',block:'center'});};
  const recordTermsConsent=async()=>{const button=$('acceptTermsBtn');if(!termsCheckbox.checked){setStatus('規約全文を確認し、同意欄にチェックしてください。');return false;}button.disabled=true;button.textContent='同意を確認しています…';setStatus('利用規約への同意状態を確認しています…');try{const {data:authResult,error:authLookupError}=await client.auth.getUser();if(authLookupError||!authResult?.user?.id)throw new Error('ログイン状態を確認できません。再ログインしてください。');const {data:existing,error:readError}=await client.from('terms_consents').select('id').eq('user_id',authResult.user.id).eq('terms_version',TERMS_VERSION).eq('accepted',true).maybeSingle();if(!readError&&existing){hasTermsConsent=true;termsPanel.hidden=true;setStatus('利用規約への同意は保存済みです。');await refresh(await client.auth.getSession().then(x=>x.data.session));return true;}button.textContent='同意を保存しています…';setStatus('利用規約への同意をSupabaseに保存しています…');const {data,error}=await client.functions.invoke('manage',{body:{action:'record_consent',termsVersion:TERMS_VERSION,accepted:true}});if(error||data?.error){setStatus('同意の保存を確認できませんでした。通信を確認して、もう一度お試しください。詳細：'+(data?.error||error?.message||'サーバーエラー'));return false;}hasTermsConsent=true;termsPanel.hidden=true;setStatus('規約への同意を保存しました。ROYAL POKERをご利用いただけます。');await refresh(await client.auth.getSession().then(x=>x.data.session));return true;}catch(error){setStatus('同意の保存を確認できませんでした。通信を確認して、もう一度お試しください。詳細：'+(error?.message||String(error)));return false;}finally{button.disabled=false;button.textContent='規約に同意して利用開始';}};
  $('acceptTermsBtn').addEventListener('click',recordTermsConsent);
  const tableSelect=$('onlineTableSelect'), seatList=$('onlineSeatList'), lobbyStatus=$('onlineLobbyStatus'), adminTableSelect=$('adminTableSelect'), adminQuickRequestsList=$('adminQuickRequestsList');
  const syncJoinButtonLabel=()=>{$('onlineJoinBtn').textContent=isAdminUser?'参加':(seatedTableIdForUser&&tableSelect.value===seatedTableIdForUser?'テーブルへ戻る':(approvedJoinTableId&&tableSelect.value===approvedJoinTableId?'参加':'この席に参加申請'));};
  const syncAdminTableForm=()=>{const t=tablesCache.find(x=>x.id===adminTableSelect.value);if(!t)return;$('adminTurnSecondsSelect').value=String(t.turn_seconds??20);$('adminExtensionSecondsSelect').value=String(t.extension_seconds??20);$('smallBlindInput').value=String(t.small_blind??100);$('bigBlindInput').value=String(t.big_blind??200);$('rakePercentInput').value=(Number(t.rake_basis_points??500)/100).toString();$('maxRebuyChipsSelect').value=String(t.max_rebuy_chips??20000);$('adminTableSettingsStatus').textContent=t.name+'：'+(t.is_open?'オンライン':'オフライン')+' / ブラインド '+t.small_blind+' / '+t.big_blind+' / レーキ '+(Number(t.rake_basis_points??500)/100)+'% / リバイ上限 '+Number(t.max_rebuy_chips??20000).toLocaleString()+' / 持ち時間 '+(Number(t.turn_seconds)===0?'無制限':t.turn_seconds+'秒')+' / 延長 '+(Number(t.extension_seconds)===-1?'無制限':t.extension_seconds+'秒');};
  const updateTableTimerLabels=(t)=>{if(!t)return;const blindLabel=Number(t.small_blind??100).toLocaleString()+' / '+Number(t.big_blind??200).toLocaleString();$('blindDisplay').textContent=blindLabel;$('rulesBlindDisplay').textContent=blindLabel;window.royalPokerSettings={smallBlind:Number(t.small_blind??100),bigBlind:Number(t.big_blind??200),rakeBasisPoints:Number(t.rake_basis_points??500)};turnDuration=Number(t.turn_seconds??20);extensionDuration=Number(t.extension_seconds??20);$('rulesTurnTime').textContent=turnDuration===0?'無制限':turnDuration+'秒';$('rulesExtensionTime').textContent=extensionDuration===-1?'無制限（そのターンの時間制限解除）':extensionDuration===0?'0秒（延長なし）':extensionDuration+'秒（最大5回）';$('timer').textContent=turnDuration===0?'∞':String(turnDuration);$('extendBtn').textContent=extensionDuration===-1?'無制限延長':extensionDuration===0?'延長なし':'+'+extensionDuration+'秒 延長';};
  const loadLobby=async()=>{
    await client.functions.invoke('manage',{body:{action:'cleanup_stale_seats'}}).catch(()=>{});
    const {data,error}=await client.from('tables').select('id,name,is_open,max_players,max_entry_chips,max_rebuy_chips,turn_seconds,extension_seconds,small_blind,big_blind,rake_basis_points,status').order('name');
    if(error){lobbyStatus.textContent='テーブル取得エラー：'+error.message;return;}
    tablesCache=data||[];
    const previous=tableSelect.value;tableSelect.replaceChildren();
    const adminPrevious=adminTableSelect.value;adminTableSelect.replaceChildren();
    tablesCache.forEach(t=>{const o=document.createElement('option');o.value=t.id;o.textContent=t.name+'（'+(t.is_open?'オンライン':'オフライン')+'）';adminTableSelect.appendChild(o);});
    if(adminPrevious&&[...adminTableSelect.options].some(o=>o.value===adminPrevious))adminTableSelect.value=adminPrevious;
    syncAdminTableForm();
    tablesCache.filter(t=>t.is_open).forEach(t=>{const o=document.createElement('option');o.value=t.id;o.textContent=t.name+'（上限 '+Number(t.max_entry_chips).toLocaleString()+'）';tableSelect.appendChild(o);});
    if(previous&&[...tableSelect.options].some(o=>o.value===previous))tableSelect.value=previous;
    if(!tableSelect.options.length){const o=document.createElement('option');o.value='';o.textContent='現在オープン中のテーブルはありません';tableSelect.appendChild(o);}
    // Restore a seated table first; otherwise surface an approved reservation as a direct Participate action.
    approvedJoinTableId=null;seatedTableIdForUser=null;
    if(currentUser){
      const {data:mySeats}=await client.from('table_seats').select('table_id').eq('user_id',currentUser.id).limit(1);
      const seatedTableId=mySeats?.[0]?.table_id;
      if(seatedTableId){
        const seatedTable=tablesCache.find(t=>t.id===seatedTableId);
        if(seatedTable?.is_open){
          seatedTableIdForUser=seatedTableId;
          if(!([...tableSelect.options].some(o=>o.value===seatedTableId))){const o=document.createElement('option');o.value=seatedTableId;o.textContent=seatedTable.name+'（着席中）';tableSelect.appendChild(o);}
          if([...tableSelect.options].some(o=>o.value===seatedTableId))tableSelect.value=seatedTableId;
        }else{seatedTableIdForUser=null;}
      } else if(!isAdminUser){
        const {data:approved}=await client.from('join_requests').select('table_id').eq('user_id',currentUser.id).in('status',['funded','seated']).order('funded_at',{ascending:false}).limit(1).maybeSingle();
        if(approved?.table_id){
          approvedJoinTableId=approved.table_id;
          if([...tableSelect.options].some(o=>o.value===approvedJoinTableId))tableSelect.value=approvedJoinTableId;
        }
      }
    }
    syncJoinButtonLabel();
    const selected=tablesCache.find(t=>t.id===tableSelect.value);
    if(selected){updateTableTimerLabels(selected);$('onlineJoinAmount').querySelectorAll('option').forEach(o=>o.disabled=Number(o.value)>Number(selected.max_entry_chips));$('rebuyAmount').querySelectorAll('option').forEach(o=>o.disabled=Number(o.value)>Number(selected.max_rebuy_chips));$('onlineSeatSelect').querySelectorAll('option').forEach(o=>o.disabled=Number(o.value)>Number(selected.max_players));}
    await loadSeats();
    await loadChipRecovery();
  };
  let currentRecoverySnapshot=null;
  const loadChipRecovery=async()=>{
    const panel=$('chipRecoveryPanel');if(!panel||!currentUser){if(panel)panel.hidden=true;return;}
    const {data,error}=await client.functions.invoke('manage',{body:{action:'get_chip_recovery'}});
    if(error||data?.error){panel.hidden=true;return;}
    currentRecoverySnapshot=data?.snapshot||null;
    panel.hidden=!currentRecoverySnapshot;
    $('normalLobbyJoinControls').hidden=!!currentRecoverySnapshot;
    if(!currentRecoverySnapshot)return;
    const tableName=currentRecoverySnapshot.tables?.name||'前回のテーブル';
    $('chipRecoveryInfo').textContent=tableName+' / 保存残高 '+Number(currentRecoverySnapshot.chips).toLocaleString()+' chips';
    $('requestChipRecoveryBtn').disabled=false;
    $('requestChipRecoveryBtn').textContent='参加';
    $('chipRecoveryStatus').textContent='前回のチップ残高で復帰します。';
  };
  $('requestChipRecoveryBtn').addEventListener('click',async()=>{
    if(!currentRecoverySnapshot)return;
    const snapshot=currentRecoverySnapshot;
    const button=$('requestChipRecoveryBtn');button.disabled=true;$('chipRecoveryStatus').textContent='席を復帰しています…';
    const {data,error}=await client.functions.invoke('manage',{body:{action:'resume_seat',tableId:snapshot.table_id}});
    if(error||data?.error){$('chipRecoveryStatus').textContent='復帰できません：'+(data?.error||error?.message||'サーバーエラー');button.disabled=false;return;}
    tableSelect.value=snapshot.table_id;seatedTableIdForUser=snapshot.table_id;tableEntryRequested=true;
    $('chipRecoveryPanel').hidden=true;$('normalLobbyJoinControls').hidden=false;
    await renderLiveHand();await loadSeats();setScreen('table');subscribeTable();
  });
  const showLatestHandResult=async(tableId)=>{
    if(!currentUser||!tableId||Date.now()-lastResultCheckAt<3500)return;
    lastResultCheckAt=Date.now();
    const {data,error}=await client.functions.invoke('manage',{body:{action:'get_hand_result',tableId}});
    if(error||data?.error||!data?.result)return;
    if(data.result.handId===lastResultHandId)return;
    lastResultHandId=data.result.handId;
    showRoyalHandResult(data.result);
  };
  let settlingHandId=null,displayedHoleCardsHandId=null,displayedHoleCards=[];
  const autoReadyNextHand=async(tableId)=>{
    if(autoReadyInFlight||!autoPlayEnabled||!tableEntryRequested||!currentUser)return;
    autoReadyInFlight=true;
    try{
      const {data:seat,error:seatError}=await client.from('table_seats').select('stack').eq('table_id',tableId).eq('user_id',currentUser.id).maybeSingle();
      if(seatError||!seat||Number(seat.stack)<=0)return;
      const {data,error}=await client.functions.invoke('manage',{body:{action:'player_ready',tableId}});
      if(error||data?.error)return;
      readyForCurrentHand=true;$('onlineReadyBtn').hidden=true;
      if(data.shouldStart){
        const started=await client.functions.invoke('manage',{body:{action:'start_hand',tableId}});
        if(started.error||started.data?.error){toast('次のハンド開始待機中：'+(started.data?.error||started.error?.message));return;}
        await renderLiveHand();
      }
    }catch(error){console.warn('auto-ready next hand failed',error);}
    finally{autoReadyInFlight=false;}
  };
  const renderLiveHandImpl=async()=>{
    const id=tableSelect.value;if(!id)return;
    updateTableTimerLabels(tablesCache.find(t=>t.id===id));
    const {data:hand,error:handError}=await client.from('hands').select('id,hand_no,status,community_cards,pot,actor_user_id,deadline_at')
      .eq('table_id',id).in('status',['dealing','preflop','flop','turn','river','showdown']).is('ended_at',null).order('started_at',{ascending:false}).limit(1).maybeSingle();
    if(handError){$('handStatus').textContent='ハンド同期エラー';toast('ハンド情報を更新できません：'+handError.message);return;}
    await showLatestHandResult(id);
    if(!hand){
      if(currentHand)readyForCurrentHand=false;
      currentHand=null;clearInterval(timerId);seconds=turnDuration===0?'∞':'—';updateTimer();setActions(false);
      $('turnState').textContent='WAITING';$('handStatus').textContent='テーブル待機中';
      $('onlineReadyBtn').hidden=readyForCurrentHand;$('onlineReadyBtn').disabled=false;$('onlineReadyBtn').textContent='ハンドに参加する';
      $('community').replaceChildren(...Array.from({length:5},()=>makePlayingCard(null,false)));
      $('extendBtn').hidden=true;await showLatestHandResult(id);
      if(autoPlayEnabled&&tableEntryRequested&&!autoReadyInFlight)void autoReadyNextHand(id);
      return;
    }
    currentHand=hand;readyForCurrentHand=false;$('onlineReadyBtn').hidden=true;
    $('handStatus').textContent='HAND #'+hand.hand_no+' / '+hand.status.toUpperCase();
    $('pot').textContent=Number(hand.pot||0).toLocaleString();
    $('community').replaceChildren(...Array.from({length:5},(_,i)=>{const c=hand.community_cards?.[i];return makePlayingCard(c,!!c);}));

    const [{data:ownState,error:statesError},{data:mine},{data:positions,error:positionsError}] = await Promise.all([
      client.from('hand_player_state').select('user_id,seat_no,folded,street_committed,extensions_used').eq('hand_id',hand.id).eq('user_id',currentUser?.id||'').maybeSingle(),
      client.from('hand_private_cards').select('hole_cards').eq('hand_id',hand.id).eq('user_id',currentUser?.id||'').maybeSingle(),
      client.functions.invoke('manage',{body:{action:'get_hand_positions',handId:hand.id}})
    ]);
    if(statesError||positionsError||positions?.error){
      $('turnState').textContent='SYNC ERROR';setActions(false);
      toast('対戦情報の同期に失敗しました：'+(positions?.error||positionsError?.message||statesError?.message));
      return;
    }
    const yourCards=$('yourCards');
    if(displayedHoleCardsHandId!==hand.id){displayedHoleCardsHandId=hand.id;displayedHoleCards=[];}
    if(Array.isArray(mine?.hole_cards)&&mine.hole_cards.length===2)displayedHoleCards=mine.hole_cards.slice(0,2);
    if(yourCards)yourCards.replaceChildren(...Array.from({length:2},(_,i)=>{const c=displayedHoleCards[i];return makePlayingCard(c,!!c);}));

    // Position labels sit directly beside player names; each seat also shows its current-street contribution.
    document.querySelectorAll('#tableSeats .seat-position-badge,#tableSeats .seat-bet-label').forEach(node=>node.remove());
    const positionData=positions?.data||{};
    const betting=positionData.betting||{};
    const roleBySeat=new Map();
    [[positionData.dealerSeat,'BTN'],[positionData.smallBlindSeat,'SB'],[positionData.bigBlindSeat,'BB']].forEach(([seatNo,role])=>{
      if(seatNo==null)return;
      const key=Number(seatNo),existing=roleBySeat.get(key);
      roleBySeat.set(key,existing?existing+'/'+role:role);
    });
    (positionData.playerBets||[]).forEach(player=>{
      const seatEl=document.querySelector('#tableSeats .seat[data-seat-no="'+Number(player.seat_no)+'"]');
      if(!seatEl)return;
      const nameLine=seatEl.querySelector('.seat-name-line');
      const role=roleBySeat.get(Number(player.seat_no));
      if(role&&nameLine){
        const badge=document.createElement('span');badge.className='seat-position-badge '+(role.includes('/')?'seat-position-both':'seat-position-'+role.toLowerCase());badge.textContent=role;
        badge.title=role.includes('/')?'ディーラーボタン／スモールブラインド':role==='BTN'?'ディーラーボタン':role==='SB'?'スモールブラインド':'ビッグブラインド';
        nameLine.appendChild(badge);
      }
      const bet=document.createElement('span');bet.className='seat-bet-label'+(player.user_id===currentUser?.id?' seat-bet-own':' seat-bet-opponent');bet.textContent=Number(player.street_committed||0).toLocaleString();
      if(player.folded)bet.textContent+=' / FOLD';
      const cards=seatEl.querySelector(player.user_id===currentUser?.id?'.hole':'.opponent-hole');
      if(cards){
        if(player.user_id===currentUser?.id)cards.before(bet);
        else cards.after(bet);
      }else seatEl.appendChild(bet);
    });
    // Show side pots only when unequal all-in contributions create multiple eligible layers.
    let sidePotBox=document.getElementById('sidePotBreakdown');
    if(!sidePotBox){sidePotBox=document.createElement('div');sidePotBox.id='sidePotBreakdown';sidePotBox.className='side-pot-breakdown';$('pot').parentElement.appendChild(sidePotBox);}
    sidePotBox.replaceChildren();
    (positionData.sidePots||[]).forEach((pot,index)=>{
      const line=document.createElement('span');line.textContent='SIDE POT '+(index+1)+'  '+Number(pot.amount).toLocaleString();sidePotBox.appendChild(line);
    });

    if(hand.status==='showdown'){
      clearInterval(timerId);setActions(false);$('turnState').textContent='SHOWDOWN';seconds='—';updateTimer();
      if(settlingHandId!==hand.id){
        settlingHandId=hand.id;
        const {data:settlement,error:settlementError}=await client.functions.invoke('manage',{body:{action:'settle_hand',handId:hand.id}});
        settlingHandId=null;
        if(settlementError||settlement?.error){
          const message=settlement?.error||settlementError?.message||'再読み込みしてください';
          if(/already settled|すでに精算/i.test(message)){renderLiveHandAgain=true;return;}
          else{$('handStatus').textContent='精算待機中';toast('精算を完了できません：'+message);}
        }else{
          toast('ハンド精算完了');
          renderLiveHandAgain=true;return;
        }
      }
      return;
    }

    const myState=ownState;
    const actorId=betting?.actor_user_id||positionData.actorUserId||hand.actor_user_id;
    const myTurn=!!myState&&!myState.folded&&actorId===currentUser?.id;
    $('turnState').textContent=myTurn?'YOUR TURN':myState?.folded?'FOLDED':'WAITING';
    setActions(myTurn);
    // The countdown is visible to every seated player, not only the player whose turn it is.
    if(turnDuration===0){clearInterval(timerId);seconds=Infinity;updateTimer();}
    else if(hand.deadline_at){startTimer(hand.deadline_at);}
    else {clearInterval(timerId);seconds='—';updateTimer();if(myTurn)$('turnState').textContent='SYNCING TIMER';}
    const {data:mySeat}=await client.from('table_seats').select('stack').eq('table_id',id).eq('user_id',currentUser.id).maybeSingle();
    if(mySeat&&$('yourStack'))$('yourStack').textContent=Number(mySeat.stack).toLocaleString();
    if(myTurn){
      extensions=Math.max(0,5-Number(myState?.extensions_used||0));updateTimer();
      $('extendBtn').hidden=turnDuration===0||extensionDuration===0;
      $('extendBtn').disabled=turnDuration===0||extensionDuration===0||extensions<=0||(extensionDuration===-1&&!hand.deadline_at);
      $('extendBtn').textContent=extensionDuration===-1?'無制限延長':'+'+extensionDuration+'秒 延長';
      const callAmount=Math.max(0,Number(betting?.current_bet||0)-Number(myState?.street_committed||0));
      $('callAmount').textContent=callAmount.toLocaleString();
      $('checkBtn').disabled=callAmount>0;
      $('callBtn').disabled=callAmount<=0;
      const range=$('raiseRange'),minimum=Number(betting?.current_bet||0)+Number(betting?.min_raise||200);
      range.min=String(minimum);range.max=String(Math.max(minimum,Number(mySeat?.stack||0)+Number(myState?.street_committed||0)));
      range.value=String(minimum);$('raiseValue').textContent=minimum.toLocaleString();
    }else{$('extendBtn').hidden=true;}
  };
  let renderLiveHandPromise=null,renderLiveHandAgain=false;
  const renderLiveHand=async()=>{
    if(renderLiveHandPromise){renderLiveHandAgain=true;return renderLiveHandPromise;}
    renderLiveHandPromise=(async()=>{do{renderLiveHandAgain=false;await renderLiveHandImpl();}while(renderLiveHandAgain);})();
    try{return await renderLiveHandPromise;}finally{renderLiveHandPromise=null;}
  };
  const refreshSeatPicker=async(tableId, maxPlayers=9)=>{
    const picker=$('onlineSeatSelect');
    if(!picker||!tableId)return;
    const previous=Number(picker.value);
    picker.disabled=true;
    try{
      const [{data:seatRows,error:seatError},{data:requests,error:requestError}]=await Promise.all([
        client.from('table_seats').select('seat_no,user_id').eq('table_id',tableId),
        client.from('join_requests').select('requested_seat_no').eq('table_id',tableId).in('status',['pending','queued','funded'])
      ]);
      if(seatError)throw seatError;
      if(requestError)throw requestError;
      const occupied=new Set((seatRows||[]).filter(s=>s.user_id!==currentUser?.id).map(s=>Number(s.seat_no)));
      const reserved=new Set((requests||[]).map(r=>Number(r.requested_seat_no)));
      let firstAvailable=null;
      [...picker.options].forEach(option=>{
        const n=Number(option.value);
        const outside=n>Number(maxPlayers);
        const taken=occupied.has(n);
        const held=reserved.has(n);
        option.disabled=outside||taken||held;
        option.textContent='Seat '+n+(outside?'（利用不可）':taken?'（使用中）':held?'（申請中）':'');
        if(!option.disabled&&firstAvailable===null)firstAvailable=n;
      });
      const selectedOption=[...picker.options].find(o=>Number(o.value)===previous&&!o.disabled);
      picker.value=String(selectedOption?previous:(firstAvailable??''));
      if(firstAvailable===null){
        picker.disabled=true;
        lobbyStatus.textContent='現在、選択できる空席がありません。';
      }else{
        picker.disabled=false;
      }
    }catch(error){
      picker.disabled=true;
      lobbyStatus.textContent='空席情報を取得できません：'+(error?.message||String(error))+'。更新して再度お試しください。';
    }
  };
  const loadSeatsImpl=async()=>{
    const id=tableSelect.value;seatList.replaceChildren();if(!id){if(currentUser)setScreen('lobby');return;}
    const selectedTable=tablesCache.find(t=>t.id===id);
    if(!selectedTable?.is_open){
      if($('playerCountDisplay'))$('playerCountDisplay').textContent='PLAYERS 0 / 9';
      if($('tableSeats'))$('tableSeats').replaceChildren();
      return;
    }
    const {data:seatRows,error}=await client.from('table_seats').select('seat_no,user_id,stack,presence_status,profiles(display_name)').eq('table_id',id).order('seat_no');
    if(error){lobbyStatus.textContent='着席状況取得エラー：'+error.message;return;}
    // Defensive display dedupe: one account must never occupy multiple visual seats.
    const seenUsers=new Set();
    const seats=(seatRows||[]).filter(s=>{if(!s?.user_id||seenUsers.has(s.user_id))return false;seenUsers.add(s.user_id);return true;});
    const occupied=new Map(seats.map(s=>[Number(s.seat_no),s]));
    await refreshSeatPicker(id,selectedTable.max_players||9);
    const mySeatNo=Number(seats.find(s=>s.user_id===currentUser?.id)?.seat_no||1);
    if($('playerCountDisplay'))$('playerCountDisplay').textContent='PLAYERS '+seats.length+' / 9';
    const tableSeats=$('tableSeats');
    if(tableSeats){
      tableSeats.replaceChildren();
      for(let n=1;n<=9;n++){
        const s=occupied.get(n), seat=document.createElement('div');
        const visualSeat=((n-mySeatNo+9)%9);seat.dataset.seatNo=String(n);seat.className='seat seat-pos-'+visualSeat+(s?'':' seat-empty');
        if(s){
          const name=s.profiles?.display_name||'Player';
          const avatar=document.createElement('span');avatar.className='avatar';avatar.textContent=Array.from(name)[0]||'P';seat.appendChild(avatar);
          const nameLine=document.createElement('span');nameLine.className='seat-name-line';const label=document.createElement('span');label.className='seat-name';label.dataset.playerName=name;label.textContent=s.user_id===currentUser?.id?'YOU':name;nameLine.appendChild(label);seat.appendChild(nameLine);
          if(s.presence_status==='away'){const away=document.createElement('span');away.className='seat-away';away.textContent='離席中';seat.appendChild(away);}
          const chips=document.createElement('span');chips.className='seat-stack';chips.textContent=Number(s.stack||0).toLocaleString();if(s.user_id===currentUser?.id)chips.id='yourStack';seat.appendChild(chips);
          if(s.user_id===currentUser?.id){const hole=document.createElement('div');hole.className='hole';hole.id='yourCards';const cachedCards=displayedHoleCardsHandId===currentHand?.id?displayedHoleCards:[];for(let k=0;k<2;k++){const card=makePlayingCard(cachedCards[k],!!cachedCards[k]);hole.appendChild(card);}seat.appendChild(hole);}else{const opponentHole=document.createElement('div');opponentHole.className='opponent-hole';for(let k=0;k<2;k++){const card=makePlayingCard(null,false);opponentHole.appendChild(card);}seat.appendChild(opponentHole);}
        }else{
          const label=document.createElement('span');label.className='seat-name';label.textContent='空席';seat.appendChild(label);
        }
        tableSeats.appendChild(seat);
      }
    }
    seats.forEach(s=>{const p=document.createElement('p');p.className='micro';p.textContent='Seat '+s.seat_no+'：'+(s.profiles?.display_name||'Player')+' / '+Number(s.stack).toLocaleString()+' chips';seatList.appendChild(p);});
    if(!seats.length){const p=document.createElement('p');p.className='micro';p.textContent='まだ着席プレイヤーはいません。';seatList.appendChild(p);}
    lobbyStatus.textContent='リアルタイム同期中';
    if(currentUser){const seated=seats.some(s=>s.user_id===currentUser.id);if(seated)seatedTableIdForUser=id;else if(seatedTableIdForUser===id)seatedTableIdForUser=null;/* A funded mid-hand joiner is intentionally not seated until the next hand boundary, but must stay on the table screen while queued. */setScreen(tableEntryRequested&&(seated||readyForCurrentHand)?'table':'lobby');}
    await renderLiveHand();
  };
  let loadSeatsPromise=null;
  const loadSeats=()=>{
    if(loadSeatsPromise)return loadSeatsPromise;
    loadSeatsPromise=loadSeatsImpl().finally(()=>{loadSeatsPromise=null;});
    return loadSeatsPromise;
  };
  const subscribeTable=()=>{
    if(realtimeChannel)client.removeChannel(realtimeChannel);
    if(!tableSelect.value)return;
    realtimeChannel=client.channel('royal-table-'+tableSelect.value)
      .on('postgres_changes',{event:'*',schema:'public',table:'table_seats',filter:'table_id=eq.'+tableSelect.value},loadSeats)
       .on('postgres_changes',{event:'*',schema:'public',table:'join_requests',filter:'user_id=eq.'+currentUser?.id},loadLobby)
       .on('postgres_changes',{event:'*',schema:'public',table:'hands',filter:'table_id=eq.'+tableSelect.value},()=>{loadSeats();renderLiveHand();})
      .subscribe();
  };
  $('onlineRefreshBtn').addEventListener('click',loadLobby);
  $('tableMenuBtn').addEventListener('click',()=>{const panel=$('tableMenuPanel'),open=panel.hidden;panel.hidden=!open;$('tableMenuBtn').setAttribute('aria-expanded',String(open));});
  $('topMenu').addEventListener('click',()=>{const panel=$('tableMenuPanel');panel.hidden=!panel.hidden;$('topMenu').setAttribute('aria-expanded',String(!panel.hidden));});
  $('adminApplicationsBtn').addEventListener('click',async()=>{$('adminToolsBody').hidden=false;$('adminQuickCards').hidden=true;$('adminQuickStatus').textContent='申請一覧を開いています。';await loadAdminRequests();});
  $('adminSettingsBtn').addEventListener('click',()=>{const panel=$('adminTableSettingsCard');if(!panel){$('adminQuickStatus').textContent='設定画面を読み込めません。ページを再読み込みしてください。';return;}/* The settings card lives inside the hidden lobby. Move it to body before showing it so the table screen can display the fixed overlay. */if(panel.parentElement!==document.body)document.body.appendChild(panel);const menu=$('tableMenuPanel');if(menu)menu.hidden=true;$('tableMenuBtn')?.setAttribute('aria-expanded','false');$('topMenu')?.setAttribute('aria-expanded','false');panel.hidden=false;panel.classList.add('screen-panel-open');syncAdminTableForm();window.setTimeout(()=>{panel.scrollIntoView({behavior:'smooth',block:'start'});$('adminTableSelect')?.focus({preventScroll:true});},80);});
  const closeAdminSettings=()=>{$('adminSettingsCard').classList.remove('screen-panel-open');$('adminTableSettingsCard').classList.remove('screen-panel-open');$('adminSettingsCard').hidden=true;$('adminTableSettingsCard').hidden=true;};
  $('adminSettingsCloseBtn').addEventListener('click',closeAdminSettings);
  $('adminTableSettingsCloseBtn').addEventListener('click',closeAdminSettings);
  $('adminGMBtn').addEventListener('click',()=>{$('adminToolsBody').hidden=false;$('adminQuickCards').hidden=!adminPeekVisible;});

  tableSelect.addEventListener('change',()=>{updateTableTimerLabels(tablesCache.find(t=>t.id===tableSelect.value));loadSeats();subscribeTable();});
  adminTableSelect.addEventListener('change',syncAdminTableForm);
  const saveTableOnlineState=async(isOpen,sourceButton=null)=>{
    const table=tablesCache.find(t=>t.id===adminTableSelect.value);
    const status=$('adminTableSettingsStatus');
    if(!isAdminUser){status.textContent='管理者権限が確認できません。再ログインしてください。';return;}
    if(!table){status.textContent='対象テーブルを選択してください。';return;}
    const turnSeconds=Number($('adminTurnSecondsSelect').value);
    const extensionSeconds=Number($('adminExtensionSecondsSelect').value);
    const smallBlind=Number($('smallBlindInput').value);
    const bigBlind=Number($('bigBlindInput').value);
    const rakePercent=Number($('rakePercentInput').value);
    const maxRebuyChips=Number($('maxRebuyChipsSelect').value);
    if(!Number.isSafeInteger(smallBlind)||!Number.isSafeInteger(bigBlind)||smallBlind<1||bigBlind<=smallBlind||!Number.isInteger(rakePercent)||rakePercent<0||rakePercent>10){status.textContent='ブラインド（SB＜BB）またはレーキ率（0〜10%）を確認してください。';return;}
    if(!Number.isSafeInteger(maxRebuyChips)||maxRebuyChips<5000||maxRebuyChips>50000||maxRebuyChips%5000!==0){status.textContent='リバイ上限は5,000〜50,000の5,000刻みで選択してください。';return;}
    if(![0,20,30,45,60].includes(turnSeconds)||![-1,0,5,10,20,30].includes(extensionSeconds)){status.textContent='持ち時間または延長時間の設定を確認してください。';return;}
    const btn=sourceButton||$('saveBlindBtn');
    if(!btn){status.textContent='保存ボタンを初期化できません。';return;}
    if(btn.disabled)return;
    btn.disabled=true;
    status.textContent='ブラインド・レーキ・リバイ上限を保存しています…';
    try{
      const {data,error}=await client.functions.invoke('manage',{body:{action:'set_table_open',tableId:table.id,isOpen,turnSeconds,extensionSeconds,smallBlind,bigBlind,rakeBasisPoints:Math.round(rakePercent*100),maxEntryChips:Number(table.max_entry_chips??50000),maxRebuyChips}});
      if(error||data?.error)throw new Error(data?.error||error?.message||'サーバーから応答がありません');
      if(!data?.ok||!data?.table)throw new Error('サーバーから保存完了の確認が返りませんでした。');
      await loadLobby();
      const saved=tablesCache.find(t=>t.id===table.id);
      if(!saved||saved.is_open!==isOpen)throw new Error('保存後の状態を再確認できませんでした。ページを再読み込みして状態を確認してください。');
      adminTableSelect.value=saved.id;
      syncAdminTableForm();
      status.textContent=table.name+'：ブラインド '+smallBlind+' / '+bigBlind+'、レーキ '+rakePercent+'%、リバイ上限 '+maxRebuyChips.toLocaleString()+' を保存しました。'+(isOpen?' テーブルはオンラインです。':' テーブルはオフラインです。');
    }catch(error){
      console.error('[ROYAL POKER] table settings save failed',error);
      status.textContent='保存できません：'+(error?.message||String(error))+'（設定は再確認してください）';
    }finally{btn.disabled=false;}
  };
  
  $('saveBlindBtn').addEventListener('click',()=>{const selected=tablesCache.find(t=>t.id===adminTableSelect.value);saveTableOnlineState(selected?.is_open===true,$('saveBlindBtn'));});
  $('adminOpenTableBtn').addEventListener('click',()=>saveTableOnlineState(true,$('adminOpenTableBtn')));
  $('adminCloseTableBtn').addEventListener('click',()=>saveTableOnlineState(false,$('adminCloseTableBtn')));
  $('leaveTableBtn').addEventListener('click',async()=>{
    if(!currentUser){lobbyStatus.textContent='退席するにはログインしてください。';return;}
    if(!tableSelect.value){lobbyStatus.textContent='テーブルを選択してください。';return;}
    if(!window.confirm('このテーブルから退席しますか？退席時のチップ数は記録され、テーブルから取り除かれます。'))return;
    const btn=$('leaveTableBtn');btn.disabled=true;
    const {data,error}=await client.functions.invoke('manage',{body:{action:'leave_table',tableId:tableSelect.value}});
    btn.disabled=false;
    if(error||data?.error){lobbyStatus.textContent='退席できません：'+(data?.error||error?.message);return;}
    lobbyStatus.textContent='退席しました。退席時チップ数を記録しました。';
    tableEntryRequested=false;seatedTableIdForUser=null;approvedJoinTableId=null;readyForCurrentHand=false;currentHand=null;clearInterval(timerId);seconds='—';setActions(false);setScreen('lobby');$('tableMenuPanel').hidden=true;$('tableMenuBtn').setAttribute('aria-expanded','false');
    // Refresh the authoritative seat/request state after leaving; never reuse the old in-memory seat id.
    await loadLobby();syncJoinButtonLabel();
  });

  const enterAndReady=async()=>{
    const tableId=tableSelect.value;
    if(!tableId){lobbyStatus.textContent='テーブルを選択してください。';return false;}
    tableEntryRequested=true;lobbyStatus.textContent='参加資格と席を確認しています…';
    const {data,error}=await client.functions.invoke('manage',{body:{action:'player_ready',tableId}});
    if(error||data?.error){lobbyStatus.textContent='参加できません：'+(data?.error||error?.message||'サーバー応答がありません。');return false;}
    readyForCurrentHand=true;autoPlayEnabled=true;
    setScreen('table');
    $('onlineReadyBtn').hidden=true;$('onlineReadyBtn').disabled=false;
    if(data.queuedForNextHand){lobbyStatus.textContent=data.message||'次のハンドから参加します。';toast('次のハンドから参加します。現在のハンドには参加しません。');}
    if(data.shouldStart){
      const started=await client.functions.invoke('manage',{body:{action:'start_hand',tableId}});
      if(started.error||started.data?.error){$('onlineReadyBtn').hidden=false;$('onlineReadyBtn').disabled=false;$('onlineReadyBtn').textContent='もう一度参加する';lobbyStatus.textContent='ハンド開始待機：'+(started.data?.error||started.error?.message);toast('開始処理を再試行できます。');return false;}
      await renderLiveHand();
    }
    await loadSeats();return true;
  };
  $('onlineJoinBtn').addEventListener('click',async()=>{
    const btn=$('onlineJoinBtn');
    if(btn.disabled)return;
    if(!currentUser){lobbyStatus.textContent='先にログインしてください。';return;}
    const selected=tablesCache.find(t=>t.id===tableSelect.value);
    if(!selected){lobbyStatus.textContent='テーブル一覧を更新してください。';return;}
    if(selected.is_open!==true){lobbyStatus.textContent='このテーブルはオフラインです。';return;}
    const amount=Number($('onlineJoinAmount').value),seatNo=Number($('onlineSeatSelect').value);
    btn.disabled=true;btn.textContent='処理中…';
    try{
      // Re-check the database before trusting the in-memory seat id. This prevents a previous
      // session's stale seatedTableIdForUser from skipping a fresh join request after exit.
      const {data:liveSeat,error:liveSeatError}=await client.from('table_seats').select('table_id').eq('user_id',currentUser.id).limit(1).maybeSingle();
      if(liveSeatError)throw new Error('現在の着席状態を確認できません：'+liveSeatError.message);
      seatedTableIdForUser=liveSeat?.table_id||null;
      if(seatedTableIdForUser===selected.id){
        // Existing seat: normal table entry. Chip recovery is handled only by the dedicated recovery panel.
        const entered=await enterAndReady();
        if(!entered)throw new Error(lobbyStatus.textContent||'テーブルへ戻れませんでした');
        return;
      }
      if(isAdminUser){
        const {data,error}=await client.functions.invoke('manage',{body:{action:'admin_direct_join',tableId:selected.id,seatNo,amount}});
        if(error||data?.error)throw new Error(data?.error||error?.message||'管理者参加に失敗しました');
        seatedTableIdForUser=selected.id;
        // Admin direct entry already creates the authoritative table_seats row.
        // Do not gate the admin's table screen on the player-ready queue.
        tableEntryRequested=true;
        setScreen('table');
        $('onlineReadyBtn').hidden=false;
        $('onlineReadyBtn').disabled=false;
        $('onlineReadyBtn').textContent='ハンドに参加する';
        lobbyStatus.textContent='管理者としてテーブルに参加しました。';
        await renderLiveHand();
        await loadSeats();
        return;
      }
      if(approvedJoinTableId===selected.id||seatedTableIdForUser===selected.id){
        const entered=await enterAndReady();
        if(!entered)return;
        return;
      }
      tableEntryRequested=true;lobbyStatus.textContent='参加申請を送信しています…';
      const {data,error}=await client.functions.invoke('manage',{body:{action:'request_join',tableId:selected.id,seatNo,amount}});
      if(error||data?.error)throw new Error(data?.message||data?.error||error?.message||'参加申請に失敗しました');
      if(data?.already_seated){seatedTableIdForUser=selected.id;await loadLobby();lobbyStatus.textContent=data.message||'すでに着席しています。';return;}
      lobbyStatus.textContent='参加申請を受け付けました（Seat '+Number(data?.request?.seat_no||seatNo)+'）。管理者のチップ配布をお待ちください。';
    }catch(error){tableEntryRequested=false;lobbyStatus.textContent='参加できません：'+(error?.message||String(error));}
    finally{btn.disabled=false;syncJoinButtonLabel();}
  });
  tableSelect.addEventListener('change',()=>{syncJoinButtonLabel();const selected=tablesCache.find(t=>t.id===tableSelect.value);if(selected)refreshSeatPicker(selected.id,selected.max_players||9);});
  window.royalPokerExtendTurn=async()=>{if(!currentHand)return;const {data,error}=await client.functions.invoke('manage',{body:{action:'extend_turn',handId:currentHand.id}});if(error||data?.error){toast('延長できません：'+(data?.error||error?.message));return;}extensions=Number(data.result.extensions_remaining);if(data.result.unlimited||!data.result.deadline_at){clearInterval(timerId);seconds=Infinity;setActions(true);$('extendBtn').disabled=true;}else startTimer(data.result.deadline_at);updateTimer();};
  window.royalTimeoutTurn=async()=>{
    if(!currentHand||timeoutRequestInFlight)return;
    timeoutRequestInFlight=true;
    const handId=currentHand.id;
    try{
      const {data,error}=await client.functions.invoke('manage',{body:{action:'timeout_turn',handId}});
      if(error||data?.error){
        // Another connected client or the server watchdog may have claimed the expired turn first.
        if(error?.status===409||/Turn has not expired|Hand is not active|status changed/i.test(data?.error||error?.message||'')){
          await renderLiveHand();return;
        }
        toast('時間切れ処理をサーバーで継続中：'+(data?.error||error?.message));
        window.setTimeout(()=>{if(currentHand?.id===handId)window.royalPokerRefreshHand?.();},2500);
        return;
      }
      if(data.result?.hand_complete){
        const settled=await client.functions.invoke('manage',{body:{action:'settle_hand',handId}});
        if(settled.error||settled.data?.error)toast('精算をサーバーで継続中：'+(settled.data?.error||settled.error?.message));
      }else if(data.result?.street_complete){
        let moved;
        for(let step=0;step<4;step++){
          moved=await client.functions.invoke('manage',{body:{action:'advance_street',tableId:tableSelect.value}});
          if(moved.error||moved.data?.error||moved.data?.status==='showdown'||moved.data?.betting?.next_actor)break;
        }
        if(moved?.data?.status==='showdown'){
          const settled=await client.functions.invoke('manage',{body:{action:'settle_hand',handId}});
          if(settled.error||settled.data?.error)toast('精算をサーバーで継続中：'+(settled.data?.error||settled.error?.message));
        }
      }
      await renderLiveHand();await loadSeats();
    }catch(error){toast('時間切れ処理を再同期中：'+(error?.message||String(error)));}
    finally{timeoutRequestInFlight=false;}
  };
  window.royalPokerRefreshHand=async()=>{await renderLiveHand();};
  window.royalPokerSubmitAction=async(pokerAction,raiseTo=0)=>{
    if(!currentUser||!currentHand){toast('進行中のハンドがありません');return;}
    setActions(false);
    const {data,error}=await client.functions.invoke('manage',{body:{action:'submit_action',handId:currentHand.id,pokerAction,raiseTo}});
    if(error||data?.error){toast('操作できません：'+(data?.error||error?.message));await renderLiveHand();return;}
    if($('raiseBox'))$('raiseBox').hidden=true;
    if(data.result?.street_complete){
      let progressed;
      for(let step=0;step<4;step++){
        progressed=await client.functions.invoke('manage',{body:{action:'advance_street',tableId:tableSelect.value}});
        if(progressed.error||progressed.data?.error)break;
        if(progressed.data?.status==='showdown'||progressed.data?.betting?.next_actor)break;
      }
      if(progressed?.error||progressed?.data?.error){toast('ラウンド進行待機：'+(progressed.data?.error||progressed.error?.message));}
      else if(progressed?.data?.status==='showdown'){
        const settled=await client.functions.invoke('manage',{body:{action:'settle_hand',handId:currentHand.id}});
        if(settled.error||settled.data?.error)toast('精算待機：'+(settled.data?.error||settled.error?.message));
        else toast('ショーダウン精算完了');
      } else toast('次のラウンドへ進みました');
    }
    if(data.result?.hand_complete&&data.result?.winner_by_fold){
      const settled=await client.functions.invoke('manage',{body:{action:'settle_hand',handId:currentHand.id}});
      if(settled.error||settled.data?.error)toast('精算待機：'+(settled.data?.error||settled.error?.message));
      else toast('フォールドにより勝者が決まりました');
    }
    await renderLiveHand();await loadSeats();
  };
  $('onlineReadyBtn').addEventListener('click',async()=>{
    const btn=$('onlineReadyBtn');
    if(!currentUser){toast('先にログインしてください。');return;}
    if(!tableSelect.value){toast('テーブルを選択してください。');return;}
    btn.disabled=true;btn.textContent='参加準備中…';
    const {data,error}=await client.functions.invoke('manage',{body:{action:'player_ready',tableId:tableSelect.value}});
    if(error||data?.error){btn.disabled=false;btn.textContent='ハンドに参加する';toast('参加できません：'+(data?.error||error?.message));return;}
    readyForCurrentHand=true;autoPlayEnabled=true;btn.hidden=true;
    if(data.shouldStart){
      const started=await client.functions.invoke('manage',{body:{action:'start_hand',tableId:tableSelect.value}});
      if(started.error||started.data?.error){btn.disabled=false;btn.textContent='もう一度参加する';toast('自動開始待機中：'+(started.data?.error||started.error?.message));}
      else {toast(started.data.message);await renderLiveHand();}
    } else {
      toast('参加準備完了。ほかのプレイヤーの準備を待っています。');
    }
  });
  const loadAdminRequests=async()=>{
    adminList.replaceChildren();adminQuickRequestsList.replaceChildren();adminStatus.textContent='申請を読み込み中…';$('adminQuickStatus').textContent='申請を読み込み中…';
    try{
    const result=await Promise.race([client.functions.invoke('manage',{body:{action:'admin_get_requests'}}),new Promise((_,reject)=>window.setTimeout(()=>reject(new Error('申請の取得がタイムアウトしました。通信状態を確認して再度更新してください。')),12000))]);
    const {data:requestData,error:requestError}=result;
    if(requestError||requestData?.error){const message='申請取得エラー：'+(requestData?.error||requestError?.message||'不明なエラー');adminStatus.textContent=message;$('adminQuickStatus').textContent=message;return;}
    const joins={data:requestData.joins||[]},rebuys={data:requestData.rebuys||[]};
    const addRow=(title,detail,actions)=>{
      for(const target of [adminList,adminQuickRequestsList]){
        const row=document.createElement('div');row.className='rule-row';
        const heading=document.createElement('strong');heading.textContent=title;row.appendChild(heading);
        const info=document.createElement('p');info.className='micro';info.textContent=detail;row.appendChild(info);
        const controls=document.createElement('div');controls.className='auth-actions';actions(controls);row.appendChild(controls);target.appendChild(row);
      }
    };
    (joins.data||[]).forEach(request=>addRow('参加申請：'+(request.profiles?.display_name||'Player'),(request.tables?.name||'テーブル')+' / Seat '+request.requested_seat_no+' / '+(request.status==='funded'?'チップ配布済み':'承認待ち'),controls=>{
      if(request.status==='funded'){const done=document.createElement('span');done.className='micro';done.textContent='次のハンド開始時に着席予定';controls.appendChild(done);return;}
      const amountLabel=document.createElement('label');amountLabel.className='micro';amountLabel.textContent='付与チップ数（申請 '+Number(request.requested_chips).toLocaleString()+'）';
      const amountInput=document.createElement('input');amountInput.type='number';amountInput.min='5000';amountInput.max='50000';amountInput.step='5000';amountInput.value=String(request.requested_chips);amountInput.setAttribute('aria-label','管理者が承認する付与チップ数');amountLabel.appendChild(amountInput);controls.appendChild(amountLabel);
      const grant=document.createElement('button');grant.className='gold-btn';grant.textContent='この金額で承認';
      grant.addEventListener('click',async()=>{const chips=Number(amountInput.value);if(!Number.isSafeInteger(chips)||chips<5000||chips>50000||chips%5000!==0){adminStatus.textContent='付与額は5,000〜50,000の5,000刻みで入力してください。';return;}grant.disabled=true;amountInput.disabled=true;const {data,error}=await client.functions.invoke('manage',{body:{action:'grant_free_chips',requestId:request.id,chips}});if(error||data?.error){adminStatus.textContent='承認できません：'+(data?.error||error?.message);grant.disabled=false;amountInput.disabled=false;return;}await loadAdminRequests();await loadLobby();});controls.appendChild(grant);
    }));
    (rebuys.data||[]).forEach(request=>addRow('リバイ申請：'+(request.profiles?.display_name||'Player'),'希望額 '+Number(request.amount).toLocaleString()+' chips',controls=>{
      const amountLabel=document.createElement('label');amountLabel.className='micro';amountLabel.textContent='承認するリバイ額';
      const amountInput=document.createElement('input');amountInput.type='number';amountInput.min='5000';amountInput.max='50000';amountInput.step='5000';amountInput.value=String(request.amount);amountInput.setAttribute('aria-label','管理者が承認するリバイ額');amountLabel.appendChild(amountInput);controls.appendChild(amountLabel);
      for(const accepted of [true,false]){const button=document.createElement('button');button.className=accepted?'gold-btn':'outline-btn';button.textContent=accepted?'この金額で承認':'拒否';
        button.addEventListener('click',async()=>{const approvedAmount=Number(amountInput.value);if(accepted&&(!Number.isSafeInteger(approvedAmount)||approvedAmount<5000||approvedAmount>50000||approvedAmount%5000!==0)){adminStatus.textContent='リバイ承認額は5,000〜50,000の5,000刻みで入力してください。';return;}button.disabled=true;amountInput.disabled=true;const {data,error}=await client.functions.invoke('manage',{body:{action:'decide_rebuy',requestId:request.id,accepted,approvedAmount:accepted?approvedAmount:null}});if(error||data?.error){adminStatus.textContent='処理できません：'+(data?.error||error?.message);button.disabled=false;amountInput.disabled=false;return;}await loadAdminRequests();await loadLobby();});controls.appendChild(button);}
    }));
    (requestData.recoveries||[]).forEach(request=>addRow('保存チップ復帰申請：'+(request.profiles?.display_name||'Player'),(request.tables?.name||'テーブル')+' / Seat '+request.seat_no+' / '+Number(request.chips).toLocaleString()+' chips',controls=>{
      for(const accepted of [true,false]){const button=document.createElement('button');button.className=accepted?'gold-btn':'outline-btn';button.textContent=accepted?'保存残高を復元':'拒否';
        button.addEventListener('click',async()=>{button.disabled=true;const {data,error}=await client.functions.invoke('manage',{body:{action:'decide_chip_recovery',snapshotId:request.id,accepted}});if(error||data?.error){adminStatus.textContent='処理できません：'+(data?.error||error?.message);button.disabled=false;return;}await loadAdminRequests();await loadLobby();});controls.appendChild(button);}
    }));
    adminStatus.textContent='参加申請 '+(joins.data||[]).length+'件 / リバイ申請 '+(rebuys.data||[]).length+'件 / チップ復帰 '+(requestData.recoveries||[]).length+'件';
    $('adminQuickStatus').textContent='参加 '+(joins.data||[]).length+'件 / リバイ '+(rebuys.data||[]).length+'件 / 復帰 '+(requestData.recoveries||[]).length+'件';
    }catch(error){const message='申請取得エラー：'+(error?.message||String(error));adminStatus.textContent=message;$('adminQuickStatus').textContent=message;console.error('[ROYAL POKER] loadAdminRequests failed',error);}
  };
  const loadAdminExitLogs=async()=>{
    const list=$('adminExitLogsList');
    const status=$('adminExitLogsStatus');
    if(!isAdminUser){status.textContent='管理者のみ確認できます。';list.replaceChildren();return;}
    list.replaceChildren();
    status.textContent='退席記録を読み込んでいます…';
    try{
      const result=await Promise.race([
        client.functions.invoke('manage',{body:{action:'admin_get_exit_logs'}}),
        new Promise((_,reject)=>window.setTimeout(()=>reject(new Error('退席記録の取得がタイムアウトしました。')),12000))
      ]);
      const {data,error}=result;
      if(error||data?.error)throw new Error(data?.error||error?.message||'取得できませんでした');
      const logs=data?.logs||[];
      if(!logs.length){status.textContent='退席記録はまだありません。';return;}
      logs.forEach(item=>{
        const row=document.createElement('div');row.className='rule-row admin-exit-log-row';
        const name=document.createElement('strong');name.textContent=item.profiles?.display_name||'Player';
        const details=document.createElement('p');details.className='micro';
        const exited=item.exited_at?new Date(item.exited_at):null;
        const time=exited&&!Number.isNaN(exited.getTime())?exited.toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'日時不明';
        details.textContent=(item.tables?.name||'テーブル')+' / 退席日時：'+time;
        const chips=document.createElement('b');chips.className='admin-exit-chips';
        chips.textContent=Number(item.chips_at_exit||0).toLocaleString('ja-JP')+' chips';
        row.append(name,details,chips);list.appendChild(row);
      });
      status.textContent='退席記録 '+logs.length+'件（新しい順・最大200件）';
    }catch(error){
      status.textContent='退席記録を取得できません：'+(error?.message||String(error));
    }
  };
  $('adminExitLogsBtn').addEventListener('click',async()=>{
    const list=$('adminExitLogsList');
    list.hidden=!list.hidden;
    if(!list.hidden)await loadAdminExitLogs();
  });
  $('refreshRequestsBtn').addEventListener('click',loadAdminRequests);
  $('adminQuickRefreshBtn').addEventListener('click',loadAdminRequests);
  $('adminToolsToggleBtn').addEventListener('click',()=>{const body=$('adminToolsBody');body.hidden=!body.hidden;});
  let adminPeekVisible=false;
  let adminPeekTimer=null;
  let adminPeekBusy=false;
  const clearAdminPeek=()=>{
    if(adminPeekTimer){clearInterval(adminPeekTimer);adminPeekTimer=null;}
    adminPeekVisible=false;
    $('adminQuickCards').hidden=true;
    $('adminQuickCards').replaceChildren();
    $('adminQuickStatus').textContent='GM OFF — カード確認を停止しています。';
    $('adminPeekToggleBtn').setAttribute('aria-pressed','false');
    $('adminPeekToggleBtn').classList.remove('is-on');
    $('adminPeekToggleLabel').textContent='GM OFF';
  };
  const refreshAdminPeek=async()=>{
    if(!adminPeekVisible||adminPeekBusy||!currentUser)return;
    adminPeekBusy=true;
    const {data,error}=await client.functions.invoke('manage',{body:{action:'admin_view_hand_cards',tableId:tableSelect.value||undefined}});
    adminPeekBusy=false;
    if(!adminPeekVisible)return;
    if(error||data?.error){$('adminQuickStatus').textContent='カード情報を更新できません：'+(data?.error||error?.message);return;}
    $('adminQuickCards').replaceChildren();
    if(!data.hand){$('adminQuickStatus').textContent=data.message||'進行中のハンドはありません。GM ONのまま待機中です。';return;}
    const line=(label,cards)=>{const p=document.createElement('p');p.className='micro';p.textContent=label+'：'+(Array.isArray(cards)&&cards.length?cards.join('　'):'なし');$('adminQuickCards').appendChild(p);};
    $('adminQuickStatus').textContent='GM ON — 自動更新中（2秒間隔）';
    line('ハンド情報','HAND #'+data.hand.handNo+' / '+data.hand.status+' / POT '+Number(data.hand.pot||0).toLocaleString());
    line('コミュニティカード',data.communityCards);
    line('先読みコミュニティ',data.futureCommunityCards);
    (data.players||[]).forEach((p,i)=>{
      const row=document.createElement('div');row.className='gm-player-result'+(p.result==='WIN'?' gm-win':'');
      const name=document.createElement('strong');name.textContent=p.displayName||('Player '+(i+1));
      const cards=document.createElement('span');cards.textContent=(p.cards||[]).join('　')||'カードなし';
      const result=document.createElement('b');result.className='gm-result-badge';result.textContent=p.result||'判定中';
      const hand=document.createElement('small');hand.textContent=p.handLabel||'';
      row.append(name,cards,result,hand);$('adminQuickCards').appendChild(row);
    });
    $('adminQuickCards').hidden=false;
  };
  $('adminPeekToggleBtn').addEventListener('click',async()=>{
    if(adminPeekVisible){clearAdminPeek();return;}
    if(!currentUser||!profileLabel.textContent.includes('権限：admin')){$('adminQuickStatus').textContent='GMは管理者アカウントのみ利用できます。';return;}
    adminPeekVisible=true;
    $('adminPeekToggleBtn').setAttribute('aria-pressed','true');
    $('adminPeekToggleBtn').classList.add('is-on');
    $('adminPeekToggleLabel').textContent='GM ON';
    $('adminQuickCards').hidden=false;
    $('adminQuickStatus').textContent='カード情報を取得中…';
    await refreshAdminPeek();
    if(adminPeekVisible&&!adminPeekTimer)adminPeekTimer=setInterval(refreshAdminPeek,2000);
  });
  const loadSettings=async()=>{
    const selected=tablesCache.find(t=>t.id===tableSelect.value)||tablesCache[0];
    if(!selected)return;
    updateTableTimerLabels(selected);
    const blindStatus=$('blindStatus');if(blindStatus)blindStatus.textContent='テーブル別設定：'+selected.name+' / '+selected.small_blind+' / '+selected.big_blind+' / レーキ '+(Number(selected.rake_basis_points??500)/100)+'%';
  };
const showGameDialog=(title,content)=>{
 let overlay=$('gameInfoOverlay');
 if(!overlay){overlay=document.createElement('div');overlay.id='gameInfoOverlay';document.body.appendChild(overlay);}
 overlay.className='game-info-overlay';
 // index.html contains an empty #gameInfoOverlay placeholder. Build its dialog
 // structure whenever it is empty or incomplete instead of assuming children exist.
 let dialog=overlay.querySelector('.game-info-dialog');
 let titleNode=overlay.querySelector('.game-info-title');
 let body=overlay.querySelector('.game-info-content');
 let closeButton=overlay.querySelector('.game-info-close');
 if(!dialog||!titleNode||!body||!closeButton){
   overlay.replaceChildren();
   dialog=document.createElement('section');dialog.className='game-info-dialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
   closeButton=document.createElement('button');closeButton.type='button';closeButton.className='game-info-close';closeButton.setAttribute('aria-label','閉じる');closeButton.textContent='×';
   titleNode=document.createElement('h2');titleNode.className='game-info-title';
   body=document.createElement('div');body.className='game-info-content';
   dialog.append(closeButton,titleNode,body);overlay.appendChild(dialog);
 }
 if(!overlay.dataset.dialogBound){
   overlay.dataset.dialogBound='true';
   overlay.addEventListener('click',event=>{if(event.target===overlay)overlay.hidden=true;});
   closeButton.addEventListener('click',()=>{overlay.hidden=true;});
 }
 titleNode.textContent=title;
 body.replaceChildren();
 if(typeof content==='string'){const p=document.createElement('p');p.textContent=content;body.appendChild(p);}
 else if(content instanceof Node){body.appendChild(content);}
 else {const p=document.createElement('p');p.textContent='表示する内容がありません。';body.appendChild(p);}
 overlay.hidden=false;
 return {overlay,body};
};
const showTableInfoDialog=async()=>{await loadSettings();const t=tablesCache.find(x=>x.id===tableSelect.value);if(!t){toast('テーブル情報を取得できません');return;}const box=document.createElement('div');box.className='game-info-list';const settings=window.royalPokerSettings||{};const rows=[['テーブル',t.name],['ブラインド',String(settings.smallBlind??100)+' / '+String(settings.bigBlind??200)],['レーキ',String(Number(settings.rakeBasisPoints??500)/100)+'%'],['持ち時間',Number(t.turn_seconds??20)===0?'無制限':Number(t.turn_seconds??20)+'秒'],['延長時間',Number(t.extension_seconds??20)===-1?'無制限':Number(t.extension_seconds??20)+'秒'],['参加人数',$('playerCountDisplay')?.textContent||'—']];rows.forEach(([k,v])=>{const row=document.createElement('div');row.className='game-info-row';const key=document.createElement('span');key.textContent=k;const value=document.createElement('strong');value.textContent=v;row.append(key,value);box.appendChild(row);});showGameDialog('テーブル情報',box);};
const showPlayersDialog=()=>{const box=document.createElement('div');box.className='game-info-list';const names=[...document.querySelectorAll('#tableSeats .seat:not(.seat-empty) .seat-name')].map(el=>el.dataset.playerName||el.textContent).filter(Boolean);if(!names.length){const p=document.createElement('p');p.textContent='現在参加しているプレイヤーはいません。';box.appendChild(p);}names.forEach((name,i)=>{const row=document.createElement('div');row.className='game-info-row';const n=document.createElement('span');n.textContent='PLAYER '+(i+1);const v=document.createElement('strong');v.textContent=name;row.append(n,v);box.appendChild(row);});showGameDialog('参加状況',box);};
const showStackHistoryDialog=async()=>{if(!currentUser?.id){toast('ログイン状態を確認してください');return;}const box=document.createElement('div');box.className='game-info-list';const p=document.createElement('p');p.textContent='スタック履歴を読み込んでいます…';box.appendChild(p);const {body}=showGameDialog('スタック履歴',box);const {data,error}=await client.from('table_exit_logs').select('chips_at_exit,exited_at,tables(name)').eq('user_id',currentUser.id).order('exited_at',{ascending:false}).limit(30);body.replaceChildren();if(error){const e=document.createElement('p');e.textContent='履歴を取得できません：'+error.message;body.appendChild(e);return;}if(!data?.length){const e=document.createElement('p');e.textContent='まだ退席時のスタック履歴はありません。';body.appendChild(e);return;}data.forEach(item=>{const row=document.createElement('div');row.className='game-info-row';const left=document.createElement('span');left.textContent=(item.tables?.name||'テーブル')+' / '+new Date(item.exited_at).toLocaleString('ja-JP');const right=document.createElement('strong');right.textContent=Number(item.chips_at_exit).toLocaleString()+' chips';row.append(left,right);body.appendChild(row);});};
const openRebuyDialog=async()=>{if(!currentUser?.id||!tableSelect?.value){toast('先にテーブルへ参加してください');return;}const rebuyTableId=tableSelect.value;const {data:seat,error}=await client.from('table_seats').select('stack').eq('table_id',rebuyTableId).eq('user_id',currentUser.id).maybeSingle();if(error||!seat){toast('現在のスタックを確認できません');return;}const stack=Number(seat.stack||0);if(stack>=10000){showGameDialog('リバイできません','リバイ申請はスタックが10,000未満の場合のみ可能です。現在のスタックが10,000以上のため、10,000以下になってから申請してください。');return;}const table=tablesCache.find(t=>t.id===tableSelect.value);const rebuyCap=Number(table?.max_rebuy_chips??20000);const box=document.createElement('div');box.className='rebuy-dialog-content';const info=document.createElement('p');info.textContent='現在のスタック：'+stack.toLocaleString()+' chips';box.appendChild(info);const label=document.createElement('label');label.textContent='リバイ金額';const select=document.createElement('select');select.className='rebuy-dialog-select';[...($('rebuyAmount')?.options||[])].filter(opt=>Number(opt.value)>=5000&&Number(opt.value)<=rebuyCap&&Number(opt.value)%5000===0).forEach(opt=>{const o=document.createElement('option');o.value=opt.value;o.textContent=Number(opt.value).toLocaleString()+' chips';select.appendChild(o);});if(!select.options.length){toast('このテーブルのリバイ上限が設定されていません');return;}label.appendChild(select);box.appendChild(label);const status=document.createElement('p');status.className='micro';status.setAttribute('role','status');box.appendChild(status);const actions=document.createElement('div');actions.className='rebuy-dialog-actions';const cancel=document.createElement('button');cancel.type='button';cancel.className='outline-btn';cancel.textContent='キャンセル';const send=document.createElement('button');send.type='button';send.className='gold-btn';send.textContent=isAdminUser?'この金額を追加':'この金額で申請';actions.append(cancel,send);box.appendChild(actions);const {overlay}=showGameDialog('リバイ',box);cancel.addEventListener('click',()=>overlay.hidden=true);send.addEventListener('click',async()=>{const amount=Number(select.value);send.disabled=true;status.textContent=isAdminUser?'管理者リバイを反映しています…':'申請を送信しています…';try{const result=await Promise.race([client.functions.invoke('manage',{body:{action:'request_rebuy',tableId:rebuyTableId,amount}}),new Promise((_,reject)=>window.setTimeout(()=>reject(new Error('処理がタイムアウトしました。申請一覧を更新して状態を確認してください。')),15000))]);const {data,error}=result;if(error||data?.error)throw new Error(data?.error||error?.message||'リバイ処理に失敗しました');status.textContent=isAdminUser?'管理者リバイを反映しました。':'リバイ申請を送信しました。管理者の承認をお待ちください。';$('requestMessage').textContent=status.textContent;/* Rebuy is an in-table action: preserve the selected table and table screen across the seat refresh. */tableSelect.value=rebuyTableId;tableEntryRequested=true;readyForCurrentHand=true;setScreen('table');await loadSeats();setScreen('table');subscribeTable();if(isAdminUser)await loadAdminRequests();}catch(error){status.textContent=(isAdminUser?'リバイできません：':'申請できません：')+(error?.message||String(error));console.error('[ROYAL POKER] rebuy request failed',error);}finally{send.disabled=false;}});};

window.showTableInfoDialog=showTableInfoDialog;window.showPlayersDialog=showPlayersDialog;window.showStackHistoryDialog=showStackHistoryDialog;window.openRebuyDialog=openRebuyDialog;

/* Stable iOS navigation: replace the nav node to clear stale delegated listeners,
   then bind each visible button directly. This leaves the HTML/CSS layout untouched. */
let gameBottomNav=$('gameBottomNav');
if(gameBottomNav){
  const freshNav=gameBottomNav.cloneNode(true);
  gameBottomNav.replaceWith(freshNav);
  gameBottomNav=freshNav;
  gameBottomNav.querySelectorAll('button[data-game-tab]').forEach(button=>{
    button.addEventListener('click',async event=>{
      event.preventDefault();
      event.stopPropagation();
      const tab=button.dataset.gameTab;
      try{
        switch(tab){
          case 'info':
            await showTableInfoDialog();
            break;
          case 'players':
            showPlayersDialog();
            break;
          case 'rebuy':
            await openRebuyDialog();
            break;
          case 'history':
            await showStackHistoryDialog();
            break;
          case 'menu': {
            const panel=$('tableMenuPanel');
            if(!panel)throw new Error('メニューパネルが見つかりません');
            panel.hidden=!panel.hidden;
            $('tableMenuBtn')?.setAttribute('aria-expanded',String(!panel.hidden));
            $('topMenu')?.setAttribute('aria-expanded',String(!panel.hidden));
            break;
          }
        }
      }catch(error){
        console.error('[ROYAL POKER] bottom nav failed',tab,error,error?.stack);
        toast('操作できません（'+button.textContent.trim()+'）：'+(error?.message||String(error)));
      }
    },{passive:false});
  });
}

  $('adminViewCardsBtn').addEventListener('click',async()=>{
    if(!currentUser){$('adminCardsStatus').textContent='管理者ログインが必要です。';return;}
    const button=$('adminViewCardsBtn');button.disabled=true;$('adminCardsStatus').textContent='サーバーから管理者専用カード情報を取得中…';$('adminCardsResult').replaceChildren();
    const {data,error}=await client.functions.invoke('manage',{body:{action:'admin_view_hand_cards'}});button.disabled=false;
    if(error||data?.error){$('adminCardsStatus').textContent='取得できません：'+(data?.error||error?.message);return;}
    if(!data.hand){$('adminCardsStatus').textContent=data.message||'進行中のハンドはありません。';return;}
    const makeLine=(label,cards)=>{const row=document.createElement('p');row.className='micro';row.textContent=label+'：'+(Array.isArray(cards)&&cards.length?cards.join('　'):'未公開');$('adminCardsResult').appendChild(row);};
    $('adminCardsStatus').textContent='HAND #'+data.hand.handNo+' / '+data.hand.status+'（管理者専用）';
    makeLine('公開済みコミュニティ',data.communityCards);makeLine('未来のコミュニティ',data.futureCommunityCards);
    (data.players||[]).forEach((player,index)=>makeLine(player.displayName||('Player '+(index+1)),player.cards));
  });
  async function refresh(session){
    currentUser=session?.user||null;
    currentSessionAccessToken=session?.access_token||null;
    if(!session?.user){
      isAdminUser=false;approvedJoinTableId=null;seatedTableIdForUser=null;tableEntryRequested=false;
      setScreen('login');hasTermsConsent=false;profileLabel.textContent='未ログイン';
      $('accountQuickStatus').textContent='ログアウト中';
      signIn.hidden=false;signUp.hidden=false;signOut.hidden=true;
      adminCard.hidden=true;adminSettingsCard.hidden=true;adminTableCard.hidden=true;
      $('adminLobbyTools').hidden=true;$('adminQuickTools').hidden=true;$('adminToolsBody').hidden=true;
      syncJoinButtonLabel();clearAdminPeek();return;
    }

    signIn.hidden=true;signUp.hidden=true;signOut.hidden=false;
    setStatus('ログイン済みです。アカウント権限を確認しています…');
    profileLabel.textContent='ログイン中：'+(session.user.email||'アカウント')+' / 権限確認中';
    $('accountQuickStatus').textContent=profileLabel.textContent;

    // Resolve role before loading lobby data, so admin controls and the join button
    // are never initialized with the player-only state.
    const {data,error}=await client.from('profiles').select('display_name,role').eq('id',session.user.id).maybeSingle();
    if(error){
      isAdminUser=false;
      profileLabel.textContent='ログイン中：'+(session.user.email||'アカウント')+' / 権限取得エラー：'+error.message;
      $('accountQuickStatus').textContent=profileLabel.textContent;
      syncJoinButtonLabel();
      setStatus('ログイン済みですが、プロフィールを取得できません：'+error.message);
      setScreen('lobby');
      return;
    }

    isAdminUser=String(data?.role||'').trim().toLowerCase()==='admin';
    $('accountDisplayName').value=data?.display_name||'';
    profileLabel.textContent='ログイン中：'+(data?.display_name||session.user.email)+' / 権限：'+(data?.role||'未作成');
    $('accountQuickStatus').textContent=profileLabel.textContent;
    syncJoinButtonLabel();
    adminCard.hidden=!isAdminUser;
    adminSettingsCard.hidden=!isAdminUser;
    adminTableCard.hidden=!isAdminUser;
    $('adminQuickTools').hidden=!isAdminUser;

    try{
      await Promise.race([loadLobby(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('テーブル情報の読み込みがタイムアウトしました。通信状態を確認して再読み込みしてください。')),10000))]);
      subscribeTable();
    }catch(loadError){
      setStatus('ログイン済みですが、テーブル情報を読み込めません：'+(loadError?.message||loadError));
    }

    const {data:consent,error:consentError}=await client.from('terms_consents').select('id').eq('user_id',session.user.id).eq('terms_version',TERMS_VERSION).eq('accepted',true).maybeSingle();
    hasTermsConsent=!consentError&&!!consent;
    if(!hasTermsConsent && session.user.user_metadata?.royal_terms_version===TERMS_VERSION && session.user.user_metadata?.royal_terms_accepted===true){
      const saved=await client.functions.invoke('manage',{body:{action:'record_consent',termsVersion:TERMS_VERSION,accepted:true}});
      hasTermsConsent=!saved.error&&!saved.data?.error;
    }
    if(hasTermsConsent){
      termsPanel.hidden=true;
      if(document.body.dataset.screen!=='table')setScreen('lobby');
      setStatus('Supabaseにログインしています。');
      await loadSeats();
    }else{
      showTermsPanel();
      setStatus('本サービスの利用開始前に、初回利用規約への同意が必要です。');
      setScreen('login');
    }
    $('adminLobbyTools').hidden=!(isAdminUser&&document.body.dataset.screen==='lobby');
    syncJoinButtonLabel();
    if(isAdminUser){await loadSettings();if(typeof loadAdminRequests==='function')await loadAdminRequests();}
  };
  const sendPresenceHeartbeat=async()=>{
    // A seat is active only while the actual poker table screen is open and visible.
    if(document.visibilityState!=='visible'||document.body.dataset.screen!=='table'||!currentUser||!seatedTableIdForUser)return;
    const {data,error}=await client.functions.invoke('manage',{body:{action:'heartbeat',tableId:seatedTableIdForUser}});
    if(error||data?.error||data?.seated===false){
      setStatus('接続確認に失敗しました。通信を確認してテーブルを再読み込みしてください。');
      return;
    }
    if(Date.now()-lastCleanupAt>60*1000){
      lastCleanupAt=Date.now();
      await client.functions.invoke('manage',{body:{action:'cleanup_stale_seats'}});
    }
  };
  // Keep presence fresh while the table is visible, and recover immediately on player interaction.
  heartbeatTimer=window.setInterval(()=>{sendPresenceHeartbeat().catch(()=>{});},10*1000);
  document.addEventListener('pointerdown',()=>{if(document.visibilityState==='visible'&&document.body.dataset.screen==='table')sendPresenceHeartbeat().catch(()=>{});},{passive:true});
  // Realtime events can be missed on mobile networks/background transitions. Poll authoritative hand state.
  handSyncTimer=window.setInterval(()=>{
    if(document.visibilityState!=='visible'||document.body.dataset.screen!=='table'||!tableSelect.value)return;
    renderLiveHand().catch(error=>console.warn('[ROYAL POKER] hand sync poll failed',error));
    if(Date.now()-lastSeatRefreshAt>10000){lastSeatRefreshAt=Date.now();loadSeats().catch(error=>console.warn('[ROYAL POKER] seat sync poll failed',error));}
  },2500);
  let hiddenSince=null, pauseSaveTimer=null, pauseSaveInFlight=false;
  const savePausedSeat=async()=>{
    // The server marks the seat as away after 60 seconds; never delete the seat from the client.
    if(!currentUser||!seatedTableIdForUser)return;
    await client.functions.invoke('manage',{body:{action:'cleanup_stale_seats'}});
    tableEntryRequested=false;
    await loadLobby();
    setScreen('lobby');
  };
  const onVisibilityChange=()=>{
    if(document.visibilityState==='hidden'){
      if(!hiddenSince)hiddenSince=Date.now();
      if(pauseSaveTimer)clearTimeout(pauseSaveTimer);
      pauseSaveTimer=setTimeout(()=>{if(document.visibilityState==='hidden')savePausedSeat().catch(()=>{});},60*1000);
    }else{
      const awayFor=hiddenSince?Date.now()-hiddenSince:0;
      hiddenSince=null;if(pauseSaveTimer){clearTimeout(pauseSaveTimer);pauseSaveTimer=null;}
      if(awayFor>=60*1000)savePausedSeat().catch(()=>{});
      else sendPresenceHeartbeat().catch(()=>{});
    }
  };
  document.addEventListener('visibilitychange',onVisibilityChange);
  client.auth.onAuthStateChange((_event,nextSession)=>{setTimeout(()=>{refresh(nextSession).catch(error=>{setStatus('ログイン後の読み込みに失敗しました：'+(error?.message||error));});},0);});
  try{
    const sessionResult=await Promise.race([client.auth.getSession(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('認証サーバーへの接続がタイムアウトしました。通信状態を確認して再読み込みしてください。')),10000))]);
    await refresh(sessionResult.data?.session||null);
  }catch(authError){
    setStatus('認証状態を確認できません：'+(authError?.message||authError)+' ログインボタンから再試行できます。');
    setScreen('login');
  }
})();
