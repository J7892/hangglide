import { C64, drawPixelText } from './palette.js';
import { sidAudio } from './audio.js';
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
  drawGlider,
} from './sprites.js';

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const btnStart = document.getElementById('btn-start');
const btnPause = document.getElementById('btn-pause');
const btnSound = document.getElementById('btn-sound');
const srStatus = document.getElementById('sr-status');

const HIGH_SCORE_KEY = 'hangglider_c64_highscore';

const keys = {
  left: false,
  right: false,
  up: false,
  down: false,
};

let state = 'title'; // 'title' | 'playing' | 'paused' | 'level_clear' | 'game_over' | 'victory'
let gameMode = 'versus'; // 'versus' (1-on-1 pylon race) | 'tet' (Solo Total Elapsed Time)
let levelIndex = 0;
let level = buildLevel(0);
let score = 0;
let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
let lives = 3;
let camX = 0;
let elapsed = 0;
let tetTime = 0;
let stateTimer = 0;
let lightningFlash = 0;
let activeBolt = null;
let staticBeepTimer = 0;
let activeThermal = null;
let activeSink = null;
let thermalSpawnTimer = 2.0;
let bannerMsg = '';
let bannerTimer = 0;
let lastAnnouncement = '';

const glider = {
  x: CLIFF_X - 2,
  y: CLIFF_Y - 6,
  vx: 0,
  vy: 0,
  facing: 1,
  pitch: 0,
  turnTimer: 0,
  thermalBoost: 0,
  thermalCombo: 0,
  staticCharge: 0,
  leg: 'out', // 'out' | 'back'
  state: 'ready', // 'ready' | 'flying' | 'falling'
  maxReachX: CLIFF_X - 2,
};

const opponent = {
  x: CLIFF_X - 6,
  y: CLIFF_Y - 6,
  vx: 0,
  vy: 0,
  facing: 1,
  pitch: 0,
  turnTimer: 0,
  staticCharge: 0,
  leg: 'out',
  state: 'ready',
  finished: false,
};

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

function seedHazards() {
  // Sink zones (downward air columns between thermals)
  level.sinkZones = [];
  const sinkCount = 2 + levelIndex;
  for (let i = 0; i < sinkCount; i++) {
    const sx = 240 + ((i + 0.5) / sinkCount) * (level.pylonX - 300);
    level.sinkZones.push({
      x: Math.round(sx),
      width: 28,
      topY: MIN_FLIGHT_Y + 6,
      bottomY: GROUND_Y - 8,
      strength: 8.5,
      phase: i * 1.9,
    });
  }

  // Swirling desert dust devils
  level.dustDevils = [];
  const devilCount = 2 + levelIndex;
  for (let i = 0; i < devilCount; i++) {
    const dx = 180 + ((i + 0.4) / devilCount) * (level.pylonX - 220);
    level.dustDevils.push({
      x: Math.round(dx),
      height: 36,
      phase: i * 2.3,
    });
  }
}

function resetRacers() {
  glider.x = CLIFF_X - 2;
  glider.y = CLIFF_Y - 6;
  glider.vx = 0;
  glider.vy = 0;
  glider.facing = 1;
  glider.pitch = 0;
  glider.turnTimer = 0;
  glider.thermalBoost = 0;
  glider.thermalCombo = 0;
  glider.staticCharge = 0;
  glider.leg = 'out';
  glider.state = 'ready';
  glider.maxReachX = CLIFF_X - 2;

  opponent.x = CLIFF_X - 8;
  opponent.y = CLIFF_Y - 6;
  opponent.vx = 0;
  opponent.vy = 0;
  opponent.facing = 1;
  opponent.pitch = 0;
  opponent.turnTimer = 0;
  opponent.staticCharge = 0;
  opponent.leg = 'out';
  opponent.state = 'ready';
  opponent.finished = false;

  camX = 0;
  activeBolt = null;
  lightningFlash = 0;
  bannerTimer = 0;
}

function startNewGame() {
  sidAudio.ensureContext();
  sidAudio.stopTitleMusic();
  levelIndex = 0;
  score = 0;
  lives = 3;
  tetTime = 0;
  level = buildLevel(levelIndex);
  seedHazards();
  thermalSpawnTimer = 2.0;
  resetRacers();
  state = 'playing';
  btnPause.setAttribute('aria-pressed', 'false');
  btnPause.textContent = 'PAUSE';
  announce(`Level 1: ${level.name}. Ready on launch cliff. Press Space to launch.`);
  canvas.focus();
}

