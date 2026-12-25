// Server-side Texas Hold'em primitives. Never trust client-supplied cards, stacks, or pot values.
export type Suit = "♠" | "♥" | "♦" | "♣";
export type Card = string; // Rank + suit, e.g. "A♠", "10♥"
export type HandRank = { category: number; kickers: number[]; label: string };
export type PlayerBet = { userId: string; committed: number; folded?: boolean; stack?: number };

const RANK_VALUE: Record<string, number> = { "2":2,"3":3,"4":4,"5":5,"6":6,"7":7,"8":8,"9":9,"10":10,J:11,Q:12,K:13,A:14 };
const CATEGORIES = ["ハイカード","ワンペア","ツーペア","スリーカード","ストレート","フラッシュ","フルハウス","フォーカード","ストレートフラッシュ"];

export function parseCard(card: Card): { rank: number; suit: Suit } {
  const match = /^(10|[2-9JQKA])([♠♥♦♣])$/.exec(card);
  if (!match) throw new Error("Invalid card: " + card);
  return { rank: RANK_VALUE[match[1]], suit: match[2] as Suit };
}

function combinations<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, picked: T[]) => {
    if (picked.length === size) { out.push(picked); return; }
    for (let i=start; i<=items.length-(size-picked.length); i++) walk(i+1,[...picked,items[i]]);
  };
  walk(0,[]);
  return out;
}

function scoreFive(cards: Card[]): HandRank {
  const parsed = cards.map(parseCard);
  const values = parsed.map(c=>c.rank).sort((a,b)=>b-a);
  const counts = new Map<number,number>();
  values.forEach(v=>counts.set(v,(counts.get(v)||0)+1));
  const groups = [...counts.entries()].sort((a,b)=>b[1]-a[1]||b[0]-a[0]);
  const flush = parsed.every(c=>c.suit===parsed[0].suit);
  const unique = [...new Set(values)].sort((a,b)=>b-a);
  let straightHigh = 0;
  if (unique.length===5 && unique[0]-unique[4]===4) straightHigh=unique[0];
  else if (unique.join(",")==="14,5,4,3,2") straightHigh=5;
  if (flush && straightHigh) return {category:8,kickers:[straightHigh],label:CATEGORIES[8]};
  if (groups[0][1]===4) return {category:7,kickers:[groups[0][0],groups[1][0]],label:CATEGORIES[7]};
  if (groups[0][1]===3 && groups[1][1]===2) return {category:6,kickers:[groups[0][0],groups[1][0]],label:CATEGORIES[6]};
  if (flush) return {category:5,kickers:values,label:CATEGORIES[5]};
  if (straightHigh) return {category:4,kickers:[straightHigh],label:CATEGORIES[4]};
  if (groups[0][1]===3) return {category:3,kickers:[groups[0][0],...groups.slice(1).map(g=>g[0]).sort((a,b)=>b-a)],label:CATEGORIES[3]};
  if (groups[0][1]===2 && groups[1][1]===2) return {category:2,kickers:[Math.max(groups[0][0],groups[1][0]),Math.min(groups[0][0],groups[1][0]),groups[2][0]],label:CATEGORIES[2]};
  if (groups[0][1]===2) return {category:1,kickers:[groups[0][0],...groups.slice(1).map(g=>g[0]).sort((a,b)=>b-a)],label:CATEGORIES[1]};
  return {category:0,kickers:values,label:CATEGORIES[0]};
}

export function compareHands(a: HandRank, b: HandRank): number {
  if (a.category!==b.category) return a.category-b.category;
  for(let i=0;i<Math.max(a.kickers.length,b.kickers.length);i++){
    const d=(a.kickers[i]||0)-(b.kickers[i]||0); if(d) return d;
  }
  return 0;
}

export function evaluateBestHand(cards: Card[]): HandRank {
  if(cards.length<5||cards.length>7) throw new Error("5〜7枚のカードが必要です");
  const parsed=cards.map(parseCard);
  if(new Set(cards).size!==cards.length) throw new Error("Duplicate cards are not allowed");
  return combinations(cards,5).map(scoreFive).sort((a,b)=>compareHands(b,a))[0];
}

export type Action = "fold"|"check"|"call"|"bet"|"raise"|"all_in";
export type BettingState = { stack:number; streetCommitted:number; currentBet:number; minRaise:number; actedSinceRaise:boolean };
export type ActionResult = { paid:number; newStack:number; newStreetCommitted:number; newCurrentBet:number; newMinRaise:number; fullRaise:boolean; folded:boolean };

