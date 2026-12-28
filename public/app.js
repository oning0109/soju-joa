let socket = null;

// 1~20번 칸의 6x6 그리드 (row, col) 좌표
const TILE_COORDS = [
  [6, 1], [5, 1], [4, 1], [3, 1], [2, 1], // 1~5
  [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], // 6~10
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6], // 11~15
  [6, 6], [6, 5], [6, 4], [6, 3], [6, 2]  // 16~20
];

let boardData = [];
let currentRoom = null;
let myUser = null;

// DOM 요소
const lobbyScreen = document.getElementById('lobby-screen');
const gameScreen = document.getElementById('game-screen');
const discordLoginBox = document.getElementById('discord-login-box');
const lobbyMenu = document.getElementById('lobby-menu');
const myAvatar = document.getElementById('my-avatar');
const myNickname = document.getElementById('my-nickname');
const logoutBtn = document.getElementById('logout-btn');

const roomCodeInput = document.getElementById('room-code-input');
const createRoomBtn = document.getElementById('create-room-btn');
const joinRoomBtn = document.getElementById('join-room-btn');
const lobbyError = document.getElementById('lobby-error');

const boardGrid = document.getElementById('board-grid');
const displayRoomCode = document.getElementById('display-room-code');
const copyRoomBtn = document.getElementById('copy-room-btn');
const turnCounter = document.getElementById('turn-counter');
const bgmToggleBtn = document.getElementById('bgm-toggle-btn');
const directionBadge = document.getElementById('direction-badge');
const turnInfo = document.getElementById('turn-info');
const diceBox = document.getElementById('dice-box');
const missionCard = document.getElementById('mission-card');
const missionTitle = document.getElementById('mission-title');
const missionDesc = document.getElementById('mission-desc');

const startGameBtn = document.getElementById('start-game-btn');
const rollDiceBtn = document.getElementById('roll-dice-btn');
const endGameBtn = document.getElementById('end-game-btn');
const resetGameBtn = document.getElementById('reset-game-btn');

const rankingModal = document.getElementById('ranking-modal');
const rankingList = document.getElementById('ranking-list');
const closeRankingBtn = document.getElementById('close-ranking-btn');

const minigameBox = document.getElementById('minigame-box');
const mgTitle = document.getElementById('mg-title');
const mgReadyBox = document.getElementById('mg-ready-box');
const mgReadyDesc = document.getElementById('mg-ready-desc');
const mgReadyList = document.getElementById('mg-ready-list');
const mgReadyBtn = document.getElementById('mg-ready-btn');
const mgClicker = document.getElementById('mg-clicker');
const clickerTimerFill = document.getElementById('clicker-timer-fill');
const mgP1Score = document.getElementById('mg-p1-score');
const mgP2Score = document.getElementById('mg-p2-score');
const mgClickBtn = document.getElementById('mg-click-btn');
const mgMemory = document.getElementById('mg-memory');
const mgMemoryStatus = document.getElementById('mg-memory-status');
const memPads = document.querySelectorAll('.mem-pad');

const mgReaction = document.getElementById('mg-reaction');
const mgReactionStatus = document.getElementById('mg-reaction-status');
const mgReactionBtn = document.getElementById('mg-reaction-btn');

const mgOddeven = document.getElementById('mg-oddeven');
const mgOddBtn = document.getElementById('mg-odd-btn');
const mgEvenBtn = document.getElementById('mg-even-btn');

const mgTiming = document.getElementById('mg-timing');
const timingCursor = document.getElementById('timing-cursor');
const mgTimingBtn = document.getElementById('mg-timing-btn');

const mgVote = document.getElementById('mg-vote');
const mgVoteStatus = document.getElementById('mg-vote-status');
const mgVoteList = document.getElementById('mg-vote-list');

let memoryInput = [];
let memoryTarget = [];
let memoryInteractive = false;
let reactionReadyAt = 0;
let reactionTimer = null;
let timingPos = 0;
let timingDir = 1;
let timingInterval = null;
let isDiceAnimating = false;
let audioCtx = null;
let bgmEnabled = true;
let bgmTimer = null;
let bgmStep = 0;
let clickerTimerInterval = null;
let lastNotifiedTurnKey = '';

