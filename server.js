const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = {};

const suits = ["♥", "♦", "♣", "♠"];
const ranks = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];

function createDeck() {
  let deck = [];
  let id = 0;

  for (let d = 0; d < 2; d++) {
    for (const suit of suits) {
      for (const rank of ranks) {
        deck.push({id:id++,rank,suit,joker:false});
      }
    }
  }

  for (let i=0;i<4;i++) {
    deck.push({id:id++,rank:"JOLLY",suit:"",joker:true});
  }

  return deck.sort(() => Math.random() - 0.5);
}

function isWild(c) {
  return c.joker || c.rank === "2";
}

function cardValue(c) {
  if (c.joker) return 50;
  if (c.rank === "2") return 15;
  if (c.rank === "A") return 15;
  if (c.rank === "3") {
    return "♥♦".includes(c.suit) ? 100 : 5;
  }
  return "♥♦".includes(c.suit) ? 10 : 5;
}

function rankValue(r) {
  return ranks.indexOf(r);
}

function validMeld(cards) {
  if (cards.length < 3) return false;

  const wild = cards.filter(isWild);
  const natural = cards.filter(c => !isWild(c));

  if (wild.length > 1 || natural.length < 2) return false;

  // TRIS
  const sameRank = natural.every(c => c.rank === natural[0].rank);

  if (sameRank) return true;

  // SCALA
  if (!natural.every(c => c.suit === natural[0].suit)) return false;

  const values = natural.map(c => rankValue(c.rank)).sort((a,b)=>a-b);

  if (new Set(values).size !== values.length) return false;

  const length = cards.length;

  for (let start=0; start<=13-length; start++) {
    const sequence = Array.from({length},(_,i)=>start+i);
    const missing = sequence.filter(v=>!values.includes(v));

    if (missing.length === wild.length &&
        values.every(v=>sequence.includes(v))) {
      return true;
    }
  }

  return false;
}

function sendStates(room) {
  room.players.forEach(player => {
    io.to(player.id).emit("state", {
      players: room.players.map(p => ({
        name:p.name,
        score:p.score || 0,
        connected:true
      })),
      turn:room.turn,
      started:room.started,
      stockCount:room.stock.length,
      hand:room.hands[player.id] || [],
      melds:room.melds[player.id] || [],
      discardTop:room.discards.at(-1) || null,
      tubo:room.tubo[player.id],
      tuboPoints:room.tuboPoints[player.id]
    });
  });
}

function error(socket,text) {
  socket.emit("errorMsg",text);
}