export function applyBettingAction(state: BettingState, action: Action, amount=0): ActionResult {
  const {stack,streetCommitted,currentBet,minRaise}=state;
  if (![stack,streetCommitted,currentBet,minRaise,amount].every(Number.isSafeInteger) || stack<0 || streetCommitted<0 || currentBet<0 || minRaise<1) throw new Error("Invalid betting state");
  const toCall=Math.max(0,currentBet-streetCommitted);
  let paid=0, nextBet=currentBet, nextMin=minRaise, fullRaise=false;
  if(action==="fold") return {paid:0,newStack:stack,newStreetCommitted:streetCommitted,newCurrentBet:currentBet,newMinRaise:minRaise,fullRaise:false,folded:true};
  if(action==="check"){if(toCall!==0) throw new Error("ベットが残っているためチェックできません");}
  else if(action==="call"){if(toCall===0) throw new Error("コールするベットがありません");paid=Math.min(stack,toCall);}
  else if(action==="bet"||action==="raise"){
    if(amount<=currentBet || amount<=streetCommitted) throw new Error("ベット額が現在額を上回っていません");
    const target=Math.min(amount,streetCommitted+stack);
    const raiseBy=target-currentBet;
    if(target<currentBet+minRaise && target<streetCommitted+stack) throw new Error("最小レイズ額を満たしていません");
    paid=target-streetCommitted; fullRaise=raiseBy>=minRaise;
    if(fullRaise){nextBet=target;nextMin=raiseBy;}
    else if(target>currentBet) nextBet=target;
  } else if(action==="all_in"){
    paid=stack; const target=streetCommitted+paid; const raiseBy=target-currentBet;
    if(target>currentBet){nextBet=target;fullRaise=raiseBy>=minRaise;if(fullRaise)nextMin=raiseBy;}
  } else throw new Error("Unsupported action");
  if(paid>stack) throw new Error("スタック不足");
  return {paid,newStack:stack-paid,newStreetCommitted:streetCommitted+paid,newCurrentBet:nextBet,newMinRaise:nextMin,fullRaise,folded:false};
}

export type PotLayer = { amount:number; eligibleUserIds:string[] };

export function uncalledRefunds(players: PlayerBet[]): Record<string,number> {
  if (players.some(p => !Number.isSafeInteger(p.committed) || p.committed < 0)) {
    throw new Error("Invalid player contribution");
  }
  const ranked=[...players].sort((a,b)=>b.committed-a.committed);
  if (!ranked.length || ranked[0].committed===0) return {};
  const highest=ranked[0].committed;
  const second=ranked[1]?.committed ?? 0;
  const topCount=ranked.filter(p=>p.committed===highest).length;
  // A folded player's unmatched-looking blind or bet remains in the pot.
  // Only a live player can receive an uncalled excess contribution back.
  if (ranked[0].folded || topCount!==1 || highest<=second) return {};
  return { [ranked[0].userId]: highest-second };
}

export function buildSidePots(players: PlayerBet[]): PotLayer[] {
  const refunds=uncalledRefunds(players);
  const adjusted=players.map(p=>({...p,committed:p.committed-(refunds[p.userId]||0)}));
  const levels=[...new Set(adjusted.map(p=>p.committed).filter(v=>v>0))].sort((a,b)=>a-b);
  const pots:PotLayer[]=[]; let previous=0;
  for(const level of levels){
    const contributors=adjusted.filter(p=>p.committed>=level);
    const amount=(level-previous)*contributors.length;
    const eligibleUserIds=contributors.filter(p=>!p.folded).map(p=>p.userId);
    const winners=eligibleUserIds.length ? eligibleUserIds : adjusted.filter(p=>!p.folded).map(p=>p.userId);
    if(amount>0 && winners.length) pots.push({amount,eligibleUserIds:winners});
    previous=level;
  }
  return pots;
}

export function distributePotLayers(layers:PotLayer[], ranks:Record<string,HandRank>, seatOrder:string[]):Record<string,number>{
  const payouts:Record<string,number>={};
  for(const layer of layers){
    const eligible=layer.eligibleUserIds.filter(id=>ranks[id]);
    if(!eligible.length) continue;
    let best=eligible[0];
    for(const id of eligible.slice(1)) if(compareHands(ranks[id],ranks[best])>0) best=id;
    const winners=eligible.filter(id=>compareHands(ranks[id],ranks[best])===0).sort((a,b)=>seatOrder.indexOf(a)-seatOrder.indexOf(b));
    const share=Math.floor(layer.amount/winners.length), remainder=layer.amount-share*winners.length;
    winners.forEach((id,i)=>payouts[id]=(payouts[id]||0)+share+(i<remainder?1:0));
  }
  return payouts;
}