const playerCount = document.getElementById('player-count');
const playerList = document.getElementById('player-list');
const logList = document.getElementById('log-list');

// 초기 로그인 상태 확인
async function initAuth() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('auth_error')) {
    lobbyError.textContent = '디스코드 로그인에 실패했습니다. 다시 시도해주세요.';
  }

  try {
    const res = await fetch('/api/me');
    if (!res.ok) return;
    const data = await res.json();
    myUser = data.user;

    myAvatar.src = myUser.avatarUrl;
    myNickname.textContent = myUser.nickname;
    discordLoginBox.classList.add('hidden');
    lobbyMenu.classList.remove('hidden');

    connectSocket();
  } catch (err) {
    console.error(err);
  }
}

function connectSocket() {
  socket = io();

  socket.on('connect_error', (err) => {
    if (err.message === 'UNAUTHORIZED') {
      lobbyError.textContent = '로그인이 만료되었습니다. 다시 로그인해주세요.';
    }
  });

  socket.on('roomUpdated', (room) => {
    updateUI(room);
  });

  socket.on('rollRejected', () => {
    if (!isDiceAnimating && currentRoom) {
      updateUI(currentRoom);
    }
  });

  socket.on('gameEnded', ({ rankings, room }) => {
    updateUI(room);
    const medals = ['🥇 1등', '🥈 2등', '🥉 3등'];
    rankingList.innerHTML = '';
    rankings.forEach((r, idx) => {
      const li = document.createElement('li');
      li.className = 'ranking-item';
      li.innerHTML = `
        <div class="player-left">
          <span>${medals[idx] || `${r.rank}등`}</span>
          <img src="${r.avatarUrl}" class="avatar-sm" style="width:28px;height:28px" />
          <span>${r.nickname}</span>
        </div>
        <div class="player-stats">
          <span class="xp-badge">⚡ ${r.xp} XP</span>
          <span class="drink-badge">🍺 ${r.drinks}잔</span>
        </div>
      `;
      rankingList.appendChild(li);
    });
    rankingModal.classList.remove('hidden');
  });

  socket.on('minigameUpdate', (mg) => {
    if (mg.type === 'CLICKER') {
      mgP1Score.textContent = `${mg.p1.nickname}: ${mg.p1.clicks}`;
      mgP2Score.textContent = `${mg.p2.nickname}: ${mg.p2.clicks}`;
    }
  });

  socket.on('diceRolled', ({ dice, moverId, oldPos, newPos, room }) => {
    playDiceSound();
    const diceFaces = ['🎲', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
    isDiceAnimating = true;
    rollDiceBtn.disabled = true;
    diceBox.classList.remove('rolling');
    void diceBox.offsetWidth;
    diceBox.classList.add('rolling');

    let ticks = 0;
    const rollInterval = setInterval(() => {
      diceBox.textContent = diceFaces[Math.floor(Math.random() * 6) + 1];
      ticks += 1;
      if (ticks >= 8) {
        clearInterval(rollInterval);
        diceBox.textContent = diceFaces[dice] || '🎲';
        diceBox.classList.remove('rolling');

        if (typeof oldPos === 'number' && moverId) {
          animatePlayerMove(moverId, oldPos, dice, () => {
            isDiceAnimating = false;
            updateUI(room);
          });
        } else {
          isDiceAnimating = false;
          updateUI(room);
        }
      }
    }, 75);
  });
}

function animatePlayerMove(moverId, startPos, steps, onComplete) {
  let currentStep = 0;
  const moverTokenEl = document.querySelector(`img.token[data-player-id="${moverId}"]`);
  const moverWrap = moverTokenEl ? moverTokenEl.closest('.token-wrap') : null;

  const stepTimer = setInterval(() => {
    currentStep += 1;
    const pos = (startPos + currentStep) % 20;
    playStepSound(currentStep);

    document.querySelectorAll('.tile.step-ping').forEach((t) => t.classList.remove('step-ping'));
    const tileEl = document.getElementById(`tile-${pos}`);
    if (tileEl) tileEl.classList.add('step-ping');

    if (moverWrap) {
      const targetContainer = document.getElementById(`tokens-${pos}`);
      if (targetContainer) targetContainer.appendChild(moverWrap);
    }

    if (currentStep >= steps) {
      clearInterval(stepTimer);
      setTimeout(() => {
        document.querySelectorAll('.tile.step-ping').forEach((t) => t.classList.remove('step-ping'));
        onComplete();
      }, 300);
    }
  }, 300);
}

function playStepSound(step) {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(360 + step * 55, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.08);
  } catch (e) {}
}