function startNextLevel() {
  levelIndex += 1;
  if (levelIndex >= LEVELS.length) {
    state = 'victory';
    stateTimer = 0;
    announce(`Champion! Final score ${score}, T.E.T. ${formatTet(tetTime)}.`);
    return;
  }
  level = buildLevel(levelIndex);
  seedHazards();
  thermalSpawnTimer = 2.0;
  resetRacers();
  state = 'playing';
  announce(`Level ${levelIndex + 1}: ${level.name}. Ready on launch cliff.`);
}

function launchGlider() {
  if (state !== 'playing' || glider.state !== 'ready') return;
  glider.state = 'flying';
  glider.x = CLIFF_X + 6;
  glider.y = CLIFF_Y - 9;
  glider.vx = 24 + level.windX;
  glider.vy = -4;

  if (gameMode === 'versus' && opponent.state === 'ready') {
    opponent.state = 'flying';
    opponent.x = CLIFF_X + 4;
    opponent.y = CLIFF_Y - 12;
    opponent.vx = 22 + level.windX;
    opponent.vy = -3;
  }

  sidAudio.playTurn();
  showBanner('RACE TO THE TURN PYLON!', 2.0);
  announce('Launched! Race to the turn pylon.');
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

function handleTurn(newFacing) {
  if (state !== 'playing' || glider.state !== 'flying') return;
  if (glider.facing === newFacing) return;

  glider.facing = newFacing;
  glider.turnTimer = 0.22;
  sidAudio.playTurn();

  if (activeThermal) {
    glider.thermalBoost = 1.4;
    glider.thermalCombo = Math.min(6, glider.thermalCombo + 1);
    glider.vy = Math.min(glider.vy, -12);
    score += 20 * glider.thermalCombo;
    sidAudio.playThermalLift(glider.thermalCombo);
  }
}

window.addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) {
    e.preventDefault();
  }

  if (state === 'title' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    gameMode = gameMode === 'versus' ? 'tet' : 'versus';
    sidAudio.playTurn();
    return;
  }

  if (e.key === 'ArrowLeft') {
    if (!keys.left) handleTurn(-1);
    keys.left = true;
  } else if (e.key === 'ArrowRight') {
    if (!keys.right) handleTurn(1);
    keys.right = true;
  } else if (e.key === 'ArrowUp') {
    keys.up = true;
  } else if (e.key === 'ArrowDown') {
    keys.down = true;
  } else if (e.key === ' ' || e.key === 'Enter') {
    if (state === 'title' || state === 'game_over' || state === 'victory') {
      startNewGame();
    } else if (e.key === ' ' && state === 'playing' && glider.state === 'ready') {
      launchGlider();
    } else if (e.key === ' ' && (state === 'playing' || state === 'paused')) {
      togglePause();
    }
  } else if (e.key === 'm' || e.key === 'M') {
    toggleMute();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft') keys.left = false;
  else if (e.key === 'ArrowRight') keys.right = false;
  else if (e.key === 'ArrowUp') keys.up = false;
  else if (e.key === 'ArrowDown') keys.down = false;
});

btnStart.addEventListener('click', startNewGame);
btnPause.addEventListener('click', togglePause);
btnSound.addEventListener('click', toggleMute);

canvas.addEventListener('click', () => {
  sidAudio.ensureContext();
  if (state === 'title') {
    sidAudio.startTitleMusic();
  }
  canvas.focus();
});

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

    if (cloud.isStorm) {
      cloud.darkness = 0.5 + 0.5 * Math.sin(elapsed * cloud.cycleSpeed * Math.PI * 2 + cloud.phase);
    }
  }
}

