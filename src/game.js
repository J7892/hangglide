import { C64, drawPixelText } from './palette.js';
import { sidAudio } from './audio.js?v=vario';
import { netManager } from './net.js';
import {
  LEVELS,
  SCREEN_W,
  SCREEN_H,
  HUD_H,
  GROUND_Y,
  CLIFF_X,
  CLIFF_Y,
  MIN_FLIGHT_Y,
  buildLevel,
  getWindAt,
  sampleTerrainHeight,
} from './levels.js';
import {
  drawBackground,
  drawTerrain,
  drawThermals,
  drawSinkZones,
  drawDustDevils,
  drawClouds,
  drawLightningBolt,
  drawWreckage,
  drawGlider,
} from './sprites.js';

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const btnStart = document.getElementById('btn-start');
const btnPause = document.getElementById('btn-pause');
const btnMenu = document.getElementById('btn-menu');
const btnSound = document.getElementById('btn-sound');
const srStatus = document.getElementById('sr-status');
const touchLeft = document.getElementById('touch-left');
const touchRight = document.getElementById('touch-right');
const touchUp = document.getElementById('touch-up');
const touchDown = document.getElementById('touch-down');
const touchAction = document.getElementById('touch-action');
const netDialog = document.getElementById('net-dialog');
const btnNetHost = document.getElementById('btn-net-host');
const btnNetJoin = document.getElementById('btn-net-join');
const btnNetCancel = document.getElementById('btn-net-cancel');
const netCodeInput = document.getElementById('net-code-input');
const netStatus = document.getElementById('net-status');

const HIGH_SCORE_KEY = 'hangglider_c64_highscore';

const ALL_GAME_MODES = [
  { id: '1p_cpu', label: '1P VS CPU RACE', mobile: true },
  { id: '1p_time', label: '1P ELAPSED TIME', mobile: true },
  { id: 'net_2p', label: 'NETWORK 2P RACE', mobile: true },
  { id: '2p_sim', label: '2P SIMULTANEOUS', mobile: false },
  { id: '2p_turn', label: '2P TURN MATCH-UP', mobile: false },
];

function isMobileDevice() {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  );
}

function getAvailableModes() {
  return isMobileDevice() ? ALL_GAME_MODES.filter((m) => m.mobile) : ALL_GAME_MODES;
}

const p1Keys = { left: false, right: false, up: false, down: false };
const p2Keys = { left: false, right: false, up: false, down: false };

let state = 'title'; // 'title' | 'playing' | 'paused' | 'turn_handoff' | 'flight_summary' | 'level_clear' | 'game_over' | 'victory'
let selectedModeIdx = 0;
let gameMode = ALL_GAME_MODES[0].id;
let varioMode = false;
let varioBeepTimer = 0;
let levelIndex = 0;
let level = buildLevel(0);
let score = 0;
let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
let lives = 3;
let camX = 0;
let elapsed = 0;
let elapsedTime = 0;
let stateTimer = 0;
let lightningFlash = 0;
let activeBolt = null;
let staticBeepTimer = 0;
let thermalSpawnTimer = 2.0;
let bannerMsg = '';
let bannerTimer = 0;
let lastAnnouncement = '';
let summaryTitle = '';
let summaryColor = C64.YELLOW;
let summaryReason = '';
let netSyncTimer = 0;

// 2P Turn Match-Up state
let turnPlayer = 1;
let p1TurnTime = null;
let p2TurnTime = null;
let matchWinnerText = '';

function createRacer(offsetX = -2) {
  return {
    x: CLIFF_X + offsetX,
    y: CLIFF_Y - 6,
    vx: 0,
    vy: 0,
    facing: 1,
    pitch: 0,
    diveBoost: 0,
    turnTimer: 0,
    thermalBoost: 0,
    thermalCombo: 0,
    staticCharge: 0,
    leg: 'out',
    state: 'ready', // 'ready' | 'flying' | 'falling' | 'crashing' | 'landed' | 'crashed'
    endReason: '',
    crashTimer: 0,
    finished: false,
    finishTime: null,
    maxReachX: CLIFF_X + offsetX,
    activeThermal: null,
    activeSink: null,
  };
}

const glider = createRacer(-2);
const racer2 = createRacer(-8); // Used for CPU in 1p_cpu or P2 in 2p_sim

function announce(msg) {
  if (msg !== lastAnnouncement) {
    lastAnnouncement = msg;
    srStatus.textContent = msg;
  }
}

function showBanner(msg, duration = 2.2) {
  bannerMsg = msg;
  bannerTimer = duration;
}

