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
let levelIndex = 0;
let level = buildLevel(0);
let score = 0;
let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
let lives = 3;
let camX = 0;
let elapsed = 0;
let stateTimer = 0;
let lightningFlash = 0;
let activeBolt = null;
let staticBeepTimer = 0;
let activeThermal = null;
let thermalSpawnTimer = 2.0;
let lastAnnouncement = '';

const glider = {
  x: CLIFF_X - 4,
  y: CLIFF_Y - 5,
  vx: 0,
  vy: 0,
  facing: 1,
  pitch: 0,
  turnTimer: 0,
  thermalBoost: 0,
  thermalCombo: 0,
  staticCharge: 0,
  state: 'ready', // 'ready' | 'flying' | 'falling'
  maxReachX: CLIFF_X - 4,
};

function announce(msg) {
  if (msg !== lastAnnouncement) {
    lastAnnouncement = msg;
    srStatus.textContent = msg;
  }
}

function resetGlider(spawnOnCliff = true) {
  if (spawnOnCliff) {
    glider.x = CLIFF_X - 2;
    glider.y = CLIFF_Y - 6;
    glider.vx = 0;
    glider.vy = 0;
    glider.state = 'ready';
    camX = 0;
  } else {
    const respawnX = Math.max(CLIFF_X + 20, glider.maxReachX - 70);
    glider.x = respawnX;
    glider.y = CLIFF_Y - 12;
    glider.vx = 22 + level.windX;
    glider.vy = 0;
    glider.state = 'flying';
    camX = Math.max(0, glider.x - 80);
  }
  glider.facing = 1;
  glider.pitch = 0;
  glider.turnTimer = 0;
  glider.thermalBoost = 0;
  glider.thermalCombo = 0;
  glider.staticCharge = 0;
  activeBolt = null;
  lightningFlash = 0;
}

function startNewGame() {
  sidAudio.ensureContext();
  sidAudio.stopTitleMusic();
  levelIndex = 0;
  score = 0;
  lives = 3;
  level = buildLevel(levelIndex);
  glider.maxReachX = CLIFF_X - 4;
  thermalSpawnTimer = 2.0;
  resetGlider(true);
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
    announce(`Victory! Final score ${score}.`);
    return;
  }
  level = buildLevel(levelIndex);
  glider.maxReachX = CLIFF_X - 4;
  thermalSpawnTimer = 2.0;
  resetGlider(true);
  state = 'playing';
  announce(`Level ${levelIndex + 1}: ${level.name}. Ready on launch cliff. Press Space to launch.`);
}