function updateThermalsAndHazards(dt) {
  thermalSpawnTimer -= dt;
  if (thermalSpawnTimer <= 0) {
    const dir = glider.leg === 'out' ? 1 : -1;
    const ahead = glider.state === 'ready' ? 105 : 95 * dir;
    const spawnX = Math.min(
      level.pylonX - 35,
      Math.max(CLIFF_X + 45, glider.x + ahead + (Math.random() - 0.5) * 60)
    );

    level.thermals.push({
      x: Math.round(spawnX),
      width: 34,
      bottomY: GROUND_Y - 2,
      topY: MIN_FLIGHT_Y,
      strength: 15,
      phase: Math.random() * Math.PI * 2,
      whooshDelay: 1.15,
      visible: false,
      reveal: 0,
      life: 16,
    });

    sidAudio.playThermalWhoosh();
    thermalSpawnTimer = 8.0 + Math.random() * 4.0;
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

  // Drift dust devils gently with the wind
  for (const dd of level.dustDevils) {
    dd.x += level.windX * 0.45 * dt;
    if (dd.x < CLIFF_X + 30) dd.x = level.pylonX - 40;
    if (dd.x > level.pylonX - 30) dd.x = CLIFF_X + 35;
  }
}

function updateOpponent(dt) {
  if (gameMode !== 'versus' || opponent.state !== 'flying' || opponent.finished) return;

  const targetDir = opponent.leg === 'out' ? 1 : -1;
  opponent.facing = targetDir;

  // CPU seeks nearby visible thermal if flying low
  let inThermal = false;
  for (const th of level.thermals) {
    if (th.visible && opponent.x >= th.x - 4 && opponent.x <= th.x + th.width + 4) {
      inThermal = true;
      break;
    }
  }

  const cpuSpeed = 23 + levelIndex * 2;
  const targetVx = opponent.facing * (inThermal && opponent.y > 125 ? 8 : cpuSpeed) + level.windX;
  opponent.vx += (targetVx - opponent.vx) * Math.min(1, dt * 3);

  let targetVy = level.baseSink * 0.85;
  if (inThermal) targetVy = -11;
  opponent.vy += (targetVy - opponent.vy) * Math.min(1, dt * 3);

  opponent.x += opponent.vx * dt;
  opponent.y = Math.max(MIN_FLIGHT_Y + 4, Math.min(GROUND_Y - 10, opponent.y + opponent.vy * dt));

  if (opponent.leg === 'out' && opponent.x >= level.pylonX - 8) {
    opponent.leg = 'back';
  } else if (opponent.leg === 'back' && opponent.x <= level.finishX + 6) {
    opponent.finished = true;
    showBanner('OPPONENT FINISHED FIRST!', 2.2);
  }
}

function updatePlaying(dt) {
  updateClouds(dt);
  updateThermalsAndHazards(dt);

  if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);
  if (lightningFlash > 0) lightningFlash = Math.max(0, lightningFlash - dt);
  if (activeBolt) {
    activeBolt.timer -= dt;
    if (activeBolt.timer <= 0) activeBolt = null;
  }

  if (glider.turnTimer > 0) glider.turnTimer = Math.max(0, glider.turnTimer - dt);
  if (glider.thermalBoost > 0) glider.thermalBoost = Math.max(0, glider.thermalBoost - dt);

  if (glider.state === 'ready') {
    activeThermal = null;
    activeSink = null;
    return;
  }

  tetTime += dt;
  updateOpponent(dt);

  activeThermal = null;
  for (const th of level.thermals) {
    if (!th.visible) continue;
    if (
      glider.x >= th.x - 4 &&
      glider.x <= th.x + th.width + 4 &&
      glider.y >= th.topY &&
      glider.y <= th.bottomY
    ) {
      activeThermal = th;
      break;
    }
  }
  if (!activeThermal) glider.thermalCombo = 0;

  activeSink = null;
  for (const sz of level.sinkZones) {
    if (
      glider.x >= sz.x - 2 &&
      glider.x <= sz.x + sz.width + 2 &&
      glider.y >= sz.topY &&
      glider.y <= sz.bottomY
    ) {
      activeSink = sz;
      break;
    }
  }

  if (glider.state === 'flying') {
    let targetPitch = 0;
    if (keys.up) targetPitch = -1;
    else if (keys.down) targetPitch = 1;
    glider.pitch += (targetPitch - glider.pitch) * Math.min(1, dt * 6);

    // Speed-to-fly: diving increases airspeed through sink; flaring slows down
    const airspeed = 25 + (glider.pitch > 0 ? 11 : glider.pitch < 0 ? -6 : 0);
    const turnSlowdown = glider.turnTimer > 0 ? 0.4 : 1;
    const targetVx = glider.facing * airspeed * turnSlowdown + level.windX;
    glider.vx += (targetVx - glider.vx) * Math.min(1, dt * 4.5);

    let targetVy = level.baseSink + (glider.pitch > 0 ? 5.5 : glider.pitch < 0 ? -2 : 0);
    if (activeThermal) {
      const passiveLift = -3.5;
      const turnLift = glider.thermalBoost > 0 ? -activeThermal.strength : 0;
      targetVy = passiveLift + turnLift;
    } else if (activeSink) {
      targetVy += activeSink.strength;
    }
    glider.vy += (targetVy - glider.vy) * Math.min(1, dt * 3.8);

    glider.x += glider.vx * dt;
    glider.y += glider.vy * dt;

    glider.x = Math.max(16, Math.min(level.length - 16, glider.x));
    if (glider.y < MIN_FLIGHT_Y) {
      glider.y = MIN_FLIGHT_Y;
      glider.vy = Math.max(0, glider.vy);
    }

    if (glider.leg === 'out' && glider.x > glider.maxReachX) {
      score += Math.floor((glider.x - glider.maxReachX) * 0.5);
      glider.maxReachX = glider.x;
    }

    // Dust devil turbulence hazard on desert floor
    for (const dd of level.dustDevils) {
      if (Math.abs(glider.x - dd.x) < 11 && glider.y >= GROUND_Y - dd.height) {
        glider.vy = -12;
        glider.turnTimer = 0.35;
        sidAudio.playTurn();
        showBanner('DUST DEVIL TURBULENCE!', 1.2);
      }
    }

    // Black cloud lightning hazard
    let nearestBlackCloud = null;
    let nearestDist = Infinity;
    for (const cloud of level.clouds) {
      if (!cloud.isStorm || cloud.darkness < 0.72) continue;
      const dist = Math.hypot(glider.x - cloud.x, glider.y - cloud.y);
      if (dist <= cloud.dangerRadius && dist < nearestDist) {
        nearestDist = dist;
        nearestBlackCloud = cloud;
      }
    }

    if (nearestBlackCloud) {
      glider.staticCharge += dt / level.chargeDuration;
      staticBeepTimer -= dt;
      if (staticBeepTimer <= 0) {
        sidAudio.playStaticTick(Math.min(1, glider.staticCharge));
        staticBeepTimer = Math.max(0.08, 0.28 - glider.staticCharge * 0.2);
      }

      if (glider.staticCharge >= 1) {
        glider.staticCharge = 1;
        glider.state = 'falling';
        glider.vy = 14;
        glider.vx *= 0.3;
        lightningFlash = 0.35;
        activeBolt = {
          x1: nearestBlackCloud.x,
          y1: nearestBlackCloud.y + 4,
          x2: glider.x,
          y2: glider.y,
          timer: 0.42,
        };
        sidAudio.playLightningStrike();
        announce('Struck by lightning! Falling!');
      }
    } else {
      glider.staticCharge = Math.max(0, glider.staticCharge - dt * 0.85);
    }

    // Closed-course pylon racing logic
    if (glider.leg === 'out' && glider.x >= level.pylonX - 10) {
      glider.leg = 'back';
      score += 300;
      sidAudio.playThermalLift(4);
      showBanner('PYLON ROUNDED! RACE BACK!', 2.2);
      announce('Turn pylon rounded! Fly left back to finish pylon.');
    } else if (glider.leg === 'back' && glider.x <= level.finishX + 6) {
      completeLevel();
      return;
    }

    const terrainY = sampleTerrainHeight(glider.x);
    if (glider.y + 5 >= terrainY) {
      crashGlider();
      return;
    }
  } else if (glider.state === 'falling') {
    glider.vy = Math.min(95, glider.vy + 110 * dt);
    glider.x += glider.vx * dt;
    glider.y += glider.vy * dt;

    const terrainY = sampleTerrainHeight(glider.x);
    if (glider.y + 5 >= terrainY) {
      crashGlider();
      return;
    }
  }

  const targetCamX = Math.max(0, Math.min(level.length - SCREEN_W, glider.x - 115));
  camX += (targetCamX - camX) * Math.min(1, dt * 4.5);
}

