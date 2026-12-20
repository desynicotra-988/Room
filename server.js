const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const rooms = new Map();
const suits = ["♠", "♣", "♥", "♦"];
const red = new Set(["♥", "♦"]);

function makeDeck() {
  const deck = [];
  for (let d = 0; d < 2; d++) {
    for (const suit of suits) {
      for (const rank of ["A","2","3","4","5","6","7","8","9","10","J","Q","K"]) {
        deck.push({ id: crypto.randomUUID(), rank, suit, deck: d, joker: false });
      }
    }
  }
  // Due jolly grandi per mazzo Scala 40.
  for (let i = 0; i < 4; i++) deck.push({ id: crypto.randomUUID(), rank: "JOLLY", suit: "★", deck: i, joker: true });
  return deck;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function isWild(c) { return c.rank === "2" || c.joker; }
function cardValue(c) {
  if (c.joker) return 50;
  if (c.rank === "2" || c.rank === "A") return 15;
  if (c.rank === "3") return red.has(c.suit) ? 100 : 5;
  return red.has(c.suit) ? 10 : 5;
}
function meldValue(cards) {
  const naturals = cards.filter(c => !isWild(c));
  const wilds = cards.filter(isWild);
  let total = cards.reduce((s,c) => s + cardValue(c), 0);
  // Raddoppio: almeno sei carte naturali dello stesso valore in un tris.
  if (cards.length >= 6 && naturals.length >= 6 && naturals.every(c => naturals[0].rank === c.rank)) {
    total = naturals.reduce((s,c) => s + cardValue(c) * 2, 0) + wilds.reduce((s,c) => s + cardValue(c), 0);
  }
  return total;
}
function isSet(cards) {
  if (cards.length < 3 || cards.filter(isWild).length > 1) return false;
  const n = cards.filter(c => !isWild(c));
  return n.length >= 2 && n.every(c => c.rank === n[0].rank);
}
const order = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];
function isRun(cards) {
  if (cards.length < 3 || cards.filter(isWild).length > 1) return false;
  const n = cards.filter(c => !isWild(c));
  if (n.length < 2 || !n.every(c => c.suit === n[0].suit)) return false;
  const vals = n.map(c => order.indexOf(c.rank)).sort((a,b)=>a-b);
  if (new Set(vals).size !== vals.length) return false;
  // Sequenze consecutive; asso alto o basso non è ancora configurabile.
  return vals[vals.length-1] - vals[0] === vals.length - 1;
}
function validMeld(cards) { return isSet(cards) || isRun(cards); }
function publicState(room) {
  return {
    code: room.code,
    started: room.started,
    players: room.players.map(p => ({ name:p.name, connected:p.connected, score:p.score, opened:p.opened, tube:p.score >= 1200 })),
    turn: room.turn,
    stockCount: room.stock.length,
    discardTop: room.discard.at(-1) || null,
    discardCount: room.discard.length,
    melds: room.melds,
    hand: null
  };
}
function sendRoom(room) {
  for (const p of room.players) {
    const s = io.sockets.sockets.get(p.socketId);
    if (s) s.emit("state", { ...publicState(room), me:p.id, hand:p.hand });
  }
}
function roomFor(socket) {
  const code = socket.data.room;
  const room = rooms.get(code);
  if (!room) throw new Error("Stanza non trovata.");
  const p = room.players.find(x => x.id === socket.id);
  if (!p) throw new Error("Giocatore non trovato.");
  return { room, p };
}
function takeFromHand(p, ids) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) throw new Error("Selezione carte non valida.");
  const cards = ids.map(id => p.hand.find(c => c.id === id));
  if (cards.some(c => !c)) throw new Error("Una o più carte non sono nella tua mano.");
  p.hand = p.hand.filter(c => !ids.includes(c.id));
  return cards;
}
function current(room, p) {
  if (room.players[room.turn] !== p) throw new Error("Non è il tuo turno.");
}
function finishRound(room, winner) {
  const loser = room.players.find(p => p !== winner);
  const penalty = loser.hand.reduce((s,c)=>s+cardValue(c),0);
  winner.score += 30;
  loser.score -= penalty;
  room.lastResult = `${winner.name} ha chiuso! Bonus +30; penalità avversario -${penalty}.`;
  room.started = false;
  room.turn = 0;
}
function recycle(room) {
  if (room.stock.length === 0 && room.discard.length > 1) {
    const top = room.discard.pop();
    room.stock = shuffle(room.discard);
    room.discard = [top];
  }
}
io.on("connection", socket => {
  socket.on("create", ({name}) => {
    try {
      const code = crypto.randomBytes(3).toString("hex").toUpperCase();
      const room = { code, started:false, players:[{id:socket.id,socketId:socket.id,name:(name||"Giocatore 1").slice(0,20),hand:[],score:0,opened:false,connected:true}], stock:[],discard:[],melds:[],turn:0 };
      rooms.set(code, room); socket.data.room=code;
      socket.emit("joined", {code, seat:0}); sendRoom(room);
    } catch(e) { socket.emit("errorMsg", e.message); }
  });
  socket.on("join", ({code,name}) => {
    try {
      const room = rooms.get((code||"").toUpperCase());
      if (!room || room.players.length >= 2 || room.started) throw new Error("Codice non valido o stanza già piena.");
      room.players.push({id:socket.id,socketId:socket.id,name:(name||"Giocatore 2").slice(0,20),hand:[],score:0,opened:false,connected:true});
      socket.data.room=room.code; socket.emit("joined",{code:room.code,seat:1}); sendRoom(room);
    } catch(e) { socket.emit("errorMsg", e.message); }
  });
  socket.on("start", () => {
    try {
      const {room,p}=roomFor(socket);
      if (room.players[0] !== p || room.players.length !== 2 || room.started) throw new Error("Servono due giocatori; solo chi crea la stanza può iniziare.");
      room.stock=shuffle(makeDeck()); room.discard=[]; room.melds=[]; room.lastResult=null;
      room.players.forEach(pl=>{pl.hand=room.stock.splice(0,15);pl.opened=false;});
      room.turn=0; room.started=true; sendRoom(room);
    } catch(e) { socket.emit("errorMsg",e.message); }
  });
  socket.on("draw", () => {
    try {
      const {room,p}=roomFor(socket); current(room,p);
      if (!room.started) throw new Error("La mano non è iniziata.");
      if (p.hand.length && p.drew) throw new Error("Hai già pescato.");
      recycle(room);
      if (room.stock.length < 2) throw new Error("Non ci sono abbastanza carte per pescare.");
      p.hand.push(room.stock.pop(),room.stock.pop()); p.drew=true; sendRoom(room);
    } catch(e) { socket.emit("errorMsg",e.message); }
  });
  socket.on("takeDiscard", () => {
    try {
      const {room,p}=roomFor(socket); current(room,p);
      if (!room.started || p.drew) throw new Error("Non puoi raccogliere gli scarti adesso.");
      const top=room.discard.at(-1);
      if (!top) throw new Error("Non ci sono scarti.");
      const matching=p.hand.filter(c=>!isWild(c) && !top.joker && c.rank===top.rank);
      if (matching.length < 2) throw new Error("Servono due carte naturali dello stesso valore della carta in cima agli scarti.");
      if (p.score>=1200 && !p.opened) throw new Error("Sei in TUBO: per raccogliere gli scarti devi poter aprire con almeno 150 punti.");
      const pile=room.discard.splice(0);
      const used=pile.pop();
      p.hand.push(...pile);
      const meld=[matching[0],matching[1],used];
      p.hand=p.hand.filter(c=>c.id!==matching[0].id && c.id!==matching[1].id);
      if (p.score>=1200 && !p.opened && meldValue(meld)<150) {
        p.hand.push(...meld); room.discard=[used]; throw new Error("La combinazione obbligatoria non raggiunge 150 punti.");
      }
      room.melds.push({owner:p.id,cards:meld,value:meldValue(meld)});
      p.score+=meldValue(meld); p.opened=true; p.drew=true; sendRoom(room);
    } catch(e) { socket.emit("errorMsg",e.message); }
  });
  socket.on("meld", ({ids}) => {
    try {
      const {room,p}=roomFor(socket); current(room,p);
      if (!p.drew) throw new Error("Prima devi pescare due carte o raccogliere gli scarti.");
      const cards=ids.map(id=>p.hand.find(c=>c.id===id)).filter(Boolean);
      if (cards.length!==ids.length || !validMeld(cards)) throw new Error("Combinazione non valida: tris/gruppo o scala dello stesso seme, con massimo un jolly.");
      const value=meldValue(cards);
      if (p.score>=1200 && !p.opened && value<150) throw new Error("In TUBO devi aprire con almeno 150 punti.");
      takeFromHand(p,ids);
      room.melds.push({owner:p.id,cards,value});
      p.score+=value; p.opened=true; sendRoom(room);
    } catch(e) { socket.emit("errorMsg",e.message); }
  });
  socket.on("discard", ({id}) => {
    try {
      const {room,p}=roomFor(socket); current(room,p);
      if (!p.drew) throw new Error("Prima devi pescare due carte.");
      const cards=takeFromHand(p,[id]); room.discard.push(cards[0]);
      p.drew=false;
      if (p.hand.length===0) finishRound(room,p);
      else room.turn=1-room.turn;
      room.players.forEach(pl=>pl.drew=false);
      sendRoom(room);
    } catch(e) { socket.emit("errorMsg",e.message); }
  });
  socket.on("disconnect", () => {
    const room=rooms.get(socket.data.room);
    if (room) { const p=room.players.find(x=>x.id===socket.id); if(p)p.connected=false; sendRoom(room); }
  });
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log("ROOM in ascolto sulla porta "+PORT));
