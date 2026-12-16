import React from 'react';
import { Alert, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

const gold = '#D8B65C';
const players = [
  { name: 'せな', stack: '5,400', tag: 'SB' },
  { name: 'てる', stack: '4,000', tag: 'D' },
  { name: 'クズ', stack: '3,600', tag: 'BB' },
  { name: 'FEP', stack: '4,000', tag: '' },
  { name: 'YUYA', stack: '1,700', tag: 'BET' },
  { name: 'あなた', stack: '3,000', tag: 'YOU' }
];

function actionPreview(label: string) {
  Alert.alert(label, 'ゲームエンジン接続後、この操作をリアルタイム対戦に接続します。現在は画面デザインの確認用です。');
}

function Card({ value, red = false, back = false }: { value: string; red?: boolean; back?: boolean }) {
  return <View style={[s.card, back && s.cardBack]}><Text style={[s.cardText, red && s.red]}>{back ? '♛' : value}</Text></View>;
}

export default function GameTableScreen({ tableName, onBack }: { tableName: string; onBack: () => void }) {
  return <SafeAreaView style={s.safe}>
    <StatusBar barStyle="light-content"/>
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.header}>
        <Text style={s.small}>☰   ▣   ▦   ◉</Text>
        <View style={s.logo}><Text style={s.crown}>♛</Text><Text style={s.brand}>ROYAL POKER</Text><Text style={s.sub}>TEXAS HOLD’EM</Text></View>
        <Text style={s.small}>BLINDS 100 / 200</Text>
        <Text style={s.small}>RAKE 5.0%</Text>
        <Text style={s.tableName}>{tableName} · RING GAME</Text>
      </View>

      <View style={s.table}>
        <View style={s.playerRow}>
          {[players[0], players[1], players[2]].map((p,i)=><View key={p.name} style={[s.player, i===0 && s.activePlayer]}><View style={s.avatar}><Text style={s.avatarText}>{['♞','♟','♜'][i]}</Text></View><Text style={s.tag}>{p.tag}</Text><Text style={s.playerName}>{p.name}</Text><Text style={s.stack}>{p.stack}</Text></View>)}
        </View>
        <View style={s.middle}>
          <Text style={s.watermark}>♛</Text>
          <Text style={s.watermarkText}>ROYAL POKER</Text>
          <View style={s.pot}><Text style={s.potLabel}>POT</Text><Text style={s.potValue}>1,500</Text></View>
          <View style={s.board}>
            <Card value="4♣"/><Card value="K♦" red/><Card value="Q♣"/><Card value="" back/><Card value="" back/>
          </View>
          <Text style={s.handRank}>ワンペア</Text>
        </View>
        <View style={s.playerRow}>
          {[players[3], players[4], players[5]].map((p,i)=><View key={p.name} style={[s.player, i===2 && s.activePlayer]}><View style={s.avatar}><Text style={s.avatarText}>{['♛','♜','♞'][i]}</Text></View><Text style={s.tag}>{p.tag}</Text><Text style={s.playerName}>{p.name}</Text><Text style={s.stack}>{p.stack}</Text></View>)}
        </View>
      </View>

      <View style={s.handArea}>
        <View style={s.handCards}><Card value="K♣"/><Card value="2♠"/></View>
        <View style={s.actionSide}>
          <Text style={s.ai}>AI GUIDE  CALL +800</Text>
          <View style={s.quickRow}><TouchableOpacity style={s.quick} onPress={()=>actionPreview('レイズ ×2')}>×2{"\n"}1,600</TouchableOpacity><TouchableOpacity style={s.quick} onPress={()=>actionPreview('レイズ ×3')}>×3{"\n"}2,400</TouchableOpacity></View>
          <View style={s.actionCircle}>
            <TouchableOpacity style={s.call} onPress={()=>actionPreview('コール') }><Text style={s.actionText}>CALL{"\n"}+800</Text></TouchableOpacity>
            <TouchableOpacity style={s.fold} onPress={()=>actionPreview('フォールド')}><Text style={s.actionText}>FOLD</Text></TouchableOpacity>
          </View>
          <TouchableOpacity style={s.raise} onPress={()=>actionPreview('レイズ')}><Text style={s.actionText}>▲{"\n"}RAISE</Text></TouchableOpacity>
        </View>
      </View>

      <View style={s.timerPanel}>
        <View style={s.timer}><Text style={s.timerNumber}>20</Text></View>
        <View style={{flex:1}}><Text style={s.timerTitle}>あなたのアクションです</Text><View style={s.track}><View style={s.progress}/></View></View>
        <TouchableOpacity style={s.extend} onPress={()=>actionPreview('思考時間延長')}><Text style={s.extendText}>延長 +20秒</Text></TouchableOpacity>
      </View>
      <View style={s.bottomRow}>
        <TouchableOpacity style={s.leave} onPress={()=>Alert.alert('退席確認','退席時点のチップを記録して、テーブル上の残高を消去します。',[{text:'戻る',style:'cancel'},{text:'退席する',style:'destructive',onPress:onBack}])}><Text style={s.actionText}>退席</Text></TouchableOpacity>
        <Text style={s.notice}>※画面デザイン確認用。対戦機能は接続前です。</Text>
      </View>
      <TouchableOpacity style={s.back} onPress={onBack}><Text style={s.backText}>テーブル一覧へ戻る</Text></TouchableOpacity>
    </ScrollView>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  safe:{flex:1,backgroundColor:'#070706'},page:{padding:12,paddingBottom:30},
  header:{alignItems:'center',paddingVertical:8},small:{color:'#D8B65C',fontSize:11,letterSpacing:1,alignSelf:'flex-end'},
  logo:{alignItems:'center',marginVertical:3},crown:{color:gold,fontSize:32},brand:{color:'#F3D98D',fontSize:25,letterSpacing:3,fontWeight:'800'},sub:{color:gold,fontSize:9,letterSpacing:3},
  tableName:{color:'#E8D8AC',fontSize:12,marginTop:8},
  table:{borderWidth:3,borderColor:'#9D7834',borderRadius:180,backgroundColor:'#171511',paddingVertical:15,paddingHorizontal:8,minHeight:420,justifyContent:'space-between',shadowColor:'#D8A94D',shadowOpacity:.35,shadowRadius:14},
  playerRow:{flexDirection:'row',justifyContent:'space-around',alignItems:'center'},
  player:{width:'30%',alignItems:'center',backgroundColor:'#090909',borderColor:'#6D552C',borderWidth:1,borderRadius:12,padding:5},
  activePlayer:{borderColor:'#FFD45B',borderWidth:2},avatar:{width:38,height:38,borderRadius:22,backgroundColor:'#45371F',alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:gold},
  avatarText:{color:'#F5D98A',fontSize:22},tag:{color:'#F2C64E',fontSize:9},playerName:{color:'#FFF',fontSize:11,fontWeight:'700'},stack:{color:'#F5D98A',fontWeight:'800',fontSize:13},
  middle:{alignItems:'center',justifyContent:'center',paddingVertical:15},watermark:{color:'#80612D',fontSize:42},watermarkText:{color:'#9D7A3D',fontSize:15,letterSpacing:2},
  pot:{marginTop:14,backgroundColor:'#090909',borderColor:'#B58A3A',borderWidth:1,borderRadius:22,paddingHorizontal:32,paddingVertical:5,alignItems:'center'},
  potLabel:{color:gold,fontSize:11,letterSpacing:2},potValue:{color:'#FFF0C4',fontSize:23,fontWeight:'800'},
  board:{flexDirection:'row',gap:5,marginTop:18},card:{width:48,height:72,borderRadius:5,backgroundColor:'#F6F0E4',alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'#C5B78F'},
  cardText:{color:'#171717',fontSize:22,fontWeight:'900'},red:{color:'#C42B2B'},cardBack:{backgroundColor:'#17120C',borderColor:gold},handRank:{color:'#F1D477',fontSize:15,fontWeight:'800',marginTop:12},
  handArea:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:15},
  handCards:{flexDirection:'row',gap:5,transform:[{rotate:'-7deg'}]},actionSide:{flex:1,alignItems:'flex-end'},ai:{color:'#D8E85B',fontWeight:'800',fontSize:10,borderWidth:1,borderColor:'#C6D34D',borderRadius:14,padding:7},
  quickRow:{flexDirection:'row',gap:8,marginVertical:8},quick:{backgroundColor:'#9B5A0B',borderWidth:1,borderColor:'#F3B83B',borderRadius:20,color:'#FFF',padding:8,textAlign:'center',overflow:'hidden',fontWeight:'800'},
  actionCircle:{width:150,height:110,borderRadius:55,backgroundColor:'#141414',borderColor:'#D5A93C',borderWidth:2,overflow:'hidden',flexDirection:'row'},
  call:{flex:1,backgroundColor:'#087B39',alignItems:'center',justifyContent:'center'},fold:{flex:1,backgroundColor:'#242424',alignItems:'center',justifyContent:'center'},
  actionText:{color:'#FFF',fontWeight:'900',textAlign:'center',fontSize:13},raise:{position:'absolute',left:-12,bottom:5,backgroundColor:'#A75B16',borderRadius:25,padding:12,borderWidth:1,borderColor:'#F0B84C'},
  timerPanel:{flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:'#604B29',borderRadius:25,padding:10,backgroundColor:'#100E0A'},
  timer:{width:55,height:55,borderRadius:28,borderWidth:4,borderColor:'#E9A52D',alignItems:'center',justifyContent:'center'},timerNumber:{color:'#FFE18A',fontSize:22,fontWeight:'900'},
  timerTitle:{color:'#FFF0CE',fontSize:12,marginBottom:6},track:{height:8,backgroundColor:'#2C2619',borderRadius:5,overflow:'hidden'},progress:{width:'72%',height:8,backgroundColor:'#F0BC42'},
  extend:{backgroundColor:'#3A2B12',borderWidth:1,borderColor:gold,borderRadius:22,padding:12},extendText:{color:'#FFE5A1',fontWeight:'800',fontSize:12},
  bottomRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:12},leave:{backgroundColor:'#702323',borderColor:'#D65A4E',borderWidth:1,borderRadius:10,padding:12},notice:{color:'#93866D',fontSize:9,flex:1,textAlign:'right'},
  back:{alignItems:'center',padding:12},backText:{color:gold,fontSize:12}
});