function playTurnSound() {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.1);
      gain.gain.setValueAtTime(0.09, ctx.currentTime + i * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.1 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.1);
      osc.stop(ctx.currentTime + i * 0.1 + 0.18);
    });
  } catch (e) {}
}

function playPadTone(idx) {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const freqs = [261.63, 329.63, 392.0, 523.25];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freqs[idx] || 330, ctx.currentTime);
    gain.gain.setValueAtTime(0.11, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.22);
  } catch (e) {}
}

function getAudioCtx() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

// 신스웨이브 네온 BGM 루프 (외부 파일 불필요)
function startBgm() {
  if (!bgmEnabled || bgmTimer) return;
  const ctx = getAudioCtx();
  if (!ctx) return;

  // Am - F - C - G 아르페지오 시퀀스 (Hz)
  const scale = [
    220.0, 261.63, 329.63, 440.0,
    174.61, 220.0, 261.63, 349.23,
    261.63, 329.63, 392.0, 523.25,
    196.0, 246.94, 293.66, 392.0
  ];

  bgmTimer = setInterval(() => {
    if (!bgmEnabled) return;
    const c = getAudioCtx();
    if (!c) return;
    const freq = scale[bgmStep % scale.length];
    const isBass = bgmStep % 4 === 0;
    bgmStep += 1;

    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = isBass ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isBass ? freq * 0.5 : freq, c.currentTime);

    gain.gain.setValueAtTime(isBass ? 0.045 : 0.025, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.22);

    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(c.currentTime);
    osc.stop(c.currentTime + 0.23);
  }, 240);
}

function stopBgm() {
  if (bgmTimer) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
}

copyRoomBtn.addEventListener('click', async () => {
  if (!currentRoom) return;
  try {
    await navigator.clipboard.writeText(currentRoom.code);
    copyRoomBtn.textContent = '✅ 복사됨!';
    setTimeout(() => (copyRoomBtn.textContent = '📋 복사'), 1500);
  } catch (e) {}
});

roomCodeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinRoomBtn.click();
});

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && currentRoom?.activeMinigame?.type === 'CLICKER' && currentRoom.activeMinigame.phase === 'playing') {
    if (!mgClickBtn.disabled && !e.repeat) {
      e.preventDefault();
      mgClickBtn.click();
    }
  }
});

bgmToggleBtn.addEventListener('click', () => {
  bgmEnabled = !bgmEnabled;
  bgmToggleBtn.textContent = bgmEnabled ? '🔊 BGM ON' : '🔇 BGM OFF';
  if (bgmEnabled) startBgm();
  else stopBgm();
});

// Web Audio API로 주사위 굴리는 효과음 생성
function playDiceSound() {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const notes = [280, 360, 420, 510, 620, 740];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.08);
      gain.gain.setValueAtTime(0.11, ctx.currentTime + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.08 + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.08);
      osc.stop(ctx.currentTime + i * 0.08 + 0.09);
    });
  } catch (e) {
    // 무시
  }
}

logoutBtn.addEventListener('click', async () => {
  await fetch('/auth/logout', { method: 'POST' });
  window.location.reload();
});