function formatTime(secs) {
  if (secs == null) return 'DNF';
  const total = Math.floor(secs);
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function seedHazards() {
  const usableMin = CLIFF_X + 75;
  const usableMax = level.pylonX - 65;
  const usableSpan = usableMax - usableMin;

  // Random sink zones (downward air columns)
  level.sinkZones = [];
  const sinkCount = 2 + levelIndex;
  for (let i = 0; i < sinkCount; i++) {
    const segStart = usableMin + (i / sinkCount) * usableSpan;
    const sx = segStart + Math.random() * (usableSpan / sinkCount) * 0.75;
    level.sinkZones.push({
      x: Math.round(sx),
      width: 28,
      topY: MIN_FLIGHT_Y + 6,
      bottomY: GROUND_Y - 8,
      strength: 8.5,
      phase: Math.random() * Math.PI * 2,
    });
  }

  // Random swirling desert dust devils (avoiding mountains)
  level.dustDevils = [];
  const devilCount = 2 + levelIndex;
  for (let i = 0; i < devilCount; i++) {
    const segStart = usableMin + (i / devilCount) * usableSpan;
    let dx = segStart + Math.random() * (usableSpan / devilCount) * 0.8;
    if (level.mountains) {
      for (const m of level.mountains) {
        if (Math.abs(dx - m.x) < m.halfW + 14) {
          dx = m.x + m.halfW + 22;
        }
      }
    }
    level.dustDevils.push({
      x: Math.round(Math.min(usableMax, dx)),
      height: 36,
      phase: Math.random() * Math.PI * 2,
    });
  }

  // Seed initial random thermals along the course (avoiding sink zones)
  level.thermals = [];
  const initialThermals = 5 + levelIndex;
  const thWidth = 34;
  for (let i = 0; i < initialThermals; i++) {
    const segStart = usableMin + (i / initialThermals) * usableSpan;
    let tx = segStart + Math.random() * (usableSpan / initialThermals) * 0.75;
    for (const sz of level.sinkZones) {
      if (tx + thWidth > sz.x - 8 && tx < sz.x + sz.width + 8) {
        const leftOpt = sz.x - thWidth - 10;
        const rightOpt = sz.x + sz.width + 10;
        tx = leftOpt >= usableMin ? leftOpt : rightOpt;
      }
    }
    level.thermals.push({
      x: Math.round(tx),
      width: thWidth,
      bottomY: Math.round(sampleTerrainHeight(tx, level.mountains)) - 2,
      topY: MIN_FLIGHT_Y,
      strength: 11,
      phase: Math.random() * Math.PI * 2,
      whooshDelay: 0,
      visible: true,
      reveal: 1,
      life: 20 + Math.random() * 10,
    });
  }
}

function resetRacer(racer, offsetX) {
  Object.assign(racer, createRacer(offsetX));
}

function resetAllRacers() {
  resetRacer(glider, -2);
  resetRacer(racer2, -8);
  p1Keys.left = p1Keys.right = p1Keys.up = p1Keys.down = false;
  p2Keys.left = p2Keys.right = p2Keys.up = p2Keys.down = false;
  camX = 0;
  physicsAcc = 0;
  varioBeepTimer = 0;
  activeBolt = null;
  lightningFlash = 0;
  bannerTimer = 0;
}

function startNewGame() {
  sidAudio.ensureContext();
  sidAudio.stopTitleMusic();
  const modes = getAvailableModes();
  const modeObj = modes[selectedModeIdx % modes.length];
  gameMode = modeObj.id;

  if (gameMode === 'net_2p' && !netManager.isConnected()) {
    if (netDialog && !netDialog.open) {
      netStatus.textContent = 'CHOOSE HOST OR ENTER CODE';
      netStatus.classList.remove('is-error');
      netDialog.showModal();
    }
    return;
  }

  if (gameMode !== 'net_2p' && netManager.isConnected()) {
    netManager.cleanup();
  }

  levelIndex = 0;
  score = 0;
  lives = 3;
  elapsedTime = 0;
  turnPlayer = 1;
  p1TurnTime = null;
  p2TurnTime = null;
  matchWinnerText = '';
  level = buildLevel(levelIndex);
  seedHazards();
  thermalSpawnTimer = 2.0;
  resetAllRacers();
  state = 'playing';
  btnPause.setAttribute('aria-pressed', 'false');
  btnPause.textContent = 'PAUSE';
  if (gameMode === 'net_2p' && netManager.role === 'host') {
    netManager.send({
      t: 'init',
      lvl: levelIndex,
      wind: level.windX,
      windSeed: level.windSeed,
      clouds: level.clouds,
      mountains: level.mountains,
      sinkZones: level.sinkZones,
      dustDevils: level.dustDevils,
      thermals: level.thermals,
    });
  }
  announce(`Started ${modeObj.label}. Press Space to launch.`);
  canvas.focus();
}

function startNextLevel() {
  levelIndex += 1;
  if (levelIndex >= LEVELS.length) {
    state = 'victory';
    stateTimer = 0;
    announce(`Champion! Final score ${score}, Elapsed Time ${formatTime(elapsedTime)}.`);
    return;
  }
  level = buildLevel(levelIndex);
  seedHazards();
  thermalSpawnTimer = 2.0;
  resetAllRacers();
  state = 'playing';
  announce(`Level ${levelIndex + 1}: ${level.name}. Press Space to launch.`);
}

function launchRacers() {
  if (state !== 'playing' || glider.state !== 'ready') return;
  if (gameMode === 'net_2p' && netManager.role === 'guest') return;

  const startX = CLIFF_X + 6;
  const startVx = 24 + getWindAt(level, startX);

  glider.state = 'flying';
  glider.x = startX;
  glider.y = CLIFF_Y - 9;
  glider.vx = startVx;
  glider.vy = -4;

  if (gameMode === '1p_cpu' || gameMode === '2p_sim' || gameMode === 'net_2p') {
    racer2.state = 'flying';
    racer2.x = CLIFF_X + 4;
    racer2.y = CLIFF_Y - 12;
    racer2.vx = startVx;
    racer2.vy = -3;
  }

  if (gameMode === 'net_2p' && netManager.role === 'host') {
    netManager.send({ t: 'launch', wind: level.windX, windSeed: level.windSeed });
  }

  sidAudio.playTurn();
  showBanner(
    gameMode === '2p_turn' ? `PLAYER ${turnPlayer}: GO FOR PYLON!` : 'RACE TO THE TURN PYLON!',
    2.0
  );
  announce('Launched!');
}

function togglePause() {
  if (state === 'playing' && glider.state !== 'ready') {
    state = 'paused';
    btnPause.setAttribute('aria-pressed', 'true');
    btnPause.textContent = 'RESUME';
    announce('Game paused.');
  } else if (state === 'paused') {
    state = 'playing';
    btnPause.setAttribute('aria-pressed', 'false');
    btnPause.textContent = 'PAUSE';
    announce('Game resumed.');
    canvas.focus();
  }
}

function returnToMenu() {
  if (netManager.isConnected()) {
    netManager.cleanup();
  }
  if (netDialog && netDialog.open) {
    netDialog.close();
  }
  p1Keys.left = p1Keys.right = p1Keys.up = p1Keys.down = false;
  p2Keys.left = p2Keys.right = p2Keys.up = p2Keys.down = false;
  btnPause.setAttribute('aria-pressed', 'false');
  btnPause.textContent = 'PAUSE';
  state = 'title';
  level = buildLevel(0);
  camX = 0;
  announce('Main menu. Select a game mode.');
  canvas.focus();
}

function toggleMute() {
  const nextMuted = !sidAudio.muted;
  sidAudio.setMuted(nextMuted);
  btnSound.setAttribute('aria-pressed', String(nextMuted));
  btnSound.textContent = nextMuted ? 'SOUND: OFF' : 'SOUND: ON';
}

function saveHighScore() {
  if (score > highScore) {
    highScore = score;
    try {
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    } catch {
      // Ignore storage errors
    }
  }
}

function turnRacer(racer, newFacing, isP1 = true) {
  if (state !== 'playing' || racer.state !== 'flying') return;
  if (racer.facing === newFacing) return;

  racer.facing = newFacing;
  racer.turnTimer = 0.22;
  sidAudio.playTurn();

  if (racer.activeThermal) {
    racer.thermalBoost = 1.4;
    racer.thermalCombo = Math.min(6, racer.thermalCombo + 1);
    racer.vy = Math.min(racer.vy, -8.5);
    if (isP1) score += 20 * racer.thermalCombo;
    sidAudio.playThermalLift(racer.thermalCombo);
  }
}

window.addEventListener('keydown', (e) => {
  if (netDialog && netDialog.open) return;

  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) {
    e.preventDefault();
  }

  if (state === 'title') {
    const modes = getAvailableModes();
    if (e.key === 'ArrowUp') {
      selectedModeIdx = (selectedModeIdx - 1 + modes.length) % modes.length;
      sidAudio.playTurn();
      return;
    }
    if (e.key === 'ArrowDown') {
      selectedModeIdx = (selectedModeIdx + 1) % modes.length;
      sidAudio.playTurn();
      return;
    }
    if (e.key >= '1' && e.key <= String(modes.length)) {
      selectedModeIdx = Number(e.key) - 1;
      sidAudio.playTurn();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'v' || e.key === 'V') {
      varioMode = !varioMode;
      sidAudio.playTurn();
      return;
    }
  }

  // Player 1 controls (Arrow keys; controls racer2 when acting as Network Guest!)
  const localRacer = gameMode === 'net_2p' && netManager.role === 'guest' ? racer2 : glider;
  const localIsP1 = !(gameMode === 'net_2p' && netManager.role === 'guest');
  if (e.key === 'ArrowLeft') {
    if (!p1Keys.left) turnRacer(localRacer, -1, localIsP1);
    p1Keys.left = true;
  } else if (e.key === 'ArrowRight') {
    if (!p1Keys.right) turnRacer(localRacer, 1, localIsP1);
    p1Keys.right = true;
  } else if (e.key === 'ArrowUp') {
    p1Keys.up = true;
  } else if (e.key === 'ArrowDown') {
    p1Keys.down = true;
  }

  // Player 2 controls (WASD for 2P Simultaneous)
  if (gameMode === '2p_sim') {
    const k = e.key.toLowerCase();
    if (k === 'a') {
      if (!p2Keys.left) turnRacer(racer2, -1, false);
      p2Keys.left = true;
    } else if (k === 'd') {
      if (!p2Keys.right) turnRacer(racer2, 1, false);
      p2Keys.right = true;
    } else if (k === 'w') {
      p2Keys.up = true;
    } else if (k === 's') {
      p2Keys.down = true;
    }
  }

  if (e.key === ' ' || e.key === 'Enter') {
    if (
      state === 'title' ||
      state === 'game_over' ||
      state === 'victory' ||
      (state === 'level_clear' && gameMode === '2p_turn')
    ) {
      startNewGame();
    } else if (state === 'flight_summary') {
      continueAfterSummary();
    } else if (state === 'turn_handoff') {
      beginPlayer2Turn();
    } else if (e.key === ' ' && state === 'playing' && glider.state === 'ready') {
      launchRacers();
    } else if (e.key === ' ' && (state === 'playing' || state === 'paused')) {
      togglePause();
    }
  } else if (e.key === 'm' || e.key === 'M') {
    toggleMute();
  } else if (e.key === 'Escape' && state !== 'title') {
    returnToMenu();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft') p1Keys.left = false;
  else if (e.key === 'ArrowRight') p1Keys.right = false;
  else if (e.key === 'ArrowUp') p1Keys.up = false;
  else if (e.key === 'ArrowDown') p1Keys.down = false;

  const k = e.key.toLowerCase();
  if (k === 'a') p2Keys.left = false;
  else if (k === 'd') p2Keys.right = false;
  else if (k === 'w') p2Keys.up = false;
  else if (k === 's') p2Keys.down = false;
});

btnStart.addEventListener('click', startNewGame);
btnPause.addEventListener('click', togglePause);
if (btnMenu) btnMenu.addEventListener('click', returnToMenu);
btnSound.addEventListener('click', toggleMute);

canvas.addEventListener('click', () => {
  sidAudio.ensureContext();
  if (state === 'title') sidAudio.startTitleMusic();
  canvas.focus();
});

let lastActionTriggerMs = 0;

function handleActionTrigger() {
  const now = performance.now();
  if (now - lastActionTriggerMs < 220) return;
  lastActionTriggerMs = now;

  sidAudio.ensureContext();
  if (
    state === 'title' ||
    state === 'game_over' ||
    state === 'victory' ||
    (state === 'level_clear' && gameMode === '2p_turn')
  ) {
    startNewGame();
  } else if (state === 'paused') {
    togglePause();
  } else if (state === 'flight_summary') {
    continueAfterSummary();
  } else if (state === 'turn_handoff') {
    beginPlayer2Turn();
  } else if (state === 'playing' && glider.state === 'ready') {
    launchRacers();
  }
}

function bindTouchHold(el, onDown, onUp) {
  if (!el) return;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sidAudio.ensureContext();
    onDown();
  });
  const end = (e) => {
    e.preventDefault();
    onUp();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
}

