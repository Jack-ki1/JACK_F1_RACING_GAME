import { RivalDifficulty } from '../types/racing';

export interface DifficultyProfile {
  difficulty: RivalDifficulty;
  reactionDelaySteps: number; // simulated reaction steps at 120 Hz
  targetPaceScale: number;
  brakingSafetyMargin: number; // >1 = brakes slightly earlier
  riskTolerance: number; // 0..1
  tireConservationBias: number; // 0..1
  mistakeProbabilityPerSec: number;
}

export const DIFFICULTY_PROFILES: Record<RivalDifficulty, DifficultyProfile> = {
  Rookie: {
    difficulty: 'Rookie',
    reactionDelaySteps: 14, // ~116 ms reaction
    targetPaceScale: 0.86,
    brakingSafetyMargin: 1.16,
    riskTolerance: 0.35,
    tireConservationBias: 0.45,
    mistakeProbabilityPerSec: 0.045,
  },
  Pro: {
    difficulty: 'Pro',
    reactionDelaySteps: 8, // ~66 ms reaction
    targetPaceScale: 0.96,
    brakingSafetyMargin: 1.05,
    riskTolerance: 0.68,
    tireConservationBias: 0.65,
    mistakeProbabilityPerSec: 0.018,
  },
  Ace: {
    difficulty: 'Ace',
    reactionDelaySteps: 3, // ~25 ms reaction
    targetPaceScale: 1.02,
    brakingSafetyMargin: 0.96,
    riskTolerance: 0.9,
    tireConservationBias: 0.82,
    mistakeProbabilityPerSec: 0.005,
  },
};

export function getDifficultyProfile(diff: RivalDifficulty): DifficultyProfile {
  return DIFFICULTY_PROFILES[diff] ?? DIFFICULTY_PROFILES.Pro;
}
