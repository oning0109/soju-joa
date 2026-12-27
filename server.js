const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// .env 파일 간단 로드 (외부 패키지 불필요)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf-8')
    .split(/\r?\n/)
    .forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) return;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = val;
    });
}

const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '';
const DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || '';
const DISCORD_REDIRECT_URI = process.env.DISCORD_REDIRECT_URI || 'http://localhost:3000/auth/discord/callback';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// 메모리 세션 저장소 (sessionId -> { discordId, nickname, username, avatarUrl })
const sessions = new Map();

function parseCookies(cookieHeader) {
  const list = {};
  if (!cookieHeader) return list;
  cookieHeader.split(';').forEach((cookie) => {
    const parts = cookie.split('=');
    const key = parts.shift().trim();
    const val = decodeURIComponent(parts.join('='));
    list[key] = val;
  });
  return list;
}

function getSessionUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  if (!cookies.sid) return null;
  return sessions.get(cookies.sid) || null;
}

app.use(express.static(path.join(__dirname, 'public')));

// 현재 로그인 유저 정보 확인
app.get('/api/me', (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  res.json({ user });
});

// 디스코드 OAuth2 로그인 시작
app.get('/auth/discord', (req, res) => {
  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET) {
    return res
      .status(500)
      .send('서버에 DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET이 설정되지 않았습니다. (.env 파일을 확인하세요)');
  }
  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_REDIRECT_URI,
    response_type: 'code',
    scope: 'identify'
  });
  res.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
});

// 디스코드 OAuth2 콜백
app.get('/auth/discord/callback', async (req, res) => {
  const { code } = req.query;
  if (!code) return res.redirect('/?auth_error=no_code');

  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        client_secret: DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: DISCORD_REDIRECT_URI
      })
    });

    if (!tokenRes.ok) return res.redirect('/?auth_error=token_failed');
    const tokenData = await tokenRes.json();

    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    if (!userRes.ok) return res.redirect('/?auth_error=user_failed');
    const discordUser = await userRes.json();

    const avatarUrl = discordUser.avatar
      ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=128`
      : `https://cdn.discordapp.com/embed/avatars/${Number(discordUser.id) % 5}.png`;

    const sessionId = crypto.randomBytes(24).toString('hex');
    sessions.set(sessionId, {
      discordId: discordUser.id,
      nickname: discordUser.global_name || discordUser.username,
      username: discordUser.username,
      avatarUrl
    });

    res.setHeader('Set-Cookie', `sid=${sessionId}; Path=/; HttpOnly; SameSite=Lax`);
    res.redirect('/');
  } catch (err) {
    console.error('Discord OAuth2 Error:', err);
    res.redirect('/?auth_error=server_error');
  }
});

