const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// .env 파일 간단 로드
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

app.get('/api/me', (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  res.json({ user });
});

app.get('/auth/discord', (req, res) => {
  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET) {
    return res
      .status(500)
      .send('서버에 DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET이 설정되지 않았습니다.');
  }
  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_REDIRECT_URI,
    response_type: 'code',
    scope: 'identify'
  });
  res.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
});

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

// 1~20번 XP + 음주 + 5종 미니게임 보드판
const BOARD_TILES = [
  { id: 1, title: '출발', desc: '완주 보너스 +200 XP!', icon: '🚩', color: 'cyan', xp: 0 },
  { id: 2, title: '랜덤 건배~', desc: '랜덤으로 뽑힌 참여자 1명과 함께 1잔! (둘 다 +100 XP)', icon: '🥂', color: 'pink', xp: 100, drinks: 1, randomToast: true },
  { id: 3, title: '⚡ 연타 대결', desc: '랜덤 상대와 5초 광클! 승자 +200 XP 뺏기 (패자 +1잔)', icon: '⚡', color: 'yellow', minigame: 'CLICKER' },
  { id: 4, title: '나 빼고 건배~', desc: '나를 제외한 나머지 전원 1잔 마시기!', icon: '🍻', color: 'cyan', othersDrinks: 1, xp: 100 },
  { id: 5, title: '🎯 순발력 게임', desc: '초록불이 켜지면 0.5초 안에 클릭! (성공 +200 XP / 실패 +1잔)', icon: '🎯', color: 'pink', minigame: 'REACTION' },
  { id: 6, title: '물 한 잔', desc: '잠시 쉬어가는 타임! +50 XP', icon: '💧', color: 'cyan', xp: 50 },
  { id: 7, title: '🧠 기억력 게임', desc: '네온 패턴 기억하기! 성공 +250 XP / 실패 -150 XP & +1잔', icon: '🧠', color: 'yellow', minigame: 'MEMORY' },
  { id: 8, title: '🎲 홀짝 맞히기', desc: '주사위 홀/짝 맞히기! 성공 +150 XP / 실패 -100 XP & +1잔', icon: '🎲', color: 'pink', minigame: 'ODDEVEN' },
  { id: 9, title: '안주 타임', desc: '맛있게 안주 먹고 +100 XP 회복!', icon: '🥗', color: 'cyan', xp: 100 },
  { id: 10, title: '주사위 한 번 더', desc: '보너스! +100 XP & 주사위 한 번 더!', icon: '✨', color: 'yellow', xp: 100, special: 'EXTRA_TURN' },
  { id: 11, title: '원샷 벌칙', desc: '자비란 없다! +2잔 마시고 -100 XP', icon: '🍷', color: 'pink', xp: -100, drinks: 2 },
  { id: 12, title: '⏱️ 타이밍 게임', desc: '게이지를 초록 구간에 멈추기! 성공 +250 XP / 실패 +1잔', icon: '⏱️', color: 'cyan', minigame: 'TIMING' },
  { id: 13, title: '랜덤 건배~', desc: '랜덤으로 뽑힌 참여자 1명과 함께 1잔! (둘 다 +100 XP)', icon: '🥂', color: 'yellow', xp: 100, drinks: 1, randomToast: true },
  { id: 14, title: '👉 마녀사냥', desc: '모두 1명씩 지목! 가장 많이 지목된 사람이 1잔 (-150 XP)', icon: '👉', color: 'pink', minigame: 'VOTE' },
  { id: 15, title: '🧠 기억력 게임', desc: '네온 패턴 기억하기! 성공 +250 XP / 실패 -150 XP & +1잔', icon: '🧠', color: 'cyan', minigame: 'MEMORY' },
  { id: 16, title: '대박 찬스', desc: '잭팟! +300 XP 획득', icon: '🏆', color: 'yellow', xp: 300 },
  { id: 17, title: '나 빼고 건배~', desc: '나 빼고 전원 1잔! 나는 +150 XP', icon: '🍻', color: 'pink', othersDrinks: 1, xp: 150 },
  { id: 18, title: '순서 바꾸기', desc: '진행 방향이 반대로 바뀝니다!', icon: '🔄', color: 'cyan', special: 'REVERSE' },
  { id: 19, title: '무인도', desc: '무인도에 갇혔습니다! 다음 1턴 쉬기 (-50 XP)', icon: '🏝️', color: 'yellow', xp: -50, special: 'ISLAND' },
  { id: 20, title: '모두 건배~', desc: '마지막 칸 기념! 전원 +1잔 & +100 XP', icon: '🥃', color: 'pink', allXp: 100, allDrinks: 1 }
];