bindTouchHold(
  touchLeft,
  () => {
    if (state === 'title') {
      varioMode = !varioMode;
      sidAudio.playTurn();
      return;
    }
    const lr = gameMode === 'net_2p' && netManager.role === 'guest' ? racer2 : glider;
    if (!p1Keys.left) turnRacer(lr, -1, lr === glider);
    p1Keys.left = true;
  },
  () => {
    p1Keys.left = false;
  }
);

bindTouchHold(
  touchRight,
  () => {
    if (state === 'title') {
      varioMode = !varioMode;
      sidAudio.playTurn();
      return;
    }
    const lr = gameMode === 'net_2p' && netManager.role === 'guest' ? racer2 : glider;
    if (!p1Keys.right) turnRacer(lr, 1, lr === glider);
    p1Keys.right = true;
  },
  () => {
    p1Keys.right = false;
  }
);

bindTouchHold(
  touchUp,
  () => {
    if (state === 'title') {
      const modes = getAvailableModes();
      selectedModeIdx = (selectedModeIdx - 1 + modes.length) % modes.length;
      sidAudio.playTurn();
      return;
    }
    p1Keys.up = true;
  },
  () => {
    p1Keys.up = false;
  }
);

bindTouchHold(
  touchDown,
  () => {
    if (state === 'title') {
      const modes = getAvailableModes();
      selectedModeIdx = (selectedModeIdx + 1) % modes.length;
      sidAudio.playTurn();
      return;
    }
    p1Keys.down = true;
  },
  () => {
    p1Keys.down = false;
  }
);

if (touchAction) {
  touchAction.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handleActionTrigger();
  });
  touchAction.addEventListener('click', (e) => {
    e.preventDefault();
    handleActionTrigger();
  });
}

// Network Lobby Dialog & PeerJS Event Wiring
netManager.onStatus = (msg, isError = false) => {
  if (!netStatus) return;
  netStatus.textContent = msg;
  netStatus.classList.toggle('is-error', isError);
};

netManager.onConnected = (role) => {
  if (netDialog && netDialog.open) netDialog.close();
  gameMode = 'net_2p';
  if (role === 'host') {
    startNewGame();
  } else {
    levelIndex = 0;
    score = 0;
    lives = 3;
    elapsedTime = 0;
    level = buildLevel(levelIndex);
    seedHazards();
    resetAllRacers();
    state = 'playing';
    announce('Connected as Player 2! Waiting for Host to launch.');
  }
};

netManager.onDisconnected = () => {
  if (gameMode === 'net_2p' && state !== 'title') {
    showBanner('OPPONENT DISCONNECTED', 2.5);
    state = 'title';
  }
};

netManager.onMessage = (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'init') {
    levelIndex = msg.lvl || 0;
    elapsedTime = 0;
    level = buildLevel(levelIndex);
    if (typeof msg.wind === 'number') level.windX = msg.wind;
    if (typeof msg.windSeed === 'number') level.windSeed = msg.windSeed;
    if (Array.isArray(msg.clouds)) level.clouds = msg.clouds;
    if (Array.isArray(msg.mountains)) level.mountains = msg.mountains;
    if (Array.isArray(msg.sinkZones)) level.sinkZones = msg.sinkZones;
    if (Array.isArray(msg.dustDevils)) level.dustDevils = msg.dustDevils;
    if (Array.isArray(msg.thermals)) level.thermals = msg.thermals;
    else seedHazards();
    resetAllRacers();
    state = 'playing';
  } else if (msg.t === 'launch') {
    if (typeof msg.wind === 'number') level.windX = msg.wind;
    if (typeof msg.windSeed === 'number') level.windSeed = msg.windSeed;
    const startX = CLIFF_X + 6;
    const startVx = 24 + getWindAt(level, startX);
    glider.state = 'flying';
    glider.x = startX;
    glider.y = CLIFF_Y - 9;
    glider.vx = startVx;
    glider.vy = -4;
    racer2.state = 'flying';
    racer2.x = CLIFF_X + 4;
    racer2.y = CLIFF_Y - 12;
    racer2.vx = startVx;
    racer2.vy = -3;
    sidAudio.playTurn();
    showBanner('RACE TO THE TURN PYLON!', 2.0);
  } else if (msg.t === 'whoosh') {
    sidAudio.playThermalWhoosh();
  } else if (msg.t === 'state' && netManager.role === 'guest') {
    elapsedTime = msg.et ?? elapsedTime;
    if (typeof msg.wind === 'number') level.windX = msg.wind;
    if (typeof msg.windSeed === 'number') level.windSeed = msg.windSeed;
    if (msg.p1) {
      glider.x = msg.p1.x;
      glider.y = msg.p1.y;
      glider.vx = msg.p1.vx ?? 0;
      glider.vy = msg.p1.vy ?? 0;
      glider.facing = msg.p1.f;
      glider.pitch = msg.p1.p;
      glider.turnTimer = msg.p1.tt;
      glider.leg = msg.p1.leg;
      glider.state = msg.p1.st;
      glider.finished = msg.p1.fin;
    }
    if (Array.isArray(msg.th)) {
      level.thermals = msg.th;
    }
    if (Array.isArray(msg.dd)) {
      level.dustDevils = msg.dd;
    }
  } else if (msg.t === 'p2' && netManager.role === 'host') {
    racer2.x = msg.x;
    racer2.y = msg.y;
    racer2.vx = msg.vx ?? 0;
    racer2.vy = msg.vy ?? 0;
    racer2.facing = msg.f;
    racer2.pitch = msg.p;
    racer2.turnTimer = msg.tt;
    racer2.leg = msg.leg;
    racer2.state = msg.st;
    racer2.endReason = msg.er || '';
    racer2.finished = msg.fin;
  } else if (msg.t === 'win') {
    matchWinnerText = msg.winner;
    sidAudio.playGoalFanfare();
    state = 'level_clear';
    stateTimer = 0;
  }
};

if (btnNetHost) {
  btnNetHost.addEventListener('click', () => netManager.hostGame());
}
if (btnNetJoin) {
  btnNetJoin.addEventListener('click', () => netManager.joinGame(netCodeInput?.value));
}
if (btnNetCancel) {
  btnNetCancel.addEventListener('click', () => {
    netManager.cleanup();
    if (netDialog && netDialog.open) netDialog.close();
  });
}

function updateClouds(dt) {
  for (const cloud of level.clouds) {
    cloud.x += (cloud.speedX + level.windX * 0.25) * dt;
    if (cloud.x < 40) {
      cloud.x = 40;
      cloud.speedX = Math.abs(cloud.speedX);
    } else if (cloud.x > level.length - 40) {
      cloud.x = level.length - 40;
      cloud.speedX = -Math.abs(cloud.speedX);
    }

    if (cloud.isStorm && cloud.darkness < 1) {
      cloud.darkness = Math.min(1, cloud.darkness + cloud.cycleSpeed * 0.45 * dt);
    }
  }
}