app.post('/auth/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.sid) sessions.delete(cookies.sid);
  res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// 1~20번 주루마블 보드판 데이터 (첨부 이미지 기준)
const BOARD_TILES = [
  { id: 1, title: '출발', desc: '한 바퀴 완주 시 축하주 한 잔!', icon: '🚩', color: 'cyan' },
  { id: 2, title: '나만 마셔', desc: '걸린 사람 혼자 시원하게 한 잔!', icon: '🥛', color: 'pink' },
  { id: 3, title: '나 빼고 다 마셔', desc: '나를 제외한 나머지 전원 한 잔!', icon: '🍻', color: 'cyan' },
  { id: 4, title: '다 같이 짠', desc: '모두 함께 건배하고 한 잔!', icon: '🥂', color: 'yellow' },
  { id: 5, title: '노래 한 소절', desc: '마이크 켜고 노래 한 소절 부르기! (실패 시 원샷)', icon: '🎤', color: 'pink' },
  { id: 6, title: '물 한 잔', desc: '잠시 쉬어가는 타임! 물 한 잔 마시기', icon: '💧', color: 'cyan' },
  { id: 7, title: '지목 마시기', desc: '원하는 사람 1명을 지목해서 마시게 하기!', icon: '👆', color: 'yellow' },
  { id: 8, title: '말투 제한', desc: '다음 내 턴까지 정해진 말투 쓰기 (예: ~다냥, 사극체)', icon: '💬', color: 'pink' },
  { id: 9, title: '안주 타임', desc: '모두 맛있게 안주 하나씩 먹기!', icon: '🥗', color: 'cyan' },
  { id: 10, title: '주사위 한 번 더', desc: '보너스! 주사위를 한 번 더 굴립니다.', icon: '🎲', color: 'yellow', special: 'EXTRA_TURN' },
  { id: 11, title: '원샷', desc: '자비란 없다! 지금 당장 원샷!', icon: '🍷', color: 'pink' },
  { id: 12, title: '영어 금지', desc: '다음 내 턴까지 영어 사용 금지! (어기면 한 잔)', icon: '🚫', color: 'cyan' },
  { id: 13, title: '눈치게임', desc: '지금 바로 눈치게임 시작! 걸리거나 마지막에 남은 사람 한 잔!', icon: '👀', color: 'yellow' },
  { id: 14, title: '밸런스 게임', desc: '주제 하나 던지고 소수파가 마시기! (동점이면 다 같이 한 잔)', icon: '⚖️', color: 'pink' },
  { id: 15, title: '초성퀴즈', desc: '내가 내는 초성 퀴즈! 가장 늦게 맞힌 사람 한 잔', icon: 'ㄱㄴㄷ', color: 'cyan' },
  { id: 16, title: '칭찬 3가지', desc: '지목한 사람의 칭찬 3가지 말하기 (못하면 한 잔)', icon: '👍', color: 'yellow' },
  { id: 17, title: '2잔 마시기', desc: '오늘의 당첨! 두 잔 연속 마시기', icon: '🍻', color: 'pink' },
  { id: 18, title: '순서 바꾸기', desc: '진행 방향이 반대로 바뀝니다!', icon: '🔄', color: 'cyan', special: 'REVERSE' },
  { id: 19, title: '무인도', desc: '무인도에 갇혔습니다! 다음 1턴을 쉽니다.', icon: '🏝️', color: 'yellow', special: 'ISLAND' },
  { id: 20, title: '모두 반샷', desc: '마지막 칸 기념! 다 같이 반샷!', icon: '🥃', color: 'pink' }
];

const PLAYER_COLORS = [
  '#00f3ff', '#ff2a85', '#ffe600', '#39ff14',
  '#b026ff', '#ff7b00', '#ff3b3b', '#ffffff'
];

const MAX_PLAYERS = 8;
const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function sanitizeRoomState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    players: room.players,
    currentTurnIndex: room.currentTurnIndex,
    direction: room.direction,
    lastEvent: room.lastEvent,
    logs: room.logs.slice(-15)
  };
}

function advanceTurn(room) {
  const len = room.players.length;
  if (len === 0) return;
  room.currentTurnIndex = (room.currentTurnIndex + room.direction + len) % len;
}

// Socket.io 인증 미들웨어: 디스코드 로그인된 세션만 허용
io.use((socket, next) => {
  const cookies = parseCookies(socket.handshake.headers.cookie);
  const user = cookies.sid ? sessions.get(cookies.sid) : null;
  if (!user) {
    return next(new Error('UNAUTHORIZED'));
  }
  socket.data.user = user;
  next();
});