createRoomBtn.addEventListener('click', () => {
  if (!socket || createRoomBtn.disabled) return;
  createRoomBtn.disabled = true;
  lobbyError.textContent = '';
  startBgm();
  socket.emit('createRoom', {}, (res) => {
    createRoomBtn.disabled = false;
    if (res.error) {
      lobbyError.textContent = res.error;
      return;
    }
    enterGame(res.room, res.board);
  });
});

joinRoomBtn.addEventListener('click', () => {
  if (!socket || joinRoomBtn.disabled) return;
  joinRoomBtn.disabled = true;
  lobbyError.textContent = '';
  startBgm();
  socket.emit('joinRoom', { roomCode: roomCodeInput.value }, (res) => {
    joinRoomBtn.disabled = false;
    if (res.error) {
      lobbyError.textContent = res.error;
      return;
    }
    enterGame(res.room, res.board);
  });
});

startGameBtn.addEventListener('click', () => {
  if (!socket) return;
  startBgm();
  socket.emit('startGame');
});
rollDiceBtn.addEventListener('click', () => {
  if (!socket || rollDiceBtn.disabled || isDiceAnimating) return;
  startBgm();
  rollDiceBtn.disabled = true;
  socket.emit('rollDice');
});
resetGameBtn.addEventListener('click', () => socket && socket.emit('resetGame'));
endGameBtn.addEventListener('click', () => socket && socket.emit('endGame'));
closeRankingBtn.addEventListener('click', () => rankingModal.classList.add('hidden'));
mgReadyBtn.addEventListener('click', () => {
  if (!socket || mgReadyBtn.disabled) return;
  mgReadyBtn.disabled = true;
  socket.emit('readyMinigame');
});
mgClickBtn.addEventListener('click', () => socket && socket.emit('minigameClick'));

mgReactionBtn.addEventListener('click', () => {
  if (mgReactionBtn.disabled) return;
  mgReactionBtn.disabled = true;
  if (reactionReadyAt === 0) {
    clearTimeout(reactionTimer);
    reactionTimer = null;
    socket.emit('minigameResult', { type: 'REACTION', success: false, detail: '순발력(부정출발)' });
    return;
  }
  const diff = Date.now() - reactionReadyAt;
  reactionReadyAt = 0;
  socket.emit('minigameResult', { type: 'REACTION', success: diff <= 500, detail: `순발력(${diff}ms)` });
});

mgOddBtn.addEventListener('click', () => submitOddEven(1));
mgEvenBtn.addEventListener('click', () => submitOddEven(0));
function submitOddEven(choice) {
  if (mgOddBtn.disabled || mgEvenBtn.disabled) return;
  mgOddBtn.disabled = true;
  mgEvenBtn.disabled = true;
  const num = Math.floor(Math.random() * 6) + 1;
  socket.emit('minigameResult', { type: 'ODDEVEN', success: num % 2 === choice, detail: `홀짝(주사위 ${num})` });
}

mgTimingBtn.addEventListener('click', () => {
  if (mgTimingBtn.disabled) return;
  mgTimingBtn.disabled = true;
  clearInterval(timingInterval);
  timingInterval = null;
  const ok = timingPos >= 65 && timingPos <= 90;
  socket.emit('minigameResult', { type: 'TIMING', success: ok, detail: `타이밍(${Math.round(timingPos)})` });
});

memPads.forEach((pad) => {
  pad.addEventListener('click', () => {
    if (!memoryInteractive) return;
    const idx = Number(pad.dataset.idx);
    flashPad(idx);
    memoryInput.push(idx);

    const step = memoryInput.length - 1;
    if (memoryInput[step] !== memoryTarget[step]) {
      memoryInteractive = false;
      mgMemoryStatus.textContent = '❌ 틀렸습니다!';
      socket.emit('memoryResult', { success: false });
      return;
    }

    if (memoryInput.length === memoryTarget.length) {
      memoryInteractive = false;
      mgMemoryStatus.textContent = '🎉 성공! +250 XP!';
      socket.emit('memoryResult', { success: true });
    }
  });
});