function launchGlider() {
  if (state !== 'playing' || glider.state !== 'ready') return;
  glider.state = 'flying';
  glider.x = CLIFF_X + 6;
  glider.y = CLIFF_Y - 9;
  glider.vx = 24 + level.windX;
  glider.vy = -4;
  sidAudio.playTurn();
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

  // Gradual climb boost when doing short turns left/right inside a thermal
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

function updateThermals(dt) {
  // Spawn thermals less frequently; play whoosh before they become visible
  thermalSpawnTimer -= dt;
  if (thermalSpawnTimer <= 0) {
    const minAhead = glider.state === 'ready' ? 75 : 55;
    const maxAhead = glider.state === 'ready' ? 145 : 175;
    const spawnX = Math.min(
      level.goalX - 30,
      Math.max(CLIFF_X + 45, glider.x + minAhead + Math.random() * (maxAhead - minAhead))
    );

    level.thermals.push({
      x: Math.round(spawnX),
      width: 34,
      bottomY: GROUND_Y - 2,
      topY: MIN_FLIGHT_Y,
      strength: 15, // Gradual climb
      phase: Math.random() * Math.PI * 2,
      whooshDelay: 1.15, // Hear whoosh ~1.15s before seeing thermal
      visible: false,
      reveal: 0,
      life: 16,
    });

    sidAudio.playThermalWhoosh();
    // Next thermal arrives less frequently (8 to 12 seconds)
    thermalSpawnTimer = 8.0 + Math.random() * 4.0;
  }

  for (let i = level.thermals.length - 1; i >= 0; i--) {
    const th = level.thermals[i];
    if (!th.visible) {
      th.whooshDelay -= dt;
      if (th.whooshDelay <= 0) {
        th.visible = true;
      }
    } else {
      th.reveal = Math.min(1, th.reveal + dt * 1.4);
      th.x += level.windX * 0.3 * dt;
      th.life -= dt;
      if (th.life <= 0) {
        level.thermals.splice(i, 1);
      }
    }
  }
}

function updatePlaying(dt) {
  updateClouds(dt);
  updateThermals(dt);

  if (lightningFlash > 0) {
    lightningFlash = Math.max(0, lightningFlash - dt);
  }
  if (activeBolt) {
    activeBolt.timer -= dt;
    if (activeBolt.timer <= 0) activeBolt = null;
  }

  if (glider.turnTimer > 0) {
    glider.turnTimer = Math.max(0, glider.turnTimer - dt);
  }
  if (glider.thermalBoost > 0) {
    glider.thermalBoost = Math.max(0, glider.thermalBoost - dt);
  }

  // Waiting on launch cliff
  if (glider.state === 'ready') {
    activeThermal = null;
    return;
  }

  // Check if inside any visible thermal column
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
  if (!activeThermal) {
    glider.thermalCombo = 0;
  }

  if (glider.state === 'flying') {
    let targetPitch = 0;
    if (keys.up) targetPitch = -1;
    else if (keys.down) targetPitch = 1;
    glider.pitch += (targetPitch - glider.pitch) * Math.min(1, dt * 6);

    // Slow, relaxed airspeed affected by wind speed & direction
    const airspeed = 25 + (glider.pitch > 0 ? 9 : glider.pitch < 0 ? -6 : 0);
    const turnSlowdown = glider.turnTimer > 0 ? 0.4 : 1;
    const targetVx = glider.facing * airspeed * turnSlowdown + level.windX;
    glider.vx += (targetVx - glider.vx) * Math.min(1, dt * 4.5);

    // Gradual sink; gradual climb in thermals
    let targetVy = level.baseSink + (glider.pitch > 0 ? 6 : glider.pitch < 0 ? -2 : 0);
    if (activeThermal) {
      const passiveLift = -3.5;
      const turnLift = glider.thermalBoost > 0 ? -activeThermal.strength : 0;
      targetVy = passiveLift + turnLift;
    }
    glider.vy += (targetVy - glider.vy) * Math.min(1, dt * 3.8);

    glider.x += glider.vx * dt;
    glider.y += glider.vy * dt;

    // Cannot fly above the clouds at the top
    glider.x = Math.max(16, Math.min(level.length - 16, glider.x));
    if (glider.y < MIN_FLIGHT_Y) {
      glider.y = MIN_FLIGHT_Y;
      glider.vy = Math.max(0, glider.vy);
    }

    if (glider.x > glider.maxReachX) {
      score += Math.floor((glider.x - glider.maxReachX) * 0.5);
      glider.maxReachX = glider.x;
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

    // Check goal reached or desert ground collision
    const terrainY = sampleTerrainHeight(glider.x);
    const overGoal = glider.x >= level.goalX && glider.x <= level.goalX + level.goalWidth;

    if (glider.x >= level.goalX + level.goalWidth - 10) {
      completeLevel(terrainY);
      return;
    }

    if (glider.y + 5 >= terrainY) {
      if (overGoal) {
        completeLevel(terrainY);
      } else {
        crashGlider();
      }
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

  const targetCamX = Math.max(0, Math.min(level.length - SCREEN_W, glider.x - 95));
  camX += (targetCamX - camX) * Math.min(1, dt * 4.5);
}

function completeLevel(terrainY) {
  const altBonus = Math.max(0, Math.round((terrainY - glider.y) * 5));
  score += 500 + altBonus;
  saveHighScore();
  sidAudio.playGoalFanfare();
  state = 'level_clear';
  stateTimer = 0;
  announce(`Level ${level.id} complete! Score ${score}.`);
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
    resetGlider(true);
    announce(`Crashed! ${lives} ${lives === 1 ? 'glider' : 'gliders'} remaining. Press Space to launch.`);
  }
}

function drawHud() {
  ctx.fillStyle = C64.BLACK;
  ctx.fillRect(0, 0, SCREEN_W, HUD_H);
  ctx.fillStyle = C64.LIGHT_BLUE;
  ctx.fillRect(0, HUD_H - 1, SCREEN_W, 1);

  drawPixelText(ctx, `SCR:${String(score).padStart(5, '0')}`, 5, 4, C64.WHITE, 1);
  drawPixelText(ctx, `L:${level.id}`, 72, 4, C64.YELLOW, 1);
  drawPixelText(ctx, `GLD:${lives}`, 104, 4, C64.LIGHT_GREEN, 1);

  // Wind direction & speed display
  const windArrow = level.windX >= 0 ? '>' : '<';
  const windSpd = String(Math.abs(level.windX)).padStart(2, '0');
  drawPixelText(ctx, `WND:${windArrow}${windSpd}`, 150, 4, C64.CYAN, 1);

  if (glider.staticCharge > 0.05) {
    const warnColor = glider.staticCharge > 0.65 && Math.floor(elapsed * 16) % 2 === 0
      ? C64.RED
      : C64.YELLOW;
    drawPixelText(ctx, 'CHG', 216, 4, warnColor, 1);
    ctx.fillStyle = C64.DARK_GREY;
    ctx.fillRect(240, 4, 72, 7);
    ctx.fillStyle = warnColor;
    ctx.fillRect(240, 4, Math.round(72 * Math.min(1, glider.staticCharge)), 7);
  } else {
    drawPixelText(ctx, `HI:${String(highScore).padStart(5, '0')}`, 232, 4, C64.LIGHT_GREY, 1);
  }

  // Course progress bar
  const progress = Math.max(0, Math.min(1, glider.x / level.goalX));
  ctx.fillStyle = C64.DARK_GREY;
  ctx.fillRect(6, 14, SCREEN_W - 12, 4);
  ctx.fillStyle = C64.CYAN;
  ctx.fillRect(6, 14, Math.round((SCREEN_W - 12) * progress), 4);
  ctx.fillStyle = C64.WHITE;
  ctx.fillRect(SCREEN_W - 9, 13, 3, 6);
}

function drawOverlayBox(title, lines, titleColor = C64.YELLOW) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
  ctx.fillRect(34, 46, SCREEN_W - 68, 114);
  ctx.fillStyle = C64.LIGHT_BLUE;
  ctx.fillRect(34, 46, SCREEN_W - 68, 2);
  ctx.fillRect(34, 158, SCREEN_W - 68, 2);
  ctx.fillRect(34, 46, 2, 114);
  ctx.fillRect(SCREEN_W - 36, 46, 2, 114);

  drawPixelText(ctx, title, SCREEN_W / 2, 58, titleColor, 2, 'center', C64.BLACK);
  lines.forEach((line, idx) => {
    drawPixelText(ctx, line.text, SCREEN_W / 2, 86 + idx * 14, line.color || C64.WHITE, 1, 'center');
  });
}

function render() {
  ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);

  drawBackground(ctx, level, camX);
  drawThermals(ctx, level.thermals, camX, elapsed, activeThermal);
  drawTerrain(ctx, level, camX);
  drawClouds(ctx, level.clouds, camX, elapsed);

  if (state !== 'title') {
    drawGlider(ctx, glider, camX, elapsed);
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
      74,
      blink ? C64.YELLOW : C64.WHITE,
      1,
      'center',
      C64.BLACK
    );
    drawPixelText(
      ctx,
      'WAIT FOR A THERMAL WHOOSH!',
      SCREEN_W / 2,
      86,
      C64.CYAN,
      1,
      'center',
      C64.BLACK
    );
  }

  if (state === 'title') {
    drawOverlayBox(
      'HANG GLIDER',
      [
        { text: 'SPACE: LAUNCH  L/R: TURN', color: C64.CYAN },
        { text: 'S-TURN IN THERMALS TO CLIMB', color: C64.LIGHT_GREEN },
        { text: 'AVOID BLACK STORM CLOUDS!', color: C64.LIGHT_RED },
        { text: 'PRESS SPACE OR ENTER', color: C64.YELLOW },
      ],
      C64.YELLOW
    );
  } else if (state === 'paused') {
    drawOverlayBox('PAUSED', [{ text: 'PRESS SPACE TO RESUME', color: C64.CYAN }]);
  } else if (state === 'level_clear') {
    drawOverlayBox(
      'COURSE CLEAR!',
      [
        { text: `${level.name} COMPLETE`, color: C64.LIGHT_GREEN },
        { text: `SCORE: ${score}`, color: C64.WHITE },
        { text: 'PREPARING NEXT FLIGHT...', color: C64.CYAN },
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
        { text: 'ALL COURSES COMPLETED!', color: C64.LIGHT_GREEN },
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