function updateThermalsAndHazards(dt) {
  thermalSpawnTimer -= dt;
  if (thermalSpawnTimer <= 0 && level.thermals.length < 9) {
    // Spawn either ahead of the player if there is a gap, or randomly across the course
    const dir = glider.leg === 'out' ? 1 : -1;
    const aheadX = Math.min(
      level.pylonX - 40,
      Math.max(CLIFF_X + 60, glider.x + dir * (110 + Math.random() * 90))
    );
    const hasNearbyAhead = level.thermals.some((th) => Math.abs(th.x - aheadX) < 165);
    const span = level.pylonX - 40 - (CLIFF_X + 55);
    let spawnX = hasNearbyAhead ? CLIFF_X + 55 + Math.random() * span : aheadX;

    // Ensure new thermal does not overlap any sink zone
    const thWidth = 34;
    for (const sz of level.sinkZones) {
      if (spawnX + thWidth > sz.x - 8 && spawnX < sz.x + sz.width + 8) {
        const leftOption = sz.x - thWidth - 10;
        const rightOption = sz.x + sz.width + 10;
        if (leftOption >= CLIFF_X + 45) {
          spawnX = leftOption;
        } else if (rightOption + thWidth <= level.pylonX - 20) {
          spawnX = rightOption;
        }
      }
    }

    level.thermals.push({
      x: Math.round(spawnX),
      width: thWidth,
      bottomY: Math.round(sampleTerrainHeight(spawnX, level.mountains)) - 2,
      topY: MIN_FLIGHT_Y,
      strength: 11,
      phase: Math.random() * Math.PI * 2,
      whooshDelay: 1.15,
      visible: false,
      reveal: 0,
      life: 24,
    });

    if (Math.abs(spawnX - glider.x) < 260) {
      sidAudio.playThermalWhoosh();
      if (gameMode === 'net_2p' && netManager.role === 'host') {
        netManager.send({ t: 'whoosh' });
      }
    }
    thermalSpawnTimer = 3.5 + Math.random() * 2.5;
  }

  for (let i = level.thermals.length - 1; i >= 0; i--) {
    const th = level.thermals[i];
    if (!th.visible) {
      th.whooshDelay -= dt;
      if (th.whooshDelay <= 0) th.visible = true;
    } else {
      th.reveal = Math.min(1, th.reveal + dt * 1.4);
      th.x += level.windX * 0.3 * dt;
      th.life -= dt;
      if (th.life <= 0) level.thermals.splice(i, 1);
    }
  }

  for (const dd of level.dustDevils) {
    dd.x += level.windX * 0.45 * dt;
    if (dd.x < CLIFF_X + 30) dd.x = level.pylonX - 40;
    if (dd.x > level.pylonX - 30) dd.x = CLIFF_X + 35;
  }
}

function updateHumanRacer(racer, ctrlKeys, dt, label, isPrimary) {
  if (racer.turnTimer > 0) racer.turnTimer = Math.max(0, racer.turnTimer - dt);
  if (racer.thermalBoost > 0) racer.thermalBoost = Math.max(0, racer.thermalBoost - dt);

  racer.activeThermal = null;
  for (const th of level.thermals) {
    if (!th.visible) continue;
    if (
      racer.x >= th.x - 4 &&
      racer.x <= th.x + th.width + 4 &&
      racer.y >= th.topY &&
      racer.y <= th.bottomY
    ) {
      racer.activeThermal = th;
      break;
    }
  }
  if (!racer.activeThermal) racer.thermalCombo = 0;

  racer.activeSink = null;
  for (const sz of level.sinkZones) {
    if (
      racer.x >= sz.x - 2 &&
      racer.x <= sz.x + sz.width + 2 &&
      racer.y >= sz.topY &&
      racer.y <= sz.bottomY
    ) {
      racer.activeSink = sz;
      break;
    }
  }

  if (racer.state === 'flying') {
    let targetPitch = 0;
    if (ctrlKeys.up) targetPitch = -1;
    else if (ctrlKeys.down) targetPitch = 1;
    const pitchRate = targetPitch === 0 ? 2.8 : 5.5;
    racer.pitch += (targetPitch - racer.pitch) * Math.min(1, dt * pitchRate);
    if (targetPitch === 0 && Math.abs(racer.pitch) < 0.01) racer.pitch = 0;

    // Longer dive builds more acceleration/momentum; leveling off bleeds it off steadily
    if (ctrlKeys.down) {
      racer.diveBoost = Math.min(24, racer.diveBoost + 9.5 * dt);
    } else if (ctrlKeys.up) {
      racer.diveBoost = Math.max(0, racer.diveBoost - 16 * dt);
    } else {
      racer.diveBoost = Math.max(0, racer.diveBoost - 6.5 * dt);
    }

    const localWind = getWindAt(level, racer.x);
    const airspeed = 25 + racer.diveBoost + (racer.pitch < 0 ? racer.pitch * 6 : 0);
    const turnSlowdown = racer.turnTimer > 0 ? 0.4 : 1;
    const targetVx = racer.facing * airspeed * turnSlowdown + localWind;
    racer.vx += (targetVx - racer.vx) * Math.min(1, dt * 4.5);

    const pitchSink = racer.pitch >= 0 ? racer.pitch * (4.0 + racer.diveBoost * 0.12) : racer.pitch * 1.5;
    let targetVy = level.baseSink + pitchSink;
    if (racer.activeThermal) {
      const passiveLift = -2.0;
      const turnLift = racer.thermalBoost > 0 ? -racer.activeThermal.strength : 0;
      targetVy = passiveLift + turnLift;
    } else if (racer.activeSink) {
      targetVy += racer.activeSink.strength;
    }
    racer.vy += (targetVy - racer.vy) * Math.min(1, dt * 3.8);

    racer.x += racer.vx * dt;
    racer.y += racer.vy * dt;

    racer.x = Math.max(16, Math.min(level.length - 16, racer.x));
    if (racer.y < MIN_FLIGHT_Y) {
      racer.y = MIN_FLIGHT_Y;
      racer.vy = Math.max(0, racer.vy);
    }

    if (isPrimary && racer.leg === 'out' && racer.x > racer.maxReachX) {
      score += Math.floor((racer.x - racer.maxReachX) * 0.5);
      racer.maxReachX = racer.x;
    }

    // Hitting a dust devil tosses the glider into a tumbling fall
    for (const dd of level.dustDevils) {
      if (Math.abs(racer.x - dd.x) < 11 && racer.y >= GROUND_Y - dd.height) {
        racer.state = 'falling';
        racer.endReason = 'CAUGHT IN A DUST DEVIL!';
        racer.vy = -28;
        racer.vx = (racer.x >= dd.x ? 1 : -1) * 18;
        sidAudio.playTurn();
        showBanner(`${label} CAUGHT IN DUST DEVIL!`, 1.4);
        announce(`${label} caught in a dust devil! Falling!`);
        break;
      }
    }

    if (racer.state === 'falling') {
      return 'ok';
    }

    // Lightning can reach a glider anywhere from the top of the screen down to halfway (CLIFF_Y)
    let nearestBlackCloud = null;
    let nearestDist = Infinity;
    if (racer.y <= CLIFF_Y) {
      for (const cloud of level.clouds) {
        if (!cloud.isStorm || cloud.darkness < 0.72) continue;
        const dx = Math.abs(racer.x - cloud.x);
        if (dx <= cloud.width * 0.65 && dx < nearestDist) {
          nearestDist = dx;
          nearestBlackCloud = cloud;
        }
      }
    }

    if (nearestBlackCloud) {
      racer.staticCharge += dt / level.chargeDuration;
      if (isPrimary) {
        staticBeepTimer -= dt;
        if (staticBeepTimer <= 0) {
          sidAudio.playStaticTick(Math.min(1, racer.staticCharge));
          staticBeepTimer = Math.max(0.08, 0.28 - racer.staticCharge * 0.2);
        }
      }

      if (racer.staticCharge >= 1) {
        racer.staticCharge = 1;
        racer.state = 'falling';
        racer.endReason = 'STRUCK BY LIGHTNING!';
        racer.vy = 14;
        racer.vx *= 0.3;
        lightningFlash = 0.35;
        activeBolt = {
          x1: nearestBlackCloud.x,
          y1: nearestBlackCloud.y + 4,
          x2: racer.x,
          y2: racer.y,
          timer: 0.42,
        };
        sidAudio.playLightningStrike();
        announce(`${label} struck by lightning!`);
      }
    } else {
      racer.staticCharge = Math.max(0, racer.staticCharge - dt * 0.85);
    }

    if (racer.leg === 'out' && racer.x >= level.pylonX - 10) {
      racer.leg = 'back';
      if (isPrimary) score += 300;
      sidAudio.playThermalLift(4);
      showBanner(`${label} ROUNDED PYLON!`, 2.0);
    } else if (racer.leg === 'back' && racer.x <= level.finishX + 6) {
      racer.finished = true;
      racer.finishTime = elapsedTime;
      return 'finished';
    }

    if (racer.y + 5 >= sampleTerrainHeight(racer.x, level.mountains)) {
      racer.state = 'landed';
      racer.endReason = 'SANK OUT - SAFE LANDING';
      return 'landed';
    }
  } else if (racer.state === 'falling') {
    racer.vy = Math.min(95, racer.vy + 110 * dt);
    racer.x += racer.vx * dt;
    racer.y += racer.vy * dt;

    const terrainY = sampleTerrainHeight(racer.x, level.mountains);
    if (racer.y + 5 >= terrainY) {
      racer.y = terrainY - 2;
      racer.vx = 0;
      racer.vy = 0;
      racer.state = 'crashing';
      racer.crashTimer = 0.65;
      racer.endReason = racer.endReason || 'CRASHED ON DESERT!';
      sidAudio.playCrash();
    }
  } else if (racer.state === 'crashing') {
    racer.crashTimer -= dt;
    if (racer.crashTimer <= 0) {
      racer.state = 'crashed';
      return 'crashed';
    }
  }
  return 'ok';
}

