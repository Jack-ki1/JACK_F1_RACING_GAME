import { GamePhase } from '../types/racing';

const ALLOWED_TRANSITIONS: Record<GamePhase, readonly GamePhase[]> = {
  home: ['menu', 'racing'],
  menu: ['home', 'racing'],
  racing: ['menu', 'results', 'home'],
  results: ['menu', 'racing', 'home'],
};

export function canTransitionPhase(from: GamePhase, to: GamePhase): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function getPhaseLabel(phase: GamePhase): string {
  switch (phase) {
    case 'home':
      return 'Showcase';
    case 'menu':
      return 'Paddock';
    case 'racing':
      return 'On Track';
    case 'results':
      return 'Classification';
  }
}
