export type RngStreamName = 'rivals' | 'director' | 'weather' | 'visuals';

export interface SeededRng {
  next: () => number;
  range: (min: number, max: number) => number;
  int: (minInclusive: number, maxExclusive: number) => number;
  chance: (probability: number) => boolean;
  pick: <T>(items: readonly T[]) => T;
}

export interface StreamedRng {
  baseSeed: number;
  rivals: SeededRng;
  director: SeededRng;
  weather: SeededRng;
  visuals: SeededRng;
  getStream: (name: RngStreamName) => SeededRng;
}

/**
 * 32-bit FNV-1a string hash mixed with a base seed for independent named RNG streams.
 */
export function hashSeedString(label: string, baseSeed = 0): number {
  let h = (2166136261 ^ (baseSeed >>> 0)) >>> 0;
  for (let i = 0; i < label.length; i++) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic mulberry32 PRNG producing floats in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function nextFloat(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stateless deterministic hash of a numeric seed to [0, 1) using integer bit-mixing
 * (replaces platform-dependent Math.sin hashes in procedural placement).
 */
export function hashDeterministicFloat(seed: number): number {
  const scaled = Math.imul(Math.floor(seed * 1000) | 0, 0x9e3779b1) >>> 0;
  let z = (scaled + 0x6d2b79f5) >>> 0;
  z = Math.imul(z ^ (z >>> 15), 1 | z);
  z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
}

export function createSeededRng(seed: number): SeededRng {
  const next = mulberry32(seed);
  return {
    next,
    range(min: number, max: number): number {
      return min + next() * (max - min);
    },
    int(minInclusive: number, maxExclusive: number): number {
      if (maxExclusive <= minInclusive) return minInclusive;
      return minInclusive + Math.floor(next() * (maxExclusive - minInclusive));
    },
    chance(probability: number): boolean {
      if (probability <= 0) return false;
      if (probability >= 1) return true;
      return next() < probability;
    },
    pick<T>(items: readonly T[]): T {
      const idx = Math.floor(next() * items.length) % Math.max(1, items.length);
      return items[idx];
    },
  };
}

export function createStreamedRng(baseSeed: number): StreamedRng {
  const rivals = createSeededRng(hashSeedString('rivals', baseSeed));
  const director = createSeededRng(hashSeedString('director', baseSeed));
  const weather = createSeededRng(hashSeedString('weather', baseSeed));
  const visuals = createSeededRng(hashSeedString('visuals', baseSeed));

  return {
    baseSeed: baseSeed >>> 0,
    rivals,
    director,
    weather,
    visuals,
    getStream(name: RngStreamName): SeededRng {
      switch (name) {
        case 'rivals':
          return rivals;
        case 'director':
          return director;
        case 'weather':
          return weather;
        case 'visuals':
          return visuals;
      }
    },
  };
}