function updateCpuOpponent(dt) {
  if (
    gameMode !== '1p_cpu' ||
    racer2.finished ||
    racer2.state === 'crashed' ||
    racer2.state === 'landed'
  ) {
    return;
  }

  if (racer2.state === 'falling') {
    racer2.vy = Math.min(95, racer2.vy + 110 * dt);
    racer2.x += racer2.vx * dt;
    racer2.y += racer2.vy * dt;
    const terrainY = sampleTerrainHeight(racer2.x, level.mountains);
    if (racer2.y + 5 >= terrainY) {
      racer2.y = terrainY - 2;
      racer2.vx = 0;
      racer2.vy = 0;
      racer2.state = 'crashed';
      sidAudio.playCrash();
      showBanner('CPU CRASHED!', 1.8);
    }
    return;
  }

  if (racer2.state !== 'flying') return;

  if (racer2.turnTimer > 0) racer2.turnTimer = Math.max(0, racer2.turnTimer - dt);
  if (racer2.thermalBoost > 0) racer2.thermalBoost = Math.max(0, racer2.thermalBoost - dt);

  const raceDir = racer2.leg === 'out' ? 1 : -1;
  const targetX = racer2.leg === 'out' ? level.pylonX : level.finishX;
  const distToTarget = Math.abs(targetX - racer2.x);

  // Check if CPU is inside a visible thermal
  let cpuThermal = null;
  for (const th of level.thermals) {
    if (
      th.visible &&
      racer2.x >= th.x - 4 &&
      racer2.x <= th.x + th.width + 4 &&
      racer2.y >= th.topY &&
      racer2.y <= th.bottomY
    ) {
      cpuThermal = th;
      break;
    }
  }

  // Check if CPU is inside a sink zone
  let cpuSink = null;
  for (const sz of level.sinkZones) {
    if (
      racer2.x >= sz.x - 2 &&
      racer2.x <= sz.x + sz.width + 2 &&
      racer2.y >= sz.topY &&
      racer2.y <= sz.bottomY
    ) {
      cpuSink = sz;
      break;
    }
  }

  // Check black storm cloud threat overhead
  let underBlackCloud = null;
  if (racer2.y <= CLIFF_Y) {
    for (const cloud of level.clouds) {
      if (!cloud.isStorm || cloud.darkness < 0.72) continue;
      if (Math.abs(racer2.x - cloud.x) <= cloud.width * 0.65) {
        underBlackCloud = cloud;
        break;
      }
    }
  }

  // Check if CPU can make final glide to target without hitting any mountain
  const groundSpeedEst = Math.max(10, 26 + raceDir * getWindAt(level, racer2.x));
  const glideSinkNeeded = (distToTarget / groundSpeedEst) * level.baseSink + 14;
  let mountainBlocks = false;
  if (level.mountains) {
    for (const m of level.mountains) {
      const between = raceDir > 0 ? (m.x > racer2.x - m.halfW && m.x < targetX) : (m.x < racer2.x + m.halfW && m.x > targetX);
      if (between && racer2.y > m.peakY - 16) {
        mountainBlocks = true;
        break;
      }
    }
  }
  const canFinalGlide = !mountainBlocks && GROUND_Y - racer2.y >= glideSinkNeeded;

  // Check dust devil ahead
  let dustDevilLow = false;
  for (const dd of level.dustDevils) {
    if (Math.abs(dd.x - racer2.x) < 55 && racer2.y > GROUND_Y - dd.height - 14) {
      dustDevilLow = true;
      break;
    }
  }

  // Energy-management decision: dodge storm -> final glide -> climb in thermal -> cruise
  let desiredFacing = raceDir;
  let desiredPitch = 0;

  if (underBlackCloud) {
    // Escape storm cloud: dive below halfway and sprint clear
    desiredFacing = racer2.x >= underBlackCloud.x ? 1 : -1;
    desiredPitch = 1;
  } else if (canFinalGlide) {
    // Final glide straight to pylon/finish; dive if plenty of spare altitude
    desiredFacing = raceDir;
    const spareAlt = GROUND_Y - racer2.y - glideSinkNeeded;
    desiredPitch = spareAlt > 28 || cpuSink ? 1 : 0;
  } else {
    const wantsClimb = mountainBlocks || dustDevilLow || racer2.y > 96;
    if (cpuThermal && (wantsClimb || racer2.y > 68)) {
      // S-turn smoothly inside the thermal column
      const center = cpuThermal.x + cpuThermal.width * 0.5;
      if (racer2.x > center + 9) desiredFacing = -1;
      else if (racer2.x < center - 9) desiredFacing = 1;
      else desiredFacing = racer2.facing;
      desiredPitch = -1; // Flare to stay in lift
    } else if (wantsClimb) {
      // Seek nearest visible thermal that isn't under a black cloud
      let bestTh = null;
      let bestScore = Infinity;
      for (const th of level.thermals) {
        if (!th.visible) continue;
        const thCenter = th.x + th.width * 0.5;
        const dist = Math.abs(thCenter - racer2.x);
        if (dist > 180) continue;
        const towardGoalPenalty = (thCenter - racer2.x) * raceDir < -40 ? 45 : 0;
        if (dist + towardGoalPenalty < bestScore) {
          bestScore = dist + towardGoalPenalty;
          bestTh = th;
        }
      }
      if (bestTh) {
        desiredFacing = bestTh.x + bestTh.width * 0.5 >= racer2.x ? 1 : -1;
      }
    }
    if (cpuSink && !cpuThermal) {
      desiredPitch = 1; // Speed-to-fly: dive through sink
    }
  }

  if (desiredFacing !== racer2.facing) {
    racer2.facing = desiredFacing;
    racer2.turnTimer = 0.22;
    if (cpuThermal) {
      racer2.thermalBoost = 1.4;
      racer2.vy = Math.min(racer2.vy, -8.5);
    }
  }

  const cpuPitchRate = desiredPitch === 0 ? 2.8 : 5.5;
  racer2.pitch += (desiredPitch - racer2.pitch) * Math.min(1, dt * cpuPitchRate);
  if (desiredPitch === 0 && Math.abs(racer2.pitch) < 0.01) racer2.pitch = 0;

  if (desiredPitch > 0) {
    racer2.diveBoost = Math.min(24, racer2.diveBoost + 9.5 * dt);
  } else if (desiredPitch < 0) {
    racer2.diveBoost = Math.max(0, racer2.diveBoost - 16 * dt);
  } else {
    racer2.diveBoost = Math.max(0, racer2.diveBoost - 6.5 * dt);
  }

  const airspeed = 25 + racer2.diveBoost + (racer2.pitch < 0 ? racer2.pitch * 6 : 0);
  const turnSlowdown = racer2.turnTimer > 0 ? 0.4 : 1;
  const targetVx = racer2.facing * airspeed * turnSlowdown + getWindAt(level, racer2.x);
  racer2.vx += (targetVx - racer2.vx) * Math.min(1, dt * 4.5);

  const cpuPitchSink = racer2.pitch >= 0 ? racer2.pitch * (4.0 + racer2.diveBoost * 0.12) : racer2.pitch * 1.5;
  let targetVy = level.baseSink + cpuPitchSink;
  if (cpuThermal) {
    targetVy = -2.0 + (racer2.thermalBoost > 0 ? -cpuThermal.strength : 0);
  } else if (cpuSink) {
    targetVy += cpuSink.strength;
  }
  racer2.vy += (targetVy - racer2.vy) * Math.min(1, dt * 3.8);

  racer2.x = Math.max(16, Math.min(level.length - 16, racer2.x + racer2.vx * dt));
  racer2.y = Math.max(MIN_FLIGHT_Y, racer2.y + racer2.vy * dt);

  // CPU lightning hazard
  if (underBlackCloud) {
    racer2.staticCharge += dt / level.chargeDuration;
    if (racer2.staticCharge >= 1) {
      racer2.staticCharge = 1;
      racer2.state = 'falling';
      racer2.vy = 14;
      racer2.vx *= 0.3;
      lightningFlash = 0.35;
      activeBolt = {
        x1: underBlackCloud.x,
        y1: underBlackCloud.y + 4,
        x2: racer2.x,
        y2: racer2.y,
        timer: 0.42,
      };
      sidAudio.playLightningStrike();
      showBanner('CPU STRUCK BY LIGHTNING!', 1.8);
      return;
    }
  } else {
    racer2.staticCharge = Math.max(0, racer2.staticCharge - dt * 0.85);
  }

  // CPU crashes if it hits a dust devil
  for (const dd of level.dustDevils) {
    if (Math.abs(racer2.x - dd.x) < 11 && racer2.y >= GROUND_Y - dd.height) {
      racer2.state = 'falling';
      racer2.vy = -24;
      racer2.vx = (racer2.x >= dd.x ? 1 : -1) * 16;
      sidAudio.playTurn();
      showBanner('CPU CAUGHT IN DUST DEVIL!', 1.8);
      return;
    }
  }

  // CPU lands if it sinks to the desert floor or mountain slope
  if (racer2.y + 5 >= sampleTerrainHeight(racer2.x, level.mountains)) {
    racer2.state = 'landed';
    showBanner('CPU LANDED SHORT!', 1.8);
    return;
  }

  if (racer2.leg === 'out' && racer2.x >= level.pylonX - 8) {
    racer2.leg = 'back';
  } else if (racer2.leg === 'back' && racer2.x <= level.finishX + 6) {
    racer2.finished = true;
    showBanner('CPU FINISHED FIRST!', 2.2);
  }
}

