const assertEquals = (actual: unknown, expected: unknown) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("assertEquals failed: " + JSON.stringify({actual, expected})); };
const assertThrows = (fn: () => unknown) => { let threw=false; try { fn(); } catch { threw=true; } if (!threw) throw new Error("Expected function to throw"); };
import { evaluateBestHand, compareHands, applyBettingAction, buildSidePots, distributePotLayers, uncalledRefunds } from "./poker_engine.ts";

Deno.test("evaluates ace-high straight flush above quads",()=>{
  const sf=evaluateBestHand(["10♠","J♠","Q♠","K♠","A♠","2♦","3♣"]);
  const quads=evaluateBestHand(["9♠","9♥","9♦","9♣","A♠","2♦","3♣"]);
  assertEquals(sf.category,8); assertEquals(compareHands(sf,quads)>0,true);
});
Deno.test("wheel straight is five high",()=>{
  assertEquals(evaluateBestHand(["A♠","2♥","3♦","4♣","5♠","K♦","Q♣"]).kickers,[5]);
});
Deno.test("rejects duplicate cards",()=>{
  assertThrows(()=>evaluateBestHand(["A♠","A♠","K♠","Q♠","J♠"]));
});
Deno.test("call is capped at remaining stack",()=>{
  const r=applyBettingAction({stack:70,streetCommitted:20,currentBet:100,minRaise:100,actedSinceRaise:false},"call");
  assertEquals(r.paid,70);assertEquals(r.newStack,0);
});
Deno.test("side pots and split winners distribute odd chip by seat order",()=>{
  const layers=buildSidePots([{userId:"a",committed:100},{userId:"b",committed:200},{userId:"c",committed:200,folded:true}]);
  assertEquals(layers,[{amount:300,eligibleUserIds:["a","b"]},{amount:200,eligibleUserIds:["b"]}]);
  const ranks={a:evaluateBestHand(["A♠","A♥","K♠","K♥","Q♠"]),b:evaluateBestHand(["A♦","A♣","K♦","K♣","Q♦"])};
  assertEquals(distributePotLayers([{amount:101,eligibleUserIds:["a","b"]}],ranks,["a","b"]),{a:51,b:50});
});

Deno.test("dead side pot is awarded to the remaining live player",()=>{
  assertEquals(buildSidePots([
    {userId:"a",committed:100},
    {userId:"b",committed:200,folded:true},
    {userId:"c",committed:200,folded:true}
  ]),[
    {amount:300,eligibleUserIds:["a"]},
    {amount:200,eligibleUserIds:["a"]}
  ]);
});

Deno.test("returns unmatched top bet to its owner",()=>{
  assertEquals(uncalledRefunds([{userId:"a",committed:100},{userId:"b",committed:250},{userId:"c",committed:100}]),{b:150});
  assertEquals(buildSidePots([{userId:"a",committed:100},{userId:"b",committed:250},{userId:"c",committed:100}]),[{amount:300,eligibleUserIds:["a","b","c"]}]);
});

Deno.test("folded player excess contribution stays in the pot",()=>{
  assertEquals(uncalledRefunds([
    {userId:"folded-bb",committed:200,folded:true},
    {userId:"live-sb",committed:100}
  ]),{});
  assertEquals(buildSidePots([
    {userId:"folded-bb",committed:200,folded:true},
    {userId:"live-sb",committed:100}
  ]),[
    {amount:200,eligibleUserIds:["live-sb"]},
    {amount:100,eligibleUserIds:["live-sb"]}
  ]);
});
