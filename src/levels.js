import { C64 } from './palette.js';

export const SCREEN_W = 320;
export const SCREEN_H = 200;
export const HUD_H = 22;
export const GROUND_Y = SCREEN_H - 12; // 188: flat red desert very close to bottom
export const CLIFF_X = 48;
export const CLIFF_Y = 104; // Halfway up the playfield
export const CLOUD_Y = HUD_H + 15; // Uniform cloud ceiling at the top
export const MIN_FLIGHT_Y = CLOUD_Y + 6; // Cannot fly above the clouds

export const DIFFICULTIES = [
  {
    id: 'easy',
    label: 'EASY',
    sinkMultiplier: 0.78,
    sinkZoneDelta: -1,
    stormDelta: -2,
    initialThermalsDelta: 2,
    maxThermals: 11,
    thermalIntervalMin: 2.5,
  },
  {
    id: 'medium',
    label: 'MEDIUM',
    sinkMultiplier: 1.0,
    sinkZoneDelta: 0,
    stormDelta: 0,
    initialThermalsDelta: 0,
    maxThermals: 9,
    thermalIntervalMin: 3.5,
  },
  {
    id: 'hard',
    label: 'HARD',
    sinkMultiplier: 1.25,
    sinkZoneDelta: 2,
    stormDelta: 3,
    initialThermalsDelta: -2,
    maxThermals: 6,
    thermalIntervalMin: 5.0,
  },
];

export const LEVELS = [
  {
    id: 1,
    name: 'RED DESERT',
    scenery: 'dunes',
    length: 2400,
    skyColor: C64.BLUE,
    horizonColor: C64.LIGHT_BLUE,
    farColor: C64.BROWN,
    baseSink: 2.08,
    windX: 6,
    stormCount: 4,
    mountainCount: 1,
    chargeDuration: 1.8,
  },
  {
    id: 2,
    name: 'SCORCHED FLATS',
    scenery: 'mesas',
    length: 2900,
    skyColor: C64.BLUE,
    horizonColor: C64.PURPLE,
    farColor: C64.ORANGE,
    baseSink: 2.25,
    windX: -5,
    stormCount: 6,
    mountainCount: 2,
    chargeDuration: 1.5,
  },
  {
    id: 3,
    name: 'SOLAR CANYON',
    scenery: 'mesas',
    length: 3400,
    skyColor: C64.BLUE,
    horizonColor: C64.CYAN,
    farColor: C64.BROWN,
    baseSink: 2.4,
    windX: 9,
    stormCount: 8,
    mountainCount: 2,
    chargeDuration: 1.3,
  },
];

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildLevel(levelIndex, diff = DIFFICULTIES[1]) {
  const baseDef = LEVELS[levelIndex % LEVELS.length];
  const extra = Math.max(0, levelIndex - 2);
  const def = {
    ...baseDef,
    id: levelIndex + 1,
    length: Math.min(4800, baseDef.length + extra * 300),
    stormCount: baseDef.stormCount + Math.min(6, extra),
    mountainCount: Math.min(4, baseDef.mountainCount + Math.floor(extra / 2)),
    chargeDuration: Math.max(0.95, Number((baseDef.chargeDuration - extra * 0.08).toFixed(2))),
    baseSink: baseDef.baseSink + Math.min(0.4, extra * 0.06),
  };
  const rng = Math.random;

  const goalX = def.length - 120;
  const goalWidth = 80;
  const finishX = CLIFF_X + 36;

  // Clouds are all at the same height at the top (CLOUD_Y); random subset become storm clouds
  const clouds = [];
  const totalClouds = 14 + levelIndex * 2;
  const spacing = (goalX - 110) / totalClouds;
  const stormTarget = Math.max(2, Math.min(totalClouds - 2, def.stormCount + diff.stormDelta));

  // Pick random cloud indices (skipping index 0 right over the launch cliff)
  const candidateIndices = [];
  for (let i = 1; i < totalClouds; i++) candidateIndices.push(i);
  for (let i = candidateIndices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidateIndices[i], candidateIndices[j]] = [candidateIndices[j], candidateIndices[i]];
  }
  const stormSet = new Set(candidateIndices.slice(0, stormTarget));

  for (let i = 0; i < totalClouds; i++) {
    const cx = 110 + i * spacing + (rng() - 0.5) * spacing * 0.65;
    const isStorm = stormSet.has(i);
    clouds.push({
      x: Math.round(cx),
      y: CLOUD_Y,
      width: 34 + Math.floor(rng() * 14),
      height: 14,
      speedX: (rng() - 0.5) * 4,
      isStorm,
      darkness: isStorm ? rng() * 0.25 : 0,
      cycleSpeed: isStorm ? 0.08 + rng() * 0.06 : 0,
      phase: rng() * Math.PI * 2,
      dangerRadius: 36,
    });
  }

  // Random base wind direction and speed + deterministic spatial variation seed
  const windDir = rng() < 0.5 ? -1 : 1;
  const windSpeed = 2 + Math.floor(rng() * 8); // 2 to 9
  const windX = windDir * windSpeed;
  const windSeed = rng() * Math.PI * 2;

  // 1 or 2 desert mountains at random positions along the course
  const mountains = [];
  const mCount = def.mountainCount || 1;
  const mSpan = goalX - CLIFF_X - 460;
  for (let i = 0; i < mCount; i++) {
    const segStart = CLIFF_X + 260 + (i / mCount) * mSpan;
    const mx = Math.round(segStart + rng() * (mSpan / mCount) * 0.75);
    mountains.push({
      x: mx,
      halfW: 74 + Math.floor(rng() * 20),
      peakY: 112 - Math.floor(rng() * 14),
    });
  }

  return {
    ...def,
    baseSink: Number((def.baseSink * diff.sinkMultiplier).toFixed(2)),
    windX,
    windSeed,
    clouds,
    mountains,
    thermals: [], // Spawned dynamically with pre-spawn whoosh
    dustDevils: [], // Swirling desert floor hazards
    sinkZones: [], // Downward sink columns
    finishX,
    goalX,
    goalWidth,
    goalY: GROUND_Y,
    pylonX: goalX + 20,
  };
}

export function getWindAt(level, x) {
  const base = level.windX || 0;
  const seed = level.windSeed || 0;
  const gust = Math.round(Math.sin(x * 0.0045 + seed) * 4);
  return Math.max(-12, Math.min(12, base + gust));
}

export function sampleTerrainHeight(x, mountains = []) {
  if (x <= CLIFF_X) return CLIFF_Y;
  if (x < CLIFF_X + 16) {
    const t = (x - CLIFF_X) / 16;
    return CLIFF_Y + (GROUND_Y - CLIFF_Y) * t;
  }
  let h = GROUND_Y;
  for (const m of mountains) {
    const dist = Math.abs(x - m.x);
    if (dist < m.halfW) {
      const t = 1 - dist / m.halfW;
      const my = GROUND_Y - (GROUND_Y - m.peakY) * t;
      if (my < h) h = my;
    }
  }
  return h;
}