function completeLevel() {
  const beatCpu = gameMode === 'versus' && !opponent.finished;
  const altBonus = Math.max(0, Math.round((GROUND_Y - glider.y) * 4));
  score += 500 + altBonus + (beatCpu ? 300 : 0);
  saveHighScore();
  sidAudio.playGoalFanfare();
  state = 'level_clear';
  stateTimer = 0;
  announce(`Course ${level.id} complete! Score ${score}.`);
}

function crashGlider() {
  sidAudio.playCrash();
  lives -= 1;
  if (lives <= 0) {
    saveHighScore();
    state = 'game_over';
    stateTimer = 0;
    announce(`Game over! Final score ${score}.`);
  } else {
    resetRacers();
    announce(`Crashed! ${lives} ${lives === 1 ? 'glider' : 'gliders'} remaining. Press Space to launch.`);
  }
}

function formatTet(secs) {
  const total = Math.floor(secs);
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function drawHud() {
  ctx.fillStyle = C64.BLACK;
  ctx.fillRect(0, 0, SCREEN_W, HUD_H);
  ctx.fillStyle = C64.LIGHT_BLUE;
  ctx.fillRect(0, HUD_H - 1, SCREEN_W, 1);

  drawPixelText(ctx, `SCR:${String(score).padStart(5, '0')}`, 4, 4, C64.WHITE, 1);
  drawPixelText(ctx, `GLD:${lives}`, 72, 4, C64.LIGHT_GREEN, 1);

  const windArrow = level.windX >= 0 ? '>' : '<';
  const windSpd = String(Math.abs(level.windX)).padStart(2, '0');
  drawPixelText(ctx, `WND:${windArrow}${windSpd}`, 114, 4, C64.CYAN, 1);

  const legLabel = glider.leg === 'out' ? 'OUT' : 'BCK';
  drawPixelText(ctx, legLabel, 170, 4, C64.YELLOW, 1);

  if (glider.staticCharge > 0.05) {
    const warnColor = glider.staticCharge > 0.65 && Math.floor(elapsed * 16) % 2 === 0
      ? C64.RED
      : C64.YELLOW;
    drawPixelText(ctx, 'CHG', 200, 4, warnColor, 1);
    ctx.fillStyle = C64.DARK_GREY;
    ctx.fillRect(224, 4, 88, 7);
    ctx.fillStyle = warnColor;
    ctx.fillRect(224, 4, Math.round(88 * Math.min(1, glider.staticCharge)), 7);
  } else {
    drawPixelText(ctx, `TET:${formatTet(tetTime)}`, 238, 4, C64.LIGHT_GREY, 1);
  }

  // Closed-course progress bar (0 -> Turn Pylon -> Finish)
  const legProgress = glider.leg === 'out'
    ? Math.max(0, Math.min(1, (glider.x - CLIFF_X) / (level.pylonX - CLIFF_X))) * 0.5
    : 0.5 + Math.max(0, Math.min(1, (level.pylonX - glider.x) / (level.pylonX - level.finishX))) * 0.5;

  ctx.fillStyle = C64.DARK_GREY;
  ctx.fillRect(6, 14, SCREEN_W - 12, 4);
  ctx.fillStyle = glider.leg === 'out' ? C64.CYAN : C64.LIGHT_GREEN;
  ctx.fillRect(6, 14, Math.round((SCREEN_W - 12) * legProgress), 4);
  // Turn pylon marker at midpoint
  ctx.fillStyle = C64.YELLOW;
  ctx.fillRect(Math.round(SCREEN_W / 2) - 1, 13, 2, 6);
}

function drawOverlayBox(title, lines, titleColor = C64.YELLOW) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.fillRect(28, 42, SCREEN_W - 56, 122);
  ctx.fillStyle = C64.LIGHT_BLUE;
  ctx.fillRect(28, 42, SCREEN_W - 56, 2);
  ctx.fillRect(28, 162, SCREEN_W - 56, 2);
  ctx.fillRect(28, 42, 2, 122);
  ctx.fillRect(SCREEN_W - 30, 42, 2, 122);

  drawPixelText(ctx, title, SCREEN_W / 2, 52, titleColor, 2, 'center', C64.BLACK);
  lines.forEach((line, idx) => {
    drawPixelText(ctx, line.text, SCREEN_W / 2, 78 + idx * 13, line.color || C64.WHITE, 1, 'center');
  });
}

