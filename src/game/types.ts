export type CombatStyleId = 'hand' | 'sword' | 'gun' | 'blaster';

export type GamePhase = 'TITLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export interface CombatStyleDef {
  id: CombatStyleId;
  name: string;
  shortName: string;
  minMomentum: number;
  maxMomentum: number;
  primaryColor: string; // Trail & energy glow
  coreColor: string;    // Bright inner core
  accentColor: string;  // Secondary flare
  rimColor: string;     // Metallic rim light tint on body
  description: string;
}

export const COMBAT_STYLES: Record<CombatStyleId, CombatStyleDef> = {
  hand: {
    id: 'hand',
    name: 'Hand-to-Hand',
    shortName: 'Strike',
    minMomentum: 0,
    maxMomentum: 24,
    primaryColor: '#60A5FA',
    coreColor: '#F0F9FF',
    accentColor: '#3B82F6',
    rimColor: '#93C5FD',
    description: 'Fast punches, spinning kicks, and rising uppercuts',
  },
  sword: {
    id: 'sword',
    name: 'One-Handed Katana',
    shortName: 'Katana',
    minMomentum: 25,
    maxMomentum: 59,
    primaryColor: '#22D3EE',
    coreColor: '#ECFEFF',
    accentColor: '#06B6D4',
    rimColor: '#67E8F9',
    description: 'Duelist thrusts, Sabre arcs, Heavy cleaves & free-hand counters',
  },
  gun: {
    id: 'gun',
    name: 'Dual Guns',
    shortName: 'Guns',
    minMomentum: 60,
    maxMomentum: 99,
    primaryColor: '#F59E0B',
    coreColor: '#FEF9C3',
    accentColor: '#EA580C',
    rimColor: '#FCD34D',
    description: 'Acrobatic backflip volleys and rapid energy blasts',
  },
  blaster: {
    id: 'blaster',
    name: 'Super Power Blaster',
    shortName: 'Blaster',
    minMomentum: 100,
    maxMomentum: 100,
    primaryColor: '#A855F7',
    coreColor: '#FEF08A',
    accentColor: '#EAB308',
    rimColor: '#D8B4FE',
    description: 'Hold click for Hyper Beam or Superman Power Punch',
  },
};

export const STYLE_ORDER: CombatStyleId[] = ['hand', 'sword', 'gun', 'blaster'];

export function getStyleForMomentum(momentum: number): CombatStyleId {
  if (momentum >= 100) return 'blaster';
  if (momentum >= 60) return 'gun';
  if (momentum >= 25) return 'sword';
  return 'hand';
}

export type EnemyKind = 'brawler' | 'blade' | 'gunner' | 'enforcer';

export interface HudSnapshot {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  momentum: number; // 0..100
  activeStyle: CombatStyleId;
  manualStyleLocked: boolean;
  bulletTimeActive: boolean;
  parryReady: boolean;
  wave: number;
  enemiesRemaining: number;
  score: number;
  bestScore: number;
  combo: number;
  maxCombo: number;
  airJuggles: number;
  kos: number;
  bannerText: string;
  bannerSub: string;
  bannerColor: string;
  bannerVisible: boolean;
  moveName: string;
  moveVisible: boolean;
  muted: boolean;
  bossName: string | null;
  bossHp: number;
  bossMaxHp: number;
}

export interface SavedProgress {
  bestScore: number;
  bestWave: number;
  bestCombo: number;
  muted: boolean;
}

// World coordinates (logical pixels, camera zooms around these)
export const WORLD_WIDTH = 1760;
export const GROUND_Y = 540;
export const ARENA_LEFT = 140;
export const ARENA_RIGHT = 1620;
