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
  window.royalPokerClient=client;
  const adminCard=$('adminRequestsCard'), adminStatus=$('adminRequestsStatus'), adminList=$('adminRequestsList');
  let currentUser=null, realtimeChannel=null, tablesCache=[];
  const tableSelect=$('onlineTableSelect'), seatList=$('onlineSeatList'), lobbyStatus=$('onlineLobbyStatus');
  const loadLobby=async()=>{
    const {data,error}=await client.from('tables').select('id,name,is_open,max_players,max_entry_chips,max_rebuy_chips,status').order('name');
    if(error){lobbyStatus.textContent='テーブル取得エラー：'+error.message;return;}
    tablesCache=data||[];
    const previous=tableSelect.value;tableSelect.replaceChildren();
    tablesCache.filter(t=>t.is_open).forEach(t=>{const o=document.createElement('option');o.value=t.id;o.textContent=t.name+'（上限 '+Number(t.max_entry_chips).toLocaleString()+'）';tableSelect.appendChild(o);});
    if(previous&&[...tableSelect.options].some(o=>o.value===previous))tableSelect.value=previous;
    if(!tableSelect.options.length){const o=document.createElement('option');o.value='';o.textContent='現在オープン中のテーブルはありません';tableSelect.appendChild(o);}
    const selected=tablesCache.find(t=>t.id===tableSelect.value);
    if(selected){$('onlineJoinAmount').querySelectorAll('option').forEach(o=>o.disabled=Number(o.value)>Number(selected.max_entry_chips));$('onlineSeatSelect').querySelectorAll('option').forEach(o=>o.disabled=Number(o.value)>Number(selected.max_players));}
    await loadSeats();
  };
  const renderLiveHand=async()=>{
    const id=tableSelect.value;if(!id)return;
    const {data:hand}=await client.from('hands').select('id,hand_no,status,community_cards,pot,actor_user_id,deadline_at')
      .eq('table_id',id).in('status',['dealing','preflop','flop','turn','river','showdown']).order('started_at',{ascending:false}).limit(1).maybeSingle();
    if(!hand){$('handStatus').textContent='テーブル待機中';$('community').replaceChildren(...Array.from({length:5},()=>{const e=document.createElement('span');e.className='card back';e.textContent='♛';return e;}));return;}
    $('handStatus').textContent='HAND #'+hand.hand_no+' / '+hand.status.toUpperCase();
    $('pot').textContent=Number(hand.pot||0).toLocaleString();
    $('community').replaceChildren(...Array.from({length:5},(_,i)=>{
      const e=document.createElement('span');e.className='card back';const c=hand.community_cards?.[i];
      if(c){e.className='card'+(/[♥♦]/.test(c)?' red':'');e.textContent=c;}else e.textContent='♛';return e;
    }));
    const {data:mine}=await client.from('hand_private_cards').select('hole_cards').eq('hand_id',hand.id).eq('user_id',currentUser?.id||'').maybeSingle();
    $('yourCards').replaceChildren(...Array.from({length:2},(_,i)=>{
      const e=document.createElement('span');const c=mine?.hole_cards?.[i];
      e.className=c?'card'+(/[♥♦]/.test(c)?' red':''):'card back';e.textContent=c||'♛';return e;
    }));
    $('turnState').textContent=hand.actor_user_id===currentUser?.id?'YOUR TURN':'WAITING';
  };
  const loadSeats=async()=>{
    const id=tableSelect.value;seatList.replaceChildren();if(!id)return;await renderLiveHand();
    const {data,error}=await client.from('table_seats').select('seat_no,stack,profiles(display_name)').eq('table_id',id).order('seat_no');
    if(error){lobbyStatus.textContent='着席状況取得エラー：'+error.message;return;}
    (data||[]).forEach(s=>{const p=document.createElement('p');p.className='micro';p.textContent='Seat '+s.seat_no+'：'+(s.profiles?.display_name||'Player')+' / '+Number(s.stack).toLocaleString()+' chips';seatList.appendChild(p);});
    if(!data?.length){const p=document.createElement('p');p.className='micro';p.textContent='まだ着席プレイヤーはいません。';seatList.appendChild(p);}
    lobbyStatus.textContent='リアルタイム同期中';
  };
  const subscribeTable=()=>{
    if(realtimeChannel)client.removeChannel(realtimeChannel);
    if(!tableSelect.value)return;
    realtimeChannel=client.channel('royal-table-'+tableSelect.value)
      .on('postgres_changes',{event:'*',schema:'public',table:'table_seats',filter:'table_id=eq.'+tableSelect.value},loadSeats)
       .on('postgres_changes',{event:'*',schema:'public',table:'hands',filter:'table_id=eq.'+tableSelect.value},()=>{loadSeats();renderLiveHand();})
      .subscribe();
  };
  $('onlineRefreshBtn').addEventListener('click',loadLobby);
  tableSelect.addEventListener('change',()=>{loadSeats();subscribeTable();});
  $('onlineJoinBtn').addEventListener('click',async()=>{
    if(!currentUser){lobbyStatus.textContent='先にログインしてください。';return;}
    if(!tableSelect.value){lobbyStatus.textContent='参加できるテーブルがありません。';return;}
    const {data,error}=await client.functions.invoke('manage',{body:{action:'request_join',tableId:tableSelect.value,seatNo:Number($('onlineSeatSelect').value),amount:Number($('onlineJoinAmount').value)}});
    lobbyStatus.textContent=error||data?.error?'申請できません：'+(data?.error||error?.message):'参加申請を受け付けました。管理者の無料チップ承認をお待ちください。';
  });
  $('onlineStartHandBtn').addEventListener('click',async()=>{
    if(!tableSelect.value){$('onlineAdminGameStatus').textContent='テーブルを選択してください。';return;}
    const {data,error}=await client.functions.invoke('manage',{body:{action:'start_hand',tableId:tableSelect.value}});
    $('onlineAdminGameStatus').textContent=error||data?.error?'開始できません：'+(data?.error||error?.message):data.message+'（'+data.players+'人）';
  });
  $('onlineAdvanceBtn').addEventListener('click',async()=>{
    if(!tableSelect.value){$('onlineAdminGameStatus').textContent='テーブルを選択してください。';return;}
    const {data,error}=await client.functions.invoke('manage',{body:{action:'advance_street',tableId:tableSelect.value}});
    $('onlineAdminGameStatus').textContent=error||data?.error?'進行できません：'+(data?.error||error?.message):'公開：'+(data.communityCards||[]).join(' ');
  });

  const loadAdminRequests=async()=>{
    adminStatus.textContent='申請を読み込み中…'; adminList.replaceChildren();
    const [joins,rebuy]=await Promise.all([
      client.from('join_requests').select('id,table_id,user_id,requested_at,status,requested_chips,profiles(display_name)').in('status',['pending','queued','funded']).order('requested_at'),
      client.from('rebuy_requests').select('id,table_id,user_id,amount,requested_at,status,profiles(display_name)').eq('status','pending').order('requested_at')
    ]);
    if(joins.error||rebuy.error){adminStatus.textContent='取得エラー：'+(joins.error?.message||rebuy.error?.message);return;}
    const rows=[...(joins.data||[]).map(x=>({...x,kind:'参加申請',action:'grant_free_chips'})),...(rebuy.data||[]).map(x=>({...x,kind:'リバイ申請',action:'decide_rebuy'}))];
    if(!rows.length){adminStatus.textContent='未処理の申請はありません。';return;}
    adminStatus.textContent=rows.length+'件の未処理申請';
    rows.forEach(item=>{
      const card=document.createElement('div');card.className='rule-row';card.style.cssText='display:block;padding:14px 0';
      const title=document.createElement('strong');title.textContent=item.kind+'：'+(item.profiles?.display_name||item.user_id);
      const detail=document.createElement('p');detail.className='micro';detail.textContent=(item.amount?Number(item.amount).toLocaleString()+'チップ / ':'')+'申請日時 '+new Date(item.requested_at).toLocaleString('ja-JP');
      const actions=document.createElement('div');actions.className='auth-actions';
      for(const [label,accepted] of [['承認',true],['拒否',false]]){
        const btn=document.createElement('button');btn.className=accepted?'gold-btn':'outline-btn';btn.textContent=label;
        btn.addEventListener('click',async()=>{
          btn.disabled=true;adminStatus.textContent='処理中…';
          const {data,error}=await client.functions.invoke('manage',{body:item.action==='grant_free_chips'?{action:item.action,requestId:item.id,chips:Number(item.requested_chips)}:{action:item.action,requestId:item.id,accepted}});
          if(error||data?.error){adminStatus.textContent='処理できません：'+(data?.error||error?.message||'Edge Function未設定の可能性があります');btn.disabled=false;return;}
          adminStatus.textContent='判定を記録しました。';await loadAdminRequests();
        });
        actions.appendChild(btn);
      }
      card.append(title,detail,actions);adminList.appendChild(card);
    });
  };
  $('refreshRequestsBtn').addEventListener('click',loadAdminRequests);
  $('adminViewCardsBtn').addEventListener('click',async()=>{
    const status=$('adminCardsStatus'),result=$('adminCardsResult');
    status.textContent='カード情報を取得中…';result.replaceChildren();
    const {data,error}=await client.functions.invoke('manage',{body:{action:'admin_view_hand_cards'}});
    if(error||data?.error){status.textContent='確認できません：'+(data?.error||error?.message||'サーバーエラー');return;}
    status.textContent=data.message||'カード情報を取得しました。';
    if(!data.hand){return;}
    const board=document.createElement('p');board.className='micro';board.textContent='公開済みコミュニティカード：'+(data.communityCards?.length?data.communityCards.join(' '):'まだありません');
    const peek=document.createElement('p');peek.className='micro';peek.textContent='先読み・全5枚：'+(data.futureCommunityCards?.length?data.futureCommunityCards.join(' '):'サーバー配札情報なし');
    result.append(board,peek);
    (data.players||[]).forEach(player=>{
      const row=document.createElement('p');row.className='micro';row.textContent=(player.displayName||'Player')+'：'+(player.cards?.length?player.cards.join(' '):'カードなし');result.appendChild(row);
    });
  });

  const refresh=async(session)=>{\n    currentUser=session?.user||null;\n    if(session?.user){await loadLobby();subscribeTable();}
    if(!session?.user){profileLabel.textContent='未ログイン';signIn.hidden=false;signUp.hidden=false;signOut.hidden=true;return;}
    signIn.hidden=true;signUp.hidden=true;signOut.hidden=false;
    const {data,error}=await client.from('profiles').select('display_name,role').eq('id',session.user.id).maybeSingle();
    if(error){profileLabel.textContent='ログイン中。プロフィール取得待ち：'+error.message;return;}
    profileLabel.textContent='ログイン中：'+(data?.display_name||session.user.email)+' / 権限：'+(data?.role||'未作成');
    setStatus('Supabaseにログインしています。');
    adminCard.hidden=data?.role!=='admin';
    if(data?.role==='admin') await loadAdminRequests();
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
