const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { RoomManager } = require('./roomManager');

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
  res.json({ ok: true, rooms: roomManager.rooms.size });
});

const roomManager = new RoomManager(io);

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

  socket.on('disconnect', () => {
    roomManager.leaveRoom(socket);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Tiến Lên Miền Nam Online server running on port ${PORT}`);
});