function beginPlayer2Turn() {
  turnPlayer = 2;
  elapsedTime = 0;
  const saved = {
    windX: level.windX,
    windSeed: level.windSeed,
    clouds: level.clouds.map((c) => ({ ...c, darkness: c.isStorm ? 0.1 : 0 })),
    mountains: level.mountains,
    sinkZones: level.sinkZones,
    dustDevils: level.dustDevils.map((d) => ({ ...d })),
  };
  level = buildLevel(levelIndex);
  Object.assign(level, saved);
  // Fresh thermals for P2
  level.thermals = [];
  const usableMin = CLIFF_X + 75;
  const usableSpan = level.pylonX - 65 - usableMin;
  for (let i = 0; i < 5 + levelIndex; i++) {
    const tx = usableMin + (i / (5 + levelIndex)) * usableSpan + Math.random() * 60;
    level.thermals.push({
      x: Math.round(tx),
      width: 34,
      bottomY: Math.round(sampleTerrainHeight(tx, level.mountains)) - 2,
      topY: MIN_FLIGHT_Y,
      strength: 11,
      phase: Math.random() * Math.PI * 2,
      whooshDelay: 0,
      visible: true,
      reveal: 1,
      life: 24,
    });
  }
  thermalSpawnTimer = 3.5;
  resetAllRacers();
  state = 'playing';
  announce('Player 2 turn. Press Space to launch.');
}

function continueAfterSummary() {
  if (lives <= 0 || gameMode === '2p_sim') {
    startNewGame();
  } else {
    elapsedTime = 0;
    resetAllRacers();
    state = 'playing';
    announce(`Ready on launch cliff. ${lives} ${lives === 1 ? 'glider' : 'gliders'} left.`);
  }
}

function handleFinishOrCrash(p1Status, p2Status) {
  if (gameMode === '2p_sim' || gameMode === 'net_2p') {
    if (p1Status === 'finished' || p2Status === 'finished' || glider.finished || racer2.finished) {
      matchWinnerText =
        p1Status === 'finished' || glider.finished ? 'PLAYER 1 WINS!' : 'PLAYER 2 WINS!';
      if (gameMode === 'net_2p' && netManager.role === 'host') {
        netManager.send({ t: 'win', winner: matchWinnerText });
      }
      sidAudio.playGoalFanfare();
      state = 'level_clear';
      stateTimer = 0;
      return;
    }
    const p1Done = glider.state === 'crashed' || glider.state === 'landed';
    const p2Done = racer2.state === 'crashed' || racer2.state === 'landed';
    if (p1Status === 'crashed' || p2Status === 'crashed') sidAudio.playCrash();
    else if (p1Status === 'landed' || p2Status === 'landed') sidAudio.playTurn();

    if (p1Done && p2Done) {
      summaryTitle = 'FLIGHT OVER';
      summaryColor = C64.YELLOW;
      summaryReason = `P1:${glider.state.toUpperCase()}  P2:${racer2.state.toUpperCase()}`;
      state = 'flight_summary';
      return;
    }
    if (p1Status === 'crashed' || p1Status === 'landed') {
      showBanner(`P1 ${p1Status.toUpperCase()}!`, 1.8);
    } else if (p2Status === 'crashed' || p2Status === 'landed') {
      showBanner(`P2 ${p2Status.toUpperCase()}!`, 1.8);
    }
    return;
  }

  if (gameMode === '2p_turn') {
    if (p1Status === 'finished' || p1Status === 'crashed' || p1Status === 'landed') {
      if (p1Status === 'finished') sidAudio.playGoalFanfare();
      else if (p1Status === 'crashed') sidAudio.playCrash();
      else sidAudio.playTurn();

      if (turnPlayer === 1) {
        p1TurnTime = p1Status === 'finished' ? elapsedTime : null;
        summaryReason = p1Status === 'finished' ? 'COURSE COMPLETED!' : glider.endReason;
        state = 'turn_handoff';
        announce(`Player 1 ${p1TurnTime != null ? `finished in ${formatTime(p1TurnTime)}` : glider.endReason}. Player 2 press Space.`);
      } else {
        p2TurnTime = p1Status === 'finished' ? elapsedTime : null;
        if (p1TurnTime == null && p2TurnTime == null) matchWinnerText = 'NO FINISHER!';
        else if (p2TurnTime == null) matchWinnerText = 'PLAYER 1 WINS!';
        else if (p1TurnTime == null) matchWinnerText = 'PLAYER 2 WINS!';
        else if (p1TurnTime < p2TurnTime) matchWinnerText = 'PLAYER 1 WINS!';
        else if (p2TurnTime < p1TurnTime) matchWinnerText = 'PLAYER 2 WINS!';
        else matchWinnerText = 'TIE MATCH!';
        state = 'level_clear';
        stateTimer = 0;
      }
    }
    return;
  }

  // 1P modes (1p_cpu, 1p_time)
  if (p1Status === 'finished') {
    const beatCpu = gameMode === '1p_cpu' && !racer2.finished;
    const altBonus = Math.max(0, Math.round((GROUND_Y - glider.y) * 4));
    score += 500 + altBonus + (beatCpu ? 300 : 0);
    saveHighScore();
    sidAudio.playGoalFanfare();
    state = 'level_clear';
    stateTimer = 0;
    announce(`Course ${level.id} complete! Elapsed Time ${formatTime(elapsedTime)}.`);
  } else if (p1Status === 'crashed' || p1Status === 'landed') {
    if (p1Status === 'crashed') {
      sidAudio.playCrash();
      summaryTitle = 'CRASHED!';
      summaryColor = C64.LIGHT_RED;
    } else {
      sidAudio.playTurn();
      summaryTitle = 'LANDED';
      summaryColor = C64.YELLOW;
    }
    summaryReason = glider.endReason;
    lives -= 1;
    saveHighScore();
    state = 'flight_summary';
    announce(`${summaryTitle} ${summaryReason}. Elapsed Time ${formatTime(elapsedTime)}.`);
  }
}

