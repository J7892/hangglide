import { C64 } from './palette.js';
import { CLIFF_X, CLIFF_Y, GROUND_Y, HUD_H, SCREEN_H, SCREEN_W } from './levels.js';

export function drawBackground(ctx, level, camX) {
  // Sky fill
  ctx.fillStyle = level.skyColor;
  ctx.fillRect(0, HUD_H, SCREEN_W, SCREEN_H - HUD_H);

  // Subtle C64 horizon band near the desert floor
  ctx.fillStyle = level.horizonColor;
  ctx.fillRect(0, GROUND_Y - 14, SCREEN_W, 14);
  for (let x = 0; x < SCREEN_W; x += 2) {
    ctx.fillRect(x, GROUND_Y - 16, 1, 2);
  }

  // Subtle distant desert mesas/dunes in far parallax (decorative only)
  const parallaxX = Math.floor(camX * 0.22);
  ctx.fillStyle = level.farColor;
  for (let sx = -48; sx < SCREEN_W + 48; sx += 48) {
    const worldIdx = Math.floor((sx + parallaxX) / 48);
    const offset = -((parallaxX % 48 + 48) % 48);
    const bx = sx + offset + 48;
    const h = 8 + Math.abs((worldIdx * 13) % 12);

    if (level.scenery === 'mesas') {
      ctx.fillRect(bx - 14, GROUND_Y - h, 28, h);
    } else {
      ctx.beginPath();
      ctx.moveTo(bx - 24, GROUND_Y);
      ctx.lineTo(bx, GROUND_Y - h);
      ctx.lineTo(bx + 24, GROUND_Y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

export function drawTerrain(ctx, level, camX) {
  // Flat red desert floor very close to the bottom of the screen
  ctx.fillStyle = C64.RED;
  ctx.fillRect(0, GROUND_Y, SCREEN_W, SCREEN_H - GROUND_Y);

  // Crisp top desert rim + subtle pixel dither
  ctx.fillStyle = C64.LIGHT_RED;
  ctx.fillRect(0, GROUND_Y, SCREEN_W, 2);
  ctx.fillStyle = C64.ORANGE;
  for (let x = (Math.floor(camX) % 6 + 6) % 6; x < SCREEN_W; x += 6) {
    ctx.fillRect(x, GROUND_Y + 4, 2, 1);
  }

  // Desert mountains that must be cleared
  if (level.mountains) {
    for (const m of level.mountains) {
      const mx = Math.round(m.x - camX);
      if (mx + m.halfW < -10 || mx - m.halfW > SCREEN_W + 10) continue;

      ctx.fillStyle = C64.BROWN;
      ctx.beginPath();
      ctx.moveTo(mx - m.halfW, GROUND_Y);
      ctx.lineTo(mx, m.peakY);
      ctx.lineTo(mx + m.halfW, GROUND_Y);
      ctx.closePath();
      ctx.fill();

      // Sunlit left slope highlight
      ctx.fillStyle = C64.ORANGE;
      ctx.beginPath();
      ctx.moveTo(mx - m.halfW, GROUND_Y);
      ctx.lineTo(mx, m.peakY);
      ctx.lineTo(mx - Math.round(m.halfW * 0.15), GROUND_Y);
      ctx.closePath();
      ctx.fill();

      // Crisp peak cap
      ctx.fillStyle = C64.LIGHT_RED;
      ctx.fillRect(mx - 3, m.peakY, 6, 3);
    }
  }

  // Launch cliff halfway up on the left
  const cliffRightScreen = Math.round(CLIFF_X - camX);
  if (cliffRightScreen + 20 > 0) {
    const cliffLeft = Math.max(0, Math.round(0 - camX));
    ctx.fillStyle = C64.BROWN;
    ctx.beginPath();
    ctx.moveTo(cliffLeft, GROUND_Y);
    ctx.lineTo(cliffLeft, CLIFF_Y);
    ctx.lineTo(cliffRightScreen, CLIFF_Y);
    ctx.lineTo(cliffRightScreen + 16, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Cliff top ledge highlight
    ctx.fillStyle = C64.ORANGE;
    ctx.fillRect(cliffLeft, CLIFF_Y, Math.max(0, cliffRightScreen - cliffLeft), 2);
  }

  // Finish Pylon (near home base) & Turn Pylon (far end)
  const fx = Math.round(level.finishX - camX);
  if (fx > -20 && fx < SCREEN_W + 20) {
    ctx.fillStyle = C64.WHITE;
    ctx.fillRect(fx - 1, GROUND_Y - 38, 2, 38);
    ctx.fillStyle = C64.LIGHT_GREEN;
    ctx.fillRect(fx + 1, GROUND_Y - 38, 7, 5);
    ctx.fillStyle = C64.BLACK;
    ctx.fillRect(fx + 3, GROUND_Y - 36, 3, 2);
  }

  // Turn Pylon at far end
  const px = Math.round(level.pylonX - camX);
  if (px < SCREEN_W + 20 && px > -20) {
    const gy = level.goalY;
    for (let y = gy - 44; y < gy; y += 6) {
      ctx.fillStyle = ((y / 6) | 0) % 2 === 0 ? C64.WHITE : C64.YELLOW;
      ctx.fillRect(px - 2, y, 4, 6);
    }
    const wDir = level.windX >= 0 ? 1 : -1;
    ctx.fillStyle = C64.YELLOW;
    ctx.fillRect(wDir > 0 ? px + 2 : px - 10, gy - 44, 10, 5);
    ctx.fillStyle = C64.RED;
    ctx.fillRect(wDir > 0 ? px + 6 : px - 6, gy - 44, 4, 5);
  }
}

export function drawSinkZones(ctx, sinkZones, camX, time) {
  for (const sz of sinkZones) {
    const sx = Math.round(sz.x - camX);
    if (sx + sz.width < -10 || sx > SCREEN_W + 10) continue;

    ctx.fillStyle = C64.PURPLE;
    for (let strand = 0; strand < 2; strand++) {
      const baseX = sx + 8 + strand * (sz.width - 16);
      for (let y = sz.topY; y < sz.bottomY; y += 6) {
        // Downward-moving squiggles for sink
        const wave = Math.round(Math.sin((y * 0.16) - time * 5.0 + sz.phase + strand * 2) * 2);
        ctx.fillRect(baseX + wave, y, 2, 3);
      }
    }
  }
}

export function drawDustDevils(ctx, dustDevils, camX, time) {
  for (const dd of dustDevils) {
    const dx = Math.round(dd.x - camX);
    if (dx < -16 || dx > SCREEN_W + 16) continue;

    const h = dd.height;
    for (let row = 0; row < h; row += 3) {
      const t = row / h;
      const halfW = Math.max(2, Math.round(2 + t * 8));
      const wobble = Math.round(Math.sin(time * 14 + row * 0.35 + dd.phase) * 2);
      ctx.fillStyle = row % 6 === 0 ? C64.YELLOW : C64.ORANGE;
      ctx.fillRect(dx - halfW + wobble, GROUND_Y - row - 2, halfW * 2, 2);
    }
  }
}

export function drawThermals(ctx, thermals, camX, time, playerInThermal) {
  for (const th of thermals) {
    if (!th.visible) continue;
    const sx = Math.round(th.x - camX);
    if (sx + th.width < -10 || sx > SCREEN_W + 10) continue;

    // Grow from bottom up as it fades in
    const growTop = th.bottomY - (th.bottomY - th.topY) * Math.min(1, th.reveal);

    for (let strand = 0; strand < 3; strand++) {
      const baseX = sx + 6 + strand * Math.floor((th.width - 12) / 2);
      const isLit = playerInThermal === th;
      ctx.fillStyle = isLit
        ? (strand === 1 ? C64.WHITE : C64.LIGHT_GREEN)
        : (strand === 1 ? C64.CYAN : C64.LIGHT_BLUE);

      for (let y = th.bottomY; y > growTop; y -= 4) {
        const wave = Math.round(Math.sin((y * 0.14) + time * 5.5 + th.phase + strand * 1.7) * 3);
        ctx.fillRect(baseX + wave, y, 2, 2);
      }
    }
  }
}

export function drawClouds(ctx, clouds, camX, time) {
  for (const cloud of clouds) {
    const cx = Math.round(cloud.x - camX);
    if (cx + cloud.width < -20 || cx - cloud.width > SCREEN_W + 20) continue;

    let bodyColor = C64.WHITE;
    let shadeColor = C64.LIGHT_GREY;

    if (cloud.isStorm) {
      if (cloud.darkness >= 0.72) {
        bodyColor = C64.BLACK;
        shadeColor = C64.DARK_GREY;
      } else if (cloud.darkness >= 0.45) {
        bodyColor = C64.DARK_GREY;
        shadeColor = C64.GREY;
      } else if (cloud.darkness >= 0.22) {
        bodyColor = C64.GREY;
        shadeColor = C64.LIGHT_GREY;
      }
    }

    const x = cx - Math.floor(cloud.width / 2);
    const y = Math.round(cloud.y - cloud.height / 2);
    const w = cloud.width;
    const h = cloud.height;

    ctx.fillStyle = shadeColor;
    ctx.fillRect(x + 2, y + 4, w - 4, h - 3);
    ctx.fillStyle = bodyColor;
    ctx.fillRect(x, y + 4, w, h - 6);
    ctx.fillRect(x + 5, y, w - 10, h - 2);
    ctx.fillRect(x + 10, y - 3, w - 20, 5);

    if (cloud.isStorm && cloud.darkness >= 0.72) {
      if (cloud.preStrike) {
        // Rapid yellow/cyan pre-strike warning sparks ~0.5s before lightning
        for (let k = 0; k < 3; k++) {
          ctx.fillStyle = (Math.floor(time * 28) + k) % 2 === 0 ? C64.YELLOW : C64.CYAN;
          const sx = cx + Math.round(Math.sin(time * 31 + k * 2.1) * (w * 0.38));
          const sy = y + h + (k % 2) * 3;
          ctx.fillRect(sx, sy, 2, 4);
        }
      } else if (Math.floor(time * 12 + cloud.phase * 5) % 2 === 0) {
        ctx.fillStyle = C64.YELLOW;
        const sx = cx + Math.round(Math.sin(time * 19 + cloud.phase) * (w * 0.3));
        const sy = y + h;
        ctx.fillRect(sx, sy, 2, 3);
        ctx.fillRect(sx - 2, sy + 3, 2, 2);
      }
    }
  }
}

export function drawLightningBolt(ctx, x1, y1, x2, y2) {
  const segments = 7;
  let px = x1;
  let py = y1;

  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const nx = x1 + (x2 - x1) * t + (i < segments ? ((i % 2 === 0 ? 1 : -1) * 7) : 0);
    const ny = y1 + (y2 - y1) * t;

    const steps = Math.max(Math.abs(nx - px), Math.abs(ny - py));
    for (let s = 0; s <= steps; s++) {
      const st = steps === 0 ? 0 : s / steps;
      const bx = Math.round(px + (nx - px) * st);
      const by = Math.round(py + (ny - py) * st);
      ctx.fillStyle = C64.WHITE;
      ctx.fillRect(bx, by, 2, 2);
      ctx.fillStyle = C64.YELLOW;
      ctx.fillRect(bx - 1, by, 1, 2);
    }
    px = nx;
    py = ny;
  }
}

export function drawWreckage(ctx, glider, camX, isOpponent = false, style = 'modern') {
  const gx = Math.round(glider.x - camX);
  const gy = Math.round(glider.y);
  if (gx < -24 || gx > SCREEN_W + 24) return;

  if (style === 'modern') {
    ctx.save();
    ctx.translate(gx, gy);
    // Crumpled modern sail & bent aluminum downtubes resting on the sand
    ctx.strokeStyle = '#c8d2dc';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-2, -3.5);
    ctx.lineTo(7, 0.5);
    ctx.stroke();

    ctx.fillStyle = isOpponent ? '#7b4bb7' : '#d63e34';
    ctx.beginPath();
    ctx.moveTo(-11, 1);
    ctx.quadraticCurveTo(-3, -3, 6, 0.5);
    ctx.lineTo(9, 1.5);
    ctx.lineTo(-9, 1.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isOpponent ? '#7ee081' : '#f2c94c';
    ctx.beginPath();
    ctx.moveTo(-8, 1);
    ctx.quadraticCurveTo(-1, -2.5, 4, 0.5);
    ctx.lineTo(-6, 1);
    ctx.closePath();
    ctx.fill();

    // Pilot in pod harness beside wreckage
    ctx.fillStyle = '#2d4b73';
    ctx.fillRect(-4, 1, 6, 2);
    ctx.fillStyle = '#f2f5f8';
    ctx.beginPath();
    ctx.arc(3, 1.5, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const wingTop = isOpponent ? C64.LIGHT_GREEN : C64.YELLOW;
  const wingMain = isOpponent ? C64.PURPLE : C64.RED;

  // Crumpled wing & broken frame resting on the desert floor
  ctx.fillStyle = C64.LIGHT_GREY;
  ctx.fillRect(gx - 9, gy - 1, 8, 1);
  ctx.fillRect(gx + 2, gy - 2, 7, 1);
  ctx.fillStyle = wingMain;
  ctx.fillRect(gx - 8, gy, 10, 2);
  ctx.fillRect(gx + 1, gy - 1, 6, 2);
  ctx.fillStyle = wingTop;
  ctx.fillRect(gx - 6, gy - 2, 5, 2);
  ctx.fillRect(gx + 3, gy, 4, 2);
  // Pilot beside wreckage
  ctx.fillStyle = C64.CYAN;
  ctx.fillRect(gx - 3, gy + 1, 5, 2);
  ctx.fillStyle = C64.WHITE;
  ctx.fillRect(gx + 2, gy + 1, 2, 2);
}

export function drawGlider(ctx, glider, camX, time, isOpponent = false, style = 'modern') {
  const gx = style === 'modern' ? glider.x - camX : Math.round(glider.x - camX);
  const gy = style === 'modern' ? glider.y : Math.round(glider.y);

  // Trailing smoke/spark pixels while falling out of control
  if (glider.state === 'falling') {
    for (let i = 1; i <= 3; i++) {
      const tx = gx - Math.round(glider.vx * 0.04 * i) + ((i % 2 === 0 ? 1 : -1) * 2);
      const ty = gy - Math.round(glider.vy * 0.04 * i) - i * 2;
      ctx.fillStyle = i === 1 ? C64.YELLOW : i === 2 ? C64.LIGHT_RED : C64.GREY;
      ctx.fillRect(tx, ty, 2, 2);
    }
  }

  if (glider.staticCharge > 0.15 && glider.state === 'flying') {
    const sparkCount = Math.ceil(glider.staticCharge * 4);
    ctx.fillStyle = Math.floor(time * 20) % 2 === 0 ? C64.YELLOW : C64.CYAN;
    for (let i = 0; i < sparkCount; i++) {
      const ang = time * 14 + i * 1.7;
      const sx = gx + Math.round(Math.cos(ang) * 11);
      const sy = gy + Math.round(Math.sin(ang) * 7);
      ctx.fillRect(sx, sy, 2, 2);
    }
  }

  ctx.save();
  ctx.translate(gx, gy);

  if (glider.state === 'falling') {
    const frame = Math.floor(time * 16) % 4;
    ctx.rotate((frame * Math.PI) / 2);
  } else if (glider.state !== 'ready') {
    ctx.rotate(glider.pitch * 0.22 * glider.facing);
  }

  const dir = glider.facing >= 0 ? 1 : -1;
  const banking = glider.turnTimer > 0;

  if (style === 'modern') {
    drawModernGlider(ctx, dir, banking, isOpponent);
    ctx.restore();
    return;
  }

  const wingTop = isOpponent ? C64.LIGHT_GREEN : C64.YELLOW;
  const wingMain = isOpponent ? C64.PURPLE : C64.RED;

  if (banking) {
    ctx.fillStyle = wingMain;
    ctx.fillRect(-5, -4, 10, 2);
    ctx.fillStyle = wingTop;
    ctx.fillRect(-3, -2, 6, 2);
    ctx.fillStyle = C64.WHITE;
    ctx.fillRect(-1, 1, 2, 3);
    ctx.fillStyle = C64.CYAN;
    ctx.fillRect(-2, 4, 4, 2);
  } else {
    ctx.fillStyle = wingTop;
    ctx.fillRect(-9 * dir, -4, 14 * dir, 2);
    ctx.fillStyle = wingMain;
    ctx.fillRect(-7 * dir, -2, 15 * dir, 2);
    ctx.fillStyle = C64.WHITE;
    ctx.fillRect(8 * dir, -2, 2 * dir, 2);
    ctx.fillStyle = C64.LIGHT_GREY;
    ctx.fillRect(-1, 0, 2, 3);
    ctx.fillStyle = C64.CYAN;
    ctx.fillRect(-4 * dir, 3, 6 * dir, 2);
    ctx.fillStyle = C64.WHITE;
    ctx.fillRect(1 * dir, 1, 3 * dir, 2);
  }

  ctx.restore();
}

function drawModernGlider(ctx, dir, banking, isOpponent) {
  const sailTop = isOpponent ? '#7fe089' : '#e6392f';
  const sailUnder = isOpponent ? '#4c2b8f' : '#d8dde4';
  const sailEdge = isOpponent ? '#522888' : '#3a3f47';
  const podColor = isOpponent ? '#3a2d5c' : '#3a424d';
  const podStripe = isOpponent ? '#7fe089' : '#e6392f';

  ctx.scale(dir, 1);

  if (banking) {
    // Banked turn: topless swept delta wing tilted toward viewer
    ctx.fillStyle = sailUnder;
    ctx.beginPath();
    ctx.moveTo(-10, -2.5);
    ctx.lineTo(0, -5.8);
    ctx.lineTo(10, -2.5);
    ctx.lineTo(0, -1.0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = sailTop;
    ctx.beginPath();
    ctx.moveTo(-9.5, -2.5);
    ctx.lineTo(0, -5.6);
    ctx.lineTo(9.5, -2.5);
    ctx.lineTo(0, -3.4);
    ctx.closePath();
    ctx.fill();

    // Forward-angled A-frame & base bar
    ctx.strokeStyle = '#cfd8e3';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, -2.4);
    ctx.lineTo(-2.6, 3.2);
    ctx.lineTo(2.6, 3.2);
    ctx.closePath();
    ctx.stroke();

    // Pilot tucked in pod
    ctx.fillStyle = podColor;
    ctx.beginPath();
    ctx.ellipse(0, 4.2, 2.2, 1.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c8d0d8';
    ctx.beginPath();
    ctx.arc(0, 2.2, 1.3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // Stylized topless hang glider matching reference silhouette:
  // 1. Rear keel stinger tube extending back from center root
  ctx.strokeStyle = '#b8c2cc';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-3.5, -2.5);
  ctx.lineTo(-10.5, -0.5);
  ctx.stroke();

  // 2. Rigging wires from control bar up to nose and rear keel
  ctx.strokeStyle = 'rgba(220, 230, 240, 0.55)';
  ctx.lineWidth = 0.35;
  ctx.beginPath();
  ctx.moveTo(5.6, 3.2);
  ctx.lineTo(11.4, -5.8);
  ctx.moveTo(5.6, 3.2);
  ctx.lineTo(-4.8, -2.2);
  ctx.stroke();

  // 3. Wing underside (near & far swept wing panels)
  ctx.fillStyle = sailUnder;
  ctx.beginPath();
  ctx.moveTo(11.6, -5.8);   // Nose
  ctx.lineTo(-13.2, -3.4);  // Far/left wingtip
  ctx.lineTo(-4.5, -2.0);   // Trailing center keel
  ctx.lineTo(3.2, -3.5);    // Root
  ctx.closePath();
  ctx.fill();

  // 4. Wing leading edge / top surface (nose-high sweep)
  ctx.fillStyle = sailTop;
  ctx.beginPath();
  ctx.moveTo(11.8, -5.9);   // Nose
  ctx.quadraticCurveTo(2.0, -5.5, -13.4, -3.4); // Swept leading edge
  ctx.lineTo(-11.8, -2.9);
  ctx.quadraticCurveTo(2.5, -4.3, 11.4, -5.4);
  ctx.closePath();
  ctx.fill();

  // Crisp dark leading-edge trim
  ctx.strokeStyle = sailEdge;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(11.7, -5.9);
  ctx.quadraticCurveTo(2.0, -5.5, -13.3, -3.4);
  ctx.stroke();

  // 5. Hang strap from keel to harness
  ctx.strokeStyle = '#1f252d';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(2.2, -3.3);
  ctx.lineTo(1.2, 2.5);
  ctx.stroke();

  // 6. Forward-angled aluminum A-frame downtube & speedbar
  ctx.strokeStyle = '#d4dce4';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(2.8, -3.5);
  ctx.lineTo(5.6, 3.2);
  ctx.stroke();

  // Speedbar / base bar + extension
  ctx.strokeStyle = '#222831';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(4.8, 3.3);
  ctx.lineTo(8.0, 3.1);
  ctx.stroke();

  // 7. Long tapered prone pod harness trailing behind pilot
  ctx.fillStyle = podColor;
  ctx.beginPath();
  ctx.moveTo(-8.5, 4.4);    // Tapered tail of pod
  ctx.quadraticCurveTo(-2.0, 2.0, 3.8, 1.9);
  ctx.lineTo(3.6, 3.3);
  ctx.quadraticCurveTo(-2.5, 4.8, -8.5, 4.4);
  ctx.closePath();
  ctx.fill();

  // Red/accent stripe on pod
  ctx.fillStyle = podStripe;
  ctx.beginPath();
  ctx.moveTo(-4.8, 3.4);
  ctx.lineTo(-1.4, 2.9);
  ctx.lineTo(-1.6, 3.5);
  ctx.lineTo(-5.0, 3.8);
  ctx.closePath();
  ctx.fill();

  // 8. Pilot arms reaching forward to grip the speedbar
  ctx.strokeStyle = '#2b6cb0';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(3.2, 2.0);
  ctx.lineTo(5.6, 3.2);
  ctx.stroke();

  // 9. Rounded aero helmet above/behind control bar
  ctx.fillStyle = '#aeb7c2';
  ctx.beginPath();
  ctx.arc(4.8, 1.3, 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2b303a';
  ctx.fillRect(5.3, 1.0, 0.9, 0.9);
}
