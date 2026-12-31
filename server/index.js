const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { RoomManager } = require('./roomManager');
const { CaroRoomManager } = require('./caroRoomManager');
const { XiDachRoomManager } = require('./xiDachRoomManager');
const { LotoRoomManager } = require('./lotoRoomManager');
const { CoTuongRoomManager } = require('./coTuongRoomManager');
const { CoVuaRoomManager } = require('./coVuaRoomManager');
const { MaSoiRoomManager } = require('./maSoiRoomManager');

const PORT = Number(process.env.PORT) || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

// Serve static web UI and shared game engine
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/engine', express.static(path.join(__dirname, '..', 'engine')));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    rooms: roomManager.rooms.size,
    caroRooms: caroRoomManager.rooms.size,
    xiDachRooms: xiDachRoomManager.rooms.size,
    lotoRooms: lotoRoomManager.rooms.size,
    coTuongRooms: coTuongRoomManager.rooms.size,
    coVuaRooms: coVuaRoomManager.rooms.size,
    maSoiRooms: maSoiRoomManager.rooms.size,
  });
});

const roomManager = new RoomManager(io);
const caroRoomManager = new CaroRoomManager(io);
const xiDachRoomManager = new XiDachRoomManager(io);
const lotoRoomManager = new LotoRoomManager(io);
const coTuongRoomManager = new CoTuongRoomManager(io);
const coVuaRoomManager = new CoVuaRoomManager(io);
const maSoiRoomManager = new MaSoiRoomManager(io);