const PLAYER_COLORS = [
  '#00f3ff', '#ff2a85', '#ffe600', '#39ff14',
  '#b026ff', '#ff7b00', '#ff3b3b', '#ffffff'
];

const MAX_PLAYERS = 8;
const INITIAL_XP = 1000;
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
    turnCount: room.turnCount || 1,
    direction: room.direction,
    lastEvent: room.lastEvent,
    activeMinigame: room.activeMinigame,
    logs: room.logs.slice(-15)
  };
}

function advanceTurn(room) {
  const len = room.players.length;
  if (len === 0) return;
  room.currentTurnIndex = (room.currentTurnIndex + room.direction + len) % len;
  room.turnCount = (room.turnCount || 1) + 1;
}

io.use((socket, next) => {
  const cookies = parseCookies(socket.handshake.headers.cookie);
  const user = cookies.sid ? sessions.get(cookies.sid) : null;
  if (!user) return next(new Error('UNAUTHORIZED'));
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
      xp: INITIAL_XP,
      drinks: 0,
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
      activeMinigame: null,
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
      xp: INITIAL_XP,
      drinks: 0,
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
    room.turnCount = 1;
    room.direction = 1;
    room.rollLockUntil = 0;
    room.activeMinigame = null;
    room.players.forEach((p) => {
      p.position = 0;
      p.xp = INITIAL_XP;
      p.drinks = 0;
      p.skipTurn = 0;
    });
    room.logs.push('🚀 게임 시작! 모두 1,000 XP를 가지고 출발합니다.');
    room.lastEvent = null;

    io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
  });

  socket.on('rollDice', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing' || room.activeMinigame) return;

    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== socket.id) return;

    // 무인도 턴 쉬기는 쿨다운 없이 즉시 다음 턴으로 넘김
    if (currentPlayer.skipTurn > 0) {
      currentPlayer.skipTurn -= 1;
      room.rollLockUntil = 0;
      const msg = `🏝️ ${currentPlayer.nickname}님은 무인도에 있어 이번 턴을 쉬고 탈출합니다!`;
      room.logs.push(msg);
      room.lastEvent = {
        player: currentPlayer.nickname,
        tile: BOARD_TILES[currentPlayer.position],
        message: msg
      };
      advanceTurn(room);
      io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
      return;
    }

    // 무지성 연타/중복 굴림 방지 (주사위 눈금 애니메이션 시간에 맞춰 잠금)
    const now = Date.now();
    if (room.rollLockUntil && now < room.rollLockUntil) {
      socket.emit('rollRejected');
      return;
    }

    const dice = Math.floor(Math.random() * 6) + 1;
    room.rollLockUntil = now + (dice * 300 + 950);
    const oldPos = currentPlayer.position;
    const newPos = (oldPos + dice) % BOARD_TILES.length;
    currentPlayer.position = newPos;

    const passStart = oldPos + dice >= BOARD_TILES.length && newPos !== 0;
    if (passStart) {
      currentPlayer.xp += 200;
    }

    const tile = BOARD_TILES[newPos];

    // 일반 XP / 음주 효과 적용
    if (tile.xp) currentPlayer.xp = Math.max(0, currentPlayer.xp + tile.xp);
    if (tile.drinks) currentPlayer.drinks += tile.drinks;
    if (tile.allXp) {
      room.players.forEach((p) => {
        p.xp = Math.max(0, p.xp + tile.allXp);
      });
    }
    if (tile.allDrinks) {
      room.players.forEach((p) => {
        p.drinks += tile.allDrinks;
      });
    }
    if (tile.othersDrinks) {
      room.players.forEach((p) => {
        if (p.id !== currentPlayer.id) p.drinks += tile.othersDrinks;
      });
    }

    let customMessage = null;
    if (tile.randomToast) {
      const others = room.players.filter((p) => p.id !== currentPlayer.id);
      if (others.length > 0) {
        const partner = others[Math.floor(Math.random() * others.length)];
        partner.drinks += 1;
        partner.xp += 100;
        customMessage = `🥂 ${currentPlayer.nickname}님과 ${partner.nickname}님이 랜덤 당첨 건배! (둘 다 +1잔, +100 XP)`;
      } else {
        customMessage = `🥂 혼자서 짠! (+1잔, +100 XP)`;
      }
    }

    let logMsg = `🎲 ${currentPlayer.nickname}: [${dice}] → ${tile.id}번 [${tile.title}]`;
    if (passStart) logMsg += ' (+200 XP 완주!)';
    room.logs.push(logMsg);
    if (customMessage) room.logs.push(customMessage);

    room.lastEvent = {
      player: currentPlayer.nickname,
      dice,
      tile,
      passStart,
      message: customMessage
    };

    // 미니게임 칸인 경우 (모든 미니게임은 'ready' 단계부터 시작)
    if (tile.minigame === 'CLICKER') {
      const others = room.players.filter((p) => p.id !== currentPlayer.id);
      const opponent = others.length > 0 ? others[Math.floor(Math.random() * others.length)] : currentPlayer;
      const participants = opponent.id !== currentPlayer.id
        ? [
            { id: currentPlayer.id, nickname: currentPlayer.nickname },
            { id: opponent.id, nickname: opponent.nickname }
          ]
        : [{ id: currentPlayer.id, nickname: currentPlayer.nickname }];

      room.activeMinigame = {
        type: 'CLICKER',
        phase: 'ready',
        participants,
        readyIds: [],
        p1: { id: currentPlayer.id, nickname: currentPlayer.nickname, clicks: 0 },
        p2: { id: opponent.id, nickname: opponent.nickname, clicks: 0 }
      };

      io.to(room.code).emit('diceRolled', {
        dice,
        moverId: currentPlayer.id,
        oldPos,
        newPos,
        room: sanitizeRoomState(room)
      });
      return;
    }

    if (tile.minigame === 'MEMORY') {
      const sequence = Array.from({ length: 4 }, () => Math.floor(Math.random() * 4));
      room.activeMinigame = {
        type: 'MEMORY',
        phase: 'ready',
        participants: [{ id: currentPlayer.id, nickname: currentPlayer.nickname }],
        readyIds: [],
        playerId: currentPlayer.id,
        nickname: currentPlayer.nickname,
        sequence
      };
      io.to(room.code).emit('diceRolled', {
        dice,
        moverId: currentPlayer.id,
        oldPos,
        newPos,
        room: sanitizeRoomState(room)
      });
      return;
    }

    if (tile.minigame === 'REACTION' || tile.minigame === 'ODDEVEN' || tile.minigame === 'TIMING') {
      room.activeMinigame = {
        type: tile.minigame,
        phase: 'ready',
        participants: [{ id: currentPlayer.id, nickname: currentPlayer.nickname }],
        readyIds: [],
        playerId: currentPlayer.id,
        nickname: currentPlayer.nickname
      };
      io.to(room.code).emit('diceRolled', {
        dice,
        moverId: currentPlayer.id,
        oldPos,
        newPos,
        room: sanitizeRoomState(room)
      });
      return;
    }

    if (tile.minigame === 'VOTE') {
      room.activeMinigame = {
        type: 'VOTE',
        phase: 'ready',
        participants: room.players.map((p) => ({ id: p.id, nickname: p.nickname })),
        readyIds: [],
        votes: {}
      };
      io.to(room.code).emit('diceRolled', {
        dice,
        moverId: currentPlayer.id,
        oldPos,
        newPos,
        room: sanitizeRoomState(room)
      });
      return;
    }

    // 특수 칸 처리
    let extraTurn = false;
    if (tile.special === 'EXTRA_TURN') extraTurn = true;
    else if (tile.special === 'REVERSE') room.direction *= -1;
    else if (tile.special === 'ISLAND') currentPlayer.skipTurn = 1;

    if (!extraTurn) advanceTurn(room);

    io.to(room.code).emit('diceRolled', {
      dice,
      moverId: currentPlayer.id,
      oldPos,
      newPos,
      room: sanitizeRoomState(room)
    });
  });

  // 미니게임 준비 완료 수신
  socket.on('readyMinigame', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.activeMinigame || room.activeMinigame.phase !== 'ready') return;
    const mg = room.activeMinigame;

    const isParticipant = mg.participants.some((p) => p.id === socket.id);
    if (!isParticipant) return;

    if (!mg.readyIds.includes(socket.id)) {
      mg.readyIds.push(socket.id);
    }

    // 모든 참여자가 준비 완료되면 게임 시작
    const allReady = mg.participants.every((p) => mg.readyIds.includes(p.id));
    if (allReady) {
      mg.phase = 'playing';

      if (mg.type === 'CLICKER') {
        mg.endsAt = Date.now() + 5500;
        setTimeout(() => {
          if (!room.activeMinigame || room.activeMinigame !== mg) return;
          const p1 = room.players.find((p) => p.id === mg.p1.id);
          const p2 = room.players.find((p) => p.id === mg.p2.id);

          if (p1 && p2 && p1.id !== p2.id) {
            if (mg.p1.clicks >= mg.p2.clicks) {
              const steal = Math.min(200, p2.xp);
              p1.xp += steal;
              p2.xp -= steal;
              p2.drinks += 1;
              room.logs.push(`⚡ 연타 승리: ${p1.nickname}(${mg.p1.clicks}회) vs ${p2.nickname}(${mg.p2.clicks}회) → +${steal} XP!`);
            } else {
              const steal = Math.min(200, p1.xp);
              p2.xp += steal;
              p1.xp -= steal;
              p1.drinks += 1;
              room.logs.push(`⚡ 연타 승리: ${p2.nickname}(${mg.p2.clicks}회) vs ${p1.nickname}(${mg.p1.clicks}회) → +${steal} XP!`);
            }
          } else if (p1) {
            p1.xp += 100;
            room.logs.push(`⚡ 혼자 연타 연습 완료! (+100 XP)`);
          }

          room.activeMinigame = null;
          advanceTurn(room);
          io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
        }, 5500);
      }
    }

    io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
  });

  // 연타 대결 클릭 수신
  socket.on('minigameClick', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.activeMinigame || room.activeMinigame.type !== 'CLICKER' || room.activeMinigame.phase !== 'playing') return;
    const mg = room.activeMinigame;
    if (mg.p1.id === socket.id) mg.p1.clicks += 1;
    else if (mg.p2.id === socket.id) mg.p2.clicks += 1;
    io.to(room.code).emit('minigameUpdate', mg);
  });

  // 기억력 게임 결과 수신
  socket.on('memoryResult', ({ success }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.activeMinigame || room.activeMinigame.type !== 'MEMORY' || room.activeMinigame.phase !== 'playing') return;
    if (room.activeMinigame.resolved || room.activeMinigame.playerId !== socket.id) return;
    room.activeMinigame.resolved = true;

    const player = room.players.find((p) => p.id === socket.id);
    if (player) {
      if (success) {
        player.xp += 250;
        room.logs.push(`🧠 ${player.nickname}님 기억력 게임 성공! (+250 XP)`);
      } else {
        player.xp = Math.max(0, player.xp - 150);
        player.drinks += 1;
        room.logs.push(`🧠 ${player.nickname}님 기억력 게임 실패! (-150 XP, +1잔)`);
      }
    }

    room.activeMinigame = null;
    advanceTurn(room);
    io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
  });

  // 범용 미니게임(순발력/홀짝/타이밍) 결과 수신
  socket.on('minigameResult', ({ type, success, detail }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.activeMinigame || room.activeMinigame.type !== type || room.activeMinigame.phase !== 'playing') return;
    if (room.activeMinigame.resolved || room.activeMinigame.playerId !== socket.id) return;
    room.activeMinigame.resolved = true;

    const player = room.players.find((p) => p.id === socket.id);
    if (player) {
      if (success) {
        const bonus = type === 'TIMING' ? 250 : type === 'REACTION' ? 200 : 150;
        player.xp += bonus;
        room.logs.push(`🎉 ${player.nickname}님 ${detail || '미니게임'} 성공! (+${bonus} XP)`);
      } else {
        player.xp = Math.max(0, player.xp - 100);
        player.drinks += 1;
        room.logs.push(`🍺 ${player.nickname}님 ${detail || '미니게임'} 실패! (-100 XP, +1잔)`);
      }
    }

    room.activeMinigame = null;
    advanceTurn(room);
    io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
  });

  // 마녀사냥(전원 지목 투표) 수신
  socket.on('votePlayer', ({ targetId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.activeMinigame || room.activeMinigame.type !== 'VOTE' || room.activeMinigame.phase !== 'playing') return;
    const mg = room.activeMinigame;
    if (mg.votes[socket.id]) return; // 중복 투표 방지

    mg.votes[socket.id] = targetId;

    // 전원 투표 완료 시 정산
    if (Object.keys(mg.votes).length >= room.players.length) {
      const counts = {};
      Object.values(mg.votes).forEach((tid) => {
        counts[tid] = (counts[tid] || 0) + 1;
      });
      const maxVotes = Math.max(...Object.values(counts));
      const losers = room.players.filter((p) => (counts[p.id] || 0) === maxVotes);

      losers.forEach((p) => {
        p.drinks += 1;
        p.xp = Math.max(0, p.xp - 150);
      });

      const names = losers.map((p) => p.nickname).join(', ');
      room.logs.push(`👉 마녀사냥 결과: ${names}님이 최다 지목(${maxVotes}표)! (+1잔, -150 XP)`);
      room.activeMinigame = null;
      advanceTurn(room);
    }

    io.to(room.code).emit('roomUpdated', sanitizeRoomState(room));
  });
  socket.on('endGame', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;

    const rankings = [...room.players]
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 3)
      .map((p, idx) => ({
        rank: idx + 1,
        nickname: p.nickname,
        avatarUrl: p.avatarUrl,
        xp: p.xp,
        drinks: p.drinks
      }));

    room.status = 'waiting';
    room.activeMinigame = null;
    room.logs.push('🏆 게임 종료! 최종 순위가 발표되었습니다.');
    io.to(room.code).emit('gameEnded', { rankings, room: sanitizeRoomState(room) });
  });

  socket.on('resetGame', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id) return;

    room.status = 'waiting';
    room.currentTurnIndex = 0;
    room.direction = 1;
    room.lastEvent = null;
    room.activeMinigame = null;
    room.players.forEach((p) => {
      p.position = 0;
      p.xp = INITIAL_XP;
      p.drinks = 0;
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

    // 미니게임 참여자가 퇴장한 경우 안전하게 정리
    if (room.activeMinigame) {
      const mg = room.activeMinigame;
      const wasInvolved = mg.participants?.some((p) => p.id === socket.id);
      if (wasInvolved) {
        room.activeMinigame = null;
        room.logs.push(`⚠️ ${removed.nickname}님의 퇴장으로 진행 중인 미니게임이 취소되었습니다.`);
      }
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