function flashPad(idx) {
  const pad = document.querySelector(`.mem-pad[data-idx="${idx}"]`);
  if (!pad) return;
  playPadTone(idx);
  pad.classList.add('lit');
  setTimeout(() => pad.classList.remove('lit'), 320);
}

function startMemorySequence(sequence) {
  memoryTarget = sequence;
  memoryInput = [];
  memoryInteractive = false;
  mgMemoryStatus.textContent = '👀 패턴을 잘 기억하세요!';

  sequence.forEach((idx, i) => {
    setTimeout(() => {
      flashPad(idx);
      if (i === sequence.length - 1) {
        setTimeout(() => {
          memoryInteractive = true;
          mgMemoryStatus.textContent = '👆 이제 순서대로 누르세요!';
        }, 420);
      }
    }, 600 + i * 520);
  });
}

function enterGame(room, board) {
  boardData = board;
  currentRoom = room;
  lobbyScreen.classList.remove('active');
  gameScreen.classList.add('active');
  renderBoard();
  updateUI(room);
}

function renderBoard() {
  document.querySelectorAll('.tile').forEach((el) => el.remove());

  boardData.forEach((tile, idx) => {
    const [row, col] = TILE_COORDS[idx];
    const el = document.createElement('div');
    el.className = `tile ${tile.color}`;
    el.id = `tile-${idx}`;
    el.style.gridRow = row;
    el.style.gridColumn = col;

    el.innerHTML = `
      <span class="tile-num">${tile.id}</span>
      <div class="tile-icon">${tile.icon}</div>
      <div class="tile-title">${tile.title}</div>
      <div class="tokens-container" id="tokens-${idx}"></div>
    `;
    boardGrid.appendChild(el);
  });
}