io.on('connection', (socket) => {
  socket.on('create_room', (payload, cb) => {
    const res = roomManager.createRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });

  socket.on('join_room', (payload, cb) => {
    const res = roomManager.joinRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });

  socket.on('leave_room', () => {
    roomManager.leaveRoom(socket, true);
  });

  socket.on('add_bot', (_payload, cb) => {
    const res = roomManager.addBot(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('remove_player', (payload, cb) => {
    const res = roomManager.removePlayer(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });

  socket.on('update_settings', (payload, cb) => {
    const res = roomManager.updateSettings(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });

  socket.on('start_game', (_payload, cb) => {
    const res = roomManager.startGame(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('return_lobby', (_payload, cb) => {
    const res = roomManager.returnToLobby(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('play_cards', (payload, cb) => {
    const res = roomManager.playCards(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });

  socket.on('pass_turn', (_payload, cb) => {
    const res = roomManager.passTurn(socket);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('send_chat', (payload, cb) => {
    const res = roomManager.sendChat(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });

  socket.on('throw_item', (payload, cb) => {
    const res = roomManager.throwItem(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });

  // --- Cờ Caro Online events ---
  socket.on('caro_create_room', (payload, cb) => {
    const res = caroRoomManager.createRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_join_room', (payload, cb) => {
    const res = caroRoomManager.joinRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_leave_room', () => {
    caroRoomManager.leaveRoom(socket, true);
  });
  socket.on('caro_add_bot', (_payload, cb) => {
    const res = caroRoomManager.addBot(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_remove_player', (payload, cb) => {
    const res = caroRoomManager.removePlayer(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_update_settings', (payload, cb) => {
    const res = caroRoomManager.updateSettings(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_start_game', (_payload, cb) => {
    const res = caroRoomManager.startGame(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_rematch', (_payload, cb) => {
    const res = caroRoomManager.rematch(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_return_lobby', (_payload, cb) => {
    const res = caroRoomManager.returnToLobby(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_move', (payload, cb) => {
    const res = caroRoomManager.makeMove(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('caro_surrender', (_payload, cb) => {
    const res = caroRoomManager.surrender(socket);
    if (typeof cb === 'function') cb(res);
  });

  // --- Xì Dách Online events ---
  socket.on('xd_create_room', (payload, cb) => {
    const res = xiDachRoomManager.createRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_join_room', (payload, cb) => {
    const res = xiDachRoomManager.joinRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_leave_room', () => {
    xiDachRoomManager.leaveRoom(socket, true);
  });
  socket.on('xd_add_bot', (_payload, cb) => {
    const res = xiDachRoomManager.addBot(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_remove_player', (payload, cb) => {
    const res = xiDachRoomManager.removePlayer(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_update_settings', (payload, cb) => {
    const res = xiDachRoomManager.updateSettings(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_rotate_dealer', (payload, cb) => {
    const res = xiDachRoomManager.rotateDealer(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_start_game', (_payload, cb) => {
    const res = xiDachRoomManager.startGame(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_return_lobby', (_payload, cb) => {
    const res = xiDachRoomManager.returnToLobby(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_hit', (_payload, cb) => {
    const res = xiDachRoomManager.hit(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_stand', (_payload, cb) => {
    const res = xiDachRoomManager.stand(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_reveal_player', (payload, cb) => {
    const res = xiDachRoomManager.revealPlayer(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('xd_reveal_all', (_payload, cb) => {
    const res = xiDachRoomManager.revealAll(socket);
    if (typeof cb === 'function') cb(res);
  });

  // --- Lô Tô 90 số Online events ---
  socket.on('lt_create_room', (payload, cb) => {
    const res = lotoRoomManager.createRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_join_room', (payload, cb) => {
    const res = lotoRoomManager.joinRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_leave_room', () => {
    lotoRoomManager.leaveRoom(socket, true);
  });
  socket.on('lt_pick_ticket', (payload, cb) => {
    const res = lotoRoomManager.pickTicket(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_reroll_ticket', (payload, cb) => {
    const res = lotoRoomManager.rerollTicket(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_toggle_ready', (_payload, cb) => {
    const res = lotoRoomManager.toggleReady(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_start_game', (payload, cb) => {
    const res = lotoRoomManager.startGame(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_return_lobby', (_payload, cb) => {
    const res = lotoRoomManager.returnToLobby(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_set_auto', (payload, cb) => {
    const res = lotoRoomManager.setAutoDraw(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_draw', (_payload, cb) => {
    const res = lotoRoomManager.drawNumber(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('lt_claim_kinh', (_payload, cb) => {
    const res = lotoRoomManager.claimKinh(socket);
    if (typeof cb === 'function') cb(res);
  });

  // --- Cờ Tướng Online events ---
  socket.on('ct_create_room', (payload, cb) => {
    const res = coTuongRoomManager.createRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_join_room', (payload, cb) => {
    const res = coTuongRoomManager.joinRoom(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_leave_room', () => {
    coTuongRoomManager.leaveRoom(socket, true);
  });
  socket.on('ct_add_bot', (_payload, cb) => {
    const res = coTuongRoomManager.addBot(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_remove_player', (payload, cb) => {
    const res = coTuongRoomManager.removePlayer(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_update_settings', (payload, cb) => {
    const res = coTuongRoomManager.updateSettings(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_start_game', (_payload, cb) => {
    const res = coTuongRoomManager.startGame(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_rematch', (_payload, cb) => {
    const res = coTuongRoomManager.rematch(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_return_lobby', (_payload, cb) => {
    const res = coTuongRoomManager.returnToLobby(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_move', (payload, cb) => {
    const res = coTuongRoomManager.makeMove(socket, payload || {});
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_undo', (_payload, cb) => {
    const res = coTuongRoomManager.undoMove(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_offer_draw', (_payload, cb) => {
    const res = coTuongRoomManager.offerDraw(socket);
    if (typeof cb === 'function') cb(res);
  });
  socket.on('ct_surrender', (_payload, cb) => {
    const res = coTuongRoomManager.surrender(socket);
    if (typeof cb === 'function') cb(res);
  });

  // --- Cờ Vua Online events ---
  socket.on('cv_create_room', (payload, cb) => { const r = coVuaRoomManager.createRoom(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('cv_join_room', (payload, cb) => { const r = coVuaRoomManager.joinRoom(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('cv_leave_room', () => { coVuaRoomManager.leaveRoom(socket, true); });
  socket.on('cv_add_bot', (_p, cb) => { const r = coVuaRoomManager.addBot(socket); if (typeof cb === 'function') cb(r); });
  socket.on('cv_remove_player', (payload, cb) => { const r = coVuaRoomManager.removePlayer(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('cv_update_settings', (payload, cb) => { const r = coVuaRoomManager.updateSettings(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('cv_start_game', (_p, cb) => { const r = coVuaRoomManager.startGame(socket); if (typeof cb === 'function') cb(r); });
  socket.on('cv_rematch', (_p, cb) => { const r = coVuaRoomManager.rematch(socket); if (typeof cb === 'function') cb(r); });
  socket.on('cv_return_lobby', (_p, cb) => { const r = coVuaRoomManager.returnToLobby(socket); if (typeof cb === 'function') cb(r); });
  socket.on('cv_move', (payload, cb) => { const r = coVuaRoomManager.makeMove(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('cv_undo', (_p, cb) => { const r = coVuaRoomManager.undoMove(socket); if (typeof cb === 'function') cb(r); });
  socket.on('cv_offer_draw', (_p, cb) => { const r = coVuaRoomManager.offerDraw(socket); if (typeof cb === 'function') cb(r); });
  socket.on('cv_surrender', (_p, cb) => { const r = coVuaRoomManager.surrender(socket); if (typeof cb === 'function') cb(r); });

  // --- Ma Sói Online events ---
  socket.on('ms_create_room', (payload, cb) => { const r = maSoiRoomManager.createRoom(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('ms_join_room', (payload, cb) => { const r = maSoiRoomManager.joinRoom(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('ms_leave_room', () => { maSoiRoomManager.leaveRoom(socket, true); });
  socket.on('ms_add_bot', (_p, cb) => { const r = maSoiRoomManager.addBot(socket); if (typeof cb === 'function') cb(r); });
  socket.on('ms_remove_player', (payload, cb) => { const r = maSoiRoomManager.removePlayer(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('ms_update_settings', (payload, cb) => { const r = maSoiRoomManager.updateSettings(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('ms_start_game', (_p, cb) => { const r = maSoiRoomManager.startGame(socket); if (typeof cb === 'function') cb(r); });
  socket.on('ms_return_lobby', (_p, cb) => { const r = maSoiRoomManager.returnToLobby(socket); if (typeof cb === 'function') cb(r); });
  socket.on('ms_night_action', (payload, cb) => { const r = maSoiRoomManager.nightAction(socket, payload || {}); if (typeof cb === 'function') cb(r); });
  socket.on('ms_skip_vote', (_p, cb) => { const r = maSoiRoomManager.skipToVote(socket); if (typeof cb === 'function') cb(r); });
  socket.on('ms_day_vote', (payload, cb) => { const r = maSoiRoomManager.dayVote(socket, payload || {}); if (typeof cb === 'function') cb(r); });

  socket.on('disconnect', () => {
    roomManager.leaveRoom(socket);
    caroRoomManager.leaveRoom(socket);
    xiDachRoomManager.leaveRoom(socket);
    lotoRoomManager.leaveRoom(socket);
    coTuongRoomManager.leaveRoom(socket);
    coVuaRoomManager.leaveRoom(socket);
    maSoiRoomManager.leaveRoom(socket);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Tiến Lên Miền Nam Online server running on port ${PORT}`);
});