function render() {
  ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);

  drawBackground(ctx, level, camX);
  drawSinkZones(ctx, level.sinkZones, camX, elapsed);
  drawThermals(ctx, level.thermals, camX, elapsed, activeThermal);
  drawTerrain(ctx, level, camX);
  drawDustDevils(ctx, level.dustDevils, camX, elapsed);
  drawClouds(ctx, level.clouds, camX, elapsed);

  if (state !== 'title') {
    if (gameMode === 'versus' && !opponent.finished) {
      drawGlider(ctx, opponent, camX, elapsed, true);
    }
    drawGlider(ctx, glider, camX, elapsed, false);
  }

  if (activeBolt) {
    drawLightningBolt(
      ctx,
      activeBolt.x1 - camX,
      activeBolt.y1,
      activeBolt.x2 - camX,
      activeBolt.y2
    );
  }

  if (lightningFlash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.85, lightningFlash * 2.2)})`;
    ctx.fillRect(0, HUD_H, SCREEN_W, SCREEN_H - HUD_H);
  }

  drawHud();

  if (state === 'playing' && glider.state === 'ready') {
    const blink = Math.floor(elapsed * 3) % 2 === 0;
    drawPixelText(
      ctx,
      'PRESS SPACE TO LAUNCH',
      SCREEN_W / 2,
      70,
      blink ? C64.YELLOW : C64.WHITE,
      1,
      'center',
      C64.BLACK
    );
    drawPixelText(
      ctx,
      'WAIT FOR A THERMAL WHOOSH!',
      SCREEN_W / 2,
      82,
      C64.CYAN,
      1,
      'center',
      C64.BLACK
    );
  } else if (state === 'playing' && bannerTimer > 0) {
    drawPixelText(ctx, bannerMsg, SCREEN_W / 2, 60, C64.YELLOW, 1, 'center', C64.BLACK);
  }

  if (state === 'title') {
    const m1 = gameMode === 'versus' ? '> 1-ON-1 PYLON RACE <' : '  1-ON-1 PYLON RACE  ';
    const m2 = gameMode === 'tet' ? '> SOLO T.E.T. RUN <' : '  SOLO T.E.T. RUN  ';
    drawOverlayBox(
      'WINDMASTER',
      [
        { text: m1, color: gameMode === 'versus' ? C64.LIGHT_GREEN : C64.LIGHT_GREY },
        { text: m2, color: gameMode === 'tet' ? C64.LIGHT_GREEN : C64.LIGHT_GREY },
        { text: 'UP/DN: MODE  SPACE: LAUNCH', color: C64.CYAN },
        { text: 'AVOID BLACK CLOUDS + DEVILS', color: C64.LIGHT_RED },
        { text: 'PRESS SPACE OR ENTER', color: C64.YELLOW },
      ],
      C64.YELLOW
    );
  } else if (state === 'paused') {
    drawOverlayBox('PAUSED', [{ text: 'PRESS SPACE TO RESUME', color: C64.CYAN }]);
  } else if (state === 'level_clear') {
    const resText = gameMode === 'versus'
      ? (opponent.finished ? 'OPPONENT BEAT YOU TO FINISH' : 'YOU WON THE MATCH!')
      : `T.E.T. TIME: ${formatTet(tetTime)}`;
    drawOverlayBox(
      'COURSE CLEAR!',
      [
        { text: resText, color: C64.LIGHT_GREEN },
        { text: `SCORE: ${score}`, color: C64.WHITE },
        { text: 'PREPARING NEXT COURSE...', color: C64.CYAN },
      ],
      C64.LIGHT_GREEN
    );
  } else if (state === 'game_over') {
    drawOverlayBox(
      'GAME OVER',
      [
        { text: `FINAL SCORE: ${score}`, color: C64.WHITE },
        { text: `HIGH SCORE: ${highScore}`, color: C64.CYAN },
        { text: 'PRESS SPACE TO FLY AGAIN', color: C64.YELLOW },
      ],
      C64.LIGHT_RED
    );
  } else if (state === 'victory') {
    drawOverlayBox(
      'CHAMPION!',
      [
        { text: `FINAL T.E.T.: ${formatTet(tetTime)}`, color: C64.LIGHT_GREEN },
        { text: `FINAL SCORE: ${score}`, color: C64.WHITE },
        { text: 'PRESS SPACE TO PLAY AGAIN', color: C64.YELLOW },
      ],
      C64.YELLOW
    );
  }
}

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (state === 'title') {
    elapsed += dt;
    camX = (camX + 14 * dt) % (level.length - SCREEN_W);
    updateClouds(dt);
  } else if (state === 'playing') {
    elapsed += dt;
    updatePlaying(dt);
  } else if (state === 'level_clear') {
    elapsed += dt;
    stateTimer += dt;
    if (stateTimer >= 2.4) {
      startNextLevel();
    }
  } else {
    elapsed += dt;
  }

  render();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