function updateUI(room) {
  currentRoom = room;
  const isHost = room.hostId === socket.id;
  const isPlaying = room.status === 'playing';
  const currentPlayer = room.players[room.currentTurnIndex];
  const isMyTurn = isPlaying && currentPlayer && currentPlayer.id === socket.id;

  displayRoomCode.textContent = room.code;
  turnCounter.textContent = `TURN ${room.turnCount || 1}`;
  directionBadge.textContent = room.direction === 1 ? '➡️ 시계' : '⬅️ 반시계';

  const turnKey = `${room.turnCount}-${currentPlayer?.id}`;
  if (isMyTurn && !room.activeMinigame && lastNotifiedTurnKey !== turnKey) {
    lastNotifiedTurnKey = turnKey;
    playTurnSound();
  }

  startGameBtn.classList.toggle('hidden', !(isHost && !isPlaying));
  rollDiceBtn.classList.toggle('hidden', !isMyTurn);
  rollDiceBtn.disabled = !isMyTurn || isDiceAnimating;
  if (isMyTurn && currentPlayer.skipTurn > 0) {
    rollDiceBtn.textContent = '🏝️ 무인도 1턴 쉬기 (클릭)';
  } else {
    rollDiceBtn.textContent = '🎲 주사위 굴리기';
  }
  endGameBtn.classList.toggle('hidden', !(isHost && isPlaying));
  resetGameBtn.classList.toggle('hidden', !(isHost && isPlaying));

  if (!isPlaying) {
    turnInfo.textContent = isHost
      ? '친구가 다 모이면 [게임 시작]을 누르세요!'
      : '방장이 게임을 시작하기를 기다리는 중...';
  } else if (currentPlayer) {
    if (currentPlayer.skipTurn > 0) {
      turnInfo.textContent = isMyTurn
        ? '🏝️ 무인도에 갇혔습니다! 버튼을 눌러 1턴 쉬고 탈출하세요.'
        : `🏝️ ${currentPlayer.nickname}님이 무인도에서 1턴 쉬는 중`;
    } else {
      turnInfo.textContent = isMyTurn
        ? '🔥 내 차례입니다! 주사위를 굴리세요!'
        : `🎯 ${currentPlayer.nickname}님이 주사위를 굴릴 차례`;
    }
  }

  // 말(토큰)에 디스코드 프로필 사진 표시
  document.querySelectorAll('.tokens-container').forEach((c) => (c.innerHTML = ''));
  document.querySelectorAll('.tile').forEach((t) => t.classList.remove('highlight'));

  room.players.forEach((p, idx) => {
    const container = document.getElementById(`tokens-${p.position}`);
    if (container) {
      const wrap = document.createElement('div');
      const isTurn = isPlaying && idx === room.currentTurnIndex;
      wrap.className = `token-wrap ${isTurn ? 'active-token' : ''}`;

      const token = document.createElement('img');
      token.className = 'token';
      token.dataset.playerId = p.id;
      token.src = p.avatarUrl;
      token.alt = p.nickname;
      token.style.color = p.color;
      token.title = p.nickname;

      const nameLabel = document.createElement('span');
      nameLabel.className = 'token-name';
      nameLabel.textContent = p.nickname;

      wrap.appendChild(token);
      wrap.appendChild(nameLabel);
      container.appendChild(wrap);
    }
  });

  if (room.lastEvent && room.lastEvent.tile) {
    const { player, tile, message } = room.lastEvent;
    missionCard.className = 'mission-card';
    void missionCard.offsetWidth; // 매 턴 애니메이션 재실행

    if (tile.drinks || tile.allDrinks || tile.othersDrinks || (tile.xp && tile.xp < 0) || tile.special === 'ISLAND') {
      missionCard.classList.add('anim-shake');
    } else if ((tile.xp && tile.xp >= 200) || tile.special === 'EXTRA_TURN') {
      missionCard.classList.add('anim-sparkle');
    } else {
      missionCard.classList.add('anim-pop');
    }

    missionTitle.textContent = `${tile.icon} ${tile.id}번 ${tile.title} (${player})`;
    missionDesc.textContent = message || tile.desc;
    const tileEl = document.getElementById(`tile-${tile.id - 1}`);
    if (tileEl) tileEl.classList.add('highlight');
  } else {
    missionCard.classList.add('hidden');
  }

  // 미니게임 UI 처리
  if (room.activeMinigame) {
    const mg = room.activeMinigame;
    minigameBox.classList.remove('hidden');
    missionCard.classList.add('hidden');
    rollDiceBtn.classList.add('hidden');
    mgReadyBox.classList.add('hidden');
    mgClicker.classList.add('hidden');
    mgMemory.classList.add('hidden');
    mgReaction.classList.add('hidden');
    mgOddeven.classList.add('hidden');
    mgTiming.classList.add('hidden');
    mgVote.classList.add('hidden');

    const titleMap = {
      CLICKER: `⚡ 연타 대결 (${mg.p1?.nickname} vs ${mg.p2?.nickname})`,
      MEMORY: `🧠 ${mg.nickname}님의 기억력 테스트`,
      REACTION: `🎯 ${mg.nickname}님의 순발력 게임`,
      ODDEVEN: `🎲 ${mg.nickname}님의 홀짝 맞히기`,
      TIMING: `⏱️ ${mg.nickname}님의 타이밍 게임`,
      VOTE: '👉 마녀사냥! (최다 지목자 1잔 & -150 XP)'
    };
    mgTitle.textContent = titleMap[mg.type] || '🎮 미니게임';

    if (mg.phase === 'ready') {
      mgReadyBox.classList.remove('hidden');
      const isParticipant = mg.participants?.some((p) => p.id === socket.id);
      const isMeReady = mg.readyIds?.includes(socket.id);

      mgReadyList.innerHTML = '';
      (mg.participants || []).forEach((p) => {
        const done = mg.readyIds?.includes(p.id);
        const chip = document.createElement('span');
        chip.className = `ready-chip ${done ? 'done' : ''}`;
        chip.textContent = `${p.nickname} ${done ? '✅' : '⏳'}`;
        mgReadyList.appendChild(chip);
      });

      if (isParticipant) {
        mgReadyBtn.classList.remove('hidden');
        mgReadyBtn.disabled = isMeReady;
        mgReadyBtn.textContent = isMeReady ? '⏳ 상대방 준비 대기 중...' : '✅ 준비 완료!';
        mgReadyDesc.textContent = isMeReady
          ? '준비가 완료되었습니다! 잠시만 기다려주세요.'
          : '준비가 되셨다면 아래 버튼을 눌러주세요!';
      } else {
        mgReadyBtn.classList.add('hidden');
        mgReadyDesc.textContent = '참여자들이 준비 중입니다...';
      }
    } else if (mg.type === 'CLICKER') {
      mgClicker.classList.remove('hidden');
      mgP1Score.textContent = `${mg.p1.nickname}: ${mg.p1.clicks}`;
      mgP2Score.textContent = `${mg.p2.nickname}: ${mg.p2.clicks}`;
      const isParticipant = mg.p1.id === socket.id || mg.p2.id === socket.id;
      mgClickBtn.disabled = !isParticipant;
      mgClickBtn.textContent = isParticipant ? '⚡ 광클하세요! (Space 가능)' : '👀 구경 중...';

      if (!clickerTimerInterval && mg.endsAt) {
        clickerTimerInterval = setInterval(() => {
          const remain = Math.max(0, mg.endsAt - Date.now());
          const pct = Math.min(100, (remain / 5500) * 100);
          clickerTimerFill.style.width = `${pct}%`;
          if (remain <= 0) {
            clearInterval(clickerTimerInterval);
            clickerTimerInterval = null;
          }
        }, 50);
      }
    } else if (mg.type === 'MEMORY') {
      mgMemory.classList.remove('hidden');
      if (mg.playerId === socket.id && memoryTarget !== mg.sequence) {
        startMemorySequence(mg.sequence);
      } else if (mg.playerId !== socket.id) {
        memoryInteractive = false;
        mgMemoryStatus.textContent = `${mg.nickname}님이 도전 중...`;
      }
    } else if (mg.type === 'REACTION') {
      mgReaction.classList.remove('hidden');
      const isMe = mg.playerId === socket.id;
      mgReactionBtn.disabled = !isMe;
      if (isMe && !reactionTimer && reactionReadyAt === 0) {
        mgReactionBtn.textContent = '대기 중...';
        mgReactionBtn.className = 'btn btn-outline';
        reactionTimer = setTimeout(() => {
          reactionReadyAt = Date.now();
          mgReactionBtn.textContent = '지금 클릭!!';
          mgReactionBtn.className = 'btn btn-yellow';
          reactionTimer = null;
        }, 1200 + Math.random() * 2000);
      } else if (!isMe) {
        mgReactionBtn.textContent = '도전 중...';
      }
    } else if (mg.type === 'ODDEVEN') {
      mgOddeven.classList.remove('hidden');
      const isMe = mg.playerId === socket.id;
      mgOddBtn.disabled = !isMe;
      mgEvenBtn.disabled = !isMe;
    } else if (mg.type === 'TIMING') {
      mgTiming.classList.remove('hidden');
      const isMe = mg.playerId === socket.id;
      mgTimingBtn.disabled = !isMe;
      if (isMe && !timingInterval) {
        timingPos = 0;
        timingDir = 1;
        timingInterval = setInterval(() => {
          timingPos += timingDir * 3.5;
          if (timingPos >= 98 || timingPos <= 0) timingDir *= -1;
          timingCursor.style.left = `${timingPos}%`;
        }, 20);
      }
    } else if (mg.type === 'VOTE') {
      mgVote.classList.remove('hidden');
      const alreadyVoted = Boolean(mg.votes[socket.id]);
      const votedCount = Object.keys(mg.votes).length;
      mgVoteStatus.textContent = alreadyVoted
        ? `투표 완료! 다른 사람 기다리는 중... (${votedCount}/${room.players.length})`
        : `마실 사람 1명을 지목하세요! (${votedCount}/${room.players.length})`;

      mgVoteList.innerHTML = '';
      room.players.forEach((p) => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-outline';
        btn.textContent = p.nickname;
        btn.disabled = alreadyVoted;
        btn.addEventListener('click', () => {
          mgVoteList.querySelectorAll('button').forEach((b) => (b.disabled = true));
          socket.emit('votePlayer', { targetId: p.id });
        });
        mgVoteList.appendChild(btn);
      });
    }
  } else {
    minigameBox.classList.add('hidden');
    memoryTarget = [];
    clearInterval(timingInterval);
    timingInterval = null;
    clearInterval(clickerTimerInterval);
    clickerTimerInterval = null;
    clearTimeout(reactionTimer);
    reactionTimer = null;
    reactionReadyAt = 0;
  }

  // 실시간 순위 계산 (XP 기준)
  const sortedIds = [...room.players].sort((a, b) => b.xp - a.xp).map((p) => p.id);
  const rankBadges = ['🥇', '🥈', '🥉'];

  playerCount.textContent = room.players.length;
  playerList.innerHTML = '';
  room.players.forEach((p, idx) => {
    const li = document.createElement('li');
    const activeTurn = isPlaying && idx === room.currentTurnIndex;
    li.className = `player-item ${activeTurn ? 'active-turn' : ''}`;

    const rankIdx = sortedIds.indexOf(p.id);
    const rankIcon = rankBadges[rankIdx] || `${rankIdx + 1}`;
    const hostTag = p.id === room.hostId ? '👑 ' : '';
    const islandTag = p.skipTurn > 0 ? ' 🏝️' : '';

    li.innerHTML = `
      <div class="player-left">
        <span class="rank-tag">${rankIcon}</span>
        <img src="${p.avatarUrl}" alt="${p.nickname}" class="avatar-sm" style="width:24px;height:24px;border-color:${p.color}" />
        <span>${hostTag}${p.nickname}${islandTag}</span>
      </div>
      <div class="player-stats">
        <span class="xp-badge">⚡ ${p.xp} XP</span>
        <span class="drink-badge">🍺 ${p.drinks}잔 (${p.position + 1}번)</span>
      </div>
    `;
    playerList.appendChild(li);
  });

  logList.innerHTML = '';
  [...room.logs].reverse().forEach((msg) => {
    const li = document.createElement('li');
    li.textContent = msg;
    logList.appendChild(li);
  });
}