io.on('connection', (socket) => {
  const user = socket.data.user;

  socket.on('createRoom', (_, callback) => {
    const code = generateRoomCode();
    const player = {
      id: socket.id,
      discordId: user.discordId,
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      color: PLAYER_COLORS[0],
      position: 0,
      skipTurn: 0
    };

    const room = {
      code,
      hostId: socket.id,
      status: 'waiting',
      players: [player],
      currentTurnIndex: 0,
      direction: 1,
      lastEvent: null,
      logs: [`🎉 ${user.nickname}님이 방을 만들었습니다. (방 코드: ${code})`]
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;

    callback({ ok: true, room: sanitizeRoomState(room), board: BOARD_TILES });
  });

  socket.on('joinRoom', ({ roomCode }, callback) => {
    const code = (roomCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return callback({ error: '존재하지 않는 방 코드입니다.' });
    if (room.players.length >= MAX_PLAYERS) return callback({ error: '방이 가득 찼습니다. (최대 8명)' });
    if (room.status === 'playing') return callback({ error: '이미 게임이 진행 중입니다.' });

    const usedColors = new Set(room.players.map((p) => p.color));
    const availableColor = PLAYER_COLORS.find((c) => !usedColors.has(c)) || PLAYER_COLORS[0];

    const player = {
      id: socket.id,
      discordId: user.discordId,
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      color: availableColor,
      position: 0,
      skipTurn: 0
    };

    room.players.push(player);
    room.logs.push(`👋 ${user.nickname}님이 입장했습니다.`);
    socket.join(code);
    socket.data.roomCode = code;

    io.to(code).emit('roomUpdated', sanitizeRoomState(room));
    callback({ ok: true, room: sanitizeRoomState(room), board: BOARD_TILES });
  });

  socket.on('startGame', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;

    room.status = 'playing';
    room.currentTurnIndex = 0;
    room.direction = 1;
    room.players.forEach((p) => {
      p.position = 0;
      p.skipTurn = 0;
    });
    room.logs.push('🚀 게임이 시작되었습니다! 첫 번째 차례부터 주사위를 굴려주세요.');
    room.lastEvent = null;

    io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
  });

  socket.on('rollDice', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing') return;

    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== socket.id) return;

    if (currentPlayer.skipTurn > 0) {
      currentPlayer.skipTurn -= 1;
      const msg = `🏝️ ${currentPlayer.nickname}님은 무인도에 있어 이번 턴을 쉽니다.`;
      room.logs.push(msg);
      room.lastEvent = {
        player: currentPlayer.nickname,
        avatarUrl: currentPlayer.avatarUrl,
        color: currentPlayer.color,
        dice: 0,
        tile: BOARD_TILES[currentPlayer.position],
        message: msg
      };
      advanceTurn(room);
      io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
      return;
    }

    const dice = Math.floor(Math.random() * 6) + 1;
    const oldPos = currentPlayer.position;
    const newPos = (oldPos + dice) % BOARD_TILES.length;
    currentPlayer.position = newPos;

    const tile = BOARD_TILES[newPos];
    let extraTurn = false;

    if (tile.special === 'EXTRA_TURN') {
      extraTurn = true;
    } else if (tile.special === 'REVERSE') {
      room.direction *= -1;
    } else if (tile.special === 'ISLAND') {
      currentPlayer.skipTurn = 1;
    }

    const passStart = oldPos + dice >= BOARD_TILES.length && newPos !== 0;
    let logMsg = `🎲 ${currentPlayer.nickname}: [${dice}] → ${tile.id}번 [${tile.title}]`;
    if (passStart) logMsg += ' (출발점 통과!)';
    room.logs.push(logMsg);

    room.lastEvent = {
      player: currentPlayer.nickname,
      avatarUrl: currentPlayer.avatarUrl,
      color: currentPlayer.color,
      dice,
      tile,
      passStart
    };

    if (!extraTurn) {
      advanceTurn(room);
    }

    io.to(room.code).emit('diceRolled', {
      dice,
      room: sanitizeRoomState(room)
    });
  });

  socket.on('resetGame', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;

    room.status = 'waiting';
    room.currentTurnIndex = 0;
    room.direction = 1;
    room.lastEvent = null;
    room.players.forEach((p) => {
      p.position = 0;
      p.skipTurn = 0;
    });
    room.logs.push('🔄 방장이 게임을 초기화했습니다.');
    io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    const idx = room.players.findIndex((p) => p.id === socket.id);
    if (idx === -1) return;

    const [removed] = room.players.splice(idx, 1);
    room.logs.push(`🚪 ${removed.nickname}님이 퇴장했습니다.`);

    if (room.players.length === 0) {
      rooms.delete(code);
      return;
    }

    if (room.hostId === socket.id) {
      room.hostId = room.players[0].id;
      room.logs.push(`👑 ${room.players[0].nickname}님이 새로운 방장이 되었습니다.`);
    }

    if (room.currentTurnIndex >= room.players.length) {
      room.currentTurnIndex = 0;
    }

    io.to(code).emit('roomUpdated', sanitizeRoomState(room));
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`주루마블 서버 실행 중: http://localhost:${PORT}`);
});