function updatePlaying(dt) {
  updateClouds(dt);
  const isGuestNet = gameMode === 'net_2p' && netManager.role === 'guest';
  if (!isGuestNet) {
    updateThermalsAndHazards(dt);
  }

  if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);
  if (lightningFlash > 0) lightningFlash = Math.max(0, lightningFlash - dt);
  if (activeBolt) {
    activeBolt.timer -= dt;
    if (activeBolt.timer <= 0) activeBolt = null;
  }

  if (glider.state === 'ready' && (!isGuestNet || racer2.state === 'ready')) return;

  elapsedTime += dt;
  updateCpuOpponent(dt);

  let p1Status = 'ok';
  let p2Status = 'ok';

  if (gameMode === 'net_2p') {
    if (netManager.role === 'host') {
      p1Status = updateHumanRacer(glider, p1Keys, dt, 'P1', true);
      // Smoothly extrapolate P2 between 50ms packets
      if (racer2.state === 'flying' || racer2.state === 'falling') {
        racer2.x += racer2.vx * dt;
        racer2.y += racer2.vy * dt;
      }
      netSyncTimer -= dt;
      if (netSyncTimer <= 0) {
        netSyncTimer = 0.05;
        netManager.send({
          t: 'state',
          et: elapsedTime,
          wind: level.windX,
          windSeed: level.windSeed,
          p1: {
            x: glider.x,
            y: glider.y,
            vx: glider.vx,
            vy: glider.vy,
            f: glider.facing,
            p: glider.pitch,
            tt: glider.turnTimer,
            leg: glider.leg,
            st: glider.state,
            fin: glider.finished,
          },
          th: level.thermals,
          dd: level.dustDevils,
        });
      }
      handleFinishOrCrash(p1Status, p2Status);
    } else {
      // Guest controls racer2 locally and smoothly extrapolates P1 between packets
      if (glider.state === 'flying' || glider.state === 'falling') {
        glider.x += glider.vx * dt;
        glider.y += glider.vy * dt;
      }
      p2Status = updateHumanRacer(racer2, p1Keys, dt, 'P2', true);
      netSyncTimer -= dt;
      if (netSyncTimer <= 0) {
        netSyncTimer = 0.05;
        netManager.send({
          t: 'p2',
          x: racer2.x,
          y: racer2.y,
          vx: racer2.vx,
          vy: racer2.vy,
          f: racer2.facing,
          p: racer2.pitch,
          tt: racer2.turnTimer,
          leg: racer2.leg,
          st: racer2.state,
          er: racer2.endReason,
          fin: racer2.finished,
        });
      }
      if (p2Status === 'crashed' || p2Status === 'landed') {
        showBanner(`P2 ${p2Status.toUpperCase()}!`, 1.8);
      }
    }
  } else {
    p1Status = updateHumanRacer(
      glider,
      p1Keys,
      dt,
      gameMode === '2p_turn' ? `P${turnPlayer}` : 'P1',
      true
    );

    if (
      gameMode === '2p_sim' &&
      (racer2.state === 'flying' || racer2.state === 'falling' || racer2.state === 'crashing')
    ) {
      p2Status = updateHumanRacer(racer2, p2Keys, dt, 'P2', false);
    }

    handleFinishOrCrash(p1Status, p2Status);
  }

  // Variometer audio beeps in Vario Mode
  if (varioMode) {
    const varioRacer = gameMode === 'net_2p' && netManager.role === 'guest' ? racer2 : glider;
    if (varioRacer.state === 'flying') {
      varioBeepTimer -= dt;
      if (varioBeepTimer <= 0) {
        if (varioRacer.vy < -1.0) {
          sidAudio.playVarioBeep(varioRacer.vy);
          const climb = Math.min(1, (-varioRacer.vy - 1.0) / 14);
          varioBeepTimer = Math.max(0.14, 0.42 - climb * 0.28);
        } else if (varioRacer.vy > 1.5) {
          sidAudio.playVarioBeep(varioRacer.vy);
          const sink = Math.min(1, (varioRacer.vy - 1.5) / 14);
          varioBeepTimer = Math.max(0.45, 0.80 - sink * 0.35);
        } else {
          varioBeepTimer = 0.1;
        }
      }
    }
  }

  // Camera tracking
  let focusX = glider.x;
  if (gameMode === 'net_2p' && netManager.role === 'guest') {
    focusX = racer2.x;
  } else if (gameMode === '2p_sim') {
    if (glider.state === 'crashed' && racer2.state !== 'crashed') focusX = racer2.x;
    else if (racer2.state !== 'crashed') focusX = (glider.x + racer2.x) * 0.5;
  }
  const targetCamX = Math.max(0, Math.min(level.length - SCREEN_W, focusX - SCREEN_W * 0.42));
  camX += (targetCamX - camX) * Math.min(1, dt * 4.5);
}

function drawHud() {
  ctx.fillStyle = C64.BLACK;
  ctx.fillRect(0, 0, SCREEN_W, HUD_H);
  ctx.fillStyle = C64.LIGHT_BLUE;
  ctx.fillRect(0, HUD_H - 1, SCREEN_W, 1);

  if (gameMode === '2p_sim' || gameMode === 'net_2p') {
    drawPixelText(ctx, `P1:${glider.leg === 'out' ? 'OUT' : 'BCK'}`, 4, 4, C64.YELLOW, 1);
    drawPixelText(ctx, `P2:${racer2.leg === 'out' ? 'OUT' : 'BCK'}`, 56, 4, C64.LIGHT_GREEN, 1);
  } else if (gameMode === '2p_turn') {
    drawPixelText(ctx, `P${turnPlayer} TURN`, 4, 4, C64.YELLOW, 1);
    drawPixelText(ctx, glider.leg === 'out' ? 'OUT' : 'BCK', 58, 4, C64.LIGHT_GREEN, 1);
  } else {
    drawPixelText(ctx, `SCR:${String(score).padStart(5, '0')}`, 4, 4, C64.WHITE, 1);
    drawPixelText(ctx, `GLD:${lives}`, 68, 4, C64.LIGHT_GREEN, 1);
  }

  const hudRacer = gameMode === 'net_2p' && netManager.role === 'guest' ? racer2 : glider;
  const currentWind = getWindAt(level, hudRacer.x);
  const windArrow = currentWind >= 0 ? '>' : '<';
  const windSpd = String(Math.abs(currentWind)).padStart(2, '0');
  drawPixelText(ctx, `WND:${windArrow}${windSpd}`, 110, 4, C64.CYAN, 1);

  drawPixelText(ctx, `ELAPSED:${formatTime(elapsedTime)}`, 192, 4, C64.LIGHT_GREY, 1);

  const legProgress = glider.leg === 'out'
    ? Math.max(0, Math.min(1, (glider.x - CLIFF_X) / (level.pylonX - CLIFF_X))) * 0.5
    : 0.5 + Math.max(0, Math.min(1, (level.pylonX - glider.x) / (level.pylonX - level.finishX))) * 0.5;

  ctx.fillStyle = C64.DARK_GREY;
  ctx.fillRect(6, 14, SCREEN_W - 12, 4);
  ctx.fillStyle = glider.leg === 'out' ? C64.CYAN : C64.LIGHT_GREEN;
  ctx.fillRect(6, 14, Math.round((SCREEN_W - 12) * legProgress), 4);
  ctx.fillStyle = C64.YELLOW;
  ctx.fillRect(Math.round(SCREEN_W / 2) - 1, 13, 2, 6);
}

function drawOffscreenIndicator(racer, label, color) {
  if (racer.state === 'crashed' || racer.finished) return;
  const sx = racer.x - camX;
  if (sx < 6) {
    drawPixelText(ctx, `<${label}`, 4, Math.max(HUD_H + 6, Math.min(GROUND_Y - 12, racer.y)), color, 1);
  } else if (sx > SCREEN_W - 6) {
    drawPixelText(ctx, `${label}>`, SCREEN_W - 4, Math.max(HUD_H + 6, Math.min(GROUND_Y - 12, racer.y)), color, 1, 'right');
  }
}

function drawOverlayBox(title, lines, titleColor = C64.YELLOW) {
  const boxH = Math.max(122, 40 + lines.length * 12);
  const boxY = Math.max(HUD_H + 4, Math.round((SCREEN_H + HUD_H - boxH) / 2));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.84)';
  ctx.fillRect(24, boxY, SCREEN_W - 48, boxH);
  ctx.fillStyle = C64.LIGHT_BLUE;
  ctx.fillRect(24, boxY, SCREEN_W - 48, 2);
  ctx.fillRect(24, boxY + boxH - 2, SCREEN_W - 48, 2);
  ctx.fillRect(24, boxY, 2, boxH);
  ctx.fillRect(SCREEN_W - 26, boxY, 2, boxH);

  drawPixelText(ctx, title, SCREEN_W / 2, boxY + 10, titleColor, 2, 'center', C64.BLACK);
  lines.forEach((line, idx) => {
    drawPixelText(ctx, line.text, SCREEN_W / 2, boxY + 33 + idx * 12, line.color || C64.WHITE, 1, 'center');
  });
}