initAuth();
initNeonBackground();

function initNeonBackground() {
  const canvas = document.getElementById('neon-bg');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const colors = ['#00f3ff', '#ff2a85', '#ffe600', '#b026ff'];

  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  const particles = Array.from({ length: 55 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    vx: (Math.random() - 0.5) * 0.7,
    vy: -0.25 - Math.random() * 0.6,
    size: 1.5 + Math.random() * 3.5,
    color: colors[Math.floor(Math.random() * colors.length)],
    alpha: 0.25 + Math.random() * 0.55,
    ring: Math.random() > 0.75
  }));

  function draw() {
    ctx.clearRect(0, 0, width, height);

    // 파티클 간 가까운 선 연결 (사이버 네트워크 느낌)
    for (let i = 0; i < particles.length; i++) {
      const p1 = particles[i];
      for (let j = i + 1; j < particles.length; j++) {
        const p2 = particles[j];
        const dx = p1.x - p2.x;
        const dy = p1.y - p2.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 130) {
          ctx.beginPath();
          ctx.strokeStyle = p1.color;
          ctx.globalAlpha = (1 - dist / 130) * 0.14;
          ctx.lineWidth = 1;
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        }
      }
    }

    // 파티클 & 네온 링 그리기
    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;

      if (p.y < -20) {
        p.y = height + 20;
        p.x = Math.random() * width;
      }
      if (p.x < -20) p.x = width + 20;
      if (p.x > width + 20) p.x = -20;

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.shadowBlur = 14;
      ctx.shadowColor = p.color;

      if (p.ring) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.2, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    requestAnimationFrame(draw);
  }

  draw();
}