io.on("connection",socket => {

  socket.on("create",data => {
    const code=Math.random().toString(36).substring(2,7).toUpperCase();

    rooms[code]={
      players:[{id:socket.id,name:data.name||"Giocatore 1",score:0}],
      hands:{},
      stock:[],
      discards:[],
      melds:{},
      tubo:{},
      tuboPoints:{},
      turn:0,
      started:false,
      drawn:false
    };

    socket.join(code);
    socket.data.code=code;
    socket.emit("joined",{code});
    sendStates(rooms[code]);
  });

  socket.on("join",data => {
    const code=(data.code||"").toUpperCase();
    const room=rooms[code];

    if (!room) return error(socket,"Stanza non trovata.");
    if (room.players.length>=2) return error(socket,"Stanza già piena.");

    room.players.push({
      id:socket.id,
      name:data.name||"Giocatore 2",
      score:0
    });

    socket.join(code);
    socket.data.code=code;
    socket.emit("joined",{code});
    sendStates(room);
  });

  socket.on("start",() => {
    const room=rooms[socket.data.code];
    if (!room || room.players.length!==2 || room.started) return;

    const deck=createDeck();

    room.hands={};
    room.melds={};
    room.tubo={};
    room.tuboPoints={};

    room.players.forEach(p => {
      room.hands[p.id]=deck.splice(0,15);
      room.melds[p.id]=[];
      room.tubo[p.id]=(p.score||0)>=1200;
      room.tuboPoints[p.id]=0;
    });

    room.stock=deck;
    room.discards=[room.stock.pop()];
    room.turn=0;
    room.drawn=false;
    room.started=true;

    sendStates(room);
  });

  socket.on("draw",() => {
    const room=rooms[socket.data.code];
    if (!room || !room.started) return;

    if (room.players[room.turn].id!==socket.id)
      return error(socket,"Non è il tuo turno.");

    if (room.drawn)
      return error(socket,"Hai già pescato.");

    if (room.stock.length<2)
      return error(socket,"Mazzo esaurito.");

    room.hands[socket.id].push(
      room.stock.pop(),
      room.stock.pop()
    );

    room.drawn=true;
    sendStates(room);
  });

  socket.on("meld",data => {
    const room=rooms[socket.data.code];
    if (!room || !room.started) return;

    if (room.players[room.turn].id!==socket.id)
      return error(socket,"Non è il tuo turno.");

    if (!room.drawn)
      return error(socket,"Prima devi pescare due carte.");

    const hand=room.hands[socket.id];
    const ids=data.ids||[];

    if (ids.length<3)
      return error(socket,"Servono almeno tre carte.");

    const cards=ids.map(id=>hand.find(c=>c.id===id));

    if (cards.some(c=>!c))
      return error(socket,"Carte non valide.");

    if (!validMeld(cards))
      return error(socket,"Combinazione non valida.");

    const points=cards.reduce((sum,c)=>sum+cardValue(c),0);

    if (room.tubo[socket.id]) {
      room.tuboPoints[socket.id]+=points;

      if (room.tuboPoints[socket.id]>=150) {
        room.tubo[socket.id]=false;
      }
    }

    ids.forEach(id=>{
      const index=hand.findIndex(c=>c.id===id);
      hand.splice(index,1);
    });

    room.melds[socket.id].push({
      cards,
      value:points
    });

    sendStates(room);
  });

  socket.on("discard",data => {
    const room=rooms[socket.data.code];
    if (!room || !room.started) return;

    if (room.players[room.turn].id!==socket.id)
      return error(socket,"Non è il tuo turno.");

    if (!room.drawn)
      return error(socket,"Prima devi pescare due carte.");

    const hand=room.hands[socket.id];
    const index=hand.findIndex(c=>c.id===data.id);

    if (index===-1) return error(socket,"Carta non trovata.");

    room.discards.push(hand.splice(index,1)[0]);

    room.turn=(room.turn+1)%2;
    room.drawn=false;

    sendStates(room);
  });

 socket.on("takeDiscard",() => {
    const room=rooms[socket.data.code];
    if (!room || !room.started) return;

    if (room.players[room.turn].id!==socket.id)
      return error(socket,"Non è il tuo turno.");

    if (room.drawn)
      return error(socket,"Hai già pescato.");

    if (room.discards.length===0)
      return error(socket,"Non ci sono carte da prendere.");

    if (room.stock.length===0)
      return error(socket,"Mazzo di pesca esaurito.");

    const hand=room.hands[socket.id];
    const top=room.discards[room.discards.length-1];

    if (isWild(top))
      return error(socket,"Non puoi prendere gli scarti con un jolly.");

    const matching=hand.filter(c =>
      !isWild(c) && c.rank===top.rank
    );

    if (matching.length<2)
      return error(socket,"Servono due carte naturali dello stesso valore.");

    const firstTwo=matching.slice(0,2);
    const tris=[...firstTwo,top];

    const ids=firstTwo.map(c=>c.id);

    ids.forEach(id=>{
      const index=hand.findIndex(c=>c.id===id);
      hand.splice(index,1);
    });

    room.discards.pop();

    room.melds[socket.id].push({
      cards:tris,
      value:tris.reduce((sum,c)=>sum+cardValue(c),0)
    });

    hand.push(...room.discards);
    room.discards=[];

    hand.push(room.stock.pop());

    room.drawn=true;

    sendStates(room);
  });

  socket.on("disconnect",() => {
    const code=socket.data.code;
    const room=rooms[code];
    if (!room) return;

    room.players=room.players.filter(p=>p.id!==socket.id);

    if (room.players.length===0) delete rooms[code];
    else sendStates(room);
  });

});

const PORT=process.env.PORT||3000;
server.listen(PORT,"0.0.0.0",()=>{
  console.log("ROOM avviato sulla porta "+PORT);
});
function cardValue(c) {
  if (c.joker) return 50;
  if (c.rank === "2") return 15;
  if (c.rank === "A") return 15;

  if (c.rank === "3") {
    return c.suit === "♥" || c.suit === "♦" ? 100 : 5;
  }

  if (["4","5","6","7"].includes(c.rank)) return 5;

  return 10;
}