function render() {
  ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);

  drawBackground(ctx, level, camX);
  if (state === 'title' || !varioMode) {
    drawSinkZones(ctx, level.sinkZones, camX, elapsed);
    drawThermals(ctx, level.thermals, camX, elapsed, glider.activeThermal);
  }
  drawTerrain(ctx, level, camX);
  drawDustDevils(ctx, level.dustDevils, camX, elapsed);
  drawClouds(ctx, level.clouds, camX, elapsed);

  if (state !== 'title') {
    if (gameMode === '1p_cpu' || gameMode === '2p_sim' || gameMode === 'net_2p') {
      if (racer2.state === 'crashing' || racer2.state === 'crashed') {
        drawWreckage(ctx, racer2, camX, true);
      } else if (!racer2.finished) {
        drawGlider(ctx, racer2, camX, elapsed, true);
      }
    }
    if (glider.state === 'crashing' || glider.state === 'crashed') {
      drawWreckage(ctx, glider, camX, gameMode === '2p_turn' && turnPlayer === 2);
    } else {
      drawGlider(ctx, glider, camX, elapsed, gameMode === '2p_turn' && turnPlayer === 2);
    }
    if (gameMode === '2p_sim' || gameMode === 'net_2p') {
      drawOffscreenIndicator(glider, 'P1', C64.YELLOW);
      drawOffscreenIndicator(racer2, 'P2', C64.LIGHT_GREEN);
    }
  }

  if (activeBolt) {
    drawLightningBolt(ctx, activeBolt.x1 - camX, activeBolt.y1, activeBolt.x2 - camX, activeBolt.y2);
  }

  if (lightningFlash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.85, lightningFlash * 2.2)})`;
    ctx.fillRect(0, HUD_H, SCREEN_W, SCREEN_H - HUD_H);
  }

  drawHud();

  if (state === 'playing' && glider.state === 'ready') {
    const blink = Math.floor(elapsed * 3) % 2 === 0;
    const actionWord = isMobileDevice() ? 'GO' : 'SPACE';
    let readyLabel = `PRESS ${actionWord} TO LAUNCH`;
    if (gameMode === '2p_turn') readyLabel = `PLAYER ${turnPlayer}: PRESS ${actionWord}`;
    else if (gameMode === 'net_2p' && netManager.role === 'guest') {
      readyLabel = 'WAITING FOR HOST TO LAUNCH';
    }
    drawPixelText(ctx, readyLabel, SCREEN_W / 2, 74, blink ? C64.YELLOW : C64.WHITE, 1, 'center', C64.BLACK);
  } else if (state === 'playing' && bannerTimer > 0) {
    drawPixelText(ctx, bannerMsg, SCREEN_W / 2, 60, C64.YELLOW, 1, 'center', C64.BLACK);
  }

  if (state === 'title') {
    const modes = getAvailableModes();
    const activeIdx = selectedModeIdx % modes.length;
    const lines = modes.map((m, idx) => ({
      text: idx === activeIdx ? `> ${m.label} <` : `  ${m.label}  `,
      color: idx === activeIdx ? C64.LIGHT_GREEN : C64.LIGHT_GREY,
    }));
    lines.push({
      text: `VARIO MODE: ${varioMode ? 'ON (AUDIO ONLY)' : 'OFF'}`,
      color: varioMode ? C64.LIGHT_RED : C64.YELLOW,
    });
    if (isMobileDevice()) {
      lines.push({ text: 'L/R: VARIO   GO: START', color: C64.CYAN });
    } else {
      lines.push({ text: 'UP/DN: MODE  L/R OR V: VARIO', color: C64.CYAN });
      lines.push({ text: 'P1:ARROWS  P2:WASD  SPACE:GO', color: C64.YELLOW });
    }
    drawOverlayBox('HANG GLIDER', lines, C64.YELLOW);
  } else if (state === 'paused') {
    drawOverlayBox('PAUSED', [{ text: 'PRESS SPACE TO RESUME', color: C64.CYAN }]);
  } else if (state === 'turn_handoff') {
    drawOverlayBox(
      'PLAYER 1 DONE',
      [
        { text: summaryReason, color: C64.YELLOW },
        { text: `P1 ELAPSED TIME: ${formatTime(p1TurnTime)}`, color: C64.WHITE },
        { text: 'PLAYER 2 READY ON CLIFF', color: C64.LIGHT_GREEN },
        { text: 'PRESS SPACE FOR P2 TURN', color: C64.CYAN },
      ],
      C64.CYAN
    );
  } else if (state === 'flight_summary') {
    const legDesc = glider.leg === 'out' ? 'OUTBOUND TO PYLON' : 'RETURN TO FINISH';
    const distMeters = Math.max(0, Math.round(glider.maxReachX - CLIFF_X));
    const actionWord = isMobileDevice() ? 'GO' : 'SPACE';
    const nextPrompt =
      lives <= 0 || gameMode === '2p_sim'
        ? `PRESS ${actionWord} TO PLAY AGAIN`
        : `PRESS ${actionWord} (${lives} ${lives === 1 ? 'GLIDER' : 'GLIDERS'} LEFT)`;
    drawOverlayBox(
      summaryTitle,
      [
        { text: summaryReason, color: C64.WHITE },
        { text: `ELAPSED TIME: ${formatTime(elapsedTime)}`, color: C64.CYAN },
        { text: `LEG: ${legDesc}`, color: C64.LIGHT_GREY },
        { text: `MAX DIST: ${distMeters}M  SCR: ${score}`, color: C64.LIGHT_GREEN },
        { text: nextPrompt, color: C64.YELLOW },
      ],
      summaryColor
    );
  } else if (state === 'level_clear') {
    if (gameMode === '2p_sim' || gameMode === 'net_2p') {
      drawOverlayBox(
        matchWinnerText,
        [
          { text: `ELAPSED TIME: ${formatTime(elapsedTime)}`, color: C64.WHITE },
          { text: 'NEXT COURSE LOADING...', color: C64.CYAN },
        ],
        C64.LIGHT_GREEN
      );
    } else if (gameMode === '2p_turn') {
      drawOverlayBox(
        matchWinnerText,
        [
          { text: `P1 ELAPSED TIME: ${formatTime(p1TurnTime)}`, color: C64.YELLOW },
          { text: `P2 ELAPSED TIME: ${formatTime(p2TurnTime)}`, color: C64.LIGHT_GREEN },
          { text: 'PRESS SPACE TO PLAY AGAIN', color: C64.CYAN },
        ],
        C64.LIGHT_GREEN
      );
    } else {
      const resText = gameMode === '1p_cpu'
        ? (racer2.finished ? 'CPU FINISHED FIRST' : 'YOU WON THE MATCH!')
        : `ELAPSED TIME: ${formatTime(elapsedTime)}`;
      drawOverlayBox(
        'COURSE CLEAR!',
        [
          { text: resText, color: C64.LIGHT_GREEN },
          { text: `SCORE: ${score}`, color: C64.WHITE },
          { text: 'PREPARING NEXT COURSE...', color: C64.CYAN },
        ],
        C64.LIGHT_GREEN
      );
    }
  } else if (state === 'game_over') {
    drawOverlayBox(
      'GAME OVER',
      [
        { text: `ELAPSED TIME: ${formatTime(elapsedTime)}`, color: C64.WHITE },
        { text: `FINAL SCORE: ${score}`, color: C64.CYAN },
        { text: 'PRESS SPACE TO FLY AGAIN', color: C64.YELLOW },
      ],
      C64.LIGHT_RED
    );
  } else if (state === 'victory') {
    drawOverlayBox(
      'CHAMPION!',
      [
        { text: `ELAPSED TIME: ${formatTime(elapsedTime)}`, color: C64.LIGHT_GREEN },
        { text: `FINAL SCORE: ${score}`, color: C64.WHITE },
        { text: 'PRESS SPACE TO PLAY AGAIN', color: C64.YELLOW },
      ],
      C64.YELLOW
    );
  }
}

const FIXED_DT = 1 / 60;
let physicsAcc = 0;
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.15, (now - lastTime) / 1000);
  lastTime = now;

  if (state === 'title') {
    elapsed += dt;
    camX = (camX + 14 * dt) % (level.length - SCREEN_W);
    updateClouds(dt);
  } else if (state === 'playing') {
    elapsed += dt;
    physicsAcc += dt;
    while (physicsAcc >= FIXED_DT) {
      updatePlaying(FIXED_DT);
      physicsAcc -= FIXED_DT;
      if (state !== 'playing') {
        physicsAcc = 0;
        break;
      }
    }
  } else if (state === 'level_clear' && gameMode !== '2p_turn') {
    elapsed += dt;
    stateTimer += dt;
    if (stateTimer >= 2.4) startNextLevel();
  } else {
    elapsed += dt;
  }

  render();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
