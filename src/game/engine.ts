import { soundEngine } from './audio';
import { RooftopRenderer } from './rooftopRenderer';
import {
  Afterimage,
  HERO_METRICS,
  hexAlpha,
  renderAfterimage,
  renderFighter,
  solveTwoBoneIK,
  solveTwoBoneIKConstrained,
  StickPose,
  Vec2,
} from './stickRenderer';
import {
  ARENA_LEFT,
  ARENA_RIGHT,
  COMBAT_STYLES,
  CombatStyleId,
  EnemyKind,
  GamePhase,
  GROUND_Y,
  HudSnapshot,
  SavedProgress,
  STYLE_ORDER,
  WORLD_WIDTH,
} from './types';

const SAVE_KEY = 'kuroblade_rooftop_v1';
const GRAVITY = 1950;
const AIR_JUGGLE_GRAVITY = 1120;

interface SlashArc {
  x: number;
  y: number;
  radius: number;
  startAngle: number;
  endAngle: number;
  color: string;
  coreColor: string;
  life: number;
  maxLife: number;
  thickness: number;
  facing: 1 | -1;
  scaleY?: number;
  rotation?: number;
  zSweep?: 'negToPos' | 'negToPosUp' | 'upperToNeg';
  mode?: 'arc' | 'thrust';
  length?: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  core?: boolean;
  gravity: number;
}

interface ShockRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

interface Projectile {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  owner: 'hero' | 'enemy';
  color: string;
  coreColor: string;
  radius: number;
  damage: number;
  life: number;
  launchPower: number;
  trail: Vec2[];
}

interface BeamEffect {
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  color: string;
  coreColor: string;
  life: number;
  maxLife: number;
  hitCooldown: number;
}

type FighterArchetype = 'zoner' | 'trapper' | 'acrobat' | 'grappler';

interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  archetype: FighterArchetype;
  x: number;
  y: number; // hip Y (or root bottom ground-contact Y helper)
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  scale: number;
  groundLock: boolean;
  airState: 'grounded' | 'ragdoll' | 'recover';
  ragdollSpin: number;
  ragdollAngle: number;
  ragdollLimbLagX: number;
  ragdollLimbLagY: number;
  hitFlash: number;
  stunTimer: number;
  attackTimer: number;
  attackCooldown: number;
  attackActive: boolean;
  attackHitDone: boolean;
  attackMove: string;
  attackStep: number;
  attackJumpY: number;
  walkPhase: number;
  juggleHits: number;
  dead: boolean;
  deathTimer: number;
  deathDir?: 1 | -1;
  deathImpacted?: boolean;
  deathBounced?: boolean;
  smoothTorsoAngle: number;
  smoothHipDrop: number;
  smoothHipShiftX: number;
  smoothHeadAngle: number;
  plantedLeftX: number;
  plantedRightX: number;
  landingCushionTimer: number;
  fireRecoil: number;
  aimAngle: number;
  swordZDepth?: number;
  swordRollX?: number;
  bladeFlashDone?: boolean;
  bladeDrawFlash?: number;
  meteorSlam?: boolean;
  bodyMissileActive?: boolean;
  bodyMissileTimer?: number;
  bodyMissileHitIds?: Set<number>;
  bodyMissileExplosion?: boolean;
  pose: StickPose;
}

type HeroAction =
  | 'idle'
  | 'combo'
  | 'drift'
  | 'iaido_charge'
  | 'iaido_slash'
  | 'plunge'
  | 'roll'
  | 'backflip'
  | 'leap'
  | 'parry'
  | 'beam'
  | 'superman'
  | 'throw'
  | 'hurt'
  | 'gameover';

export class StickmanGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rooftop = new RooftopRenderer();
  private onHud: (hud: HudSnapshot) => void;

  private rafId = 0;
  private lastTs = 0;
  private time = 0;
  private hitstopTimer = 0;
  private bulletTimeTimer = 0;
  private hudEmitTimer = 0;

  // Logical viewport dimensions
  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;

  // Camera state
  private camX = WORLD_WIDTH * 0.5;
  private camY = GROUND_Y - 125;
  private camZoom = 1.05;
  private targetCamX = WORLD_WIDTH * 0.5;
  private targetCamY = GROUND_Y - 125;
  private targetCamZoom = 1.05;
  private shakeMag = 0;
  private shakeX = 0;
  private shakeY = 0;

  // Game state
  private phase: GamePhase = 'TITLE';
  private wave = 1;
  private score = 0;
  private bestScore = 0;
  private bestWave = 1;
  private bestCombo = 0;
  private combo = 0;
  private maxCombo = 0;
  private comboDecayTimer = 0;
  private airJuggles = 0;
  private kos = 0;
  private waveTransitionTimer = 0;

  // Banner toast & live move readout
  private bannerText = '';
  private bannerSub = '';
  private bannerColor = '#22D3EE';
  private bannerTimer = 0;
  private moveName = '';
  private moveTimer = 0;

  // Mouse input state (100% mouse-only!)
  private mouseScreenX = 640;
  private mouseScreenY = 360;
  private mouseWorldX = WORLD_WIDTH * 0.5 + 180;
  private mouseWorldY = GROUND_Y - 90;
  private leftDown = false;
  private leftHoldTime = 0;
  private leftDownX = 0;
  private leftDownY = 0;
  private leftComboQueued = false;
  private rightDown = false;
  private rightHoldTime = 0;
  private rightParrying = false;
  private isTouchInput = false;
  private activeTouchId: number | null = null;
  private touchMoveX: -1 | 0 | 1 = 0;

  // Hero state
  private hero = {
    x: WORLD_WIDTH * 0.5 - 110,
    y: GROUND_Y, // ground contact / feet Y when grounded
    vx: 0,
    vy: 0,
    facing: 1 as 1 | -1,
    hp: 100,
    maxHp: 100,
    momentum: 28,
    activeStyle: 'hand' as CombatStyleId,
    manualStyleTimer: 0,
    grounded: true,
    action: 'idle' as HeroAction,
    actionTimer: 0,
    actionDuration: 0.3,
    comboStep: 0,
    comboResetTimer: 0,
    currentMove: '' as string,
    parryVariant: 0, // cycles 0: Pak Sao, 1: Tan Sao, 2: Bong Sao
    chainHitCount: 0,
    hitFlash: 0,
    invulnTimer: 0,
    parryCooldown: 0,
    driftHitIds: new Set<number>(),
    attackHitIds: new Set<number>(),
    pose: this.createEmptyPose(WORLD_WIDTH * 0.5 - 110, GROUND_Y - 72),
    plantedLeftX: WORLD_WIDTH * 0.5 - 132,
    plantedRightX: WORLD_WIDTH * 0.5 - 88,
    walkPhase: 0,
    walkMix: 0,
    afterimageTimer: 0,
    supermanHitIds: new Set<number>(),
    chargeLevel: 0,
    gunFireTimer: 0,
    backflipAngle: 0,
    leapTargetY: GROUND_Y,
    driftSparkTimer: 0,
    landingCushionTimer: 0,
    smoothTorsoAngle: 0.12,
    smoothHipDrop: 65.5,
    smoothHipShiftX: -3,
    smoothHeadAngle: 0.12,
    scarfPoints: [] as Vec2[],
    specialKickIdx: 0,
    throwTargetId: null as number | null,
    throwReleased: false,
    throwVariant: 'chinna' as 'chinna' | 'sword' | 'bruiser',
    throwMode: 'lone_sky' as 'lone_sky' | 'crowd_drop',
    throwTargetX: 0,
    throwTargetY: GROUND_Y,
    throwStartX: 0,
    bodyBashHitIds: new Set<number>(),
    finisherToggle: 0,
    gameOverTimer: 0,
    gameOverImpactDone: false,
  };

  // Entities & VFX pools
  private nextId = 1;
  private enemies: EnemyEntity[] = [];
  private afterimages: Afterimage[] = [];
  private slashes: SlashArc[] = [];
  private sparks: Spark[] = [];
  private rings: ShockRing[] = [];
  private projectiles: Projectile[] = [];
  private beam: BeamEffect | null = null;
  private titleDemoTimer = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, onHud: (hud: HudSnapshot) => void) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;
    this.onHud = onHud;

    this.loadSave();
    this.resize();
    this.bindEvents();
    this.setupTitleShowcase();
    this.emitHud();

    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as Partial<SavedProgress>;
        if (typeof s.bestScore === 'number') this.bestScore = s.bestScore;
        if (typeof s.bestWave === 'number') this.bestWave = s.bestWave;
        if (typeof s.bestCombo === 'number') this.bestCombo = s.bestCombo;
        if (typeof s.muted === 'boolean') soundEngine.setMuted(s.muted);
      }
    } catch {
      // ignore storage errors
    }
  }

  private saveProgress() {
    try {
      const data: SavedProgress = {
        bestScore: this.bestScore,
        bestWave: this.bestWave,
        bestCombo: this.bestCombo,
        muted: soundEngine.isMuted(),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }

  private createEmptyPose(hx: number, hy: number): StickPose {
    const p = { x: hx, y: hy };
    return {
      hipX: hx,
      hipY: hy,
      torsoAngle: 0,
      headAngle: 0,
      eyeLookX: 0,
      eyeLookY: 0,
      eyeNarrow: 0.25,
      lShoulder: { ...p },
      rShoulder: { ...p },
      lElbow: { ...p },
      rElbow: { ...p },
      lHand: { ...p },
      rHand: { ...p },
      lKnee: { ...p },
      rKnee: { ...p },
      lFoot: { x: hx - 26, y: GROUND_Y },
      rFoot: { x: hx + 26, y: GROUND_Y },
      swordAngles: [Math.PI * 0.85, 0.2],
      gunAngles: [0, 0],
    };
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    this.canvas.addEventListener('mousemove', this.handleMouseMove);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.canvas.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    window.addEventListener('touchend', this.handleTouchEnd);
    window.addEventListener('touchcancel', this.handleTouchEnd);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('touchstart', this.handleTouchStart);
    this.canvas.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
    window.removeEventListener('touchcancel', this.handleTouchEnd);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  private handleResize = () => {
    this.resize();
  };

  private resize() {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    this.viewW = Math.max(320, w);
    this.viewH = Math.max(240, h);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private screenToWorld(sx: number, sy: number): Vec2 {
    const baseScale = this.computeBaseScale();
    const s = baseScale * this.camZoom;
    return {
      x: (sx - this.viewW * 0.5) / s + this.camX,
      y: (sy - this.viewH * 0.5) / s + this.camY,
    };
  }

  private computeBaseScale(): number {
    const aspect = this.viewW / Math.max(1, this.viewH);
    if (aspect < 1) {
      // Portrait phone/tablet: keep fighters large, readable, and framed cleanly
      return Math.max(0.54, Math.min(this.viewW / 640, this.viewH / 980));
    }
    return Math.min(this.viewW / 1280, this.viewH / 720) * 1.06;
  }

  private handleMouseMove = (e: MouseEvent) => {
    this.isTouchInput = false;
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
    const w = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;
  };

  private handleTouchStart = (e: TouchEvent) => {
    if (this.phase !== 'PLAYING') return;
    e.preventDefault();
    soundEngine.unlock();
    this.isTouchInput = true;
    const touch = e.changedTouches[0];
    if (!touch) return;
    this.activeTouchId = touch.identifier;
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = touch.clientX - rect.left;
    this.mouseScreenY = touch.clientY - rect.top;
    const w = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;
    this.leftDown = true;
    this.leftHoldTime = 0;
    this.leftDownX = this.mouseScreenX;
    this.leftDownY = this.mouseScreenY;
    this.leftComboQueued = true;
    this.triggerLeftClickAction();
  };

  private handleTouchMove = (e: TouchEvent) => {
    if (this.phase !== 'PLAYING' || this.activeTouchId === null) return;
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.activeTouchId) {
        const rect = this.canvas.getBoundingClientRect();
        this.mouseScreenX = touch.clientX - rect.left;
        this.mouseScreenY = touch.clientY - rect.top;
        const w = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
        this.mouseWorldX = w.x;
        this.mouseWorldY = w.y;
        break;
      }
    }
  };

  private handleTouchEnd = (e: TouchEvent) => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeTouchId) {
        this.activeTouchId = null;
        this.leftDown = false;
        this.leftHoldTime = 0;
        break;
      }
    }
  };

  // ---------------- Mobile Touch Button API ----------------
  public touchMoveDir(dir: -1 | 0 | 1) {
    this.isTouchInput = true;
    this.touchMoveX = dir;
    if (dir !== 0 && this.phase === 'PLAYING') {
      this.hero.facing = dir;
      this.mouseWorldX = this.hero.x + dir * 220;
      this.mouseWorldY = this.hero.y - 72;
    }
  }

  public touchAttackDown() {
    soundEngine.unlock();
    this.isTouchInput = true;
    if (this.phase !== 'PLAYING') return;
    const nearest = this.findNearestEnemy(this.hero.x, this.hero.y - 60, 620, false);
    if (nearest && this.touchMoveX === 0) {
      this.mouseWorldX = nearest.x;
      this.mouseWorldY = nearest.y - 68;
    } else {
      const dir = this.touchMoveX !== 0 ? this.touchMoveX : this.hero.facing;
      this.mouseWorldX = this.hero.x + dir * 220;
      this.mouseWorldY = this.hero.y - 72;
    }
    this.leftDown = true;
    this.leftHoldTime = 0;
    this.leftDownX = this.mouseScreenX;
    this.leftDownY = this.mouseScreenY;
    this.leftComboQueued = true;
    this.triggerLeftClickAction();
  }

  public touchAttackUp() {
    this.leftDown = false;
    this.leftHoldTime = 0;
  }

  public touchParryDown() {
    soundEngine.unlock();
    this.isTouchInput = true;
  }

  public touchParryUp() {
    this.rightDown = false;
    this.rightHoldTime = 0;
    this.rightParrying = false;
  }

  public touchThrow() {
    soundEngine.unlock();
    this.isTouchInput = true;
  }

  public touchRoll() {
    soundEngine.unlock();
    this.isTouchInput = true;
    if (this.phase === 'PLAYING') {
      this.startDash();
    }
  }

  private handleMouseDown = (e: MouseEvent) => {
    this.isTouchInput = false;
    soundEngine.unlock();
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
    const w = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;

    if (this.phase !== 'PLAYING') return;

    if (e.button === 0) {
      this.leftDown = true;
      this.leftHoldTime = 0;
      this.leftDownX = this.mouseScreenX;
      this.leftDownY = this.mouseScreenY;
      this.leftComboQueued = false;
      this.triggerLeftClickAction();
    } else if (e.button === 2) {
      this.rightDown = true;
      this.rightHoldTime = 0;
      this.startDash();
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.leftDown = false;
      this.leftHoldTime = 0;
    } else if (e.button === 2) {
      this.rightDown = false;
      this.rightHoldTime = 0;
      this.rightParrying = false;
    }
  };

  private handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private handleBlur = () => {
    this.leftDown = false;
    this.rightDown = false;
    this.rightParrying = false;
    this.touchMoveX = 0;
    this.activeTouchId = null;
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.phase === 'PLAYING' || this.phase === 'PAUSED') {
        this.togglePause();
      }
    } else if (e.code === 'Tab' && this.phase === 'PLAYING') {
      e.preventDefault();
      this.cycleStyleManually();
    } else if (
      (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4') &&
      this.phase === 'PLAYING'
    ) {
      const idx = parseInt(e.code.replace('Digit', ''), 10) - 1;
      const targetStyle = STYLE_ORDER[idx];
      if (targetStyle) this.selectStyleFromHud(targetStyle);
    }
  };

  // ---------------- Public Controls for HUD ----------------
  public startGame() {
    soundEngine.unlock();
    soundEngine.playStyleSwitch();
    this.phase = 'PLAYING';
    this.wave = 1;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.airJuggles = 0;
    this.kos = 0;
    this.waveTransitionTimer = 0;
    this.bulletTimeTimer = 0;
    this.hitstopTimer = 0;

    this.enemies = [];
    this.afterimages = [];
    this.slashes = [];
    this.sparks = [];
    this.rings = [];
    this.projectiles = [];
    this.beam = null;

    this.hero.x = WORLD_WIDTH * 0.5 - 160;
    this.hero.y = GROUND_Y;
    this.hero.vx = 0;
    this.hero.vy = 0;
    this.hero.facing = 1;
    this.hero.hp = this.hero.maxHp;
    this.hero.momentum = 0;
    this.hero.activeStyle = 'hand';
    this.hero.manualStyleTimer = 0;
    this.hero.grounded = true;
    this.hero.action = 'idle';
    this.hero.actionTimer = 0;
    this.hero.comboStep = 0;
    this.hero.plantedLeftX = this.hero.x - 16;
    this.hero.plantedRightX = this.hero.x + 16;
    this.hero.walkPhase = 0;
    this.hero.walkMix = 0;
    this.hero.hitFlash = 0;
    this.hero.invulnTimer = 0;
    this.hero.chargeLevel = 0;
    this.hero.smoothHipDrop = 65.5;
    this.hero.landingCushionTimer = 0;
    this.hero.throwTargetId = null;
    this.hero.throwReleased = false;
    this.hero.throwMode = 'lone_sky';
    this.hero.bodyBashHitIds.clear();
    this.hero.finisherToggle = 0;
    this.hero.gameOverTimer = 0;
    this.hero.gameOverImpactDone = false;
    this.touchMoveX = 0;
    this.activeTouchId = null;

    this.spawnWave(1);
    this.showBanner('Wave 1', '1v1 Combat', COMBAT_STYLES.hand.primaryColor, 2.2);
    this.emitHud();
  }

  public togglePause() {
    this.touchMoveX = 0;
    this.activeTouchId = null;
    this.leftDown = false;
    this.rightDown = false;
    this.rightParrying = false;
    if (this.phase === 'PLAYING') {
      this.phase = 'PAUSED';
    } else if (this.phase === 'PAUSED') {
      this.phase = 'PLAYING';
      this.lastTs = performance.now();
    }
    this.emitHud();
  }

  public returnToMenu() {
    this.touchMoveX = 0;
    this.activeTouchId = null;
    this.leftDown = false;
    this.rightDown = false;
    this.rightParrying = false;
    this.phase = 'TITLE';
    this.setupTitleShowcase();
    this.emitHud();
  }

  public toggleMute() {
    const next = !soundEngine.isMuted();
    soundEngine.setMuted(next);
    if (!next) soundEngine.unlock();
    this.saveProgress();
    this.emitHud();
  }

  public selectStyleFromHud(styleId: CombatStyleId) {
    soundEngine.unlock();
    if (this.phase !== 'PLAYING') return;
    this.hero.activeStyle = styleId;
    this.hero.manualStyleTimer = 6.0;
    if (styleId === 'blaster' && this.hero.momentum < 100) {
      // Allow testing blaster aura cleanly when selected manually
      this.hero.momentum = Math.max(this.hero.momentum, 100);
    }
    this.onStyleChanged(styleId);
    this.emitHud();
  }

  private setupTitleShowcase() {
    this.enemies = [];
    this.afterimages = [];
    this.slashes = [];
    this.sparks = [];
    this.rings = [];
    this.projectiles = [];
    this.beam = null;

    this.hero.x = WORLD_WIDTH * 0.5;
    this.hero.y = GROUND_Y;
    this.hero.facing = 1;
    this.hero.grounded = true;
    this.hero.action = 'idle';
    this.hero.activeStyle = 'hand';
    this.hero.momentum = 20;
    this.hero.plantedLeftX = this.hero.x - 18;
    this.hero.plantedRightX = this.hero.x + 18;
    this.hero.walkPhase = 0;
    this.hero.walkMix = 0;
    this.hero.smoothHipDrop = 65.5;
    this.camX = WORLD_WIDTH * 0.5;
    this.camY = GROUND_Y - 125;
    this.camZoom = 1.18;
    this.targetCamX = this.camX;
    this.targetCamY = this.camY;
    this.targetCamZoom = 1.18;
    this.titleDemoTimer = 0;
  }

  private cycleStyleManually() {
    const idx = STYLE_ORDER.indexOf(this.hero.activeStyle);
    const next = STYLE_ORDER[(idx + 1) % STYLE_ORDER.length];
    this.hero.activeStyle = next;
    this.hero.manualStyleTimer = 5.5;
    this.onStyleChanged(next);
  }

  private onStyleChanged(styleId: CombatStyleId) {
    const st = COMBAT_STYLES[styleId];
    soundEngine.playStyleSwitch();
    this.rings.push({
      x: this.hero.x,
      y: this.hero.y - 68,
      r: 16,
      maxR: 118,
      color: st.primaryColor,
      life: 0,
      maxLife: 0.34,
      lineWidth: 4,
    });
    this.spawnSparks(this.hero.x, this.hero.y - 68, 14, st.primaryColor, 260, true);
    this.showBanner(st.name, st.description, st.primaryColor, 1.35);
  }

  private showBanner(text: string, sub: string, color: string, duration: number) {
    this.bannerText = text;
    this.bannerSub = sub;
    this.bannerColor = color;
    this.bannerTimer = duration;
  }

  private spawnWave(waveNum: number) {
    this.enemies = [];
    // Spawn only one enemy at a time so each technique can be tested cleanly 1-on-1
    const singleRoster: Array<{ kind: EnemyKind; archetype: FighterArchetype; xOffset: number }> = [
      { kind: 'brawler', archetype: 'zoner', xOffset: 240 },
      { kind: 'blade', archetype: 'acrobat', xOffset: 260 },
      { kind: 'gunner', archetype: 'zoner', xOffset: 360 },
    ];
    const specs = [singleRoster[(waveNum - 1) % singleRoster.length]];

    for (const sp of specs) {
      const ex = Math.max(ARENA_LEFT + 70, Math.min(ARENA_RIGHT - 70, this.hero.x + sp.xOffset));
      const baseHp =
        sp.kind === 'enforcer'
          ? 240 + waveNum * 38
          : sp.kind === 'blade'
            ? 110 + waveNum * 18
            : sp.kind === 'gunner'
              ? 85 + waveNum * 14
              : 105 + waveNum * 18;
      this.enemies.push({
        id: this.nextId++,
        kind: sp.kind,
        archetype: sp.archetype,
        x: ex,
        y: GROUND_Y,
        vx: 0,
        vy: 0,
        facing: ex >= this.hero.x ? -1 : 1,
        hp: baseHp,
        maxHp: baseHp,
        scale: sp.kind === 'enforcer' ? 1.18 : 1.0,
        groundLock: true,
        airState: 'grounded',
        ragdollSpin: 0,
        ragdollAngle: 0,
        ragdollLimbLagX: 0,
        ragdollLimbLagY: 0,
        hitFlash: 0,
        stunTimer: 0,
        attackTimer: 0,
        attackCooldown: 0.9 + Math.random() * 0.9,
        attackActive: false,
        attackHitDone: false,
        attackMove: 'teep',
        attackStep: 0,
        attackJumpY: 0,
        walkPhase: Math.random() * Math.PI * 2,
        juggleHits: 0,
        dead: false,
        deathTimer: 0,
        smoothTorsoAngle: (ex >= this.hero.x ? -1 : 1) * 0.08,
        smoothHipDrop: (sp.kind === 'enforcer' ? 1.18 : 1.0) * 65.5,
        smoothHipShiftX: -(ex >= this.hero.x ? -1 : 1) * 3,
        smoothHeadAngle: (ex >= this.hero.x ? -1 : 1) * 0.1,
        plantedLeftX: ex - (ex >= this.hero.x ? -1 : 1) * 16,
        plantedRightX: ex + (ex >= this.hero.x ? -1 : 1) * 16,
        landingCushionTimer: 0,
        fireRecoil: 0,
        aimAngle: ex >= this.hero.x ? Math.PI : 0,
        pose: this.createEmptyPose(ex, GROUND_Y - 70),
      });
    }
  }

  private showMove(name: string, duration = 0.9) {
    this.moveName = name;
    this.moveTimer = duration;
  }

  private startDash() {
    if (
      this.hero.action === 'drift' ||
      this.hero.action === 'beam' ||
      this.hero.action === 'throw' ||
      this.hero.action === 'gameover'
    ) {
      return;
    }
    const dir: 1 | -1 =
      this.isTouchInput && Math.abs(this.touchMoveX) > 0.15
        ? this.touchMoveX >= 0
          ? 1
          : -1
        : this.mouseWorldX >= this.hero.x
          ? 1
          : -1;
    this.hero.facing = dir;
    this.hero.action = 'drift';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.24;
    this.hero.invulnTimer = Math.max(this.hero.invulnTimer, 0.28);
    this.leftComboQueued = false;
    this.hero.driftHitIds.clear();
    this.hero.driftSparkTimer = 0;
    this.hero.afterimageTimer = 0;
    this.hero.vy = 0;
    this.hero.vx = dir * 940;
    soundEngine.playDriftDash();
    this.pushAfterimage(COMBAT_STYLES[this.hero.activeStyle].primaryColor, 0.72);
    this.spawnSparks(this.hero.x - dir * 14, this.hero.y - 4, 9, '#E2E8F0', 260, true);
    this.showMove('Dash');
  }

  private startDodgeRoll() {
    if (
      this.hero.action === 'roll' ||
      this.hero.action === 'beam' ||
      this.hero.action === 'throw'
    ) {
      return;
    }
    const dir = this.mouseWorldX >= this.hero.x ? 1 : -1;
    this.hero.facing = dir;
    this.hero.action = 'roll';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.46;
    this.hero.invulnTimer = 0.5;
    this.leftComboQueued = false;
    this.hero.vx = dir * 640;
    soundEngine.playDriftDash();
    this.spawnSparks(this.hero.x - dir * 12, GROUND_Y - 4, 7, '#CBD5E1', 190, true);
    this.showMove('Dodge Flip');
  }

  private releaseIaidoSlash(chargeAmt: number) {
    const dir = this.mouseWorldX >= this.hero.x ? 1 : -1;
    this.hero.facing = dir;
    this.hero.action = 'iaido_slash';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.26;
    this.hero.chargeLevel = 0;
    const dashDist = 260 + chargeAmt * 220;
    const startX = this.hero.x;
    const endX = Math.max(ARENA_LEFT + 40, Math.min(ARENA_RIGHT - 40, startX + dir * dashDist));
    for (let i = 0; i < 5; i++) {
      this.hero.x = startX + (endX - startX) * (i / 5);
      this.updateHeroPose(0.016);
      this.pushAfterimage('#22D3EE', 0.78 - i * 0.1);
    }
    this.hero.x = endX;
    this.hero.vx = dir * 160;
    soundEngine.playSwordSlash(1.45);
    this.addShake(11);
    this.hitstopTimer = 0.065;
    this.showMove('Iaido Quick-Draw');

    const minX = Math.min(startX, endX) - 24;
    const maxX = Math.max(startX, endX) + 24;
    this.slashes.push({
      x: (minX + maxX) * 0.5,
      y: this.hero.y - 72,
      radius: Math.max(120, (maxX - minX) * 0.52),
      startAngle: -0.22,
      endAngle: 0.22,
      color: '#22D3EE',
      coreColor: '#ECFEFF',
      life: 0,
      maxLife: 0.28,
      thickness: 26,
      facing: dir,
    });
    this.rings.push({
      x: endX,
      y: this.hero.y - 72,
      r: 14,
      maxR: 120,
      color: '#ECFEFF',
      life: 0,
      maxLife: 0.28,
      lineWidth: 4,
    });

    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.x >= minX - 40 && e.x <= maxX + 40 && Math.abs(e.y - this.hero.y) < 120) {
        this.applyHitToEnemy(e, {
          damage: Math.round(42 + chargeAmt * 32),
          knockX: dir * 360,
          knockY: -540,
          hitstop: 0.068,
          color: '#22D3EE',
          heavy: true,
        });
      }
    }
  }

  private startPlungeAttack() {
    this.hero.action = 'plunge';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.65;
    this.hero.vx = this.hero.facing * 90;
    this.hero.vy = 1150;
    soundEngine.playSwordSlash(0.75);
    this.showMove('Plunge Slam');
  }

  private startRiposteCounter() {
    const dir = this.mouseWorldX >= this.hero.x ? 1 : -1;
    this.hero.facing = dir;
    this.hero.action = 'combo';
    this.hero.currentMove = 'riposte';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.34;
    this.hero.attackHitIds.clear();
    this.hero.vx = dir * 480;
    this.bulletTimeTimer = 0;
    soundEngine.playSuperBeam();
    this.showMove('Riposte Counter!');
    this.slashes.push({
      x: this.hero.x + dir * 42,
      y: this.hero.y - 72,
      radius: 138,
      startAngle: -Math.PI * 0.72,
      endAngle: Math.PI * 0.48,
      color: '#FDE047',
      coreColor: '#FFFFFF',
      life: 0,
      maxLife: 0.28,
      thickness: 32,
      facing: dir,
    });
    this.rings.push({
      x: this.hero.x + dir * 42,
      y: this.hero.y - 72,
      r: 18,
      maxR: 150,
      color: '#FDE047',
      life: 0,
      maxLife: 0.34,
      lineWidth: 6,
    });
    this.addShake(14);
  }

  private findLargestEnemyCluster(excludeId: number): {
    avgX: number;
    avgY: number;
    count: number;
  } | null {
    const others = this.enemies.filter((e) => !e.dead && e.id !== excludeId);
    if (others.length === 0) return null;

    let bestScore = -1;
    let bestAvgX = others[0].x;
    let bestAvgY = others[0].y;
    let bestCount = 1;

    for (const c of others) {
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      for (const o of others) {
        if (Math.hypot(o.x - c.x, o.y - c.y) <= 240) {
          sumX += o.x;
          sumY += o.y;
          count++;
        }
      }
      const avgX = sumX / count;
      const avgY = sumY / count;
      const distX = Math.abs(avgX - this.hero.x);
      const score = count * 100 + Math.min(25, distX / 30);
      if (score > bestScore) {
        bestScore = score;
        bestAvgX = avgX;
        bestAvgY = avgY;
        bestCount = count;
      }
    }

    return { avgX: bestAvgX, avgY: bestAvgY, count: bestCount };
  }

  private startHipThrow(target: EnemyEntity) {
    const h = this.hero;
    h.facing = target.x >= h.x ? 1 : -1;
    h.action = 'throw';
    h.actionTimer = 0;
    h.actionDuration = 1.15;
    h.invulnTimer = 1.35;
    h.grounded = true;
    h.vy = 0;
    h.vx = 0;
    h.throwTargetId = target.id;
    h.throwReleased = false;
    h.throwStartX = h.x;
    h.bodyBashHitIds.clear();
    h.comboStep = 0;
    h.comboResetTimer = 1.2;
    h.throwVariant =
      h.activeStyle === 'sword'
        ? 'sword'
        : target.kind === 'enforcer'
          ? 'bruiser'
          : 'chinna';

    const cluster = this.findLargestEnemyCluster(target.id);
    if (!cluster) {
      h.throwMode = 'lone_sky';
      h.throwTargetX = Math.max(ARENA_LEFT + 70, Math.min(ARENA_RIGHT - 70, h.x + h.facing * 42));
      h.throwTargetY = GROUND_Y;
    } else {
      h.throwMode = 'crowd_drop';
      h.throwTargetX = Math.max(ARENA_LEFT + 70, Math.min(ARENA_RIGHT - 70, cluster.avgX));
      h.throwTargetY = GROUND_Y;
    }

    // Snap grabbed enemy onto hero's grip in front
    target.attackActive = false;
    target.attackTimer = 0;
    target.attackHitDone = true;
    target.groundLock = false;
    target.airState = 'ragdoll';
    target.meteorSlam = false;
    target.bodyMissileActive = false;
    target.bodyMissileExplosion = false;
    target.vx = 0;
    target.vy = 0;
    target.ragdollSpin = 0;
    target.ragdollAngle = -h.facing * 0.18;
    target.stunTimer = 1.8;
    target.juggleHits = 0;
    target.x = h.x + h.facing * 32;
    target.y = GROUND_Y;

    const st = COMBAT_STYLES[h.activeStyle];
    soundEngine.playPunchSwing(0.95);
    this.addShake(6);
    this.spawnSparks(target.x, target.y - 68, 12, st.primaryColor, 220, true);
    this.rings.push({
      x: target.x,
      y: target.y - 66,
      r: 8,
      maxR: 62,
      color: st.coreColor,
      life: 0,
      maxLife: 0.2,
      lineWidth: 3.5,
    });
    this.showMove(h.throwMode === 'crowd_drop' ? 'Grab · Sky Crowd Drop!' : 'Grab · Sky Ascent!');
  }

  // ---------------- Combat Actions ----------------
  private triggerLeftClickAction() {
    if (this.hero.action === 'hurt') {
      return;
    }

    if (this.hero.action === 'combo') {
      const p = this.hero.actionTimer / Math.max(0.01, this.hero.actionDuration);
      if (this.hero.activeStyle === 'hand' && p >= 0.42) {
        this.leftComboQueued = true;
      }
      return;
    }

    const clickDir: 1 | -1 = this.mouseWorldX >= this.hero.x ? 1 : -1;
    this.hero.facing = clickDir;
    this.startComboStrike(this.hero.activeStyle);
  }

  private findAirborneEnemy(refX: number, refY: number, maxDist: number): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestD = maxDist;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.airState !== 'ragdoll' && e.y >= GROUND_Y - 32) continue;
      const dCursor = Math.hypot(e.x - refX, (e.y - 60) - refY);
      const dHero = Math.hypot(e.x - this.hero.x, (e.y - 60) - (this.hero.y - 60));
      const d = Math.min(dCursor, dHero);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private performAirSpecialTo(target: EnemyEntity, style: CombatStyleId) {
    const h = this.hero;
    h.grounded = false;
    h.action = 'combo';
    h.actionTimer = 0;
    h.comboResetTimer = 1.1;
    h.attackHitIds.clear();
    h.chainHitCount = 0;
    this.leftComboQueued = false;
    h.facing = target.x >= h.x ? 1 : -1;

    const dx = target.x - h.x;
    const dy = (target.y - 12) - h.y;
    h.vx = Math.max(-540, Math.min(540, dx * 3.4));
    h.vy = Math.max(-720, Math.min(-290, dy * 3.4 - 165));
    h.leapTargetY = target.y;

    const st = COMBAT_STYLES[style];
    if (style === 'sword') {
      const swordAir = ['whirlwind', 'sabre', 'overhead'];
      const mv = swordAir[h.specialKickIdx % swordAir.length];
      h.specialKickIdx++;
      h.currentMove = mv;
      h.actionDuration = mv === 'whirlwind' ? 0.36 : 0.34;
      soundEngine.playSwordSlash(1.3);
      this.showMove(mv === 'whirlwind' ? 'Air Special · Sky Whirlwind!' : mv === 'sabre' ? 'Air Special · Rising Crescent!' : 'Air Special · Meteor Cleave!');
      this.slashes.push({
        x: h.x + h.facing * 26,
        y: h.y - 78,
        radius: 122,
        startAngle: -Math.PI * 0.85,
        endAngle: Math.PI * 0.48,
        color: st.primaryColor,
        coreColor: st.coreColor,
        life: 0,
        maxLife: 0.24,
        thickness: 24,
        facing: h.facing,
      });
    } else {
      const airSpecials = ['uppercut_ko', 'flying_knee', 'tornado', 'flying_side_kick', 'dropkick'];
      const mv = airSpecials[h.specialKickIdx % airSpecials.length];
      h.specialKickIdx++;
      h.currentMove = mv;
      h.actionDuration = 0.4;
      soundEngine.playLaunch();
      const labels: Record<string, string> = {
        uppercut_ko: 'Air Special · Rising Dragon!',
        flying_knee: 'Air Special · Sky Knee!',
        tornado: 'Air Special · Tornado Kick!',
        flying_side_kick: 'Air Special · Flying Kick!',
        dropkick: 'Air Special · Twin Dropkick!',
      };
      this.showMove(labels[mv] ?? 'Air Special!');
      this.slashes.push({
        x: h.x + h.facing * 28,
        y: h.y - 76,
        radius: 110,
        startAngle: -Math.PI * 0.72,
        endAngle: Math.PI * 0.38,
        color: '#FDE047',
        coreColor: '#FFFFFF',
        life: 0,
        maxLife: 0.26,
        thickness: 22,
        facing: h.facing,
      });
    }

    this.spawnSparks(h.x, h.y - 20, 12, st.primaryColor, 260, true);
    this.rings.push({
      x: h.x,
      y: h.y - 24,
      r: 12,
      maxR: 84,
      color: st.primaryColor,
      life: 0,
      maxLife: 0.24,
      lineWidth: 3.5,
    });
    this.addShake(5);
  }

  private startComboStrike(style: CombatStyleId) {
    this.hero.action = 'combo';
    this.hero.actionTimer = 0;
    this.hero.comboResetTimer = 0.85;
    this.hero.attackHitIds.clear();
    this.hero.chainHitCount = 0;
    this.leftComboQueued = false;

    const st = COMBAT_STYLES[style];

    if (style === 'hand') {
      this.hero.comboStep = (this.hero.comboStep % 4) + 1;
      const step = this.hero.comboStep;
      const f = this.hero.facing;

      if (step === 1) {
        this.hero.currentMove = 'jab_l';
        this.hero.actionDuration = 0.21;
        this.hero.vx = f * 195;
        soundEngine.playPunchSwing(1.16);
        this.showMove('JAB');
        this.slashes.push({
          x: this.hero.x + f * 24,
          y: this.hero.y - 98,
          radius: 18,
          startAngle: 0,
          endAngle: 0,
          color: st.primaryColor,
          coreColor: st.coreColor,
          life: 0,
          maxLife: 0.14,
          thickness: 10,
          facing: f,
          mode: 'thrust',
          length: 62,
          rotation: 0,
        });
      } else if (step === 2) {
        this.hero.currentMove = 'cross_r';
        this.hero.actionDuration = 0.24;
        this.hero.vx = f * 265;
        soundEngine.playPunchSwing(0.98);
        this.showMove('CROSS');
        this.slashes.push({
          x: this.hero.x + f * 26,
          y: this.hero.y - 97,
          radius: 22,
          startAngle: 0,
          endAngle: 0,
          color: st.primaryColor,
          coreColor: st.coreColor,
          life: 0,
          maxLife: 0.16,
          thickness: 13,
          facing: f,
          mode: 'thrust',
          length: 84,
          rotation: 0.02,
        });
      } else if (step === 3) {
        this.hero.currentMove = 'hook_l';
        this.hero.actionDuration = 0.27;
        this.hero.vx = f * 180;
        soundEngine.playPunchSwing(0.88);
        this.showMove('HOOK');
        this.slashes.push({
          x: this.hero.x + f * 24,
          y: this.hero.y - 99,
          radius: 26,
          startAngle: 0,
          endAngle: 0,
          color: st.primaryColor,
          coreColor: st.coreColor,
          life: 0,
          maxLife: 0.18,
          thickness: 16,
          facing: f,
          mode: 'thrust',
          length: 78,
          rotation: -0.02,
        });
      } else {
        this.hero.currentMove = 'uppercut_r';
        this.hero.actionDuration = 0.31;
        this.hero.vx = f * 220;
        soundEngine.playLaunch();
        this.showMove('UPPERCUT');
        this.slashes.push({
          x: this.hero.x + f * 28,
          y: this.hero.y - 92,
          radius: 24,
          startAngle: 0,
          endAngle: 0,
          color: '#FDE047',
          coreColor: '#FFFFFF',
          life: 0,
          maxLife: 0.2,
          thickness: 15,
          facing: f,
          mode: 'thrust',
          length: 82,
          rotation: -0.78,
        });
      }
    } else if (style === 'sword') {
      this.hero.comboStep = 1;
      this.hero.currentMove = 'sabre';
      this.hero.actionDuration = 0.26;
      this.hero.vx = this.hero.facing * 220;
      soundEngine.playSwordSlash(1.06);
      this.showMove('Basic Slash');
      this.slashes.push({
        x: this.hero.x + this.hero.facing * 32,
        y: this.hero.y - 72,
        radius: 112,
        startAngle: Math.PI * 0.4,
        endAngle: -Math.PI * 0.58,
        color: st.primaryColor,
        coreColor: st.coreColor,
        life: 0,
        maxLife: 0.18,
        thickness: 20,
        facing: this.hero.facing,
      });
    } else {
      this.hero.comboStep = 1;
      this.hero.currentMove = 'gun';
      this.hero.actionDuration = 0.22;
      this.showMove('Basic Shot');
      this.fireTwinBullet(0);
    }

    this.plantedCheckReset();
  }

  private plantedCheckReset() {
    this.hero.plantedRightX = this.hero.x + this.hero.facing * (22 + this.hero.comboStep * 2);
    this.hero.plantedLeftX = this.hero.x - this.hero.facing * 18;
  }

  private hasBothSideFlank(): boolean {
    let hasLeft = false;
    let hasRight = false;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (Math.abs(e.y - this.hero.y) > 135) continue;
      const dx = e.x - this.hero.x;
      if (dx < -10 && dx >= -185) hasLeft = true;
      else if (dx > 10 && dx <= 185) hasRight = true;
      if (hasLeft && hasRight) return true;
    }
    return false;
  }

  private startBackflipVolley() {
    const st = COMBAT_STYLES.gun;
    this.hero.action = 'backflip';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.48;
    this.hero.grounded = false;
    this.hero.facing = this.mouseWorldX >= this.hero.x ? 1 : -1;
    // Flip backward away from cursor while firing rapid energy blasts!
    this.hero.vx = -this.hero.facing * 380;
    this.hero.vy = -560;
    this.hero.backflipAngle = 0;
    this.hero.gunFireTimer = 0.02;
    soundEngine.playDriftDash();
    this.spawnSparks(this.hero.x, GROUND_Y - 6, 10, st.primaryColor, 200, true);
  }

  private fireTwinBullet(spreadOffset: number) {
    const st = COMBAT_STYLES.gun;
    const muzzleX = this.hero.x + this.hero.facing * 42;
    const muzzleY = this.hero.y - 82 + (Math.random() - 0.5) * 14;
    const aimDx = this.hero.facing * Math.max(85, Math.abs(this.mouseWorldX - muzzleX));
    const aimDy = Math.max(-220, Math.min(48, this.mouseWorldY - muzzleY));
    const angle = Math.atan2(aimDy, aimDx) + (Math.random() - 0.5) * 0.06 + spreadOffset;
    const speed = 1120;
    this.projectiles.push({
      id: this.nextId++,
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      owner: 'hero',
      color: st.primaryColor,
      coreColor: st.coreColor,
      radius: 9,
      damage: 19,
      life: 1.4,
      launchPower: 220,
      trail: [{ x: muzzleX, y: muzzleY }],
    });
    soundEngine.playGunshot();
    this.spawnSparks(muzzleX, muzzleY, 5, st.coreColor, 180, true);
    this.addShake(2.5);
  }

  private startHyperBeam() {
    const st = COMBAT_STYLES.blaster;
    this.hero.action = 'beam';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.92;
    this.hero.chargeLevel = 1;
    this.hero.facing = this.mouseWorldX >= this.hero.x ? 1 : -1;
    const originX = this.hero.x + this.hero.facing * 44;
    const originY = this.hero.y - 82;
    const aimAngle = Math.atan2(
      Math.max(-180, Math.min(40, this.mouseWorldY - originY)),
      this.hero.facing * Math.max(80, Math.abs(this.mouseWorldX - originX)),
    );

    this.beam = {
      x: originX,
      y: originY,
      angle: aimAngle,
      length: 1200,
      width: 68,
      color: st.primaryColor,
      coreColor: st.coreColor,
      life: 0,
      maxLife: 0.72,
      hitCooldown: 0,
    };
    soundEngine.playSuperBeam();
    this.rings.push({
      x: originX,
      y: originY,
      r: 18,
      maxR: 135,
      color: st.coreColor,
      life: 0,
      maxLife: 0.3,
      lineWidth: 5,
    });
    this.addShake(14);
    this.hitstopTimer = 0.055;
    // Consume momentum gracefully so progression loop keeps flowing
    this.hero.momentum = Math.max(0, this.hero.momentum - 48);
    this.hero.manualStyleTimer = 0;
  }

  private startSupermanPunch() {
    const st = COMBAT_STYLES.blaster;
    this.hero.action = 'superman';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.56;
    this.hero.grounded = false;
    this.hero.facing = this.mouseWorldX >= this.hero.x ? 1 : -1;
    this.hero.vx = this.hero.facing * 1080;
    this.hero.vy = -120;
    this.hero.supermanHitIds.clear();
    soundEngine.playSuperBeam();
    this.rings.push({
      x: this.hero.x,
      y: this.hero.y - 72,
      r: 20,
      maxR: 140,
      color: st.primaryColor,
      life: 0,
      maxLife: 0.32,
      lineWidth: 5,
    });
    this.addShake(12);
    this.hero.momentum = Math.max(0, this.hero.momentum - 42);
    this.hero.manualStyleTimer = 0;
  }

  // ---------------- Main Loop ----------------
  private loop = (ts: number) => {
    if (this.disposed) return;
    const rawDt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;

    // Hitstop freeze frames (0.04s - 0.08s) for crisp anime impact!
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      this.shakeMag *= 0.88;
      this.shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
      this.shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
      this.render();
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }

    // Bullet-time slow motion during parry counter!
    let dt = rawDt;
    if (this.bulletTimeTimer > 0) {
      this.bulletTimeTimer -= rawDt;
      dt = rawDt * 0.28;
    }

    this.time += dt;

    if (this.phase === 'TITLE') {
      this.updateTitleShowcase(dt);
    } else if (this.phase === 'PLAYING') {
      this.updateGameplay(dt, rawDt);
    } else if (this.phase === 'GAME_OVER') {
      this.updateGameOver(dt);
    }

    this.rooftop.update(dt);
    this.updateCamera(rawDt);
    this.render();

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.06) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private updateTitleShowcase(dt: number) {
    this.titleDemoTimer += dt;
    // Periodically sweep dual cyan energy swords with dramatic sparks right on the dusk rooftop!
    const cycle = this.titleDemoTimer % 4.2;
    this.hero.x = WORLD_WIDTH * 0.5 + Math.sin(this.time * 0.9) * 18;
    this.hero.y = GROUND_Y;
    this.hero.grounded = true;
    this.hero.facing = this.mouseWorldX >= this.hero.x ? 1 : -1;

    if (cycle > 2.2 && cycle < 2.52) {
      if (this.hero.action !== 'combo') {
        this.hero.action = 'combo';
        this.hero.actionTimer = 0;
        this.hero.actionDuration = 0.32;
        this.hero.comboStep = (this.hero.comboStep % 2) + 1;
        this.slashes.push({
          x: this.hero.x + this.hero.facing * 28,
          y: this.hero.y - 76,
          radius: 120,
          startAngle: -Math.PI * 0.68,
          endAngle: Math.PI * 0.45,
          color: '#22D3EE',
          coreColor: '#ECFEFF',
          life: 0,
          maxLife: 0.24,
          thickness: 24,
          facing: this.hero.facing,
        });
        this.spawnSparks(this.hero.x + this.hero.facing * 60, GROUND_Y - 6, 10, '#22D3EE', 220, true);
      }
      this.hero.actionTimer += dt;
    } else {
      this.hero.action = 'idle';
      this.hero.actionTimer = 0;
    }

    this.updateHeroPose(dt);
    this.updateVfx(dt);

    // Subtle heroic low zoom framing the dual-sword silhouette
    this.targetCamX = WORLD_WIDTH * 0.5;
    this.targetCamY = GROUND_Y - 120;
    this.targetCamZoom = 1.24;
  }

  private triggerGameOver() {
    this.phase = 'GAME_OVER';
    this.hero.action = 'gameover';
    this.hero.actionTimer = 0;
    this.hero.gameOverTimer = 0;
    this.hero.gameOverImpactDone = false;
    this.hero.grounded = true;
    this.hero.y = GROUND_Y;
    this.hero.vy = 0;
    this.hero.vx = this.hero.facing * 90;
    this.leftDown = false;
    this.rightDown = false;
    this.rightParrying = false;
    this.touchMoveX = 0;
    this.saveProgress();
    soundEngine.playKo();
    this.emitHud();
  }

  private updateGameOver(dt: number) {
    const h = this.hero;
    const totalDur = 1.35;
    h.gameOverTimer = Math.min(totalDur, h.gameOverTimer + dt);
    const p = h.gameOverTimer / totalDur;

    if (h.hitFlash > 0) h.hitFlash = Math.max(0, h.hitFlash - dt * 4);

    // Gentle forward stumble drift during trip & fall frames, stopping sharply on face-plant impact
    if (p < 0.78) {
      h.x += h.vx * dt;
      h.x = Math.max(ARENA_LEFT + 56, Math.min(ARENA_RIGHT - 56, h.x));
      h.vx *= Math.pow(0.28, dt);
    } else {
      h.vx = 0;
    }

    if (p >= 0.74 && !h.gameOverImpactDone) {
      h.gameOverImpactDone = true;
      this.addShake(9);
      soundEngine.playHit(true, false);
      this.spawnSparks(h.x + h.facing * 54, GROUND_Y - 2, 12, '#CBD5E1', 210, true);
      this.rings.push({
        x: h.x + h.facing * 44,
        y: GROUND_Y - 2,
        r: 10,
        maxR: 92,
        color: '#94A3B8',
        life: 0,
        maxLife: 0.34,
        lineWidth: 3.5,
      });
    }

    h.y = GROUND_Y;
    h.grounded = true;
    h.vy = 0;
    this.updateHeroPose(dt);
    this.updateVfx(dt);

    // Keep fallen hero cleanly framed low in the lower half below the Defeated card
    this.targetCamX = Math.max(ARENA_LEFT + 220, Math.min(ARENA_RIGHT - 220, h.x + h.facing * 24));
    this.targetCamY = GROUND_Y - 125;
    this.targetCamZoom = 1.2;
  }

  private updateGameplay(dt: number, rawDt: number) {
    // Banner & move timers
    if (this.bannerTimer > 0) this.bannerTimer -= rawDt;
    if (this.moveTimer > 0) this.moveTimer -= rawDt;

    // Combo decay
    if (this.combo > 0) {
      this.comboDecayTimer -= dt;
      if (this.comboDecayTimer <= 0) {
        this.combo = 0;
      }
    }

    // Momentum gentle decay when completely idle
    if (this.hero.action === 'idle' && this.enemies.length > 0) {
      this.hero.momentum = Math.max(0, this.hero.momentum - 1.6 * dt);
    }

    // Styles only switch manually on right-click (no automatic switching)

    // Hold left mouse button to continuously fight without repeated clicking
    if (this.leftDown) {
      this.leftHoldTime += rawDt;
      if (this.hero.action === 'idle') {
        this.triggerLeftClickAction();
      }
    }

    this.updateHero(dt);
    this.updateEnemies(dt);
    this.resolveHeroEnemyCollisions();
    this.updateProjectiles(dt);
    this.updateBeam(dt);
    this.updateVfx(dt);

    // Check wave completion
    const aliveEnemies = this.enemies.filter((e) => !e.dead);
    if (aliveEnemies.length === 0) {
      this.waveTransitionTimer += rawDt;
      if (this.waveTransitionTimer >= 1.15) {
        this.waveTransitionTimer = 0;
        this.wave++;
        if (this.wave > this.bestWave) {
          this.bestWave = this.wave;
          this.saveProgress();
        }
        // Small heal between waves
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + 20);
        this.spawnWave(this.wave);
        soundEngine.playWaveClear();
        const st = COMBAT_STYLES[this.hero.activeStyle];
        this.showBanner(`Wave ${this.wave}`, '1v1 Combat', st.primaryColor, 2.0);
      }
    }

    // Dynamic camera zoom & tracking (zoom in on tight combos/air juggles, out on dashes/blasts!)
    const nearest = this.findNearestEnemy(this.hero.x, this.hero.y, 1200, false);
    if (this.hero.action === 'throw') {
      this.targetCamX = Math.max(ARENA_LEFT + 300, Math.min(ARENA_RIGHT - 300, this.hero.x));
      this.targetCamY = Math.min(GROUND_Y - 125, (this.hero.y + GROUND_Y) * 0.5 - 108);
      this.targetCamZoom = 0.9;
    } else if (nearest) {
      const midX = this.hero.x * 0.62 + nearest.x * 0.38;
      const midY = Math.min(GROUND_Y - 125, (this.hero.y + nearest.y) * 0.5 - 95);
      const dist = Math.hypot(nearest.x - this.hero.x, nearest.y - this.hero.y);
      this.targetCamX = Math.max(ARENA_LEFT + 300, Math.min(ARENA_RIGHT - 300, midX));
      this.targetCamY = midY;

      if (this.hero.action === 'drift' || this.hero.action === 'beam' || this.hero.action === 'superman') {
        this.targetCamZoom = 0.9;
      } else if (!this.hero.grounded || nearest.airState === 'ragdoll') {
        this.targetCamZoom = 1.24; // Dramatic mid-air clash zoom-in!
      } else if (dist < 220) {
        this.targetCamZoom = 1.16;
      } else {
        this.targetCamZoom = Math.max(0.88, Math.min(1.08, 1.16 - dist / 1450));
      }
    } else {
      this.targetCamX = this.hero.x;
      this.targetCamY = GROUND_Y - 125;
      this.targetCamZoom = 1.04;
    }
  }

  private updateHero(dt: number) {
    const h = this.hero;
    if (h.hitFlash > 0) h.hitFlash = Math.max(0, h.hitFlash - dt * 5);
    if (h.invulnTimer > 0) h.invulnTimer -= dt;
    if (h.parryCooldown > 0) h.parryCooldown -= dt;
    if (h.landingCushionTimer > 0) h.landingCushionTimer = Math.max(0, h.landingCushionTimer - dt);
    if (h.comboResetTimer > 0) {
      h.comboResetTimer -= dt;
      if (h.comboResetTimer <= 0) h.comboStep = 0;
    }

    // Track cursor world coords smoothly even during camera pan
    const wMouse = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
    this.mouseWorldX = wMouse.x;
    this.mouseWorldY = wMouse.y;

    if (h.action === 'idle' || h.action === 'parry') {
      if (this.touchMoveX !== 0) {
        h.facing = this.touchMoveX;
        if (h.action === 'idle') {
          h.vx += (this.touchMoveX * 360 - h.vx) * Math.min(1, dt * 12);
        } else {
          h.vx *= Math.pow(0.001, dt);
        }
      } else {
        if (!this.isTouchInput) {
          h.facing = this.mouseWorldX >= h.x ? 1 : -1;
        }
        // Grounded walk toward cursor when cursor is beyond stance reach
        const dx = this.mouseWorldX - h.x;
        if (!this.isTouchInput && h.action === 'idle' && Math.abs(dx) > 125) {
          h.vx += (Math.sign(dx) * 175 - h.vx) * Math.min(1, dt * 9);
        } else {
          h.vx *= Math.pow(0.001, dt);
        }
      }
    } else if (h.action === 'drift') {
      // Crisp timed burst dash in the facing direction with afterimages & i-frames
      h.actionTimer += dt;
      const dp = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      const speedEase = dp > 0.72 ? 1 - ((dp - 0.72) / 0.28) * 0.72 : 1;
      h.vx = h.facing * 940 * speedEase;
      h.vy = 0;
      if (h.grounded) {
        h.y = GROUND_Y;
      }

      // Floor friction sparks while grounded (extra bright over metal grates)
      if (h.grounded) {
        h.driftSparkTimer += dt;
        if (h.driftSparkTimer >= 0.022 && Math.abs(h.vx) > 220) {
          h.driftSparkTimer = 0;
          const onGrate =
            (h.x > 360 && h.x < 516) || (h.x > 820 && h.x < 976) || (h.x > 1280 && h.x < 1436);
          const st = COMBAT_STYLES[h.activeStyle];
          this.spawnSparks(
            h.x - h.facing * 18,
            GROUND_Y + 2,
            onGrate ? 6 : 3,
            onGrate ? '#FDE047' : st.primaryColor,
            290,
            true,
          );
        }
      }

      // Afterimages trail
      h.afterimageTimer += dt;
      if (h.afterimageTimer >= 0.028) {
        h.afterimageTimer = 0;
        this.pushAfterimage(COMBAT_STYLES[h.activeStyle].primaryColor, 0.68);
      }

      if (h.actionTimer >= h.actionDuration) {
        if (h.grounded) {
          this.spawnSparks(h.x + h.facing * 10, GROUND_Y - 2, 5, '#CBD5E1', 160, true);
        }
        h.action = 'idle';
        h.actionTimer = 0;
        h.vx *= 0.24;
      }
    } else if (h.action === 'combo') {
      h.actionTimer += dt;
      h.vx *= Math.pow(0.015, dt);

      // Active hit window during the swing whip (including rapid 3-hit Wing Chun chain!)
      const p = h.actionTimer / h.actionDuration;
      if (h.currentMove === 'lianhuan') {
        const hitSlot = p < 0.34 ? 1 : p < 0.67 ? 2 : 3;
        if (hitSlot > h.chainHitCount) {
          h.chainHitCount = hitSlot;
          soundEngine.playPunchSwing(1.22 + hitSlot * 0.1);
          for (const e of this.enemies) {
            if (e.dead) continue;
            const dx = (e.x - h.x) * h.facing;
            if (dx > -20 && dx < 126 && Math.abs(e.y - h.y) < 110) {
              const intercept = e.attackActive;
              this.applyHitToEnemy(e, {
                damage: intercept ? 18 : 11,
                knockX: h.facing * 90,
                knockY: e.airState === 'ragdoll' ? -360 : -60,
                hitstop: 0.022,
                color: intercept ? '#FDE047' : '#60A5FA',
                heavy: intercept,
              });
              if (intercept) this.showMove('Jie Quan · Intercept!');
            }
          }
        }
      } else if (p >= 0.14 && p <= 0.72 && h.activeStyle !== 'gun') {
        const isBothSide = h.currentMove === 'both_side';
        const isAoE = isBothSide || h.currentMove === 'whirlwind' || h.currentMove === 'tornado';
        const isKick = [
          'teep',
          'chasse',
          'tantui',
          'calf',
          'roundhouse',
          'sweep',
          'axe',
          'meialua',
          'ashiwaza',
          'tornado',
          'flying_knee',
          'flying_side_kick',
          'dropkick',
          'both_side',
        ].includes(h.currentMove);
        const isLauncher =
          h.currentMove === 'zuan' ||
          h.currentMove === 'overhead' ||
          h.currentMove === 'tornado' ||
          h.currentMove === 'sweep' ||
          h.currentMove === 'ashiwaza' ||
          h.currentMove === 'meialua' ||
          h.currentMove === 'uppercut_r' ||
          h.currentMove === 'uppercut_ko';
        const isRiposte = h.currentMove === 'riposte';
        const isHeavy =
          isLauncher ||
          isRiposte ||
          isBothSide ||
          h.currentMove === 'double_palm' ||
          h.currentMove === 'lunge_jab' ||
          h.currentMove === 'pao' ||
          h.currentMove === 'pi' ||
          h.currentMove === 'zhang' ||
          h.currentMove === 'thrust' ||
          h.currentMove === 'roundhouse' ||
          h.currentMove === 'axe' ||
          h.currentMove === 'teep' ||
          h.currentMove === 'chasse' ||
          h.currentMove === 'flying_knee' ||
          h.currentMove === 'flying_side_kick' ||
          h.currentMove === 'dropkick';
        const range =
          isBothSide
            ? 188
            : h.currentMove === 'thrust'
              ? 168
              : isRiposte
                ? 164
                : isAoE
                  ? 156
                  : h.currentMove === 'teep' ||
                      h.currentMove === 'chasse' ||
                      h.currentMove === 'flying_side_kick' ||
                      h.currentMove === 'dropkick'
                    ? 152
                    : h.activeStyle === 'sword'
                      ? 144
                      : isKick || h.currentMove === 'lunge_jab' || h.currentMove === 'uppercut_ko'
                        ? 140
                        : h.currentMove === 'hook_l'
                          ? 116
                          : h.currentMove === 'uppercut_r'
                            ? 118
                            : h.currentMove === 'double_palm' || h.currentMove === 'zhang'
                              ? 128
                              : 120;

        for (const e of this.enemies) {
          if (e.dead || h.attackHitIds.has(e.id)) continue;
          const rawDx = e.x - h.x;
          const dx = isAoE ? Math.abs(rawDx) : rawDx * h.facing;
          const dy = Math.abs(e.y - h.y);
          const isAbove = e.y < h.y;
          const maxDy = isAbove ? 190 : 135;
          if ((isAoE ? dx < range : dx > -28 && dx < range) && dy < maxDy) {
            h.attackHitIds.add(e.id);
            const intercept = e.attackActive && h.activeStyle === 'hand';
            const st = COMBAT_STYLES[h.activeStyle];
            const dmg =
              isRiposte
                ? 62
                : h.currentMove === 'uppercut_ko'
                  ? 48
                  : h.currentMove === 'tornado' || h.currentMove === 'dropkick'
                    ? 44
                    : h.currentMove === 'axe' || h.currentMove === 'roundhouse' || h.currentMove === 'flying_side_kick'
                      ? 38
                      : h.currentMove === 'flying_knee' || h.currentMove === 'meialua' || h.currentMove === 'teep'
                        ? 36
                        : isBothSide
                          ? h.activeStyle === 'sword'
                            ? 34
                            : 30
                          : h.currentMove === 'sweep'
                            ? 34
                            : h.currentMove === 'double_palm'
                              ? 30
                              : h.currentMove === 'lunge_jab'
                                ? 26
                                : h.currentMove === 'jab_l'
                                  ? intercept
                                    ? 20
                                    : 14
                                  : h.currentMove === 'cross_r'
                                    ? intercept
                                      ? 25
                                      : 19
                                    : h.currentMove === 'hook_l'
                                      ? intercept
                                        ? 28
                                        : 22
                                      : h.currentMove === 'uppercut_r'
                                        ? intercept
                                          ? 34
                                          : 28
                                        : isLauncher
                                          ? 30
                                          : h.currentMove === 'chasse' || h.currentMove === 'zhang'
                                            ? 28
                                            : h.currentMove === 'thrust'
                                              ? 32
                                              : h.activeStyle === 'sword'
                                                ? 26
                                                : intercept
                                                  ? 28
                                                  : 22;
            const knockXVal =
              isRiposte
                ? 540
                : h.currentMove === 'dropkick' || h.currentMove === 'flying_side_kick'
                  ? 560
                  : h.currentMove === 'teep' || h.currentMove === 'chasse'
                    ? 510
                    : h.currentMove === 'double_palm' || h.currentMove === 'zhang' || h.currentMove === 'lunge_jab'
                      ? 410
                      : isBothSide
                        ? 370
                        : h.currentMove === 'tornado'
                          ? 360
                          : h.currentMove === 'uppercut_ko'
                            ? 210
                            : h.currentMove === 'uppercut_r'
                              ? 135
                              : h.currentMove === 'hook_l'
                                ? 245
                                : h.currentMove === 'flying_knee'
                                  ? 320
                                  : h.currentMove === 'jab_l'
                                    ? 115
                                    : h.currentMove === 'cross_r'
                                      ? 190
                                      : isLauncher
                                        ? 260
                                        : 150;
            const knockYVal =
              h.currentMove === 'uppercut_ko'
                ? -720
                : h.currentMove === 'uppercut_r'
                  ? -320
                  : h.currentMove === 'tornado'
                    ? -700
                    : h.currentMove === 'flying_knee'
                      ? -540
                      : h.currentMove === 'dropkick' || h.currentMove === 'flying_side_kick'
                        ? -420
                        : h.currentMove === 'sweep' || h.currentMove === 'ashiwaza'
                          ? -450
                          : isBothSide
                            ? -360
                            : isLauncher
                              ? -620
                              : isRiposte
                                ? -520
                                : e.airState === 'ragdoll'
                                  ? -410
                                  : h.currentMove === 'hook_l'
                                    ? -120
                                    : isHeavy
                                      ? -260
                                      : -80;
            this.applyHitToEnemy(e, {
              damage: dmg,
              knockX: (isAoE ? Math.sign(rawDx || h.facing) : h.facing) * knockXVal,
              knockY: knockYVal,
              hitstop:
                isRiposte || h.currentMove === 'uppercut_ko'
                  ? 0.08
                  : h.currentMove === 'uppercut_r'
                    ? 0.06
                    : h.currentMove === 'tornado' || isLauncher || h.currentMove === 'dropkick'
                      ? 0.068
                      : isBothSide
                        ? 0.055
                        : h.currentMove === 'hook_l'
                          ? 0.046
                          : isHeavy
                            ? 0.048
                            : 0.032,
              color:
                isRiposte || intercept || h.currentMove === 'uppercut_ko' || h.currentMove === 'uppercut_r'
                  ? '#FDE047'
                  : st.primaryColor,
              heavy: isHeavy || intercept || h.currentMove === 'hook_l',
            });
            if (!h.grounded && (e.airState === 'ragdoll' || e.y < GROUND_Y - 25)) {
              h.vy = Math.min(h.vy, -195);
              h.vx *= 0.45;
            }
            if (intercept) {
              this.hero.momentum = Math.min(100, this.hero.momentum + 14);
              this.showMove('Jie Quan · Intercept!');
            }
          }
        }
      }

      if (h.actionTimer >= h.actionDuration) {
        if ((this.leftComboQueued || this.leftDown) && h.activeStyle === 'hand') {
          this.hero.facing = this.mouseWorldX >= this.hero.x ? 1 : -1;
          this.startComboStrike('hand');
        } else {
          h.action = 'idle';
          h.actionTimer = 0;
        }
      }
    } else if (h.action === 'iaido_charge') {
      h.vx *= Math.pow(0.001, dt);
      h.facing = this.mouseWorldX >= h.x ? 1 : -1;
      if (Math.random() < 0.4) {
        this.spawnSparks(h.x - h.facing * 20, h.y - 54, 1, '#22D3EE', 90, true);
      }
    } else if (h.action === 'iaido_slash') {
      h.actionTimer += dt;
      if (h.actionTimer >= h.actionDuration) {
        h.action = 'idle';
        h.vx *= 0.3;
      }
    } else if (h.action === 'roll') {
      h.actionTimer += dt;
      const rp = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      if (rp < 0.14) {
        // Frame 1: Deep crouch spring windup before dodge flip
        h.y = GROUND_Y;
        h.grounded = true;
      } else if (rp < 0.84) {
        // Frames 2-5: Crisp parabolic acrobatic dodge flip arc (evasion only, no attack!)
        const fp = (rp - 0.14) / 0.7;
        h.y = GROUND_Y - Math.sin(fp * Math.PI) * 86;
        h.grounded = false;
        h.afterimageTimer += dt;
        if (h.afterimageTimer >= 0.036) {
          h.afterimageTimer = 0;
          this.pushAfterimage('#94A3B8', 0.48);
        }
      } else {
        // Frame 6: Cushioned landing onto feet
        h.y = GROUND_Y;
        h.grounded = true;
        h.vx *= Math.pow(0.04, dt);
      }
      if (h.actionTimer >= h.actionDuration) {
        this.spawnSparks(h.x, GROUND_Y - 2, 5, '#94A3B8', 140, true);
        h.action = 'idle';
        h.actionTimer = 0;
        h.y = GROUND_Y;
        h.grounded = true;
        h.vx *= 0.3;
      }
    } else if (h.action === 'plunge') {
      h.actionTimer += dt;
      h.afterimageTimer += dt;
      if (h.afterimageTimer >= 0.03) {
        h.afterimageTimer = 0;
        this.pushAfterimage(COMBAT_STYLES[h.activeStyle].primaryColor, 0.72);
      }
      if (h.grounded) {
        // Concrete impact slam wave!
        this.rings.push({
          x: h.x,
          y: GROUND_Y,
          r: 18,
          maxR: 170,
          color: '#22D3EE',
          life: 0,
          maxLife: 0.32,
          lineWidth: 6,
        });
        this.spawnSparks(h.x, GROUND_Y, 20, '#ECFEFF', 340, true);
        this.addShake(13);
        soundEngine.playHit(true, false);
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (Math.abs(e.x - h.x) < 175 && Math.abs(e.y - GROUND_Y) < 95) {
            this.applyHitToEnemy(e, {
              damage: 38,
              knockX: Math.sign(e.x - h.x || h.facing) * 300,
              knockY: -540,
              hitstop: 0.065,
              color: '#22D3EE',
              heavy: true,
            });
          }
        }
        h.action = 'idle';
      }
    } else if (h.action === 'leap') {
      h.actionTimer += dt;
      // Check mid-air juggle impact!
      for (const e of this.enemies) {
        if (e.dead || h.attackHitIds.has(e.id)) continue;
        const dist = Math.hypot(e.x - h.x, e.y - h.y);
        if (dist < 118) {
          h.attackHitIds.add(e.id);
          const st = COMBAT_STYLES[h.activeStyle];
          this.applyHitToEnemy(e, {
            damage: h.activeStyle === 'sword' ? 30 : 22,
            knockX: h.facing * 170,
            knockY: -470, // Anti-gravity juggle pop!
            hitstop: 0.062,
            color: st.primaryColor,
            heavy: true,
          });
          // Keep hero briefly hovering with the juggled enemy!
          h.vy = -260;
          this.slashes.push({
            x: e.x,
            y: e.y - 68,
            radius: 108,
            startAngle: -Math.PI * 0.85,
            endAngle: Math.PI * 0.38,
            color: st.primaryColor,
            coreColor: st.coreColor,
            life: 0,
            maxLife: 0.2,
            thickness: 24,
            facing: h.facing,
          });
        }
      }
      h.afterimageTimer += dt;
      if (h.afterimageTimer >= 0.04) {
        h.afterimageTimer = 0;
        this.pushAfterimage(COMBAT_STYLES[h.activeStyle].primaryColor, 0.58);
      }
      if (h.actionTimer >= h.actionDuration && h.grounded) {
        h.action = 'idle';
      }
    } else if (h.action === 'backflip') {
      h.actionTimer += dt;
      h.backflipAngle = (h.actionTimer / h.actionDuration) * Math.PI * 2 * -h.facing;
      h.gunFireTimer -= dt;
      if (h.gunFireTimer <= 0 && h.actionTimer < h.actionDuration * 0.85) {
        h.gunFireTimer = 0.095;
        this.fireTwinBullet(0);
      }
      h.afterimageTimer += dt;
      if (h.afterimageTimer >= 0.05) {
        h.afterimageTimer = 0;
        this.pushAfterimage(COMBAT_STYLES.gun.primaryColor, 0.52);
      }
      if (h.actionTimer >= h.actionDuration) {
        h.action = 'idle';
        h.backflipAngle = 0;
      }
    } else if (h.action === 'beam') {
      h.actionTimer += dt;
      h.vx *= 0.82;
      if (h.actionTimer >= h.actionDuration) {
        h.action = 'idle';
        h.chargeLevel = 0;
      }
    } else if (h.action === 'superman') {
      h.actionTimer += dt;
      h.afterimageTimer += dt;
      if (h.afterimageTimer >= 0.024) {
        h.afterimageTimer = 0;
        this.pushAfterimage(COMBAT_STYLES.blaster.primaryColor, 0.85);
      }
      this.spawnSparks(h.x - h.facing * 24, h.y - 68, 3, '#FDE047', 160, true);
      for (const e of this.enemies) {
        if (e.dead || h.supermanHitIds.has(e.id)) continue;
        if (Math.hypot(e.x - h.x, e.y - h.y) < 106) {
          h.supermanHitIds.add(e.id);
          this.applyHitToEnemy(e, {
            damage: 68,
            knockX: h.facing * 880,
            knockY: -560,
            hitstop: 0.08,
            color: '#FDE047',
            heavy: true,
          });
          this.rings.push({
            x: e.x,
            y: e.y - 72,
            r: 22,
            maxR: 155,
            color: '#A855F7',
            life: 0,
            maxLife: 0.35,
            lineWidth: 6,
          });
        }
      }
      if (h.actionTimer >= h.actionDuration) {
        h.action = 'idle';
        h.vx *= 0.25;
      }
    } else if (h.action === 'throw') {
      h.actionTimer += dt;
      const st = COMBAT_STYLES[h.activeStyle];
      const p = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      const target =
        h.throwTargetId !== null ? this.enemies.find((e) => e.id === h.throwTargetId && !e.dead) : undefined;
      const SKY_HEIGHT = 275;

      // Keep crowd target fresh during early lift if other enemies are moving
      if (h.throwMode === 'crowd_drop' && p < 0.52 && target) {
        const freshCluster = this.findLargestEnemyCluster(target.id);
        if (freshCluster) {
          h.throwTargetX = Math.max(ARENA_LEFT + 70, Math.min(ARENA_RIGHT - 70, freshCluster.avgX));
        }
      }
      const aimX = Math.max(ARENA_LEFT + 64, Math.min(ARENA_RIGHT - 64, h.throwTargetX));

      if (target && !h.throwReleased) {
        h.vx = 0;
        if (p < 0.16) {
          // Phase 1: Low Snap Grab & Collar/Waist Lock
          h.y = GROUND_Y;
          h.grounded = true;
          h.x = h.throwStartX;

          // Knock back any crowding flanking enemies right on the grab snatch!
          if (p >= 0.06) {
            for (const other of this.enemies) {
              if (other.dead || other.id === target.id || h.bodyBashHitIds.has(other.id)) continue;
              if (Math.hypot(other.x - target.x, other.y - target.y) <= 105) {
                h.bodyBashHitIds.add(other.id);
                const pushDir: 1 | -1 = other.x >= h.x ? 1 : -1;
                this.applyHitToEnemy(other, {
                  damage: 18,
                  knockX: pushDir * 280,
                  knockY: -240,
                  hitstop: 0.03,
                  color: st.primaryColor,
                  heavy: true,
                });
              }
            }
          }
          this.updateGrabbedEnemyPose(target, p, dt);
        } else if (p < 0.54) {
          // Phase 2: Rocket Sky Ascent carrying grabbed person in front & overhead!
          const t = (p - 0.16) / 0.38;
          const ep = 1 - Math.pow(1 - t, 2.1);
          if (h.throwMode === 'crowd_drop') {
            const destX = aimX - h.facing * 24;
            h.x = h.throwStartX + (destX - h.throwStartX) * ep;
          } else {
            h.x = h.throwStartX + h.facing * 26 * ep;
          }
          h.x = Math.max(ARENA_LEFT + 46, Math.min(ARENA_RIGHT - 46, h.x));
          h.y = GROUND_Y - ep * SKY_HEIGHT;
          h.grounded = false;

          h.afterimageTimer += dt;
          if (h.afterimageTimer >= 0.032) {
            h.afterimageTimer = 0;
            this.pushAfterimage(st.primaryColor, 0.72);
          }
          if (Math.random() < 0.55) {
            this.spawnSparks(
              h.x + (Math.random() - 0.5) * 34,
              h.y - 30 - Math.random() * 55,
              1,
              st.coreColor,
              190,
              true,
            );
          }
          this.updateGrabbedEnemyPose(target, p, dt);
        } else if (p < 0.64) {
          // Phase 3: Apex Vault & Coil before hurl downward!
          const cp = (p - 0.54) / 0.1;
          const apexLift = Math.sin(cp * Math.PI * 0.5) * 12;
          h.y = GROUND_Y - SKY_HEIGHT - apexLift;
          h.grounded = false;
          this.updateGrabbedEnemyPose(target, p, dt);
        } else {
          // Phase 4: HURL ENEMY STRAIGHT DOWN FROM EXACT POSE POSITION!
          h.throwTargetId = null;
          h.throwReleased = true;
          h.grounded = false;
          h.vy = 60;
          h.vx = -h.facing * 45;

          target.x = Math.max(ARENA_LEFT + 44, Math.min(ARENA_RIGHT - 44, target.pose.hipX));
          target.y = target.pose.hipY + 46 * target.scale;
          target.groundLock = false;
          target.airState = 'ragdoll';
          target.meteorSlam = true;
          target.bodyMissileActive = true;
          target.bodyMissileTimer = 0.75;
          target.bodyMissileHitIds = new Set();
          target.bodyMissileExplosion = true;
          target.vx = Math.max(-260, Math.min(260, (aimX - target.x) * 4.2));
          target.vy = 2280;
          target.ragdollSpin = 0;
          target.ragdollAngle = 0;
          target.stunTimer = 2.0;

          soundEngine.playLaunch();
          if (h.throwVariant === 'sword') soundEngine.playSwordSlash(1.45);
          this.addShake(12);
          this.spawnSparks(target.x, target.y - 12, 22, st.coreColor, 380, true);
          this.rings.push({
            x: target.x,
            y: target.y - 12,
            r: 14,
            maxR: 138,
            color: st.primaryColor,
            life: 0,
            maxLife: 0.28,
            lineWidth: 5,
          });
          this.slashes.push({
            x: h.x + h.facing * 22,
            y: h.y - 24,
            radius: 122,
            startAngle: Math.PI * 0.16,
            endAngle: Math.PI * 0.84,
            color: st.primaryColor,
            coreColor: '#FFFFFF',
            life: 0,
            maxLife: 0.24,
            thickness: 26,
            facing: h.facing,
          });
          this.showMove(h.throwMode === 'crowd_drop' ? 'Sky Drop · Crowd Obliteration!' : 'Sky Drop · Meteor Throw!');
        }
      } else if (!target && !h.throwReleased) {
        h.throwTargetId = null;
        h.throwReleased = true;
        h.grounded = false;
      }

      if (h.actionTimer >= h.actionDuration && (h.grounded || h.actionTimer >= h.actionDuration + 0.45)) {
        h.throwTargetId = null;
        h.action = 'idle';
        h.actionTimer = 0;
        h.vx = 0;
      }
    } else if (h.action === 'hurt') {
      h.actionTimer += dt;
      h.vx *= Math.pow(0.05, dt);
      if (h.actionTimer >= h.actionDuration) {
        h.action = 'idle';
      }
    }

    // Integrate physics + Ground-Stick downward raycast check!
    const prevX = h.x;
    h.x += h.vx * dt;
    this.blockHeroAgainstEnemies(prevX);
    h.x = Math.max(ARENA_LEFT + 32, Math.min(ARENA_RIGHT - 32, h.x));
    const movedX = h.x - prevX;

    if (h.grounded && h.action === 'idle' && Math.abs(movedX) > 0.08 && Math.abs(h.vx) > 16) {
      const stride = 20;
      h.walkPhase += (movedX * h.facing) / (4 * stride);
      h.walkMix = Math.min(1, h.walkMix + dt * 10);
    } else {
      h.walkMix = Math.max(0, h.walkMix - dt * 11);
    }

    if ((h.action === 'throw' && !h.throwReleased) || h.action === 'roll') {
      // Driven explicitly by scripted sky ascent or dodge flip parabola!
      h.vy = 0;
    } else if (!h.grounded) {
      const grav =
        h.action === 'superman'
          ? 420
          : h.action === 'throw'
            ? GRAVITY * 1.68
            : h.action === 'combo' && (h.currentMove === 'dropkick' || h.currentMove === 'flying_side_kick')
              ? GRAVITY * 0.78
              : GRAVITY;
      h.vy += grav * dt;
      h.y += h.vy * dt;
      // Ground-snap check (downward raycast hit!)
      if (h.y >= GROUND_Y) {
        h.y = GROUND_Y;
        h.vy = 0;
        h.grounded = true;
        h.landingCushionTimer = 0.16;
        if (h.action === 'leap') h.action = 'idle';
        if (h.action === 'throw' && h.throwReleased) {
          h.vx *= 0.25;
        }
        this.spawnSparks(h.x, GROUND_Y + 2, 6, COMBAT_STYLES[h.activeStyle].primaryColor, 160, true);
      }
    } else {
      // Strictly lock Y-velocity to 0 during grounded combat (Ground-Stick System!)
      h.y = GROUND_Y;
      h.vy = 0;
    }

    this.updateHeroPose(dt);
  }

  private blockHeroAgainstEnemies(prevHeroX: number) {
    const h = this.hero;
    if (h.action === 'gameover' || h.action === 'throw' || h.action === 'drift' || h.action === 'roll') return;
    const minWallX = ARENA_LEFT + 32;
    const maxWallX = ARENA_RIGHT - 32;

    for (const e of this.enemies) {
      if (e.dead || e.id === h.throwTargetId) continue;
      // Allow jumping cleanly over the enemy when vertically separated
      if (Math.abs(h.y - e.y) >= 88) continue;

      const minSep = 48 * e.scale;
      const side: 1 | -1 = prevHeroX <= e.x ? -1 : 1;
      const curSide: 1 | -1 = h.x <= e.x ? -1 : 1;
      const dx = Math.abs(h.x - e.x);

      // Block both overlapping approach and high-speed single-frame tunneling past the enemy
      if (dx < minSep || curSide !== side) {
        const stopX = Math.max(minWallX, Math.min(maxWallX, e.x + side * minSep));
        h.x = stopX;
        if (h.vx * -side > 0) {
          h.vx = 0;
        }
      }
    }
  }

  private resolveHeroEnemyCollisions() {
    const h = this.hero;
    if (h.action === 'gameover' || h.action === 'throw' || h.action === 'drift' || h.action === 'roll') return;
    const heroMinX = ARENA_LEFT + 32;
    const heroMaxX = ARENA_RIGHT - 32;
    const enemyMinX = ARENA_LEFT + 36;
    const enemyMaxX = ARENA_RIGHT - 36;

    for (const e of this.enemies) {
      if (e.dead || e.id === h.throwTargetId) continue;
      if (Math.abs(h.y - e.y) >= 88) continue;

      const minSep = 48 * e.scale;
      const rawDx = h.x - e.x;
      const absDx = Math.abs(rawDx);
      if (absDx >= minSep) continue;

      const side: 1 | -1 = rawDx === 0 ? (h.facing > 0 ? -1 : 1) : rawDx > 0 ? 1 : -1;
      const overlap = minSep - absDx;

      // Split separation evenly unless one fighter hits an arena wall
      let newHeroX = h.x + side * overlap * 0.5;
      let newEnemyX = e.x - side * overlap * 0.5;

      if (newEnemyX < enemyMinX) {
        const pushBack = enemyMinX - newEnemyX;
        newEnemyX = enemyMinX;
        newHeroX += pushBack;
      } else if (newEnemyX > enemyMaxX) {
        const pushBack = newEnemyX - enemyMaxX;
        newEnemyX = enemyMaxX;
        newHeroX -= pushBack;
      }

      if (newHeroX < heroMinX) {
        const pushBack = heroMinX - newHeroX;
        newHeroX = heroMinX;
        newEnemyX = Math.min(enemyMaxX, newEnemyX + pushBack);
      } else if (newHeroX > heroMaxX) {
        const pushBack = newHeroX - heroMaxX;
        newHeroX = heroMaxX;
        newEnemyX = Math.max(enemyMinX, newEnemyX - pushBack);
      }

      h.x = newHeroX;
      e.x = newEnemyX;

      if (h.vx * -side > 0) h.vx = 0;
      if (e.vx * side > 0) e.vx = 0;
    }

    // Keep living enemies from stacking on top of each other
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (a.dead) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (b.dead || Math.abs(a.y - b.y) >= 88) continue;
        const minSep = 24 * (a.scale + b.scale);
        const dx = b.x - a.x;
        if (Math.abs(dx) >= minSep) continue;
        const dir: 1 | -1 = dx >= 0 ? 1 : -1;
        const push = (minSep - Math.abs(dx)) * 0.5;
        a.x = Math.max(enemyMinX, Math.min(enemyMaxX, a.x - dir * push));
        b.x = Math.max(enemyMinX, Math.min(enemyMaxX, b.x + dir * push));
      }
    }
  }

  private updateHeroPose(dt: number) {
    const h = this.hero;
    const m = HERO_METRICS;

    // Update planted foot targets — zero-slip bipedal walk cycle + athletic martial base
    let walkLiftL = 0;
    let walkLiftR = 0;
    const evalWalkStride = (phase01: number, stride: number) => {
      const u = ((phase01 % 1) + 1) % 1;
      if (u < 0.5) {
        // Stance phase: foot stays locked at world X while body passes over it (0 ground slip!)
        return { offset: stride * (1 - 4 * u), lift: 0 };
      }
      // Swing phase: foot lifts in a smooth arc and steps forward
      const s = (u - 0.5) * 2;
      return {
        offset: -stride * Math.cos(s * Math.PI),
        lift: Math.sin(s * Math.PI) * 14,
      };
    };

    if (h.grounded) {
      const stanceWidth =
        h.action === 'drift'
          ? 40
          : h.action === 'combo' && h.currentMove === 'lunge_jab'
            ? 46
            : h.action === 'combo'
              ? 36
              : 34;
      const desiredL = h.x - h.facing * stanceWidth * 0.5;
      const desiredR = h.x + h.facing * stanceWidth * 0.5;
      if (h.action === 'drift') {
        h.plantedLeftX = desiredL - h.facing * 14;
        h.plantedRightX = desiredR + h.facing * 12;
      } else if (h.action === 'idle' && h.walkMix > 0.01) {
        const stride = 20;
        const wR = evalWalkStride(h.walkPhase, stride);
        const wL = evalWalkStride(h.walkPhase + 0.5, stride);
        const walkL = h.x + h.facing * wL.offset;
        const walkR = h.x + h.facing * wR.offset;
        h.plantedLeftX = desiredL + (walkL - desiredL) * h.walkMix;
        h.plantedRightX = desiredR + (walkR - desiredR) * h.walkMix;
        walkLiftL = wL.lift * h.walkMix;
        walkLiftR = wR.lift * h.walkMix;
      } else {
        const snapSpeed = Math.abs(h.vx) > 40 ? 18 : 13;
        h.plantedLeftX += (desiredL - h.plantedLeftX) * Math.min(1, dt * snapSpeed);
        h.plantedRightX += (desiredR - h.plantedRightX) * Math.min(1, dt * snapSpeed);
      }
    } else {
      h.plantedLeftX = h.x - h.facing * 20;
      h.plantedRightX = h.x + h.facing * 26;
    }

    // Helper for crisp center-of-mass somersault / dodge roll rotations!
    const updateScarfFromNeck = (neckPt: Vec2) => {
      const anchorX = neckPt.x - h.facing * 5;
      const anchorY = neckPt.y + 5;
      if (h.scarfPoints.length !== 6) {
        h.scarfPoints = Array.from({ length: 6 }, (_, i) => ({
          x: anchorX - h.facing * i * 8,
          y: anchorY + i * 2,
        }));
      } else {
        h.scarfPoints[0].x = anchorX;
        h.scarfPoints[0].y = anchorY;
        const segLen = 8.5;
        for (let i = 1; i < h.scarfPoints.length; i++) {
          const prev = h.scarfPoints[i - 1];
          const curr = h.scarfPoints[i];
          const breeze = Math.sin(this.time * 4.5 + i * 0.9) * 18 - h.facing * 36;
          curr.x += (-h.vx * 0.025 + breeze) * dt * 2.1;
          curr.y += (52 + Math.cos(this.time * 3.8 + i) * 10 - h.vy * 0.015) * dt * 2.1;
          const dx = curr.x - prev.x;
          const dy = curr.y - prev.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          curr.x = prev.x + (dx / dist) * segLen;
          curr.y = prev.y + (dy / dist) * segLen;
        }
      }
    };

    const rotPt = (cx: number, cy: number, lx: number, ly: number, ang: number): Vec2 => ({
      x: cx + lx * Math.cos(ang) - ly * Math.sin(ang),
      y: cy + lx * Math.sin(ang) + ly * Math.cos(ang),
    });

    // ---------------- 6-Frame Game Over Collapse Sequence ----------------
    if (h.action === 'gameover') {
      const f = h.facing;
      const p = Math.max(0, Math.min(1, h.gameOverTimer / 1.35));

      type GoFrame = {
        t: number;
        hip: [number, number];
        torso: number;
        lKnee: [number, number];
        lFoot: [number, number];
        rKnee: [number, number];
        rFoot: [number, number];
        lElbow: [number, number];
        lHand: [number, number];
        rElbow: [number, number];
        rHand: [number, number];
      };

      // Matches the 6-pose silhouette: Step -> Trip -> Stumble Back -> Pitch Forward -> Hands & Knee Crash -> Flat Face-Plant
      const frames: GoFrame[] = [
        {
          t: 0.0,
          hip: [0, -64],
          torso: 0.08,
          lKnee: [-12, -31],
          lFoot: [-22, 0],
          rKnee: [13, -32],
          rFoot: [20, 0],
          lElbow: [-10, -82],
          lHand: [-18, -56],
          rElbow: [12, -82],
          rHand: [22, -58],
        },
        {
          t: 0.16,
          hip: [6, -61],
          torso: 0.16,
          lKnee: [-10, -35],
          lFoot: [-30, -24],
          rKnee: [18, -31],
          rFoot: [16, 0],
          lElbow: [-8, -82],
          lHand: [-2, -62],
          rElbow: [16, -80],
          rHand: [24, -64],
        },
        {
          t: 0.34,
          hip: [10, -60],
          torso: -0.24,
          lKnee: [-8, -32],
          lFoot: [-28, -14],
          rKnee: [20, -30],
          rFoot: [12, 0],
          lElbow: [14, -84],
          lHand: [34, -96],
          rElbow: [22, -80],
          rHand: [42, -88],
        },
        {
          t: 0.54,
          hip: [14, -56],
          torso: 0.72,
          lKnee: [-4, -30],
          lFoot: [-22, 0],
          rKnee: [16, -30],
          rFoot: [4, 0],
          lElbow: [50, -68],
          lHand: [68, -52],
          rElbow: [46, -62],
          rHand: [66, -42],
        },
        {
          t: 0.74,
          hip: [22, -40],
          torso: 1.46,
          lKnee: [-4, -28],
          lFoot: [-34, -28],
          rKnee: [22, -14],
          rFoot: [4, -1],
          lElbow: [68, -22],
          lHand: [82, -2],
          rElbow: [62, -19],
          rHand: [74, -1],
        },
        {
          t: 0.94,
          hip: [28, -15],
          torso: Math.PI * 0.5,
          lKnee: [-10, -10],
          lFoot: [-16, -40],
          rKnee: [-6, -9],
          rFoot: [-12, -38],
          lElbow: [62, -18],
          lHand: [48, -9],
          rElbow: [59, -15],
          rHand: [45, -8],
        },
      ];

      let a = frames[frames.length - 1];
      let b = frames[frames.length - 1];
      let u = 0;
      if (p < frames[frames.length - 1].t) {
        for (let i = 0; i < frames.length - 1; i++) {
          if (p >= frames[i].t && p <= frames[i + 1].t) {
            a = frames[i];
            b = frames[i + 1];
            const rawU = (p - a.t) / Math.max(0.001, b.t - a.t);
            u = rawU * rawU * (3 - 2 * rawU);
            break;
          }
        }
      }

      const lerp = (x0: number, x1: number) => x0 + (x1 - x0) * u;
      const pt = (p0: [number, number], p1: [number, number]): Vec2 => ({
        x: h.x + f * lerp(p0[0], p1[0]),
        y: GROUND_Y + lerp(p0[1], p1[1]),
      });

      const hipPt = pt(a.hip, b.hip);
      const torsoAng = f * lerp(a.torso, b.torso);
      const neckPt: Vec2 = {
        x: hipPt.x + Math.sin(torsoAng) * m.torsoLen,
        y: Math.min(GROUND_Y - 11, hipPt.y - Math.cos(torsoAng) * m.torsoLen),
      };
      const lSh = { x: neckPt.x - f * 4, y: neckPt.y + 1 };
      const rSh = { x: neckPt.x + f * 4, y: neckPt.y + 2 };

      h.smoothTorsoAngle = torsoAng;
      h.smoothHipDrop = GROUND_Y - hipPt.y;
      updateScarfFromNeck(neckPt);

      h.pose = {
        hipX: hipPt.x,
        hipY: hipPt.y,
        torsoAngle: torsoAng,
        headAngle: f * (p > 0.85 ? 0.08 : 0.14),
        eyeLookX: f * 0.25,
        eyeLookY: 0.45,
        eyeNarrow: Math.min(0.95, 0.35 + p * 0.65),
        lShoulder: lSh,
        rShoulder: rSh,
        lElbow: pt(a.lElbow, b.lElbow),
        rElbow: pt(a.rElbow, b.rElbow),
        lHand: pt(a.lHand, b.lHand),
        rHand: pt(a.rHand, b.rHand),
        lKnee: pt(a.lKnee, b.lKnee),
        rKnee: pt(a.rKnee, b.rKnee),
        lFoot: pt(a.lFoot, b.lFoot),
        rFoot: pt(a.rFoot, b.rFoot),
        swordAngles: [f > 0 ? 0.12 : Math.PI - 0.12, f > 0 ? 0.12 : Math.PI - 0.12],
        gunAngles: [f > 0 ? 0.1 : Math.PI - 0.1, f > 0 ? 0.1 : Math.PI - 0.1],
      };
      return;
    }

    // 1. 6-FRAME TUCKED ACROBATIC DODGE FLIP (pure evasion around center of mass, no attack!)
    if (h.action === 'roll') {
      const p = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      const f = h.facing;
      const aimAngle = Math.atan2(this.mouseWorldY - (h.y - 72), this.mouseWorldX - h.x);

      if (p < 0.14) {
        // Frame 1: Deep crouch spring windup with arms swung back
        const cp = p / 0.14;
        const hipPt: Vec2 = { x: h.x - f * 4, y: GROUND_Y - (52 - cp * 6) };
        const torsoAng = f * (0.28 + cp * 0.16);
        const neckPt: Vec2 = {
          x: hipPt.x + Math.sin(torsoAng) * m.torsoLen,
          y: hipPt.y - Math.cos(torsoAng) * m.torsoLen,
        };
        const lSh = { x: neckPt.x - f * 6, y: neckPt.y + 3 };
        const rSh = { x: neckPt.x + f * 6, y: neckPt.y + 3 };
        const legL = solveTwoBoneIK(hipPt, { x: h.x - f * 10, y: GROUND_Y }, m.thighLen, m.shinLen, -f as 1 | -1);
        const legR = solveTwoBoneIK(hipPt, { x: h.x + f * 12, y: GROUND_Y }, m.thighLen, m.shinLen, -f as 1 | -1);
        const armL = solveTwoBoneIK(lSh, { x: hipPt.x - f * 32, y: hipPt.y - 2 }, m.upperArmLen, m.foreArmLen, f);
        const armR = solveTwoBoneIK(rSh, { x: hipPt.x - f * 24, y: hipPt.y + 5 }, m.upperArmLen, m.foreArmLen, f);
        h.smoothTorsoAngle = torsoAng;
        h.smoothHipDrop = GROUND_Y - hipPt.y;
        updateScarfFromNeck(neckPt);
        h.pose = {
          hipX: hipPt.x,
          hipY: hipPt.y,
          torsoAngle: torsoAng,
          headAngle: f * 0.12,
          eyeLookX: f * 0.5,
          eyeLookY: 0,
          eyeNarrow: 0.72,
          lShoulder: lSh,
          rShoulder: rSh,
          lElbow: armL.mid,
          rElbow: armR.mid,
          lHand: armL.end,
          rHand: armR.end,
          lKnee: legL.mid,
          rKnee: legR.mid,
          lFoot: legL.end,
          rFoot: legR.end,
          swordAngles: [f > 0 ? Math.PI * 0.85 : 0.45, f > 0 ? Math.PI * 0.85 : 0.45],
          gunAngles: [aimAngle, aimAngle],
        };
        return;
      } else if (p < 0.28) {
        // Frame 2: Explosive leaping arch, arms extended & shins folded back
        const lp = (p - 0.14) / 0.14;
        const hipPt: Vec2 = { x: h.x, y: h.y - 52 };
        const torsoAng = f * (0.56 + lp * 0.12);
        const neckPt: Vec2 = {
          x: hipPt.x + Math.sin(torsoAng) * m.torsoLen,
          y: hipPt.y - Math.cos(torsoAng) * m.torsoLen,
        };
        const lSh = { x: neckPt.x - f * 5, y: neckPt.y + 3 };
        const rSh = { x: neckPt.x + f * 5, y: neckPt.y + 3 };
        const lKnee = { x: hipPt.x - f * 4, y: hipPt.y + 32 };
        const rKnee = { x: hipPt.x + f * 8, y: hipPt.y + 30 };
        const lFoot = { x: lKnee.x - f * 26, y: lKnee.y - 4 };
        const rFoot = { x: rKnee.x - f * 22, y: rKnee.y + 4 };
        const armL = solveTwoBoneIK(lSh, { x: lSh.x + f * 38, y: lSh.y - 4 }, m.upperArmLen, m.foreArmLen, f);
        const armR = solveTwoBoneIK(rSh, { x: rSh.x + f * 44, y: rSh.y + 6 }, m.upperArmLen, m.foreArmLen, f);
        h.smoothTorsoAngle = torsoAng;
        h.smoothHipDrop = 52;
        updateScarfFromNeck(neckPt);
        h.pose = {
          hipX: hipPt.x,
          hipY: hipPt.y,
          torsoAngle: torsoAng,
          headAngle: 0,
          eyeLookX: f * 0.5,
          eyeLookY: 0.1,
          eyeNarrow: 0.78,
          lShoulder: lSh,
          rShoulder: rSh,
          lElbow: armL.mid,
          rElbow: armR.mid,
          lHand: armL.end,
          rHand: armR.end,
          lKnee,
          rKnee,
          lFoot,
          rFoot,
          swordAngles: [f > 0 ? -0.3 : Math.PI + 0.3, f > 0 ? -0.2 : Math.PI + 0.2],
          gunAngles: [aimAngle, aimAngle],
        };
        return;
      } else if (p < 0.72) {
        // Frames 3 & 4: Tight mid-air tucked somersault around body's center of mass
        const sp = (p - 0.28) / 0.44;
        const cx = h.x;
        const cy = h.y - 54;
        const theta = f * (0.72 + sp * (Math.PI * 1.65 - 0.72));
        const hipPt = rotPt(cx, cy, -f * 4, 15, theta);
        const neckPt = rotPt(cx, cy, -f * 2, -22, theta);
        const lSh = rotPt(cx, cy, -f * 6, -20, theta);
        const rSh = rotPt(cx, cy, f * 5, -20, theta);
        const lKnee = rotPt(cx, cy, f * 20, 1, theta);
        const rKnee = rotPt(cx, cy, f * 24, 5, theta);
        const lFoot = rotPt(cx, cy, f * 6, 22, theta);
        const rFoot = rotPt(cx, cy, f * 10, 24, theta);
        const lElbow = rotPt(cx, cy, f * 14, -7, theta);
        const rElbow = rotPt(cx, cy, f * 17, -4, theta);
        const lHand = rotPt(cx, cy, f * 19, 4, theta);
        const rHand = rotPt(cx, cy, f * 22, 7, theta);

        h.smoothTorsoAngle = theta;
        h.smoothHipDrop = h.y - hipPt.y;
        updateScarfFromNeck(neckPt);
        h.pose = {
          hipX: hipPt.x,
          hipY: hipPt.y,
          torsoAngle: theta,
          headAngle: 0,
          eyeLookX: f * 0.4,
          eyeLookY: 0,
          eyeNarrow: 0.8,
          lShoulder: lSh,
          rShoulder: rSh,
          lElbow,
          rElbow,
          lHand,
          rHand,
          lKnee,
          rKnee,
          lFoot,
          rFoot,
          swordAngles: [theta + (f > 0 ? 0.5 : -0.5), theta + (f > 0 ? 0.5 : -0.5)],
          gunAngles: [aimAngle, aimAngle],
        };
        return;
      } else if (p < 0.84) {
        // Frame 5: Unfurling upright while descending toward ground
        const up = (p - 0.72) / 0.12;
        const cx = h.x;
        const cy = h.y - 52;
        const theta = f * (Math.PI * 1.65 + up * (Math.PI * 2.04 - Math.PI * 1.65));
        const hipPt = rotPt(cx, cy, -f * 4, 15, theta);
        const neckPt = rotPt(cx, cy, -f * 1, -24, theta);
        const lSh = rotPt(cx, cy, -f * 6, -21, theta);
        const rSh = rotPt(cx, cy, f * 6, -21, theta);
        const lKnee = rotPt(cx, cy, f * 18, 12, theta);
        const rKnee = rotPt(cx, cy, f * 22, 16, theta);
        const lFoot = rotPt(cx, cy, f * 12, 34, theta);
        const rFoot = rotPt(cx, cy, f * 16, 36, theta);
        const lElbow = rotPt(cx, cy, f * 10, -4, theta);
        const rElbow = rotPt(cx, cy, f * 14, -2, theta);
        const lHand = rotPt(cx, cy, f * 20, 6, theta);
        const rHand = rotPt(cx, cy, f * 24, 9, theta);

        h.smoothTorsoAngle = theta;
        h.smoothHipDrop = h.y - hipPt.y;
        updateScarfFromNeck(neckPt);
        h.pose = {
          hipX: hipPt.x,
          hipY: hipPt.y,
          torsoAngle: theta,
          headAngle: 0,
          eyeLookX: f * 0.45,
          eyeLookY: 0.2,
          eyeNarrow: 0.75,
          lShoulder: lSh,
          rShoulder: rSh,
          lElbow,
          rElbow,
          lHand,
          rHand,
          lKnee,
          rKnee,
          lFoot,
          rFoot,
          swordAngles: [f > 0 ? -0.9 : Math.PI + 0.9, f > 0 ? -0.9 : Math.PI + 0.9],
          gunAngles: [aimAngle, aimAngle],
        };
        return;
      } else {
        // Frame 6: Cushioned athletic recovery landing into ready guard
        const lp = (p - 0.84) / 0.16;
        const hipPt: Vec2 = { x: h.x - f * 2, y: GROUND_Y - (52 + lp * 12) };
        const torsoAng = f * (0.32 - lp * 0.18);
        const neckPt: Vec2 = {
          x: hipPt.x + Math.sin(torsoAng) * m.torsoLen,
          y: hipPt.y - Math.cos(torsoAng) * m.torsoLen,
        };
        const lSh = { x: neckPt.x - f * 7, y: neckPt.y + 3 };
        const rSh = { x: neckPt.x + f * 7, y: neckPt.y + 3 };
        const legL = solveTwoBoneIK(hipPt, { x: h.x - f * 15, y: GROUND_Y }, m.thighLen, m.shinLen, -f as 1 | -1);
        const legR = solveTwoBoneIK(hipPt, { x: h.x + f * 18, y: GROUND_Y }, m.thighLen, m.shinLen, -f as 1 | -1);
        const armL = solveTwoBoneIK(lSh, { x: lSh.x + f * 12, y: lSh.y - 12 }, m.upperArmLen, m.foreArmLen, f);
        const armR = solveTwoBoneIK(rSh, { x: rSh.x + f * 22, y: rSh.y - 10 }, m.upperArmLen, m.foreArmLen, f);
        h.smoothTorsoAngle = torsoAng;
        h.smoothHipDrop = GROUND_Y - hipPt.y;
        updateScarfFromNeck(neckPt);
        h.pose = {
          hipX: hipPt.x,
          hipY: hipPt.y,
          torsoAngle: torsoAng,
          headAngle: f * 0.12,
          eyeLookX: f * 0.45,
          eyeLookY: 0,
          eyeNarrow: 0.55,
          lShoulder: lSh,
          rShoulder: rSh,
          lElbow: armL.mid,
          rElbow: armR.mid,
          lHand: armL.end,
          rHand: armR.end,
          lKnee: legL.mid,
          rKnee: legR.mid,
          lFoot: legL.end,
          rFoot: legR.end,
          swordAngles: [f > 0 ? -0.35 : Math.PI + 0.35, f > 0 ? -0.35 : Math.PI + 0.35],
          gunAngles: [aimAngle, aimAngle],
        };
        return;
      }
    }

    // Detect nearest living enemy overhead so the fighting stance naturally tracks & strikes UPWARD!
    let topEnemy: EnemyEntity | null = null;
    let topEnemyDist = 360;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.abs(e.x - h.x);
      if (d < topEnemyDist) {
        topEnemyDist = d;
        topEnemy = e;
      }
    }
    const enemyAbove =
      topEnemy && h.action !== 'throw' && h.action !== 'drift'
        ? Math.max(0, Math.min(1, ((h.y - 68) - (topEnemy.y - 68)) / 140))
        : 0;
    const aimLiftY = -enemyAbove * 42;

    // Full leg length = 73; hipDrop ~65.5 gives a clean, natural athletic SLIGHT knee bend!
    let targetTorsoAngle = h.facing * 0.1;
    let targetHipDrop = 65.5;
    let targetHipShiftX = -h.facing * 3;
    let eyeNarrow = 0.25;
    // Natural 45-degree diagonal top-forward sword guard (exact midpoint between +X forward and -Y top axis!)
    const diagSword = h.facing > 0 ? -Math.PI * 0.25 : Math.PI + Math.PI * 0.25;
    let swordL = diagSword;
    let swordR = diagSword;
    let instantSpin = false;

    if (h.action === 'idle') {
      const breath = Math.sin(this.time * 3.1) * 1.4;
      const walkBounce = h.walkMix * (1 - Math.abs(Math.cos(h.walkPhase * Math.PI * 2))) * 2.6;
      const walkLean = h.facing * h.walkMix * 0.08 * Math.sign(h.vx * h.facing || 1);
      const cursorLean = Math.max(-0.1, Math.min(0.1, (this.mouseWorldX - h.x) / 720));
      const rawLean = h.facing * 0.12 + cursorLean * 0.3 + walkLean;
      targetTorsoAngle = h.facing > 0 ? Math.max(0.06, rawLean) : Math.min(-0.06, rawLean);
      targetHipDrop = 64.5 + breath + walkBounce;
      targetHipShiftX = -h.facing * (3 - h.walkMix * 2);
      const sway = Math.sin(this.time * 2.4) * 0.025;
      swordL = h.facing > 0 ? -Math.PI * 0.25 + sway : Math.PI + Math.PI * 0.25 - sway;
      swordR = swordL;
    } else if (h.action === 'drift') {
      targetTorsoAngle = h.facing * 0.56;
      targetHipDrop = 62;
      targetHipShiftX = h.facing * 6;
      eyeNarrow = 0.72;
      swordL = h.facing > 0 ? -Math.PI * 0.18 : Math.PI + Math.PI * 0.18;
      swordR = h.facing > 0 ? -Math.PI * 0.2 : Math.PI + Math.PI * 0.2;
    } else if (h.action === 'iaido_charge') {
      targetTorsoAngle = h.facing * 0.42;
      targetHipDrop = 61;
      targetHipShiftX = -h.facing * 4;
      eyeNarrow = 0.9;
      swordL = h.facing > 0 ? -0.15 : Math.PI + 0.15;
      swordR = h.facing > 0 ? -0.15 : Math.PI + 0.15;
    } else if (h.action === 'iaido_slash') {
      targetTorsoAngle = h.facing * 0.56;
      targetHipDrop = 63;
      targetHipShiftX = h.facing * 6;
      eyeNarrow = 0.92;
      swordR = h.facing > 0 ? -0.12 : Math.PI + 0.12;
      swordL = h.facing > 0 ? Math.PI : 0;
    } else if (h.action === 'plunge') {
      targetTorsoAngle = h.facing * 0.34;
      targetHipDrop = 62;
      targetHipShiftX = 0;
      swordR = Math.PI * 0.5;
      swordL = Math.PI * 0.5;
    } else if (h.action === 'leap') {
      targetTorsoAngle = h.facing * 0.12;
      targetHipDrop = 65;
      targetHipShiftX = 0;
      eyeNarrow = 0.62;
    } else if (h.action === 'combo') {
      const p = h.actionTimer / Math.max(0.01, h.actionDuration);
      const punchCurve =
        p < 0.28
          ? Math.sin((p / 0.28) * Math.PI * 0.5)
          : Math.cos(((p - 0.28) / 0.72) * Math.PI * 0.5);
      // Ground-up kinetic chain curve: zero wind-up, loose travel -> explosive final 15% snap -> instant same-line recoil
      const evalChain = (t: number, start: number, peak: number, snapWeight = 0.58): number => {
        if (t <= start) return 0;
        if (t < peak) {
          const u = Math.min(1, (t - start) / Math.max(0.01, peak - start));
          return u * (1 - snapWeight) + Math.pow(u, 3.8) * snapWeight;
        }
        const r = Math.min(1, (t - peak) / Math.max(0.01, 1 - peak));
        return Math.max(0, 1 - Math.pow(r, 0.72));
      };
      const whip = Math.sin(Math.min(1, p * 1.45) * Math.PI);
      const mv = h.currentMove;
      eyeNarrow = 0.82;
      targetHipShiftX = h.facing * (whip * 4);

      if (mv === 'jab_l') {
        const hipDrive = evalChain(p, 0.03, 0.20, 0.42);
        targetTorsoAngle = h.facing * (0.08 + hipDrive * 0.06);
        targetHipDrop = 64.5 - hipDrive * 1.0;
        targetHipShiftX = h.facing * (hipDrive * 4.5);
      } else if (mv === 'cross_r') {
        const hipDrive = evalChain(p, 0.03, 0.22, 0.46);
        targetTorsoAngle = h.facing * (0.11 + hipDrive * 0.23);
        targetHipDrop = 63.0 - hipDrive * 2.2;
        targetHipShiftX = h.facing * (hipDrive * 7.5);
      } else if (mv === 'hook_l') {
        const hipDrive = evalChain(p, 0.03, 0.23, 0.45);
        targetTorsoAngle = h.facing * (0.08 + hipDrive * 0.13);
        targetHipDrop = 63.5 - hipDrive * 1.4;
        targetHipShiftX = h.facing * (hipDrive * 5.0);
      } else if (mv === 'uppercut_r') {
        const hipDrive = evalChain(p, 0.03, 0.28, 0.48);
        targetTorsoAngle = h.facing * (0.10 - hipDrive * 0.08);
        targetHipDrop = 63.5 + hipDrive * 4.2;
        targetHipShiftX = h.facing * (1.5 + hipDrive * 5.0);
      } else if (mv === 'lunge_jab') {
        // Step-in Overhand / Body-Head Thrust
        targetTorsoAngle = h.facing * (0.2 + punchCurve * 0.26);
        targetHipDrop = 58.5;
        targetHipShiftX = h.facing * (4 + punchCurve * 7);
      } else if (mv === 'double_palm' || mv === 'chong') {
        targetTorsoAngle = h.facing * (0.18 + whip * 0.26);
        targetHipDrop = 65;
      } else if (mv === 'both_side') {
        // Simultaneous Front Punch/Thrust + Rear High Side Kick balance lean!
        targetTorsoAngle = h.facing * (0.24 + whip * 0.28);
        targetHipDrop = 69;
        swordR = h.facing > 0 ? 0.0 : Math.PI;
      } else if (mv === 'lianhuan') {
        targetTorsoAngle = h.facing * 0.24;
        targetHipDrop = 66;
      } else if (mv === 'uppercut_ko') {
        // R3C4: Rising Dragon Uppercut!
        targetTorsoAngle = h.facing * 0.14;
        targetHipDrop = 65;
        targetHipShiftX = h.facing * 3;
      } else if (mv === 'flying_knee') {
        // R2C3: Jumping Flying Knee
        targetTorsoAngle = h.facing * 0.12;
        targetHipDrop = 62;
      } else if (mv === 'flying_side_kick') {
        // R2C4: Jumping Horizontal Flying Side Kick
        targetTorsoAngle = -h.facing * 0.36;
        targetHipDrop = 58;
      } else if (mv === 'dropkick') {
        // R3C2: Horizontal Mid-Air Double Dropkick!
        targetTorsoAngle = -h.facing * (0.9 + whip * 0.24);
        targetHipDrop = 50;
        instantSpin = true;
      } else if (mv === 'pi') {
        targetTorsoAngle = h.facing * (p < 0.25 ? -0.14 : 0.38);
        targetHipDrop = 70;
      } else if (mv === 'pao') {
        targetTorsoAngle = h.facing * (p < 0.2 ? -0.18 : 0.44);
        targetHipDrop = 70;
      } else if (mv === 'zuan') {
        targetTorsoAngle = h.facing * (p < 0.25 ? 0.28 : -0.16);
        targetHipDrop = p < 0.25 ? 58 : 72;
      } else if (mv === 'zhang') {
        targetTorsoAngle = h.facing * (0.22 + whip * 0.28);
        targetHipDrop = 70;
      } else if (mv === 'teep' || mv === 'chasse' || mv === 'tantui') {
        // R1C4: Lean torso back smoothly to counter straight kicking leg!
        targetTorsoAngle = -h.facing * (0.16 + whip * 0.32);
        targetHipDrop = 69;
      } else if (mv === 'calf') {
        // R3C3: Quick snap kick
        targetTorsoAngle = -h.facing * (0.08 + whip * 0.16);
        targetHipDrop = 68;
      } else if (mv === 'roundhouse') {
        // R2C1: High Roundhouse
        targetTorsoAngle = -h.facing * (0.16 + whip * 0.32);
        targetHipDrop = 70;
      } else if (mv === 'axe') {
        targetTorsoAngle = -h.facing * (p < 0.45 ? 0.28 : -0.2);
        targetHipDrop = 70;
      } else if (mv === 'meialua') {
        targetTorsoAngle = -h.facing * (0.2 + whip * 0.36);
        targetHipDrop = 70;
      } else if (mv === 'sweep' || mv === 'ashiwaza') {
        // R2C2: Low drop sit-sweep leaning back onto rear bracing arm!
        targetTorsoAngle = -h.facing * (0.25 + whip * 0.22);
        targetHipDrop = 38;
      } else if (mv === 'tornado') {
        targetTorsoAngle = p * Math.PI * 2 * h.facing;
        targetHipDrop = 66;
        instantSpin = true;
      } else if (mv === 'whirlwind') {
        targetTorsoAngle = p * Math.PI * 2 * h.facing;
        targetHipDrop = 68;
        swordR = targetTorsoAngle;
        instantSpin = true;
      } else if (mv === 'thrust') {
        targetTorsoAngle = h.facing * (p < 0.22 ? -0.06 : 0.44);
        targetHipDrop = 69;
        swordR = h.facing > 0 ? 0.0 : Math.PI;
      } else if (mv === 'sabre') {
        targetTorsoAngle = h.facing * (p < 0.24 ? -0.18 : 0.32);
        targetHipDrop = 70;
        const swingAng = p < 0.24 ? 0.95 : -0.95 + Math.min(1, (p - 0.24) / 0.52) * 0.2;
        swordR = h.facing > 0 ? swingAng : Math.PI - swingAng;
      } else if (mv === 'hybrid') {
        targetTorsoAngle = h.facing * (p < 0.22 ? -0.14 : 0.36);
        targetHipDrop = 70;
        const swingAng = p < 0.22 ? -1.1 : 0.28;
        swordR = h.facing > 0 ? swingAng : Math.PI - swingAng;
      } else if (mv === 'overhead') {
        targetTorsoAngle = h.facing * (p < 0.34 ? -0.2 : 0.48);
        targetHipDrop = 70;
        const swingAng = p < 0.34 ? -1.95 : 0.55;
        swordR = h.facing > 0 ? swingAng : Math.PI - swingAng;
      } else if (mv === 'riposte') {
        targetTorsoAngle = h.facing * 0.42;
        targetHipDrop = 69;
        swordR = h.facing > 0 ? -0.2 + whip * 1.4 : Math.PI + 0.2 - whip * 1.4;
      } else {
        targetTorsoAngle = h.facing * (0.24 + whip * 0.28);
        targetHipDrop = 70;
        swordR = h.facing > 0 ? -0.9 + whip * 1.85 : Math.PI + 0.9 - whip * 1.85;
      }
    } else if (h.action === 'parry') {
      targetTorsoAngle = -h.facing * 0.22;
      targetHipDrop = 67;
      targetHipShiftX = -h.facing * 7;
      eyeNarrow = 0.68;
      swordL = h.facing > 0 ? -Math.PI * 0.45 : Math.PI * 1.45;
      swordR = h.facing > 0 ? -Math.PI * 0.38 : Math.PI * 1.38;
    } else if (h.action === 'superman') {
      targetTorsoAngle = h.facing * 1.32;
      targetHipDrop = 48;
      targetHipShiftX = h.facing * 8;
      eyeNarrow = 0.9;
    } else if (h.action === 'backflip') {
      targetTorsoAngle = h.backflipAngle;
      targetHipDrop = 63;
      targetHipShiftX = 0;
      eyeNarrow = 0.6;
      instantSpin = true;
    } else if (h.action === 'beam') {
      targetTorsoAngle = h.facing * 0.22;
      targetHipDrop = 70;
      targetHipShiftX = -h.facing * 4;
      eyeNarrow = 0.85;
    } else if (h.action === 'throw') {
      const p = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      eyeNarrow = 0.94;
      if (p < 0.16) {
        targetTorsoAngle = h.facing * 0.3;
        targetHipDrop = 55;
        targetHipShiftX = h.facing * 5;
        swordR = h.facing > 0 ? -Math.PI * 0.25 : Math.PI + Math.PI * 0.25;
      } else if (p < 0.54) {
        targetTorsoAngle = -h.facing * 0.14;
        targetHipDrop = 64;
        targetHipShiftX = 0;
        swordR = h.facing > 0 ? -Math.PI * 0.32 : Math.PI + Math.PI * 0.32;
      } else if (p < 0.64) {
        targetTorsoAngle = -h.facing * 0.24;
        targetHipDrop = 61;
        targetHipShiftX = -h.facing * 3;
        swordR = h.facing > 0 ? -Math.PI * 0.42 : Math.PI + Math.PI * 0.42;
      } else if (p < 0.8) {
        targetTorsoAngle = h.facing * 0.56;
        targetHipDrop = 62;
        targetHipShiftX = h.facing * 5;
        swordR = h.facing > 0 ? 0.92 : Math.PI - 0.92;
      } else {
        targetTorsoAngle = h.facing * 0.16;
        targetHipDrop = 63;
        targetHipShiftX = 0;
        swordR = h.facing > 0 ? -Math.PI * 0.25 : Math.PI + Math.PI * 0.25;
      }
    }

    // Open chest & tilt torso slightly upward when fighting an enemy above!
    if (enemyAbove > 0.06 && !instantSpin) {
      targetTorsoAngle -= h.facing * enemyAbove * 0.22;
      if (h.activeStyle === 'sword' && h.action !== 'plunge') {
        swordR += h.facing > 0 ? -enemyAbove * 0.52 : enemyAbove * 0.52;
      }
    }

    // Landing knee-compression cushion ONLY when landing from a jump!
    const isLandingCushion = h.grounded && h.landingCushionTimer > 0;
    if (isLandingCushion) {
      const lp = h.landingCushionTimer / 0.16;
      targetHipDrop -= Math.sin(lp * Math.PI) * 14;
    }

    if (instantSpin) {
      h.smoothTorsoAngle = targetTorsoAngle;
    } else {
      const blend = Math.min(1, dt * (h.action === 'combo' ? 28 : 16));
      h.smoothTorsoAngle += (targetTorsoAngle - h.smoothTorsoAngle) * blend;
    }
    const posBlend = Math.min(1, dt * (h.action === 'combo' ? 26 : 16));
    h.smoothHipDrop += (targetHipDrop - h.smoothHipDrop) * posBlend;
    h.smoothHipShiftX += (targetHipShiftX - h.smoothHipShiftX) * posBlend;

    const torsoAngle = h.smoothTorsoAngle;
    const hipDrop = h.smoothHipDrop;

    const hip: Vec2 = { x: h.x + h.smoothHipShiftX, y: h.y - hipDrop };
    const neck: Vec2 = {
      x: hip.x + Math.sin(torsoAngle) * m.torsoLen,
      y: hip.y - Math.cos(torsoAngle) * m.torsoLen,
    };

    const kickP = h.action === 'combo' ? h.actionTimer / Math.max(0.01, h.actionDuration) : 0;
    const kickExt = Math.sin(Math.min(1, kickP * 1.45) * Math.PI);
    const legLen = m.thighLen + m.shinLen; // 73px straight leg!

    // Ground-up kinetic chain: push off the ball of the rear/lead foot before hip rotation
    let boxFootLiftL = 0;
    let boxFootLiftR = 0;
    if (h.grounded && h.action === 'combo') {
      const pFoot = h.actionTimer / Math.max(0.01, h.actionDuration);
      const footChain = (peak: number) => {
        if (pFoot < peak) {
          const u = Math.min(1, pFoot / Math.max(0.01, peak));
          return u * 0.65 + Math.pow(u, 2.2) * 0.35;
        }
        const r = Math.min(1, (pFoot - peak) / Math.max(0.01, 1 - peak));
        return Math.max(0, 1 - Math.pow(r, 0.72));
      };
      if (h.currentMove === 'jab_l') boxFootLiftR = footChain(0.17) * 3.5;
      else if (h.currentMove === 'cross_r') boxFootLiftR = footChain(0.18) * 5.2;
      else if (h.currentMove === 'hook_l') boxFootLiftL = footChain(0.19) * 4.2;
      else if (h.currentMove === 'uppercut_r') boxFootLiftR = footChain(0.24) * 5.0;
    }

    let footLTarget: Vec2 = !h.grounded
      ? h.action === 'superman'
        ? { x: hip.x - h.facing * 62, y: hip.y + 18 }
        : h.action === 'throw' && !h.throwReleased
          ? { x: hip.x - h.facing * 18, y: hip.y + 58 }
          : h.action === 'throw'
            ? { x: hip.x - h.facing * 16, y: hip.y + 62 }
            : h.action === 'combo' && h.currentMove === 'dropkick'
              ? { x: hip.x + h.facing * 68, y: hip.y - 4 } // R3C2: twin straight dropkick legs!
              : h.action === 'combo' && h.currentMove === 'flying_side_kick'
                ? { x: hip.x - h.facing * 24, y: hip.y + 24 } // R2C4: bottom leg folded neatly under hip
                : { x: hip.x - h.facing * 20, y: hip.y + 56 }
      : { x: h.plantedLeftX, y: GROUND_Y - walkLiftL - boxFootLiftL };

    let footRTarget: Vec2 = !h.grounded
      ? h.action === 'superman'
        ? { x: hip.x - h.facing * 52, y: hip.y + 8 }
        : h.action === 'throw' && !h.throwReleased
          ? { x: hip.x + h.facing * 20, y: hip.y + 44 }
          : h.action === 'throw'
            ? { x: hip.x + h.facing * 20, y: hip.y + 60 }
            : h.action === 'combo' && h.currentMove === 'tornado'
              ? { x: hip.x + h.facing * 68, y: hip.y - 16 }
              : h.action === 'combo' && (h.currentMove === 'flying_side_kick' || h.currentMove === 'dropkick')
                ? { x: hip.x + h.facing * 70, y: hip.y - 10 } // R2C4 / R3C2 straight flying kick!
                : h.action === 'combo' && (h.currentMove === 'uppercut_ko' || h.currentMove === 'flying_knee')
                  ? { x: hip.x + h.facing * 12, y: hip.y + 28 } // R2C3 / R3C4 tucked high knee!
                  : h.action === 'leap'
                    ? { x: hip.x + h.facing * 42, y: hip.y + 46 }
                    : { x: hip.x + h.facing * 26, y: hip.y + 60 }
      : { x: h.plantedRightX, y: GROUND_Y - walkLiftR - boxFootLiftR };

    // Straight kicking leg trajectories for grounded kicks & sweeps
    if (h.grounded && h.action === 'combo') {
      const mv = h.currentMove;
      const kickLiftY = -enemyAbove * 40;
      if (mv === 'teep' || mv === 'chasse' || mv === 'tantui') {
        footRTarget = { x: hip.x + h.facing * (28 + kickExt * 46), y: hip.y + 4 - kickExt * 20 + kickLiftY };
      } else if (mv === 'calf') {
        footRTarget = { x: hip.x + h.facing * (22 + kickExt * 48), y: GROUND_Y - kickExt * 22 + kickLiftY * 0.6 };
      } else if (mv === 'roundhouse') {
        footRTarget = { x: hip.x + h.facing * (20 + kickExt * 52), y: hip.y + 6 - kickExt * 34 + kickLiftY };
      } else if (mv === 'axe') {
        const ang = kickP < 0.45 ? -Math.PI * 0.42 : Math.PI * 0.08 - enemyAbove * 0.45;
        footRTarget = { x: hip.x + h.facing * Math.cos(ang) * legLen, y: hip.y + Math.sin(ang) * legLen };
      } else if (mv === 'meialua') {
        const arc = -Math.PI * (0.45 + enemyAbove * 0.12) * kickExt;
        footRTarget = { x: hip.x + h.facing * Math.cos(arc) * legLen, y: hip.y + Math.sin(arc) * legLen };
      } else if (mv === 'sweep' || mv === 'ashiwaza') {
        footLTarget = { x: h.x - h.facing * 8, y: GROUND_Y };
        footRTarget = { x: hip.x + h.facing * (22 + kickExt * 50), y: GROUND_Y - 6 };
      } else if (mv === 'both_side') {
        footLTarget = { x: h.x + h.facing * 4, y: GROUND_Y };
        footRTarget = {
          x: hip.x - h.facing * (24 + kickExt * 50),
          y: hip.y - 2 - kickExt * 24 + kickLiftY * 0.5,
        };
      }
    }

    const kneeBendDir: 1 | -1 = h.facing > 0 ? -1 : 1;
    const solveStraightLeg = (root: Vec2, target: Vec2): { mid: Vec2; end: Vec2 } => {
      const dx = target.x - root.x;
      const dy = target.y - root.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const clamped = Math.min(legLen, dist);
      const ex = root.x + (dx / dist) * clamped;
      const ey = root.y + (dy / dist) * clamped;
      const ratio = m.thighLen / legLen;
      return {
        mid: { x: root.x + (ex - root.x) * ratio, y: root.y + (ey - root.y) * ratio },
        end: { x: ex, y: ey },
      };
    };

    const isKickingR =
      (h.grounded &&
        h.action === 'combo' &&
        ['teep', 'chasse', 'tantui', 'calf', 'roundhouse', 'axe', 'meialua', 'sweep', 'ashiwaza', 'both_side'].includes(h.currentMove)) ||
      (h.action === 'combo' &&
        ['tornado', 'flying_side_kick', 'dropkick'].includes(h.currentMove));
    const isKickingL = h.action === 'combo' && h.currentMove === 'dropkick';

    let ikL = isKickingL
      ? solveStraightLeg(hip, footLTarget)
      : solveTwoBoneIK(hip, footLTarget, m.thighLen, m.shinLen, kneeBendDir);
    let ikR = isKickingR
      ? solveStraightLeg(hip, footRTarget)
      : solveTwoBoneIK(hip, footRTarget, m.thighLen, m.shinLen, kneeBendDir);

    // Explicit knee-drive override for Rising Dragon Uppercut (R3C4) & Flying Knee (R2C3)!
    if (h.action === 'combo' && (h.currentMove === 'uppercut_ko' || h.currentMove === 'flying_knee')) {
      const kneePos = { x: hip.x + h.facing * 28, y: hip.y - 12 };
      const footTuck = { x: kneePos.x - h.facing * 10, y: kneePos.y + 34 };
      ikR = { mid: kneePos, end: footTuck };
    } else if (h.action === 'combo' && h.currentMove === 'flying_side_kick') {
      // R2C4: Bottom leg folded neatly forward-knee, foot tucked behind!
      const kneeFold = { x: hip.x + h.facing * 20, y: hip.y + 20 };
      ikL = { mid: kneeFold, end: { x: kneeFold.x - h.facing * 28, y: kneeFold.y + 6 } };
    }

    // Natural boxing shoulder twist trailing hip drive inside the kinetic chain
    let shoulderTwist = 0;
    if (h.action === 'combo') {
      const p = h.actionTimer / Math.max(0.01, h.actionDuration);
      const evalChain = (t: number, start: number, peak: number, snapWeight = 0.52): number => {
        if (t <= start) return 0;
        if (t < peak) {
          const u = Math.min(1, (t - start) / Math.max(0.01, peak - start));
          return u * (1 - snapWeight) + Math.pow(u, 3.4) * snapWeight;
        }
        const r = Math.min(1, (t - peak) / Math.max(0.01, 1 - peak));
        return Math.max(0, 1 - Math.pow(r, 0.72));
      };
      const punchCurve =
        p < 0.28
          ? Math.sin((p / 0.28) * Math.PI * 0.5)
          : Math.cos(((p - 0.28) / 0.72) * Math.PI * 0.5);
      if (h.currentMove === 'jab_l') shoulderTwist = evalChain(p, 0.06, 0.22, 0.50) * 1.05;
      else if (h.currentMove === 'cross_r') shoulderTwist = -evalChain(p, 0.06, 0.24, 0.54) * 1.28;
      else if (h.currentMove === 'hook_l') shoulderTwist = evalChain(p, 0.06, 0.25, 0.52) * 1.18;
      else if (h.currentMove === 'uppercut_r') shoulderTwist = -evalChain(p, 0.06, 0.30, 0.54) * 1.16;
      else if (h.currentMove === 'lunge_jab') shoulderTwist = -punchCurve * 1.05;
      else if (h.currentMove === 'lianhuan') shoulderTwist = -Math.sin(p * Math.PI * 6) * 0.85;
      else if (h.currentMove === 'uppercut_ko') shoulderTwist = -0.8;
    }
    const lShoulder = {
      x: neck.x - h.facing * (7.5 - shoulderTwist * 9.5),
      y: neck.y + 3 + Math.abs(shoulderTwist) * 1.2,
    };
    const rShoulder = {
      x: neck.x + h.facing * (7.5 - shoulderTwist * 8.5),
      y: neck.y + 3 + Math.abs(shoulderTwist) * 1.2,
    };

    let lHandTarget: Vec2 = { x: lShoulder.x + h.facing * 12, y: lShoulder.y - 11 };
    let rHandTarget: Vec2 = { x: rShoulder.x + h.facing * 20, y: rShoulder.y - 10 };

    if (h.action === 'idle') {
      if (h.activeStyle === 'sword') {
        const floatY = Math.sin(this.time * 3.1) * 1.8;
        rHandTarget = { x: rShoulder.x + h.facing * 24, y: rShoulder.y + 11 + floatY };
        lHandTarget = { x: lShoulder.x + h.facing * 14, y: lShoulder.y + 4 + floatY };
      } else if (h.activeStyle === 'gun') {
        const aimDx = h.facing * Math.max(60, Math.abs(this.mouseWorldX - rShoulder.x));
        const aimDy = Math.max(-180, Math.min(45, this.mouseWorldY - rShoulder.y));
        const aimAngle = Math.atan2(aimDy, aimDx);
        rHandTarget = { x: rShoulder.x + Math.cos(aimAngle) * 44, y: rShoulder.y + Math.sin(aimAngle) * 44 };
        lHandTarget = { x: lShoulder.x + Math.cos(aimAngle) * 34, y: lShoulder.y + Math.sin(aimAngle) * 34 + 6 };
      } else {
        // Athletic Boxer Guard: fluid figure-8 weave + opposite-phase walk pump
        const breath = Math.sin(this.time * 3.8);
        const weaveX = Math.sin(this.time * 1.9) * 2.2;
        const walkWave = Math.sin(h.walkPhase * Math.PI * 2);
        const walkLift = Math.abs(Math.cos(h.walkPhase * Math.PI * 2)) * 2.6 * h.walkMix;
        rHandTarget = {
          x: rShoulder.x + h.facing * (10 + weaveX * 0.7 - walkWave * 4.2 * h.walkMix),
          y: rShoulder.y - 12 + breath * 1.4 - walkLift * 0.4,
        };
        lHandTarget = {
          x: lShoulder.x + h.facing * (31 - weaveX * 0.5 + walkWave * 3.8 * h.walkMix),
          y: lShoulder.y - 12 - breath * 1.1 + walkLift * 0.4,
        };
      }
    } else if (h.action === 'iaido_charge') {
      lHandTarget = { x: hip.x - h.facing * 12, y: hip.y + 4 };
      rHandTarget = { x: hip.x - h.facing * 4, y: hip.y + 2 };
    } else if (h.action === 'iaido_slash') {
      rHandTarget = { x: rShoulder.x + h.facing * 54, y: rShoulder.y + 2 };
      lHandTarget = { x: lShoulder.x - h.facing * 42, y: lShoulder.y + 12 };
    } else if (h.action === 'combo') {
      const p = h.actionTimer / Math.max(0.01, h.actionDuration);
      const fastSnap = (t: number, peak: number) =>
        t < peak
          ? 1 - Math.pow(1 - t / peak, 2.4)
          : Math.cos(((t - peak) / Math.max(0.001, 1 - peak)) * Math.PI * 0.5);
      const punchCurve = fastSnap(p, 0.24);
      const snap = Math.sin(Math.min(1, p * 1.6) * Math.PI);
      const fistChain = (t: number, start: number, peak: number): number => {
        if (t <= start) return 0;
        if (t < peak) {
          // Loose travel -> sharp explosive snap in final 10-15% of extension
          const u = Math.min(1, (t - start) / Math.max(0.01, peak - start));
          return u * 0.36 + Math.pow(u, 4.0) * 0.64;
        }
        // Instant recoil along the exact same straight line back to guard
        const r = Math.min(1, (t - peak) / Math.max(0.01, 1 - peak));
        return Math.max(0, 1 - Math.pow(r, 0.68));
      };
      const mv = h.currentMove;

      if (mv === 'jab_l') {
        // 1. JAB: Zero wind-up straight off forward lead guard down centerline; instant same-line recoil!
        const ext = fistChain(p, 0.08, 0.24);
        lHandTarget = { x: lShoulder.x + h.facing * (31 + ext * 24), y: lShoulder.y - 12 + ext * 3 };
        rHandTarget = { x: rShoulder.x + h.facing * 10, y: rShoulder.y - 12 };
      } else if (mv === 'cross_r') {
        // 2. CROSS: Rear straight driven from foot->hip->shoulder->fist past lead guard; lead protects chin!
        const ext = fistChain(p, 0.09, 0.26);
        rHandTarget = { x: rShoulder.x + h.facing * (10 + ext * 44), y: rShoulder.y - 12 + ext * 4 };
        lHandTarget = { x: lShoulder.x + h.facing * 22, y: lShoulder.y - 12 };
      } else if (mv === 'hook_l') {
        // 3. HOOK: Compact short-path tucked-elbow hook straight off lead guard; zero wide arc!
        const ext = fistChain(p, 0.09, 0.27);
        lHandTarget = { x: lShoulder.x + h.facing * (31 + ext * 19), y: lShoulder.y - 12 + ext * 3 };
        rHandTarget = { x: rShoulder.x + h.facing * 10, y: rShoulder.y - 12 };
      } else if (mv === 'uppercut_r') {
        // 4. UPPERCUT: Zero dip, straight centerline vertical rise off chin guard; instant same-line recoil!
        const ext = fistChain(p, 0.09, 0.33);
        rHandTarget = {
          x: rShoulder.x + h.facing * (10 + ext * 19),
          y: rShoulder.y - 12 - ext * 18,
        };
        lHandTarget = { x: lShoulder.x + h.facing * 24, y: lShoulder.y - 12 };
      } else if (mv === 'lunge_jab') {
        // Explosive step-in punch with off-hand tucked cleanly at ribs/chest (zero backward elbow flip!)
        rHandTarget = { x: rShoulder.x + h.facing * (17 + punchCurve * 43), y: rShoulder.y - 10 + punchCurve * 2 };
        lHandTarget = { x: lShoulder.x + h.facing * 10, y: lShoulder.y - 4 + punchCurve * 8 };
      } else if (mv === 'chong') {
        rHandTarget = { x: rShoulder.x + h.facing * (16 + punchCurve * 42), y: rShoulder.y - 4 + punchCurve * 6 };
        lHandTarget = { x: lShoulder.x + h.facing * 12, y: lShoulder.y - 8 };
      } else if (mv === 'lianhuan') {
        // Crisp 1-2-3 alternating boxing barrage keeping retracting fist at chin guard!
        const alt = Math.sin(p * Math.PI * 6);
        const rDrive = Math.max(0, alt);
        const lDrive = Math.max(0, -alt);
        rHandTarget = { x: rShoulder.x + h.facing * (14 + rDrive * 38), y: rShoulder.y - 9 + rDrive * 6 };
        lHandTarget = { x: lShoulder.x + h.facing * (14 + lDrive * 38), y: lShoulder.y - 9 + lDrive * 6 };
      } else if (mv === 'double_palm') {
        // Tight rib-level coil -> synchronized two-hand palm cannon
        const ext = p < 0.22 ? 10 : 16 + punchCurve * 40;
        rHandTarget = { x: rShoulder.x + h.facing * ext, y: rShoulder.y - 3 };
        lHandTarget = { x: lShoulder.x + h.facing * (ext - 3), y: lShoulder.y + 4 };
      } else if (mv === 'both_side') {
        // Straight horizontal front punch + off-hand bent tightly across chest while rear leg kicks!
        rHandTarget = { x: rShoulder.x + h.facing * (18 + punchCurve * 42), y: rShoulder.y - 2 };
        lHandTarget = { x: neck.x + h.facing * 14, y: neck.y + 8 };
      } else if (mv === 'uppercut_ko') {
        // R3C4: Rising Dragon Uppercut — lead fist rockets straight UP overhead, off-hand tucked at chest/chin!
        rHandTarget = { x: rShoulder.x + h.facing * 10, y: rShoulder.y - (10 + Math.min(1, p * 1.9) * 44) };
        lHandTarget = { x: lShoulder.x + h.facing * 15, y: lShoulder.y - 8 };
      } else if (mv === 'roundhouse') {
        // R2C1: High Roundhouse Kick with BOTH hands raised in tight defensive guard!
        rHandTarget = { x: rShoulder.x + h.facing * 20, y: rShoulder.y - 8 };
        lHandTarget = { x: lShoulder.x + h.facing * 10, y: lShoulder.y - 12 };
      } else if (mv === 'teep' || mv === 'chasse' || mv === 'tantui' || mv === 'flying_knee') {
        // R1C4 & R2C3: BOTH arms swept straight back behind hips for explosive lift & counterbalance!
        rHandTarget = { x: rShoulder.x - h.facing * (22 + snap * 18), y: rShoulder.y + 18 };
        lHandTarget = { x: lShoulder.x - h.facing * (28 + snap * 18), y: lShoulder.y + 10 };
      } else if (mv === 'flying_side_kick') {
        // R2C4: Front arm tucked bent in front of chest, rear arm trailing horizontally behind!
        rHandTarget = { x: rShoulder.x + h.facing * 18, y: rShoulder.y + 2 };
        lHandTarget = { x: lShoulder.x - h.facing * 38, y: lShoulder.y + 4 };
      } else if (mv === 'dropkick') {
        // R3C2: BOTH arms flung overhead/back for horizontal mid-air dropkick balance!
        rHandTarget = { x: rShoulder.x - h.facing * 26, y: rShoulder.y - 24 };
        lHandTarget = { x: lShoulder.x - h.facing * 34, y: lShoulder.y - 14 };
      } else if (mv === 'sweep' || mv === 'ashiwaza') {
        // R2C2: Ground sit-sweep — rear hand planted/braced down-back near concrete, front hand up-back!
        lHandTarget = { x: hip.x - h.facing * 24, y: GROUND_Y - 4 };
        rHandTarget = { x: rShoulder.x + h.facing * 18, y: rShoulder.y - 12 };
      } else if (mv === 'calf') {
        // R3C3: Quick snap kick — both arms balanced downward-back behind hip!
        lHandTarget = { x: hip.x - h.facing * 26, y: hip.y + 6 };
        rHandTarget = { x: rShoulder.x - h.facing * 12, y: rShoulder.y + 18 };
      } else if (mv === 'axe' || mv === 'meialua' || mv === 'tornado') {
        // Spinning/high martial kicks: crisp tight boxer guard / counterbalance!
        rHandTarget = { x: rShoulder.x + h.facing * 18, y: rShoulder.y - 8 };
        lHandTarget = { x: lShoulder.x - h.facing * 16, y: lShoulder.y + 8 };
      } else if (mv === 'pi') {
        const down = p < 0.28 ? -52 : 34;
        rHandTarget = { x: rShoulder.x + h.facing * (p < 0.28 ? 8 : 48), y: rShoulder.y + down };
        lHandTarget = { x: lShoulder.x - h.facing * 20, y: lShoulder.y + 18 };
      } else if (mv === 'pao') {
        rHandTarget = { x: rShoulder.x + h.facing * (p < 0.22 ? -24 : 52), y: rShoulder.y - (p < 0.22 ? 12 : 4) };
        lHandTarget = { x: lShoulder.x + h.facing * 16, y: lShoulder.y - 12 };
      } else if (mv === 'zuan') {
        const rise = p < 0.25 ? 28 : -64;
        rHandTarget = { x: rShoulder.x + h.facing * (p < 0.25 ? 8 : 34), y: rShoulder.y + rise };
        lHandTarget = { x: hip.x - h.facing * 16, y: hip.y + 2 };
      } else if (mv === 'zhang') {
        rHandTarget = { x: rShoulder.x + h.facing * (20 + snap * 36), y: rShoulder.y + 2 };
        lHandTarget = { x: lShoulder.x - h.facing * 18, y: lShoulder.y + 12 };
      } else if (mv === 'thrust') {
        rHandTarget = { x: rShoulder.x + h.facing * (p < 0.22 ? 10 : 56), y: rShoulder.y + 2 };
        lHandTarget = { x: lShoulder.x - h.facing * (p < 0.22 ? -10 : 42), y: lShoulder.y + 10 };
      } else if (mv === 'sabre') {
        rHandTarget = p < 0.24
          ? { x: hip.x - h.facing * 12, y: hip.y - 4 }
          : { x: rShoulder.x + h.facing * 48, y: rShoulder.y - 24 };
        lHandTarget = { x: lShoulder.x - h.facing * (p < 0.24 ? -12 : 44), y: lShoulder.y + 16 };
      } else if (mv === 'hybrid') {
        rHandTarget = p < 0.22
          ? { x: rShoulder.x - h.facing * 18, y: rShoulder.y - 16 }
          : { x: rShoulder.x + h.facing * 52, y: rShoulder.y + 4 };
        lHandTarget = { x: lShoulder.x + h.facing * (p < 0.22 ? 36 : 18), y: lShoulder.y - 4 };
      } else if (mv === 'overhead') {
        rHandTarget = p < 0.34
          ? { x: rShoulder.x - h.facing * 16, y: rShoulder.y - 36 }
          : { x: rShoulder.x + h.facing * 52, y: rShoulder.y + 22 };
        lHandTarget = { x: lShoulder.x - h.facing * (p < 0.34 ? -12 : 44), y: lShoulder.y + 20 };
      } else if (mv === 'whirlwind') {
        const ang = p * Math.PI * 2;
        rHandTarget = { x: rShoulder.x + Math.cos(ang) * 44, y: rShoulder.y + Math.sin(ang) * 20 };
        lHandTarget = { x: lShoulder.x - Math.cos(ang) * 44, y: lShoulder.y - Math.sin(ang) * 20 };
      } else {
        rHandTarget = { x: rShoulder.x + h.facing * (22 + snap * 36), y: rShoulder.y - 4 + (1 - snap) * 18 };
        lHandTarget = { x: lShoulder.x - h.facing * 32, y: lShoulder.y + 16 };
      }
    } else if (h.action === 'drift') {
      lHandTarget = { x: lShoulder.x - h.facing * 36, y: lShoulder.y + 14 };
      rHandTarget = { x: rShoulder.x + h.facing * 42, y: rShoulder.y + 18 };
    } else if (h.action === 'parry') {
      if (h.parryVariant === 0) {
        rHandTarget = { x: rShoulder.x + h.facing * 30, y: rShoulder.y - 4 };
        lHandTarget = { x: lShoulder.x + h.facing * 12, y: lShoulder.y - 12 };
      } else if (h.parryVariant === 1) {
        lHandTarget = { x: lShoulder.x + h.facing * 30, y: lShoulder.y - 6 };
        rHandTarget = { x: rShoulder.x + h.facing * 12, y: rShoulder.y - 12 };
      } else {
        rHandTarget = { x: rShoulder.x + h.facing * 24, y: rShoulder.y - 22 };
        lHandTarget = { x: lShoulder.x + h.facing * 12, y: lShoulder.y - 12 };
      }
    } else if (h.action === 'superman') {
      rHandTarget = { x: rShoulder.x + h.facing * 52, y: rShoulder.y - 6 };
      lHandTarget = { x: lShoulder.x - h.facing * 32, y: lShoulder.y + 16 };
    } else if (h.action === 'beam') {
      const aimAngle = this.beam ? this.beam.angle : 0;
      rHandTarget = { x: rShoulder.x + Math.cos(aimAngle) * 44, y: rShoulder.y + Math.sin(aimAngle) * 44 };
      lHandTarget = { x: lShoulder.x + Math.cos(aimAngle) * 40, y: lShoulder.y + Math.sin(aimAngle) * 40 + 4 };
    } else if (h.action === 'backflip') {
      const aimAngle = Math.atan2(this.mouseWorldY - rShoulder.y, this.mouseWorldX - rShoulder.x);
      rHandTarget = { x: rShoulder.x + Math.cos(aimAngle) * 42, y: rShoulder.y + Math.sin(aimAngle) * 42 };
      lHandTarget = { x: lShoulder.x + Math.cos(aimAngle) * 38, y: lShoulder.y + Math.sin(aimAngle) * 38 };
    } else if (h.action === 'throw') {
      const p = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      const grabbed =
        !h.throwReleased && h.throwTargetId !== null
          ? this.enemies.find((e) => e.id === h.throwTargetId && !e.dead)
          : undefined;

      if (grabbed && p < 0.64) {
        const gNeck = {
          x: (grabbed.pose.lShoulder.x + grabbed.pose.rShoulder.x) * 0.5,
          y: (grabbed.pose.lShoulder.y + grabbed.pose.rShoulder.y) * 0.5,
        };
        const gHip = { x: grabbed.pose.hipX, y: grabbed.pose.hipY };
        const gChest = { x: gHip.x * 0.35 + gNeck.x * 0.65, y: gHip.y * 0.35 + gNeck.y * 0.65 };
        const gWaist = { x: gHip.x * 0.72 + gNeck.x * 0.28, y: gHip.y * 0.72 + gNeck.y * 0.28 };
        lHandTarget = gChest;
        rHandTarget = gWaist;
      } else if (p < 0.8) {
        lHandTarget = { x: lShoulder.x + h.facing * 28, y: lShoulder.y + 40 };
        rHandTarget = { x: rShoulder.x + h.facing * 36, y: rShoulder.y + 46 };
      } else {
        lHandTarget = { x: lShoulder.x + h.facing * 14, y: lShoulder.y - 8 };
        rHandTarget = { x: rShoulder.x + h.facing * 22, y: rShoulder.y - 6 };
      }
    }

    // Lift fighting guard, punches, slashes, and high parries naturally UP when an enemy is above!
    if (enemyAbove > 0.06 && (h.action === 'idle' || h.action === 'combo' || h.action === 'parry' || h.action === 'leap')) {
      const guardScale = h.action === 'idle' ? 0.55 : h.action === 'parry' ? 0.65 : 1.0;
      const lift = aimLiftY * guardScale;
      rHandTarget = { x: rHandTarget.x, y: rHandTarget.y + lift };
      lHandTarget = { x: lHandTarget.x, y: lHandTarget.y + lift * 0.85 };
    }

    const armBendDir = (sh: Vec2, target: Vec2): 1 | -1 =>
      (target.x - sh.x) * h.facing >= -2
        ? (h.facing > 0 ? 1 : -1)
        : (h.facing > 0 ? -1 : 1);
    const elbowBendDir: 1 | -1 = h.facing > 0 ? 1 : -1;
    const armR = solveTwoBoneIK(rShoulder, rHandTarget, m.upperArmLen, m.foreArmLen, armBendDir(rShoulder, rHandTarget));

    // One-handed katana grip
    const useTwoHandSword = false;
    if (useTwoHandSword) {
      const gripOffset = 16;
      lHandTarget = {
        x: armR.end.x - Math.cos(swordR) * gripOffset,
        y: armR.end.y - Math.sin(swordR) * gripOffset,
      };
    }

    const armL = solveTwoBoneIK(lShoulder, lHandTarget, m.upperArmLen, m.foreArmLen, armBendDir(lShoulder, lHandTarget));
    if (h.action === 'combo' && h.currentMove === 'hook_l') {
      // Compact tucked-elbow short hook: starts at guard line, snaps last 15%, recoils straight along exact same path
      const p = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      const ext =
        p <= 0.09
          ? 0
          : p < 0.27
            ? (() => {
                const u = (p - 0.09) / 0.18;
                return u * 0.36 + Math.pow(u, 4.0) * 0.64;
              })()
            : Math.max(0, 1 - Math.pow((p - 0.27) / 0.73, 0.68));
      const upperAng = 0.56 - ext * 0.62;
      const foreAng = -1.24 + ext * 0.78;
      const elbow = {
        x: lShoulder.x + h.facing * Math.cos(upperAng) * m.upperArmLen,
        y: lShoulder.y + Math.sin(upperAng) * m.upperArmLen,
      };
      armL.mid = elbow;
      armL.end = {
        x: elbow.x + h.facing * Math.cos(foreAng) * m.foreArmLen,
        y: elbow.y + Math.sin(foreAng) * m.foreArmLen,
      };
    } else if (h.action === 'combo' && h.currentMove === 'uppercut_r') {
      // Zero-dip vertical uppercut: starts at exact rear guard (10,-12), elbow tucked, snaps upward, recoils same line
      const p = Math.min(1, h.actionTimer / Math.max(0.01, h.actionDuration));
      const ext =
        p <= 0.09
          ? 0
          : p < 0.33
            ? (() => {
                const u = (p - 0.09) / 0.24;
                return u * 0.36 + Math.pow(u, 4.0) * 0.64;
              })()
            : Math.max(0, 1 - Math.pow((p - 0.33) / 0.67, 0.68));
      const upperAng = 0.40 - ext * 0.46;
      const foreAng = -2.15 + ext * 0.68;
      const elbow = {
        x: rShoulder.x + h.facing * Math.cos(upperAng) * m.upperArmLen,
        y: rShoulder.y + Math.sin(upperAng) * m.upperArmLen,
      };
      armR.mid = elbow;
      armR.end = {
        x: elbow.x + h.facing * Math.cos(foreAng) * m.foreArmLen,
        y: elbow.y + Math.sin(foreAng) * m.foreArmLen,
      };
    }
    if (useTwoHandSword) {
      const gripOffset = 16;
      const hx = armR.end.x - Math.cos(swordR) * gripOffset;
      const hy = armR.end.y - Math.sin(swordR) * gripOffset;
      if (Math.hypot(armL.end.x - hx, armL.end.y - hy) > 5) {
        armL.end = { x: hx, y: hy };
        armL.mid = {
          x: (lShoulder.x + hx) * 0.5 + elbowBendDir * 5,
          y: (lShoulder.y + hy) * 0.5 + 8,
        };
      }
    }

    let focusX = this.mouseWorldX;
    let focusY = this.mouseWorldY;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.abs(e.x - h.x);
      if (d < 520 && d < bestDist) {
        bestDist = d;
        focusX = e.x;
        focusY = e.pose.hipY - 26;
      }
    }

    const aimDx = h.facing * Math.max(60, Math.abs(this.mouseWorldX - rShoulder.x));
    const aimDy = Math.max(-180, Math.min(45, this.mouseWorldY - rShoulder.y));
    const aimAngle = Math.atan2(aimDy, aimDx);
    const lookDx = Math.max(0, Math.min(0.75, ((focusX - h.x) * h.facing) / 300)) * h.facing;
    const lookDy = Math.max(-0.55, Math.min(0.55, (focusY - (neck.y - 16)) / 240));
    const targetHeadAngle = h.facing * 0.14 + lookDy * (enemyAbove > 0.08 ? 0.28 : 0.14);
    h.smoothHeadAngle += (targetHeadAngle - h.smoothHeadAngle) * Math.min(1, dt * 16);

    updateScarfFromNeck(neck);

    h.pose = {
      hipX: hip.x,
      hipY: hip.y,
      torsoAngle,
      headAngle: h.action === 'backflip' ? 0 : h.smoothHeadAngle,
      eyeLookX: lookDx * 0.55,
      eyeLookY: lookDy * 0.48 + 0.06,
      eyeNarrow,
      lShoulder,
      rShoulder,
      lElbow: armL.mid,
      rElbow: armR.mid,
      lHand: armL.end,
      rHand: armR.end,
      lKnee: ikL.mid,
      rKnee: ikR.mid,
      lFoot: ikL.end,
      rFoot: ikR.end,
      swordAngles: [swordL, swordR],
      gunAngles: [aimAngle, aimAngle],
    };
  }

  private pushAfterimage(color: string, alpha: number) {
    this.afterimages.push({
      pose: {
        ...this.hero.pose,
        lShoulder: { ...this.hero.pose.lShoulder },
        rShoulder: { ...this.hero.pose.rShoulder },
        lElbow: { ...this.hero.pose.lElbow },
        rElbow: { ...this.hero.pose.rElbow },
        lHand: { ...this.hero.pose.lHand },
        rHand: { ...this.hero.pose.rHand },
        lKnee: { ...this.hero.pose.lKnee },
        rKnee: { ...this.hero.pose.rKnee },
        lFoot: { ...this.hero.pose.lFoot },
        rFoot: { ...this.hero.pose.rFoot },
        swordAngles: [...this.hero.pose.swordAngles] as [number, number],
        gunAngles: [...this.hero.pose.gunAngles] as [number, number],
      },
      facing: this.hero.facing,
      color,
      alpha,
      scale: 1,
      weapon: this.hero.activeStyle === 'sword' ? 'sword' : this.hero.activeStyle === 'gun' ? 'gun' : 'none',
    });
  }

  // ---------------- Enemies & Mid-Air Ragdoll Physics ----------------
  private applyHitToEnemy(
    e: EnemyEntity,
    hit: {
      damage: number;
      knockX: number;
      knockY: number;
      hitstop: number;
      color: string;
      heavy: boolean;
    },
  ) {
    e.hp -= hit.damage;
    e.hitFlash = 1;
    e.stunTimer = hit.heavy ? 0.45 : 0.25;
    e.attackActive = false;
    e.attackTimer = 0;

    // Was this a mid-air juggle hit?
    const wasAirborne = e.airState === 'ragdoll' || e.y < GROUND_Y - 12;
    if (wasAirborne) {
      e.juggleHits++;
      this.airJuggles++;
      this.score += 120 * Math.min(5, e.juggleHits);
      e.vy = Math.min(hit.knockY, -390);
      e.vx = hit.knockX * 0.55;
    } else {
      e.vx = hit.knockX;
      e.vy = hit.knockY;
    }

    // Heavy finishers & upward hits disable ground lock -> Lost Control Ragdoll (no Z-axis spin)
    if (hit.knockY < -200 || wasAirborne) {
      e.groundLock = false;
      e.airState = 'ragdoll';
      e.ragdollSpin = 0;
      e.ragdollAngle = 0;
      soundEngine.playLaunch();
    }

    // Build momentum & combo
    this.combo++;
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
      if (this.maxCombo > this.bestCombo) this.bestCombo = this.maxCombo;
    }
    this.comboDecayTimer = 2.6;
    this.score += hit.damage * 10 + this.combo * 15;
    if (this.score > this.bestScore) this.bestScore = this.score;
    this.hero.momentum = Math.min(100, this.hero.momentum + (hit.heavy ? 11 : 7));

    // Crisp impact juice: hitstop, directional sparks, shock ring, screen shake!
    this.hitstopTimer = Math.max(this.hitstopTimer, hit.hitstop);
    this.addShake(hit.heavy ? 10 : 4.5);
    soundEngine.playHit(hit.heavy, wasAirborne);
    this.spawnSparks(e.x, e.y - 68, hit.heavy ? 18 : 9, hit.color, hit.heavy ? 420 : 280, true);
    if (hit.heavy) {
      this.rings.push({
        x: e.x,
        y: e.y - 68,
        r: 10,
        maxR: 92,
        color: hit.color,
        life: 0,
        maxLife: 0.24,
        lineWidth: 4,
      });
    }

    if (e.hp <= 0) {
      const knockDir: 1 | -1 = (Math.sign(hit.knockX || this.hero.facing) || 1) as 1 | -1;
      e.hp = 0;
      e.dead = true;
      e.deathTimer = 0;
      e.deathDir = knockDir;
      e.deathImpacted = false;
      e.deathBounced = false;
      e.facing = (-knockDir) as 1 | -1;
      e.groundLock = false;
      e.airState = 'ragdoll';
      e.vx = knockDir * 440;
      e.vy = -540;
      e.ragdollSpin = 0;
      e.ragdollAngle = 0;
      e.attackActive = false;
      this.kos++;
      this.score += e.kind === 'enforcer' ? 1200 : 400;
      if (this.score > this.bestScore) this.bestScore = this.score;
      soundEngine.playKo();
      this.hitstopTimer = 0.08;
      this.saveProgress();
    }
  }

  private updateEnemies(dt: number) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 5);

      if (e.dead) {
        e.ragdollSpin = 0;
        e.ragdollAngle = 0;
        e.deathTimer += dt;

        const airborne = e.y < GROUND_Y - 0.5 || e.vy < 0;
        if (airborne) {
          // Snappy upward arc -> heavier forceful downward slam into concrete
          const grav = e.vy >= 0 ? GRAVITY * 1.65 : GRAVITY * 0.95;
          e.vy += grav * dt;
          e.y += e.vy * dt;
          e.vx *= Math.pow(0.6, dt);
          if (e.y >= GROUND_Y) {
            e.y = GROUND_Y;
            if (!e.deathImpacted) {
              e.deathImpacted = true;
              e.deathBounced = false;
              e.vy = -175;
              e.vx *= 0.62;
              this.addShake(11);
              soundEngine.playHit(true, false);
              this.spawnSparks(e.x, GROUND_Y - 3, 18, '#CBD5E1', 310, true);
              this.rings.push({
                x: e.x,
                y: GROUND_Y - 4,
                r: 10,
                maxR: 118,
                color: '#F87171',
                life: 0,
                maxLife: 0.28,
                lineWidth: 5,
              });
            } else if (!e.deathBounced) {
              e.deathBounced = true;
              e.vy = 0;
              e.vx *= 0.55;
              this.spawnSparks(e.x, GROUND_Y - 2, 8, '#94A3B8', 130, true);
            } else {
              e.vy = 0;
            }
          }
        } else {
          e.y = GROUND_Y;
          e.vy = 0;
          e.vx *= Math.pow(0.05, dt);
        }

        e.x += e.vx * dt;
        if (e.x < ARENA_LEFT + 36) {
          e.x = ARENA_LEFT + 36;
          if (Math.abs(e.vx) > 90) {
            e.vx = Math.abs(e.vx) * 0.4;
            this.spawnSparks(e.x, e.y - 24, 6, '#94A3B8', 160, true);
          } else {
            e.vx = 0;
          }
        } else if (e.x > ARENA_RIGHT - 36) {
          e.x = ARENA_RIGHT - 36;
          if (Math.abs(e.vx) > 90) {
            e.vx = -Math.abs(e.vx) * 0.4;
            this.spawnSparks(e.x, e.y - 24, 6, '#94A3B8', 160, true);
          } else {
            e.vx = 0;
          }
        }

        this.updateEnemyDeathPose(e, dt);
        if (e.deathTimer > 1.75) {
          this.spawnSparks(e.x, e.y - 18, 14, '#F87171', 240, true);
          this.enemies.splice(i, 1);
        }
        continue;
      }

      if (e.id === this.hero.throwTargetId) {
        if (this.hero.action === 'throw' && !this.hero.throwReleased) {
          // Actively held & carried upward by hero's Throw grip
          continue;
        }
        // Safety fallback: NEVER leave an enemy paused or stranded at the top!
        this.hero.throwTargetId = null;
        this.hero.throwReleased = true;
        e.groundLock = false;
        e.airState = 'ragdoll';
        e.meteorSlam = true;
        e.vx = this.hero.facing * 85;
        e.vy = Math.max(e.vy, 1950);
      }

      if (e.airState === 'ragdoll') {
        // Physics-driven mid-air ragdoll with anti-gravity pop damping
        e.vy += (e.juggleHits > 0 ? AIR_JUGGLE_GRAVITY : GRAVITY) * dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.ragdollAngle = 0;
        e.ragdollSpin = 0;

        // Thrown Body Missile bowling through enemy crowds (forward X or from-top)!
        if (e.bodyMissileActive) {
          e.bodyMissileTimer = (e.bodyMissileTimer ?? 0) - dt;
          if (!e.bodyMissileHitIds) e.bodyMissileHitIds = new Set();
          if (Math.random() < 0.75) {
            this.spawnSparks(e.x, e.y - 38, 1, '#FDE047', 220, true);
          }
          for (const other of this.enemies) {
            if (other.dead || other.id === e.id || e.bodyMissileHitIds.has(other.id)) continue;
            const d = Math.hypot(other.x - e.x, (other.y - 42) - (e.y - 42));
            if (d <= 96) {
              e.bodyMissileHitIds.add(other.id);
              const hitDir: 1 | -1 = Math.sign(e.vx) !== 0 ? (Math.sign(e.vx) as 1 | -1) : this.hero.facing;
              this.applyHitToEnemy(other, {
                damage: 34,
                knockX: hitDir * 340,
                knockY: -390,
                hitstop: 0.045,
                color: '#FDE047',
                heavy: true,
              });
              e.hp = Math.max(1, e.hp - 16);
              e.hitFlash = 1;
              this.spawnSparks(other.x, other.y - 48, 22, '#FDE047', 380, true);
              this.rings.push({
                x: other.x,
                y: other.y - 44,
                r: 14,
                maxR: 135,
                color: '#38BDF8',
                life: 0,
                maxLife: 0.28,
                lineWidth: 5,
              });
              this.showMove('Body Missile · Crowd Smash!');
            }
          }
          if ((e.bodyMissileTimer ?? 0) <= 0) {
            e.bodyMissileActive = false;
          }
        }

        // Bounce off arena edges
        if (e.x < ARENA_LEFT + 35) {
          e.x = ARENA_LEFT + 35;
          e.vx = Math.abs(e.vx) * 0.65;
          this.spawnSparks(e.x, e.y - 50, 8, '#F87171', 240, true);
        } else if (e.x > ARENA_RIGHT - 35) {
          e.x = ARENA_RIGHT - 35;
          e.vx = -Math.abs(e.vx) * 0.65;
          this.spawnSparks(e.x, e.y - 50, 8, '#F87171', 240, true);
        }

        if (e.y >= GROUND_Y) {
          e.y = GROUND_Y;
          if (e.bodyMissileExplosion) {
            e.bodyMissileExplosion = false;
            e.bodyMissileActive = false;
            // AoE shockwave hitting nearby enemies around landing crowd!
            this.rings.push({
              x: e.x,
              y: GROUND_Y - 6,
              r: 18,
              maxR: 220,
              color: '#38BDF8',
              life: 0,
              maxLife: 0.38,
              lineWidth: 6,
            });
            this.spawnSparks(e.x, GROUND_Y - 6, 26, '#38BDF8', 420, true);
            this.addShake(14);
            soundEngine.playHit(true, true);
            for (const other of this.enemies) {
              if (other.dead || other.id === e.id) continue;
              const dx = other.x - e.x;
              if (Math.abs(dx) <= 215 && Math.abs(other.y - GROUND_Y) <= 140) {
                const outDir: 1 | -1 = dx >= 0 ? 1 : -1;
                this.applyHitToEnemy(other, {
                  damage: 28,
                  knockX: outDir * 280,
                  knockY: -360,
                  hitstop: 0,
                  color: '#38BDF8',
                  heavy: true,
                });
              }
            }
          }
          if (e.meteorSlam) {
            // SKY METEOR FINISHER IMPACT!
            e.meteorSlam = false;
            const slamDir: 1 | -1 = (Math.sign(e.vx || this.hero.facing) || 1) as 1 | -1;
            e.hp = 0;
            e.dead = true;
            e.deathTimer = 0;
            e.deathDir = slamDir;
            e.deathImpacted = true;
            e.deathBounced = true;
            e.facing = (-slamDir) as 1 | -1;
            e.vx = slamDir * 120;
            e.vy = 0;
            e.ragdollSpin = 0;
            e.ragdollAngle = 0;
            this.kos++;
            this.combo += 3;
            if (this.combo > this.maxCombo) {
              this.maxCombo = this.combo;
              if (this.maxCombo > this.bestCombo) this.bestCombo = this.maxCombo;
            }
            this.comboDecayTimer = 3.0;
            this.score += e.kind === 'enforcer' ? 2400 : 1200;
            if (this.score > this.bestScore) this.bestScore = this.score;
            this.hero.momentum = Math.min(100, this.hero.momentum + 25);
            this.hitstopTimer = 0.11;
            this.addShake(22);
            soundEngine.playKo();
            this.saveProgress();

            // Massive crater shockwaves & vertical obliteration burst!
            this.spawnSparks(e.x, GROUND_Y - 2, 38, '#FDE047', 490, true);
            this.spawnSparks(e.x, GROUND_Y - 2, 22, '#38BDF8', 410, false);
            this.rings.push({
              x: e.x,
              y: GROUND_Y - 4,
              r: 20,
              maxR: 260,
              color: '#FDE047',
              life: 0,
              maxLife: 0.42,
              lineWidth: 8,
            });
            this.rings.push({
              x: e.x,
              y: GROUND_Y - 4,
              r: 12,
              maxR: 180,
              color: '#38BDF8',
              life: 0,
              maxLife: 0.5,
              lineWidth: 5,
            });
            this.slashes.push({
              x: e.x,
              y: GROUND_Y - 120,
              radius: 175,
              startAngle: Math.PI * 0.35,
              endAngle: Math.PI * 0.65,
              color: '#FDE047',
              coreColor: '#FFFFFF',
              life: 0,
              maxLife: 0.32,
              thickness: 36,
              facing: 1,
            });
            this.showMove('OBLITERATED · Sky Meteor KO!');
            this.updateEnemyDeathPose(e, dt);
            continue;
          }
          if (Math.abs(e.vy) > 420) {
            // Hard bounce on wet rooftop concrete!
            e.vy = -Math.abs(e.vy) * 0.34;
            e.vx *= 0.68;
            this.spawnSparks(e.x, GROUND_Y, 8, '#94A3B8', 180, true);
            this.addShake(4);
          } else {
            e.vy = 0;
            e.vx *= 0.5;
            e.groundLock = true;
            e.airState = 'grounded';
            e.ragdollAngle = 0;
            e.juggleHits = 0;
            e.stunTimer = 0.25;
            e.landingCushionTimer = 0.14;
            e.smoothHipDrop = 50 * e.scale;
            e.smoothTorsoAngle = 0;
          }
        }
        this.updateEnemyRagdollPose(e, dt);
        continue;
      }

      // Grounded AI logic with smooth acceleration, hip rotation, and shooter spacing
      e.y = GROUND_Y;
      e.vy = 0;
      e.facing = this.hero.x >= e.x ? 1 : -1;
      if (e.landingCushionTimer > 0) e.landingCushionTimer = Math.max(0, e.landingCushionTimer - dt);
      if (e.fireRecoil > 0) e.fireRecoil = Math.max(0, e.fireRecoil - dt * 6.5);

      if (e.stunTimer > 0) {
        e.stunTimer -= dt;
        e.vx *= Math.pow(0.02, dt);
        e.x = Math.max(ARENA_LEFT + 36, Math.min(ARENA_RIGHT - 36, e.x + e.vx * dt));
        this.updateEnemyGroundedPose(e, dt);
        continue;
      }

      const dist = Math.abs(this.hero.x - e.x);
      const preferredRange = e.kind === 'gunner' ? 390 : e.archetype === 'zoner' ? 128 : e.kind === 'enforcer' ? 120 : 104;

      if (e.bladeDrawFlash && e.bladeDrawFlash > 0) {
        e.bladeDrawFlash = Math.max(0, e.bladeDrawFlash - dt * 5.2);
      }

      if (e.attackActive) {
        e.attackTimer += dt;
        const isBlade = e.kind === 'blade';
        const isJumpKick = e.attackMove === 'tornado' || e.attackMove === 'scissor';
        const dur = isJumpKick
          ? 0.56
          : e.kind === 'gunner'
            ? 0.44
            : isBlade
              ? e.attackMove === 'iaido_back'
                ? 0.54
                : 0.48
              : 0.48;

        if (isJumpKick) {
          const jp = Math.min(1, e.attackTimer / dur);
          e.attackJumpY = Math.sin(jp * Math.PI) * 76;
          e.vx = e.facing * 210;
        } else if (isBlade && e.attackTimer >= 0.13 && e.attackTimer <= 0.28) {
          // Explosive iaido step-in flash burst
          e.attackJumpY = 0;
          e.vx = e.facing * (e.attackMove === 'iaido_back' ? -110 : 265);
        } else {
          e.attackJumpY = 0;
          e.vx *= Math.pow(0.06, dt);
        }

        // Quick-draw star glint right at the hip scabbard mouth before the blade exits!
        if (isBlade && !e.bladeFlashDone && e.attackTimer >= 0.08) {
          e.bladeFlashDone = true;
          e.bladeDrawFlash = 1.0;
          this.spawnSparks(e.pose.hipX + e.facing * 8 * e.scale, e.pose.hipY - 2 * e.scale, 6, '#FFF1F2', 200, true);
        }

        const hitAt = isBlade ? 0.19 : 0.22;
        if (e.attackTimer >= hitAt && !e.attackHitDone) {
          e.attackHitDone = true;
          if (e.kind === 'gunner') {
            this.fireEnemyProjectile(e);
          } else if (isBlade) {
            this.spawnBladeZSlash(e);
            soundEngine.playLaunch();
            if (dist < preferredRange + 56 && Math.abs(this.hero.y - e.y) < 120) {
              this.resolveEnemyHitOnHero(e);
            }
          } else if (dist < preferredRange + 48 && Math.abs(this.hero.y - e.y) < 115) {
            this.resolveEnemyHitOnHero(e);
          }
        }
        if (e.attackTimer >= dur) {
          e.attackActive = false;
          e.attackTimer = 0;
          e.attackJumpY = 0;
          e.bladeFlashDone = false;
          e.swordZDepth = 0;
          e.swordRollX = 0;
          if (isBlade) {
            // Fast 3-hit Z-axis combo chain, then pause after re-sheathing!
            const nextStep = e.attackStep % 3;
            e.attackCooldown = nextStep === 0 ? 1.25 : 0.36;
          } else {
            e.attackCooldown = e.kind === 'enforcer' ? 1.1 : e.kind === 'gunner' ? 1.25 + Math.random() * 0.55 : 1.15 + Math.random() * 0.65;
          }
        }
      } else {
        e.attackJumpY = 0;
        e.swordZDepth = 0;
        e.swordRollX = 0;
        e.attackCooldown -= dt;
        let desiredVx = 0;
        if (e.kind === 'gunner') {
          if (dist < 165) {
            desiredVx = -e.facing * 155;
          } else if (dist > preferredRange + 30) {
            desiredVx = e.facing * 175;
          }
        } else if (dist > preferredRange + 22) {
          const speed = e.archetype === 'acrobat' ? 240 : e.kind === 'blade' ? 235 : e.kind === 'enforcer' ? 185 : 195;
          desiredVx = e.facing * speed;
        }

        e.vx += (desiredVx - e.vx) * Math.min(1, dt * 11);
        if (Math.abs(e.vx) > 18) {
          const walkSign = e.vx * e.facing >= 0 ? 1 : -1;
          e.walkPhase += dt * (Math.abs(e.vx) * 0.044) * walkSign;
        }

        const inRange = Math.abs(desiredVx) < 10 || (e.kind === 'blade' && dist < preferredRange + 54);
        if (inRange && e.attackCooldown <= 0 && (e.kind !== 'gunner' || dist >= 120)) {
          e.attackActive = true;
          e.attackTimer = 0;
          e.attackHitDone = false;
          e.bladeFlashDone = false;
          const stepMod = e.attackStep % 3;
          if (e.kind === 'blade') {
            // 3-step Z-axis iaido flash combo:
            // 0: -z -> +z forward splash, 1: -z -> +z forward upper splash, 2: upper -> -z return splash
            e.attackMove = stepMod === 0 ? 'iaido_fwd' : stepMod === 1 ? 'iaido_up' : 'iaido_back';
          } else if (e.kind === 'brawler' && stepMod === 0) {
            e.attackMove = 'jab_l';
          } else if (e.kind === 'brawler' && stepMod === 1) {
            e.attackMove = 'cross_r';
          } else {
            const pool: Record<FighterArchetype, string[]> = {
              zoner: ['teep', 'chasse', 'tantui'],
              trapper: ['calf', 'sweep', 'ashiwaza'],
              acrobat: ['tornado', 'meialua', 'axe'],
              grappler: ['anklepick', 'rasteira', 'scissor'],
            };
            const list = pool[e.archetype];
            e.attackMove = list[Math.floor(e.attackStep / 3) % list.length];
          }
          e.attackStep++;
          soundEngine.playPunchSwing(e.attackMove === 'tornado' ? 1.05 : e.kind === 'blade' ? 0.96 : 0.78);
        }
      }

      e.x = Math.max(ARENA_LEFT + 36, Math.min(ARENA_RIGHT - 36, e.x + e.vx * dt));
      this.updateEnemyGroundedPose(e, dt);
    }
  }

  private spawnBladeZSlash(e: EnemyEntity) {
    const f = e.facing;
    const s = e.scale;
    const mv = e.attackMove;

    // Brief white flash spark burst along the arc exit
    this.spawnSparks(e.x + f * 48 * s, e.pose.hipY - (mv === 'iaido_up' ? 36 : mv === 'iaido_back' ? 52 : 16) * s, 12, '#FDA4AF', 320, true);

    if (mv === 'iaido_fwd') {
      // 1. -z -> +z forward horizontal flash splash
      this.slashes.push({
        x: e.x + f * 26 * s,
        y: e.pose.hipY - 22 * s,
        radius: 78 * s,
        startAngle: Math.PI * 0.92,
        endAngle: -Math.PI * 0.08,
        color: '#F43F5E',
        coreColor: '#FFFFFF',
        life: 0,
        maxLife: 0.24,
        thickness: 22 * s,
        facing: f,
        scaleY: 0.34,
        rotation: -0.06,
        zSweep: 'negToPos',
      });
    } else if (mv === 'iaido_up') {
      // 2. -z -> +z forward upper rising flash splash
      this.slashes.push({
        x: e.x + f * 22 * s,
        y: e.pose.hipY - 36 * s,
        radius: 82 * s,
        startAngle: Math.PI * 0.86,
        endAngle: -Math.PI * 0.28,
        color: '#FB7185',
        coreColor: '#FFFBEB',
        life: 0,
        maxLife: 0.26,
        thickness: 24 * s,
        facing: f,
        scaleY: 0.42,
        rotation: -0.58,
        zSweep: 'negToPosUp',
      });
    } else {
      // 3. upper -> -z downward return splash curving back toward hip scabbard
      this.slashes.push({
        x: e.x + f * 18 * s,
        y: e.pose.hipY - 40 * s,
        radius: 76 * s,
        startAngle: -Math.PI * 0.56,
        endAngle: Math.PI * 0.62,
        color: '#E11D48',
        coreColor: '#FFFFFF',
        life: 0,
        maxLife: 0.26,
        thickness: 20 * s,
        facing: f,
        scaleY: 0.38,
        rotation: 0.48,
        zSweep: 'upperToNeg',
      });
    }
  }

  private fireEnemyProjectile(e: EnemyEntity) {
    e.fireRecoil = 1;
    const ang = e.facing > 0 ? 0 : Math.PI;
    const mx = e.pose.rHand.x + e.facing * 35 * e.scale;
    const my = e.pose.rHand.y - 2.5 * e.scale;

    this.projectiles.push({
      id: this.nextId++,
      x: mx,
      y: my,
      vx: Math.cos(ang) * 620,
      vy: Math.sin(ang) * 620,
      owner: 'enemy',
      color: '#F43F5E',
      coreColor: '#FFE4E6',
      radius: 8,
      damage: 12,
      life: 2.2,
      launchPower: 0,
      trail: [{ x: mx, y: my }],
    });
    this.spawnSparks(mx, my, 7, '#FB7185', 220, true);
    this.rings.push({
      x: mx,
      y: my,
      r: 4,
      maxR: 28,
      color: '#FB7185',
      life: 0,
      maxLife: 0.14,
      lineWidth: 2.8,
    });
    soundEngine.playGunshot();
  }

  private detonateProjectile(p: Projectile, directTargetId: number | 'hero' | null) {
    const outerRadius = 96; // 3-radius AoE explosion (rings at ~32, ~64, ~96)
    const isHeroBlast = p.owner === 'hero';
    const primary = isHeroBlast ? p.color : '#F43F5E';
    const midCol = isHeroBlast ? '#FDE047' : '#FB923C';
    const coreCol = p.coreColor;

    // 3 concentric expanding blast rings (1x, 2x, 3x radius)
    const ringRadii = [outerRadius / 3, (outerRadius * 2) / 3, outerRadius];
    ringRadii.forEach((maxR, idx) => {
      this.rings.push({
        x: p.x,
        y: p.y,
        r: 6 + idx * 4,
        maxR,
        color: idx === 0 ? coreCol : idx === 1 ? midCol : primary,
        life: 0,
        maxLife: 0.18 + idx * 0.06,
        lineWidth: 4.8 - idx * 1.1,
      });
    });

    this.spawnSparks(p.x, p.y, 16, primary, 340, true);
    this.spawnSparks(p.x, p.y, 10, midCol, 240, false);
    this.addShake(isHeroBlast ? 5.5 : 4.5);

    if (isHeroBlast) {
      for (const e of this.enemies) {
        if (e.dead || e.id === directTargetId) continue;
        const d = Math.hypot(e.x - p.x, (e.y - 68) - p.y);
        if (d <= outerRadius) {
          const outDir: 1 | -1 = e.x >= p.x ? 1 : -1;
          this.applyHitToEnemy(e, {
            damage: Math.round(p.damage * 0.55),
            knockX: outDir * 240,
            knockY: -220,
            hitstop: 0,
            color: primary,
            heavy: false,
          });
        }
      }
    } else if (directTargetId !== 'hero') {
      const heroDist = Math.hypot(this.hero.x - p.x, (this.hero.y - 68) - p.y);
      if (
        heroDist <= outerRadius * 0.85 &&
        !this.rightParrying &&
        this.hero.action !== 'parry' &&
        this.hero.invulnTimer <= 0 &&
        this.hero.action !== 'drift' &&
        this.hero.action !== 'superman' &&
        this.hero.action !== 'beam'
      ) {
        this.hero.hp = Math.max(0, this.hero.hp - 6);
        this.hero.hitFlash = 0.75;
        this.hero.invulnTimer = 0.35;
        this.hero.vx = Math.sign(this.hero.x - p.x || p.vx || 1) * 180;
        soundEngine.playHit(false, false);
        if (this.hero.hp <= 0) {
          this.triggerGameOver();
        }
      }
    }
  }

  private resolveEnemyHitOnHero(e: EnemyEntity) {
    // Check Parry / Bullet-Time counter stance!
    if (this.rightParrying || this.hero.action === 'parry') {
      this.triggerBulletTimeParry(e);
      return;
    }
    if (this.hero.invulnTimer > 0 || this.hero.action === 'drift' || this.hero.action === 'superman' || this.hero.action === 'beam') {
      return;
    }

    const dmg = e.kind === 'enforcer' ? 16 : 9;
    this.hero.hp = Math.max(0, this.hero.hp - dmg);
    this.hero.hitFlash = 1;
    this.hero.invulnTimer = 0.42;
    this.hero.action = 'hurt';
    this.hero.actionTimer = 0;
    this.hero.actionDuration = 0.24;
    this.hero.vx = e.facing * 260;
    this.combo = 0;
    this.addShake(8);
    this.hitstopTimer = 0.04;
    soundEngine.playHit(true, false);
    this.spawnSparks(this.hero.x, this.hero.y - 72, 12, '#F43F5E', 260, true);

    if (this.hero.hp <= 0) {
      this.triggerGameOver();
    }
  }

  private triggerBulletTimeParry(attacker?: EnemyEntity) {
    this.bulletTimeTimer = 0.85;
    this.hero.momentum = Math.min(100, this.hero.momentum + 28);
    this.score += 350;
    soundEngine.playParry();
    this.rings.push({
      x: this.hero.x + this.hero.facing * 24,
      y: this.hero.y - 74,
      r: 18,
      maxR: 180,
      color: '#38BDF8',
      life: 0,
      maxLife: 0.42,
      lineWidth: 6,
    });
    this.spawnSparks(this.hero.x + this.hero.facing * 28, this.hero.y - 74, 22, '#ECFEFF', 380, true);
    const parryNames = ['Pak Sao · Deflect!', 'Tan Sao · Disperse!', 'Bong Sao · Wing Block!'];
    const pName = this.hero.activeStyle === 'hand' ? parryNames[this.hero.parryVariant % 3] : 'Parry Deflect!';
    this.showBanner(pName, 'Bullet Time · Left Click for Riposte!', '#38BDF8', 1.3);
    this.showMove(pName, 1.2);
    this.addShake(7);

    if (attacker) {
      attacker.stunTimer = 1.1;
      attacker.vx = -attacker.facing * 320;
      attacker.vy = -420;
      attacker.groundLock = false;
      attacker.airState = 'ragdoll';
      attacker.ragdollSpin = 0;
      attacker.ragdollAngle = 0;
    }
  }

  private updateEnemyGroundedPose(e: EnemyEntity, dt: number) {
    const m = HERO_METRICS;
    const s = e.scale;
    const speedRatio = Math.min(1, Math.abs(e.vx) / 190);
    const moving = speedRatio > 0.14;
    const legLen = (m.thighLen + m.shinLen) * s;

    const isArmed = e.kind === 'blade';
    const isShooter = e.kind === 'gunner';
    const isJumpKick = !isArmed && !isShooter && e.attackActive && (e.attackMove === 'tornado' || e.attackMove === 'scissor') && e.attackJumpY > 4;

    // Smooth athletic planted foot placement + natural walking lift arc
    const stanceHalf = (moving ? 16 : 16.5) * s;
    const desiredFootL = e.x - e.facing * stanceHalf - (moving ? Math.sin(e.walkPhase) * 14 * s : 0);
    const desiredFootR = e.x + e.facing * stanceHalf + (moving ? Math.sin(e.walkPhase) * 14 * s : 0);
    const footBlend = Math.min(1, dt * (moving ? 18 : 13));
    e.plantedLeftX += (desiredFootL - e.plantedLeftX) * footBlend;
    e.plantedRightX += (desiredFootR - e.plantedRightX) * footBlend;
    const liftL = moving ? Math.max(0, -Math.cos(e.walkPhase)) * 10 * speedRatio * s : 0;
    const liftR = moving ? Math.max(0, Math.cos(e.walkPhase)) * 10 * speedRatio * s : 0;

    const mv = e.attackMove;
    const dur = isJumpKick ? 0.56 : isShooter ? 0.44 : isArmed && mv === 'iaido_back' ? 0.54 : 0.48;
    const p = e.attackActive ? Math.min(1, e.attackTimer / dur) : 0;
    const swing = e.attackActive ? Math.sin(Math.min(1, p * 1.4) * Math.PI) : 0;

    // Smooth hip drop, hip shift & torso posture matching fighter archetype
    const breath = Math.sin(this.time * (isArmed ? 2.4 : 3.1) + e.id * 1.3) * (isArmed ? 0.9 : 1.4) * s;
    let targetHipDrop = (isJumpKick ? 60 : isArmed ? 66 : 64.5) * s + breath + (moving ? Math.abs(Math.sin(e.walkPhase)) * 2.2 * s : 0);
    let targetHipShiftX = -e.facing * (isArmed ? 1.5 : 2.5) * s;
    let targetTorsoAngle = e.facing * (moving ? (isArmed ? 0.09 : 0.14) : isArmed ? 0.04 : 0.1) + Math.sin(this.time * 2.6 + e.id) * 0.018;
    let instantSpin = false;

    if (e.stunTimer > 0) {
      targetTorsoAngle = -e.facing * 0.24;
      targetHipDrop = 61 * s;
      targetHipShiftX = -e.facing * 6 * s;
    } else if (e.attackActive) {
      if (isShooter) {
        // Shooter braces hips against recoil when firing rifle
        targetTorsoAngle = e.facing * (0.08 - e.fireRecoil * 0.14);
        targetHipDrop = (63 - e.fireRecoil * 2.5) * s;
        targetHipShiftX = -e.facing * (3 + e.fireRecoil * 4) * s;
      } else if (isArmed) {
        if (mv === 'iaido_fwd') {
          targetTorsoAngle = e.facing * (p < 0.26 ? 0.22 : 0.34);
          targetHipDrop = (p < 0.26 ? 55 : 59) * s;
          targetHipShiftX = e.facing * (p < 0.26 ? -4 : 6) * s;
        } else if (mv === 'iaido_up') {
          targetTorsoAngle = e.facing * (p < 0.24 ? 0.26 : -0.05);
          targetHipDrop = (p < 0.24 ? 54 : 66) * s;
          targetHipShiftX = e.facing * (p < 0.24 ? -4 : 5) * s;
        } else {
          // iaido_back: upright Jodan overhead raise -> Kesagiri cut -> composed Noto re-sheathe
          if (p < 0.26) {
            targetTorsoAngle = -e.facing * 0.04;
            targetHipDrop = 67 * s;
            targetHipShiftX = e.facing * 1 * s;
          } else if (p < 0.56) {
            targetTorsoAngle = e.facing * 0.28;
            targetHipDrop = 58 * s;
            targetHipShiftX = e.facing * 6 * s;
          } else {
            targetTorsoAngle = e.facing * 0.08;
            targetHipDrop = 65 * s;
            targetHipShiftX = -e.facing * 1 * s;
          }
        }
      } else if (mv === 'tornado') {
        targetTorsoAngle = p * Math.PI * 2 * e.facing;
        targetHipDrop = 63 * s;
        instantSpin = true;
      } else if (mv === 'scissor') {
        targetTorsoAngle = -e.facing * (0.42 + swing * 0.45);
        targetHipDrop = 58 * s;
      } else if (mv === 'teep' || mv === 'chasse' || mv === 'tantui' || mv === 'meialua' || mv === 'axe') {
        targetTorsoAngle = -e.facing * (0.14 + swing * 0.28);
        targetHipDrop = 67 * s;
        targetHipShiftX = -e.facing * swing * 4 * s;
      } else if (mv === 'sweep' || mv === 'ashiwaza' || mv === 'rasteira' || mv === 'anklepick') {
        targetTorsoAngle = -e.facing * (0.26 + swing * 0.22);
        targetHipDrop = 42 * s;
      } else {
        targetTorsoAngle = e.facing * (0.14 + 0.24 * swing);
        targetHipDrop = 63.5 * s;
        targetHipShiftX = e.facing * swing * 5 * s;
      }
    } else if (isShooter) {
      targetTorsoAngle = e.facing * 0.09;
      targetHipDrop = 64 * s + breath * 0.7;
    }

    if (e.landingCushionTimer > 0) {
      const lp = e.landingCushionTimer / 0.14;
      targetHipDrop -= Math.sin(lp * Math.PI) * 13 * s;
    }

    if (instantSpin) {
      e.smoothTorsoAngle = targetTorsoAngle;
    } else {
      const rotBlend = Math.min(1, dt * (e.attackActive ? 22 : 14));
      e.smoothTorsoAngle += (targetTorsoAngle - e.smoothTorsoAngle) * rotBlend;
    }
    const posBlend = Math.min(1, dt * (e.attackActive ? 22 : 14));
    e.smoothHipDrop += (targetHipDrop - e.smoothHipDrop) * posBlend;
    e.smoothHipShiftX += (targetHipShiftX - e.smoothHipShiftX) * posBlend;

    const torsoAngle = e.smoothTorsoAngle;
    const hipY = GROUND_Y - e.attackJumpY - e.smoothHipDrop;
    const hip: Vec2 = { x: e.x + e.smoothHipShiftX, y: hipY };

    const neck: Vec2 = {
      x: hip.x + Math.sin(torsoAngle) * m.torsoLen * s,
      y: hip.y - Math.cos(torsoAngle) * m.torsoLen * s,
    };

    const solveStraightLeg = (root: Vec2, target: Vec2): { mid: Vec2; end: Vec2 } => {
      const dx = target.x - root.x;
      const dy = target.y - root.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const clamped = Math.min(legLen, dist);
      const ex = root.x + (dx / dist) * clamped;
      const ey = root.y + (dy / dist) * clamped;
      const ratio = m.thighLen / (m.thighLen + m.shinLen);
      return {
        mid: { x: root.x + (ex - root.x) * ratio, y: root.y + (ey - root.y) * ratio },
        end: { x: ex, y: ey },
      };
    };

    let footLTarget: Vec2 = isJumpKick
      ? { x: hip.x - e.facing * 22 * s, y: hip.y + 56 * s }
      : { x: e.plantedLeftX, y: GROUND_Y - liftL };
    let footRTarget: Vec2 = { x: e.plantedRightX, y: GROUND_Y - liftR };

    if (!isArmed && !isShooter && e.attackActive) {
      if (mv === 'teep' || mv === 'chasse' || mv === 'tantui') {
        footRTarget = { x: hip.x + e.facing * (24 + swing * 48) * s, y: hip.y + (6 - swing * 16) * s };
      } else if (mv === 'calf') {
        footRTarget = { x: hip.x + e.facing * (20 + swing * 48) * s, y: GROUND_Y - swing * 22 * s };
      } else if (mv === 'axe') {
        const ang = p < 0.45 ? -Math.PI * 0.4 : Math.PI * 0.1;
        footRTarget = { x: hip.x + e.facing * Math.cos(ang) * legLen, y: hip.y + Math.sin(ang) * legLen };
      } else if (mv === 'meialua') {
        const arc = -Math.PI * 0.44 * swing;
        footRTarget = { x: hip.x + e.facing * Math.cos(arc) * legLen, y: hip.y + Math.sin(arc) * legLen };
      } else if (mv === 'sweep' || mv === 'ashiwaza' || mv === 'rasteira' || mv === 'anklepick') {
        footLTarget = { x: e.x - e.facing * 8 * s, y: GROUND_Y };
        footRTarget = { x: hip.x + e.facing * (18 + swing * 54) * s, y: GROUND_Y - 2 };
      } else if (mv === 'tornado' || mv === 'scissor') {
        footRTarget = { x: hip.x + e.facing * 66 * s, y: hip.y - 12 * s };
      }
    }

    const isEnemyKicking = !isArmed && !isShooter && e.attackActive && ['teep', 'chasse', 'tantui', 'calf', 'axe', 'meialua', 'sweep', 'ashiwaza', 'rasteira', 'anklepick', 'tornado', 'scissor'].includes(mv);
    const kneeBendDir: 1 | -1 = e.facing > 0 ? -1 : 1;
    const ikL = solveTwoBoneIK(hip, footLTarget, m.thighLen * s, m.shinLen * s, kneeBendDir);
    const ikR = isEnemyKicking
      ? solveStraightLeg(hip, footRTarget)
      : solveTwoBoneIK(hip, footRTarget, m.thighLen * s, m.shinLen * s, kneeBendDir);

    const lSh = { x: neck.x - e.facing * 8.5 * s, y: neck.y + 3 * s };
    const rSh = { x: neck.x + e.facing * 8.5 * s, y: neck.y + 3 * s };

    // Lock shooter rifle straight forward along enemy facing direction
    const targetAim = e.facing > 0 ? 0 : Math.PI;
    if (Math.cos(targetAim) * Math.cos(e.aimAngle) < 0) {
      e.aimAngle = targetAim;
    } else {
      const aimDelta = Math.atan2(Math.sin(targetAim - e.aimAngle), Math.cos(targetAim - e.aimAngle));
      e.aimAngle += aimDelta * Math.min(1, dt * 16);
    }

    const guardWave = Math.sin(this.time * 3.6 + e.id * 1.1);
    const guardWeave = Math.sin(this.time * 1.8 + e.id * 0.7) * 2.0 * s;
    const eWalkWave = moving ? Math.sin(e.walkPhase * Math.PI * 2) * 4.2 * speedRatio * s : 0;
    const eWalkLift = moving ? Math.abs(Math.cos(e.walkPhase * Math.PI * 2)) * 2.0 * speedRatio * s : 0;
    let lHandTarget: Vec2 = {
      x: lSh.x + e.facing * (12 * s - guardWeave * 0.5 + eWalkWave * 0.8),
      y: lSh.y + (-12 - guardWave * 1.3) * s + eWalkLift * 0.4,
    };
    let rHandTarget: Vec2 = {
      x: rSh.x + e.facing * (20 * s + guardWeave - eWalkWave),
      y: rSh.y + (-10 + guardWave * 1.8) * s - eWalkLift * 0.4,
    };
    if (e.stunTimer > 0 && !isArmed && !isShooter) {
      // Defensive recoil: open hands pop up naturally near chest/face when struck
      lHandTarget = { x: lSh.x + e.facing * 8 * s, y: lSh.y - 16 * s };
      rHandTarget = { x: rSh.x + e.facing * 18 * s, y: rSh.y - 14 * s };
    } else if (!isArmed && !isShooter && e.attackActive) {
      const eSnap =
        p < 0.28
          ? 1 - Math.pow(1 - p / 0.28, 2.3)
          : Math.cos(((p - 0.28) / 0.72) * Math.PI * 0.5);
      if (mv === 'jab_l') {
        lHandTarget = { x: lSh.x + e.facing * (12 + eSnap * 40) * s, y: lSh.y + (-10 + eSnap * 6) * s };
        rHandTarget = { x: rSh.x + e.facing * 13 * s, y: rSh.y - 12 * s };
      } else if (mv === 'cross_r') {
        rHandTarget = { x: rSh.x + e.facing * (13 + eSnap * 40) * s, y: rSh.y + (-10 + eSnap * 7) * s };
        lHandTarget = { x: lSh.x + e.facing * 11 * s, y: lSh.y - 12 * s };
      } else if (mv === 'teep' || mv === 'chasse' || mv === 'tantui') {
        lHandTarget = { x: lSh.x - e.facing * (20 + swing * 16) * s, y: lSh.y + 10 * s };
        rHandTarget = { x: rSh.x - e.facing * (14 + swing * 16) * s, y: rSh.y + 16 * s };
      } else if (mv === 'sweep' || mv === 'ashiwaza' || mv === 'rasteira' || mv === 'anklepick') {
        lHandTarget = { x: hip.x - e.facing * 20 * s, y: GROUND_Y - 6 };
        rHandTarget = { x: rSh.x + e.facing * 18 * s, y: rSh.y - 8 * s };
      } else if (mv === 'calf') {
        lHandTarget = { x: hip.x - e.facing * 22 * s, y: hip.y + 6 * s };
        rHandTarget = { x: rSh.x - e.facing * 10 * s, y: rSh.y + 14 * s };
      } else {
        lHandTarget = { x: lSh.x + e.facing * 12 * s, y: lSh.y - 10 * s };
        rHandTarget = { x: rSh.x + e.facing * 22 * s, y: rSh.y - 8 * s };
      }
    }

    // Natural 45-degree diagonal top-forward sword angle (middle of X and Y top axis)
    const diagSwordAng = e.facing > 0 ? -Math.PI * 0.25 : Math.PI + Math.PI * 0.25;
    let swordAng = diagSwordAng;
    let useTwoHandSword = false;

    let forceBackElbowL = false;
    let forceBackElbowR = false;

    if (isArmed) {
      const f = e.facing;
      const worldAng = (localRad: number) => (f > 0 ? localRad : Math.PI - localRad);
      if (!e.attackActive) {
        // Calm samurai battojutsu stance: left hand holds obi scabbard mouth, right hand poised over hilt!
        useTwoHandSword = false;
        forceBackElbowL = true;
        forceBackElbowR = true;
        e.swordZDepth = 0;
        e.swordRollX = 0;
        const readyBob = Math.sin(this.time * 2.8 + e.id) * 1.1 * s;
        lHandTarget = { x: hip.x - f * 2 * s, y: hip.y - 3 * s + readyBob * 0.4 };
        rHandTarget = { x: hip.x + f * 18 * s, y: hip.y - 11 * s + readyBob };
        swordAng = worldAng(-0.34);
      } else {
        // Authentic 3-step samurai iaido choreography
        if (mv === 'iaido_fwd') {
          // 1. Iai Giri: coiled quick-draw horizontal cut (-z -> +z) + zanshin hold
          useTwoHandSword = false;
          forceBackElbowL = true;
          if (p < 0.26) {
            const c = p / 0.26;
            forceBackElbowR = true;
            e.swordZDepth = -0.45;
            e.swordRollX = 0;
            lHandTarget = { x: hip.x - f * 3 * s, y: hip.y - 2 * s };
            rHandTarget = { x: hip.x + f * (16 - c * 4) * s, y: hip.y - (10 - c * 1) * s };
            swordAng = worldAng(-0.34 + c * 0.14);
          } else {
            const sw = Math.min(1, (p - 0.26) / 0.2);
            const ease = 1 - Math.pow(1 - sw, 2.6);
            e.swordZDepth = -0.45 + ease * 1.45;
            e.swordRollX = Math.sin(sw * Math.PI) * 0.42;
            lHandTarget = { x: hip.x - f * 12 * s, y: hip.y - 1 * s };
            rHandTarget = {
              x: rSh.x + f * (8 + ease * 40) * s,
              y: rSh.y + (20 - ease * 12) * s,
            };
            swordAng = worldAng(-0.2 + ease * 0.34);
          }
        } else if (mv === 'iaido_up') {
          // 2. Kiriage: low diagonal draw -> rising upper cut (-z -> +z upper)
          useTwoHandSword = false;
          forceBackElbowL = true;
          if (p < 0.24) {
            forceBackElbowR = true;
            e.swordZDepth = -0.65;
            e.swordRollX = 0;
            lHandTarget = { x: hip.x - f * 10 * s, y: hip.y + 3 * s };
            rHandTarget = { x: hip.x + f * 6 * s, y: hip.y + 10 * s };
            swordAng = worldAng(0.68);
          } else {
            const sw = Math.min(1, (p - 0.24) / 0.24);
            const ease = 1 - Math.pow(1 - sw, 2.5);
            e.swordZDepth = -0.65 + ease * 1.65;
            e.swordRollX = -Math.sin(sw * Math.PI) * 0.46;
            lHandTarget = { x: hip.x - f * 14 * s, y: hip.y + 2 * s };
            rHandTarget = {
              x: rSh.x + f * (14 + ease * 26) * s,
              y: rSh.y + (24 - ease * 50) * s,
            };
            swordAng = worldAng(0.68 - ease * 1.7);
          }
        } else {
          // 3. One-handed Jodan Kesagiri -> Noto clean return into hip scabbard
          if (p < 0.26) {
            const c = p / 0.26;
            useTwoHandSword = false;
            forceBackElbowL = true;
            e.swordZDepth = 0.85;
            e.swordRollX = 0;
            lHandTarget = { x: hip.x - f * (6 + c * 4) * s, y: hip.y - 2 * s };
            rHandTarget = { x: rSh.x + f * (16 - c * 4) * s, y: rSh.y - (26 + c * 8) * s };
            swordAng = worldAng(-1.72 - c * 0.28);
          } else if (p < 0.56) {
            const sw = Math.min(1, (p - 0.26) / 0.22);
            const ease = 1 - Math.pow(1 - sw, 2.4);
            useTwoHandSword = false;
            forceBackElbowL = true;
            e.swordZDepth = 0.85 - ease * 0.55;
            e.swordRollX = Math.sin(sw * Math.PI) * 0.38;
            lHandTarget = { x: hip.x - f * (10 + ease * 6) * s, y: hip.y - 1 * s };
            rHandTarget = {
              x: rSh.x + f * (12 + ease * 32) * s,
              y: rSh.y + (-34 + ease * 52) * s,
            };
            swordAng = worldAng(-2.0 + ease * 2.58);
          } else {
            // Noto: left hand catches scabbard mouth, right hand smoothly aligns blade back into obi holder!
            const nt = Math.min(1, (p - 0.56) / 0.44);
            const ease = nt * nt * (3 - 2 * nt);
            useTwoHandSword = false;
            forceBackElbowL = true;
            forceBackElbowR = ease > 0.35;
            e.swordZDepth = 0.3 - ease * 0.95;
            e.swordRollX = 0;
            lHandTarget = { x: hip.x - f * 2 * s, y: hip.y - 3 * s };
            rHandTarget = {
              x: rSh.x + f * (44 - ease * 34) * s,
              y: rSh.y + (18 + ease * 18) * s,
            };
            swordAng = worldAng(0.58 - ease * 0.92);
          }
        }
      }
    } else if (isShooter) {
      // Trigger hand seated comfortably forward of shoulder; forehand ahead along barrel!
      const recoilKick = e.fireRecoil * 6 * s;
      const aimX = Math.cos(e.aimAngle);
      const aimY = Math.sin(e.aimAngle);
      rHandTarget = {
        x: rSh.x + aimX * (16 * s - recoilKick) + e.facing * 4 * s,
        y: rSh.y + 5 * s + aimY * (16 * s - recoilKick),
      };
      lHandTarget = {
        x: rHandTarget.x + aimX * 20 * s,
        y: rHandTarget.y + aimY * 20 * s,
      };
    }

    const armBendDir = (sh: Vec2, target: Vec2, forceBack = false): 1 | -1 => {
      if (forceBack) return e.facing > 0 ? -1 : 1;
      return (target.x - sh.x) * e.facing >= -2
        ? (e.facing > 0 ? 1 : -1)
        : (e.facing > 0 ? -1 : 1);
    };
    const elbowBendDir: 1 | -1 = e.facing > 0 ? 1 : -1;
    const armR = solveTwoBoneIK(rSh, rHandTarget, m.upperArmLen * s, m.foreArmLen * s, armBendDir(rSh, rHandTarget, forceBackElbowR));

    if (useTwoHandSword) {
      const gripOffset = 12 * s;
      lHandTarget = {
        x: armR.end.x - Math.cos(swordAng) * gripOffset,
        y: armR.end.y - Math.sin(swordAng) * gripOffset,
      };
    } else if (isShooter) {
      const foreOffset = 20 * s;
      lHandTarget = {
        x: armR.end.x + Math.cos(e.aimAngle) * foreOffset,
        y: armR.end.y + Math.sin(e.aimAngle) * foreOffset,
      };
    }

    const armL = solveTwoBoneIK(lSh, lHandTarget, m.upperArmLen * s, m.foreArmLen * s, armBendDir(lSh, lHandTarget, forceBackElbowL));
    if (useTwoHandSword || isShooter) {
      const tx = lHandTarget.x;
      const ty = lHandTarget.y;
      if (Math.hypot(armL.end.x - tx, armL.end.y - ty) > 4) {
        armL.end = { x: tx, y: ty };
        armL.mid = {
          x: (lSh.x + tx) * 0.5 + elbowBendDir * 4 * s,
          y: (lSh.y + ty) * 0.5 + 8 * s,
        };
      }
    }

    const lookDy = Math.max(-0.45, Math.min(0.45, ((this.hero.y - 72) - (neck.y - 16)) / 260));
    const targetHeadAngle = e.facing * 0.12 + lookDy * 0.18;
    e.smoothHeadAngle += (targetHeadAngle - e.smoothHeadAngle) * Math.min(1, dt * 14);

    e.pose = {
      hipX: hip.x,
      hipY: hip.y,
      torsoAngle,
      headAngle: instantSpin ? 0 : e.smoothHeadAngle,
      eyeLookX: e.facing * 0.45,
      eyeLookY: lookDy * 0.42,
      eyeNarrow: e.attackActive ? 0.8 : 0.35,
      lShoulder: lSh,
      rShoulder: rSh,
      lElbow: armL.mid,
      rElbow: armR.mid,
      lHand: armL.end,
      rHand: armR.end,
      lKnee: ikL.mid,
      rKnee: ikR.mid,
      lFoot: ikL.end,
      rFoot: ikR.end,
      swordAngles: [swordAng, swordAng],
      gunAngles: [e.aimAngle, e.aimAngle],
    };
  }

  private updateGrabbedEnemyPose(e: EnemyEntity, p: number, dt: number) {
    const h = this.hero;
    const m = HERO_METRICS;
    const s = e.scale;
    const torsoLen = m.torsoLen * s;
    const f = h.facing;

    e.facing = f === 1 ? -1 : 1;

    let hip: Vec2;
    let torsoAngle: number;

    if (p < 0.16) {
      // Phase 1: Collar/waist snatch right in front of hero
      const g = p / 0.16;
      torsoAngle = -f * (0.12 + g * 0.18);
      hip = {
        x: h.x + f * (34 - g * 3),
        y: GROUND_Y - 56 * s - g * 10,
      };
    } else if (p < 0.54) {
      // Phase 2: Rocket sky ascent hoisting enemy cleanly forward-above hero's shoulder (no torso/head collision!)
      const t = (p - 0.16) / 0.38;
      const st = t * t * (3 - 2 * t);
      const midX = h.x + f * (32 - st * 4);
      const midY = h.y - (76 + st * 28);
      torsoAngle = -f * 0.3 + st * (f * (Math.PI * 0.78 + 0.3));
      hip = {
        x: midX - Math.sin(torsoAngle) * torsoLen * 0.5,
        y: midY + Math.cos(torsoAngle) * torsoLen * 0.5,
      };
    } else {
      // Phase 3: Apex overhead coil before vertical downward hurl
      const cp = Math.min(1, (p - 0.54) / 0.1);
      const midX = h.x + f * (28 + cp * 6);
      const midY = h.y - (104 - cp * 18);
      torsoAngle = f * Math.PI * (0.78 + cp * 0.14);
      hip = {
        x: midX - Math.sin(torsoAngle) * torsoLen * 0.5,
        y: midY + Math.cos(torsoAngle) * torsoLen * 0.5,
      };
    }

    e.x = hip.x;
    e.y = hip.y + 46 * s;
    e.ragdollAngle = torsoAngle;

    const neck: Vec2 = {
      x: hip.x + Math.sin(torsoAngle) * torsoLen,
      y: hip.y - Math.cos(torsoAngle) * torsoLen,
    };

    const lSh = { x: neck.x - f * 6 * s, y: neck.y + 3 * s };
    const rSh = { x: neck.x + f * 6 * s, y: neck.y + 3 * s };

    // Body-local leg extension vector (always pointing OUT away from hip, NEVER back through torso/head!)
    const legAxisX = -Math.sin(torsoAngle);
    const legAxisY = Math.cos(torsoAngle);
    const perpX = Math.cos(torsoAngle);
    const perpY = Math.sin(torsoAngle);
    const flail = p < 0.16 ? 0 : Math.sin(this.time * 20) * 6 * s;

    const footLTarget =
      p < 0.16
        ? { x: hip.x + f * 10 * s, y: GROUND_Y - (p / 0.16) * 8 }
        : {
            x: hip.x + legAxisX * 52 * s - perpX * (14 * s + flail),
            y: hip.y + legAxisY * 52 * s - perpY * (14 * s + flail),
          };
    const footRTarget =
      p < 0.16
        ? { x: hip.x + f * 24 * s, y: GROUND_Y - (p / 0.16) * 16 }
        : {
            x: hip.x + legAxisX * 48 * s + perpX * (14 * s - flail),
            y: hip.y + legAxisY * 48 * s + perpY * (14 * s - flail),
          };

    const kneeBend: 1 | -1 = f > 0 ? 1 : -1;
    const legL = solveTwoBoneIK(hip, footLTarget, m.thighLen * s, m.shinLen * s, kneeBend);
    const legR = solveTwoBoneIK(hip, footRTarget, m.thighLen * s, m.shinLen * s, kneeBend);

    const handLTarget =
      p < 0.16
        ? { x: lSh.x + f * 20 * s, y: lSh.y - 10 * s }
        : {
            x: lSh.x + legAxisX * 26 * s - perpX * 16 * s,
            y: lSh.y + legAxisY * 26 * s - perpY * 16 * s,
          };
    const handRTarget =
      p < 0.16
        ? { x: rSh.x + f * 26 * s, y: rSh.y - 2 * s }
        : {
            x: rSh.x + legAxisX * 22 * s + perpX * 16 * s,
            y: rSh.y + legAxisY * 22 * s + perpY * 16 * s,
          };

    const armL = solveTwoBoneIK(lSh, handLTarget, m.upperArmLen * s, m.foreArmLen * s, -kneeBend as 1 | -1);
    const armR = solveTwoBoneIK(rSh, handRTarget, m.upperArmLen * s, m.foreArmLen * s, kneeBend);

    e.pose = {
      hipX: hip.x,
      hipY: hip.y,
      torsoAngle,
      headAngle: 0,
      eyeLookX: 0,
      eyeLookY: 0,
      eyeNarrow: 0.95,
      lShoulder: lSh,
      rShoulder: rSh,
      lElbow: armL.mid,
      rElbow: armR.mid,
      lHand: armL.end,
      rHand: armR.end,
      lKnee: legL.mid,
      rKnee: legR.mid,
      lFoot: legL.end,
      rFoot: legR.end,
      swordAngles: [torsoAngle - f * 0.6, torsoAngle - f * 0.6],
      gunAngles: [torsoAngle, torsoAngle],
    };
    void dt;
  }

  // Airborne knock-back flight -> forceful concrete slam KO pose (ZERO hip spin/windmill rotation, exact IK bone lengths)
  private updateEnemyDeathPose(e: EnemyEntity, dt: number) {
    const m = HERO_METRICS;
    const s = e.scale;
    const d: 1 | -1 = e.deathDir ?? (e.facing > 0 ? -1 : 1);
    const p = e.deathImpacted ? 1 : Math.max(0, Math.min(0.86, e.deathTimer / 0.56));

    type DeathFrame = {
      t: number;
      hip: [number, number];
      torso: number;
      lFoot: [number, number];
      rFoot: [number, number];
      lHand: [number, number];
      rHand: [number, number];
      headTilt: number;
    };

    // Launch Shock -> Fall Straight Arc -> Relaxed Descent -> Flat Back KO Rest (minimal knee bend, zero backward snap)
    const frames: DeathFrame[] = [
      { t: 0.0, hip: [0, -66], torso: 0.22, lFoot: [-14, -4], rFoot: [-2, -2], lHand: [-18, -100], rHand: [12, -98], headTilt: 0.14 },
      { t: 0.34, hip: [0, -40], torso: 0.94, lFoot: [-56, -24], rFoot: [-48, -14], lHand: [10, -70], rHand: [54, -74], headTilt: 0.14 },
      { t: 0.68, hip: [4, -20], torso: 1.36, lFoot: [-60, -10], rFoot: [-54, -6], lHand: [26, -32], rHand: [82, -30], headTilt: 0.06 },
      { t: 1.0, hip: [8, -8], torso: 1.54, lFoot: [-60, -4], rFoot: [-56, -3], lHand: [32, -4], rHand: [94, -4], headTilt: 0.02 },
    ];

    let a = frames[frames.length - 1];
    let b = frames[frames.length - 1];
    let u = 0;
    for (let i = 0; i < frames.length - 1; i++) {
      if (p >= frames[i].t && p <= frames[i + 1].t) {
        a = frames[i];
        b = frames[i + 1];
        const rawU = (p - a.t) / Math.max(0.001, b.t - a.t);
        u = rawU * rawU * (3 - 2 * rawU);
        break;
      }
    }

    const lerp = (x0: number, x1: number) => x0 + (x1 - x0) * u;
    const pt = (p0: [number, number], p1: [number, number]): Vec2 => ({
      x: e.x + d * lerp(p0[0], p1[0]) * s,
      y: e.y + lerp(p0[1], p1[1]) * s,
    });

    const hip = pt(a.hip, b.hip);
    const torsoAngle = d * lerp(a.torso, b.torso);
    const neck: Vec2 = {
      x: hip.x + Math.sin(torsoAngle) * m.torsoLen * s,
      y: Math.min(e.y - 11 * s, hip.y - Math.cos(torsoAngle) * m.torsoLen * s),
    };
    const lSh = { x: neck.x - d * 4 * s, y: Math.min(e.y - 6 * s, neck.y + 3 * s) };
    const rSh = { x: neck.x + d * 4 * s, y: Math.min(e.y - 6 * s, neck.y + 3 * s) };

    const floorClamp = (v: Vec2, pad: number): Vec2 => ({
      x: v.x,
      y: Math.min(e.y - pad * s, v.y),
    });

    // Forward pole target matches -e.facing (since e.facing = -d, -e.facing = +d!)
    // Knees bend naturally forward/upward toward sky (clamped cleanly to 6°..48°, never hyperextending backward!)
    const kneeBend: 1 | -1 = d;
    const legL = solveTwoBoneIKConstrained(hip, floorClamp(pt(a.lFoot, b.lFoot), 2), m.thighLen * s, m.shinLen * s, kneeBend, 6, 48);
    const legR = solveTwoBoneIKConstrained(hip, floorClamp(pt(a.rFoot, b.rFoot), 2), m.thighLen * s, m.shinLen * s, kneeBend, 6, 48);
    const armL = solveTwoBoneIKConstrained(lSh, floorClamp(pt(a.lHand, b.lHand), 3), m.upperArmLen * s, m.foreArmLen * s, kneeBend, 8, 95);
    const armR = solveTwoBoneIKConstrained(rSh, floorClamp(pt(a.rHand, b.rHand), 3), m.upperArmLen * s, m.foreArmLen * s, (-d) as 1 | -1, 8, 95);

    legL.mid = floorClamp(legL.mid, 4);
    legR.mid = floorClamp(legR.mid, 4);
    armL.mid = floorClamp(armL.mid, 4);
    armR.mid = floorClamp(armR.mid, 4);

    e.smoothTorsoAngle = torsoAngle;
    e.smoothHipDrop = e.y - hip.y;
    e.ragdollAngle = 0;
    e.ragdollSpin = 0;

    e.pose = {
      hipX: hip.x,
      hipY: hip.y,
      torsoAngle,
      headAngle: d * lerp(a.headTilt, b.headTilt),
      eyeLookX: 0,
      eyeLookY: 0,
      eyeNarrow: 1.0,
      lShoulder: lSh,
      rShoulder: rSh,
      lElbow: armL.mid,
      rElbow: armR.mid,
      lHand: armL.end,
      rHand: armR.end,
      lKnee: legL.mid,
      rKnee: legR.mid,
      lFoot: legL.end,
      rFoot: legR.end,
      swordAngles: [torsoAngle + d * 0.4, torsoAngle + d * 0.4],
      gunAngles: [torsoAngle, torsoAngle],
    };
    void dt;
  }

  private updateEnemyRagdollPose(e: EnemyEntity, dt: number) {
    // Spring-damped trailing limbs behind the enemy's real linear velocity!
    const targetLagX = Math.max(-38, Math.min(38, -e.vx * 0.065));
    const targetLagY = Math.max(-38, Math.min(38, -e.vy * 0.065));
    e.ragdollLimbLagX += (targetLagX - e.ragdollLimbLagX) * Math.min(1, dt * 12);
    e.ragdollLimbLagY += (targetLagY - e.ragdollLimbLagY) * Math.min(1, dt * 12);

    const m = HERO_METRICS;
    const s = e.scale;
    const hip: Vec2 = { x: e.x, y: e.y - 46 * s };
    const torsoAngle = 0;
    const neck: Vec2 = {
      x: hip.x + Math.sin(torsoAngle) * m.torsoLen * s,
      y: hip.y - Math.cos(torsoAngle) * m.torsoLen * s,
    };

    const lx = e.ragdollLimbLagX;
    const ly = e.ragdollLimbLagY;
    const flail = Math.sin(this.time * 14 + e.id) * 6 * s;

    // Torso-local basis so limbs stay attached and aligned cleanly with pelvis orientation
    const legAxisX = -Math.sin(torsoAngle);
    const legAxisY = Math.cos(torsoAngle);
    const perpX = Math.cos(torsoAngle);
    const perpY = Math.sin(torsoAngle);
    const forwardSign: 1 | -1 = e.facing;
    const kneeBend: 1 | -1 = e.facing > 0 ? -1 : 1;

    const footLTarget: Vec2 = {
      x: hip.x + legAxisX * 62 * s - perpX * (10 * s) + lx * 0.25,
      y: hip.y + legAxisY * 62 * s - perpY * (10 * s) + ly * 0.25 + flail * 0.5,
    };
    const footRTarget: Vec2 = {
      x: hip.x + legAxisX * 66 * s + perpX * (10 * s) + lx * 0.25,
      y: hip.y + legAxisY * 66 * s + perpY * (10 * s) + ly * 0.25 - flail * 0.5,
    };
    const legL = solveTwoBoneIKConstrained(hip, footLTarget, m.thighLen * s, m.shinLen * s, kneeBend, 6, 58);
    const legR = solveTwoBoneIKConstrained(hip, footRTarget, m.thighLen * s, m.shinLen * s, kneeBend, 6, 58);

    const lSh = { x: neck.x - forwardSign * 5 * s, y: neck.y + 3 * s };
    const rSh = { x: neck.x + forwardSign * 5 * s, y: neck.y + 3 * s };
    const handLTarget: Vec2 = {
      x: lSh.x - perpX * 26 * s - legAxisX * 14 * s + lx * 0.35,
      y: lSh.y - perpY * 26 * s - legAxisY * 14 * s + ly * 0.35 + flail,
    };
    const handRTarget: Vec2 = {
      x: rSh.x + perpX * 28 * s - legAxisX * 12 * s + lx * 0.35,
      y: rSh.y + perpY * 28 * s - legAxisY * 12 * s + ly * 0.35 - flail,
    };
    const armL = solveTwoBoneIKConstrained(lSh, handLTarget, m.upperArmLen * s, m.foreArmLen * s, kneeBend, 10, 105);
    const armR = solveTwoBoneIKConstrained(rSh, handRTarget, m.upperArmLen * s, m.foreArmLen * s, (-kneeBend) as 1 | -1, 10, 105);

    e.pose = {
      hipX: hip.x,
      hipY: hip.y,
      torsoAngle,
      headAngle: -lx * 0.015,
      eyeLookX: 0,
      eyeLookY: 0,
      eyeNarrow: 0.9,
      lShoulder: lSh,
      rShoulder: rSh,
      lElbow: armL.mid,
      rElbow: armR.mid,
      lHand: armL.end,
      rHand: armR.end,
      lKnee: legL.mid,
      rKnee: legR.mid,
      lFoot: legL.end,
      rFoot: legR.end,
      swordAngles: [torsoAngle + 1.2, torsoAngle - 0.8],
      gunAngles: [torsoAngle, torsoAngle],
    };
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 7) p.trail.shift();

      if (p.y >= GROUND_Y - 2) {
        p.y = GROUND_Y - 4;
        this.detonateProjectile(p, null);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.life <= 0 || p.x < -100 || p.x > WORLD_WIDTH + 100) {
        if (p.life <= 0) this.detonateProjectile(p, null);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.owner === 'hero') {
        let hitEnemyId: number | null = null;
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (Math.hypot(e.x - p.x, e.y - 68 - p.y) < 52 * e.scale) {
            this.applyHitToEnemy(e, {
              damage: p.damage,
              knockX: Math.sign(p.vx) * 180,
              knockY: e.airState === 'ragdoll' ? -360 : -120,
              hitstop: 0.02,
              color: p.color,
              heavy: false,
            });
            hitEnemyId = e.id;
            break;
          }
        }
        if (hitEnemyId !== null) {
          this.detonateProjectile(p, hitEnemyId);
          this.projectiles.splice(i, 1);
        }
      } else {
        if (Math.hypot(this.hero.x - p.x, this.hero.y - 70 - p.y) < 42) {
          if (this.rightParrying || this.hero.action === 'parry') {
            this.triggerBulletTimeParry();
            // Reflect enemy shot cleanly back as supercharged blast round!
            p.owner = 'hero';
            p.vx = -p.vx * 1.45;
            p.vy = -p.vy * 1.45;
            p.color = '#38BDF8';
            p.coreColor = '#ECFEFF';
            p.damage = 38;
          } else {
            this.resolveEnemyHitOnHero({
              facing: Math.sign(p.vx || 1) as 1 | -1,
              kind: 'gunner',
            } as EnemyEntity);
            this.detonateProjectile(p, 'hero');
            this.projectiles.splice(i, 1);
          }
        }
      }
    }
  }

  private updateBeam(dt: number) {
    if (!this.beam) return;
    const b = this.beam;
    b.life += dt;
    b.x = this.hero.x + this.hero.facing * 44;
    b.y = this.hero.y - 82;
    b.hitCooldown -= dt;

    if (b.hitCooldown <= 0) {
      b.hitCooldown = 0.09;
      const dx = Math.cos(b.angle);
      const dy = Math.sin(b.angle);
      for (const e of this.enemies) {
        if (e.dead) continue;
        const ex = e.x - b.x;
        const ey = (e.y - 68) - b.y;
        const proj = ex * dx + ey * dy;
        const perp = Math.abs(ex * -dy + ey * dx);
        if (proj > 0 && proj < b.length && perp < b.width * 0.95) {
          this.applyHitToEnemy(e, {
            damage: 24,
            knockX: Math.sign(dx || 1) * 460,
            knockY: -440,
            hitstop: 0.015,
            color: '#FDE047',
            heavy: true,
          });
        }
      }
      this.spawnSparks(b.x + dx * 240, b.y + dy * 240, 4, '#FDE047', 260, true);
    }

    if (b.life >= b.maxLife) {
      this.beam = null;
    }
  }

  private updateVfx(dt: number) {
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].alpha -= dt * 3.1;
      if (this.afterimages[i].alpha <= 0) this.afterimages.splice(i, 1);
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life += dt;
      if (this.slashes[i].life >= this.slashes[i].maxLife) this.slashes.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      s.vy += s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y > GROUND_Y + 4 && s.vy > 0) {
        s.y = GROUND_Y + 4;
        s.vy = -s.vy * 0.42;
        s.vx *= 0.72;
      }
      if (s.life >= s.maxLife) this.sparks.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 14);
      if (r.life >= r.maxLife) this.rings.splice(i, 1);
    }
  }

  private updateCamera(rawDt: number) {
    this.camX += (this.targetCamX - this.camX) * Math.min(1, rawDt * 6.5);
    this.camY += (this.targetCamY - this.camY) * Math.min(1, rawDt * 6.5);
    this.camZoom += (this.targetCamZoom - this.camZoom) * Math.min(1, rawDt * 5.2);
    this.shakeMag *= Math.pow(0.008, rawDt);
    this.shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
    this.shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
  }

  private spawnSparks(x: number, y: number, count: number, color: string, speed: number, core = false) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      this.sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 90,
        life: 0,
        maxLife: 0.16 + Math.random() * 0.24,
        size: 2.2 + Math.random() * 3.4,
        color,
        core,
        gravity: 680,
      });
    }
  }

  private addShake(mag: number) {
    this.shakeMag = Math.min(20, Math.max(this.shakeMag, mag));
  }

  private findNearestEnemy(x: number, y: number, maxDist: number, airOnly: boolean): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestD = maxDist;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (airOnly && e.airState !== 'ragdoll') continue;
      const d = Math.hypot(e.x - x, (e.y - 60) - y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  // ---------------- Render ----------------
  private render() {
    const ctx = this.ctx;
    const style = COMBAT_STYLES[this.hero.activeStyle];
    const btMix = this.bulletTimeTimer > 0 ? Math.min(1, this.bulletTimeTimer * 2) : 0;

    // 1. Dusk urban skyline & sky parallax
    this.rooftop.renderBackground(ctx, this.viewW, this.viewH, this.camX, this.camY, this.time, btMix, style.primaryColor);

    // 2. Camera transform for world space
    const s = this.computeBaseScale() * this.camZoom;
    const halfViewW = (this.viewW * 0.5) / s;
    const halfViewH = (this.viewH * 0.5) / s;
    const viewRect = {
      left: this.camX - halfViewW,
      right: this.camX + halfViewW,
      top: this.camY - halfViewH,
      bottom: this.camY + halfViewH,
    };
    ctx.save();
    ctx.translate(this.viewW * 0.5 + this.shakeX, this.viewH * 0.5 + this.shakeY);
    ctx.scale(s, s);
    ctx.translate(-this.camX, -this.camY);

    // 3. Rooftop architecture, wet concrete, metal floor grates
    this.rooftop.renderRooftopWorld(ctx, this.time, style.primaryColor);

    // 4. Afterimage ghosts (trail behind hero during dashes/leaps/superman punch)
    for (const g of this.afterimages) {
      renderAfterimage(ctx, g);
    }

    const drawEnemy = (e: EnemyEntity) => {
      // Blazing streak behind enemy plummeting from top OR hurled across X as a Body Missile!
      if ((e.meteorSlam || e.bodyMissileActive) && !e.dead) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (e.bodyMissileActive && Math.abs(e.vx) > Math.abs(e.vy) * 0.85) {
          const dir = Math.sign(e.vx) || 1;
          const grad = ctx.createLinearGradient(e.x - dir * 180, e.y - 44, e.x + dir * 24, e.y - 44);
          grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
          grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.45)');
          grad.addColorStop(1, 'rgba(253, 224, 71, 0.92)');
          ctx.fillStyle = grad;
          ctx.fillRect(Math.min(e.x - dir * 180, e.x + dir * 24), e.y - 60, 204, 32);
        } else {
          const grad = ctx.createLinearGradient(e.x, e.y - 260, e.x, e.y + 10);
          grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
          grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.45)');
          grad.addColorStop(1, 'rgba(253, 224, 71, 0.92)');
          ctx.fillStyle = grad;
          ctx.fillRect(e.x - 16, e.y - 260, 32, 270);
        }
        ctx.restore();
      }

      ctx.save();

      renderFighter(ctx, {
        pose: e.pose,
        facing: e.facing,
        style: COMBAT_STYLES.hand,
        isHero: false,
        enemyKind: e.kind,
        time: this.time,
        weapon:
          e.kind === 'blade'
            ? 'sword'
            : e.kind === 'gunner'
              ? 'rifle'
              : 'none',
        scale: e.scale,
        hitFlash: e.hitFlash,
        eyeColor: e.kind === 'enforcer' ? '#FB923C' : '#F43F5E',
        viewRect,
        swordSheathed: e.kind === 'blade' && (!e.attackActive || e.dead),
        swordZDepth: e.kind === 'blade' ? e.swordZDepth ?? 0 : 0,
        swordRollX: e.kind === 'blade' ? e.swordRollX ?? 0 : 0,
      });
      ctx.restore();

      // Crisp cross-star flash glint at the hip scabbard mouth right on quick-draw!
      if (!e.dead && e.kind === 'blade' && (e.bladeDrawFlash ?? 0) > 0.04) {
        const fl = e.bladeDrawFlash ?? 0;
        const gx = e.pose.hipX + e.facing * 12 * e.scale;
        const gy = e.pose.hipY - 4 * e.scale;
        const arm = (16 + (1 - fl) * 24) * e.scale;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(gx, gy);
        ctx.strokeStyle = hexAlpha('#FFF1F2', fl * 0.95);
        ctx.lineWidth = 3.2 * fl;
        ctx.beginPath();
        ctx.moveTo(-arm, 0);
        ctx.lineTo(arm, 0);
        ctx.moveTo(0, -arm * 0.72);
        ctx.lineTo(0, arm * 0.72);
        ctx.stroke();
        ctx.fillStyle = hexAlpha('#FFFFFF', fl);
        ctx.beginPath();
        ctx.arc(0, 0, 5.5 * fl * e.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Minimal unboxed enemy health bar floating overhead
      if (!e.dead && e.hp < e.maxHp) {
        const bw = 54 * e.scale;
        const bx = e.x - bw * 0.5;
        const by = e.pose.hipY - 96 * e.scale;
        ctx.fillStyle = 'rgba(10, 14, 24, 0.72)';
        ctx.fillRect(bx, by, bw, 5);
        ctx.fillStyle = e.kind === 'enforcer' ? '#FB923C' : '#F43F5E';
        ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 5);
      }

      // Subtle, soft attack wind-up indicator (tiny closing ring + gentle dot glint)
      if (!e.dead && e.attackActive && !e.attackHitDone && e.attackTimer < 0.22) {
        const tp = Math.max(0, Math.min(1, e.attackTimer / 0.22));
        const iy = e.pose.hipY - (e.hp < e.maxHp ? 111 : 96) * e.scale;
        const alpha = 0.24 + tp * 0.34;
        const ringR = 11 - tp * 6.5;

        ctx.save();
        ctx.translate(e.x, iy);

        // Delicate contracting timing ring
        ctx.strokeStyle = e.kind === 'enforcer' ? `rgba(253, 186, 116, ${alpha})` : `rgba(253, 164, 175, ${alpha})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // Tiny soft diamond center glint
        ctx.fillStyle = `rgba(254, 243, 199, ${alpha * 1.15})`;
        ctx.beginPath();
        ctx.moveTo(0, -3);
        ctx.lineTo(2.4, 0);
        ctx.lineTo(0, 3);
        ctx.lineTo(-2.4, 0);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
      }
    };

    // 5. Enemies (grabbed enemy drawn right behind hero's foreground arm grip)
    for (const e of this.enemies) {
      drawEnemy(e);
    }

    // 6. Hero Stickman + flowing follow-through scarf
    ctx.save();
    if (this.hero.scarfPoints.length >= 2) {
      const sp = this.hero.scarfPoints;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Soft active-style rim glow tracing the ribbon
      ctx.strokeStyle = hexAlpha(style.primaryColor, 0.55);
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(sp[0].x, sp[0].y);
      for (let i = 1; i < sp.length; i++) {
        const prev = sp[i - 1];
        const curr = sp[i];
        ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
      }
      ctx.lineTo(sp[sp.length - 1].x, sp[sp.length - 1].y);
      ctx.stroke();

      // Solid dark silhouette scarf ribbon
      ctx.strokeStyle = '#0A0D14';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
    }

    const weaponMode =
      this.hero.activeStyle === 'sword'
        ? 'sword'
        : this.hero.activeStyle === 'gun'
          ? 'gun'
          : this.hero.activeStyle === 'blaster'
            ? 'blaster'
            : 'none';
    renderFighter(ctx, {
      pose: this.hero.pose,
      facing: this.hero.facing,
      style,
      isHero: true,
      time: this.time,
      weapon: weaponMode,
      hitFlash: this.hero.hitFlash,
      parryActive: this.rightParrying || this.hero.action === 'parry',
      chargeLevel: this.hero.activeStyle === 'blaster' ? 0.55 + this.hero.chargeLevel * 0.45 : 0,
      isSuperman: this.hero.action === 'superman',
      viewRect,
    });
    ctx.restore();

    // 7. Super Power Hyper Beam
    if (this.beam) {
      const b = this.beam;
      const p = b.life / b.maxLife;
      const fade = p > 0.72 ? (1 - p) / 0.28 : 1;
      const w = b.width * fade * (0.9 + Math.sin(this.time * 55) * 0.14);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.globalCompositeOperation = 'lighter';
      // Outer purple energy
      ctx.fillStyle = hexAlpha(b.color, 0.42 * fade);
      ctx.fillRect(0, -w * 1.05, b.length, w * 2.1);
      // Mid gold-purple body
      ctx.fillStyle = hexAlpha(b.color, 0.85 * fade);
      ctx.fillRect(0, -w * 0.52, b.length, w * 1.04);
      // Blazing gold/white core
      ctx.fillStyle = b.coreColor;
      ctx.fillRect(0, -w * 0.24, b.length, w * 0.48);
      ctx.restore();
    }

    // 8. Tapered crescent slash smear arcs
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const sl of this.slashes) {
      const p = sl.life / sl.maxLife;
      const alpha = (1 - p) * 0.94;
      ctx.save();
      ctx.translate(sl.x, sl.y);
      ctx.scale(sl.facing, 1);
      if (sl.mode === 'thrust') {
        // Forward-shooting kinetic punch splash along facing axis (zero vertical up-down arc)
        if (sl.rotation) ctx.rotate(sl.rotation);
        const fullLen = sl.length ?? 76;
        const travel = p * fullLen * 0.48;
        const curLen = fullLen * (0.62 + (1 - p) * 0.38);
        const halfH = sl.thickness * (0.55 + (1 - p) * 0.45) * 0.5;
        const tipX = travel + curLen;
        const tailX = travel;

        // Main forward tapered spear body
        ctx.fillStyle = hexAlpha(sl.color, alpha * 0.9);
        ctx.beginPath();
        ctx.moveTo(tailX, 0);
        ctx.quadraticCurveTo(tailX + curLen * 0.58, -halfH * 1.15, tipX, 0);
        ctx.quadraticCurveTo(tailX + curLen * 0.58, halfH * 1.15, tailX, 0);
        ctx.closePath();
        ctx.fill();

        // Blazing inner forward core
        ctx.fillStyle = hexAlpha(sl.coreColor, alpha);
        ctx.beginPath();
        ctx.moveTo(tailX + curLen * 0.16, 0);
        ctx.quadraticCurveTo(tailX + curLen * 0.64, -halfH * 0.46, tipX - 2, 0);
        ctx.quadraticCurveTo(tailX + curLen * 0.64, halfH * 0.46, tailX + curLen * 0.16, 0);
        ctx.closePath();
        ctx.fill();

        // Subtle forward wind-slip streaks flanking the punch line
        ctx.strokeStyle = hexAlpha(sl.coreColor, alpha * 0.68);
        ctx.lineWidth = Math.max(1.2, sl.thickness * 0.14);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX + curLen * 0.18, -halfH * 1.45);
        ctx.lineTo(tipX - curLen * 0.16, -halfH * 0.72);
        ctx.moveTo(tailX + curLen * 0.18, halfH * 1.45);
        ctx.lineTo(tipX - curLen * 0.16, halfH * 0.72);
        ctx.stroke();

        // Forward nose shock chevron
        ctx.strokeStyle = hexAlpha(sl.color, alpha * 0.75);
        ctx.lineWidth = Math.max(1.5, sl.thickness * 0.2);
        ctx.beginPath();
        ctx.moveTo(tipX - halfH * 1.25, -halfH * 1.35);
        ctx.quadraticCurveTo(tipX + halfH * 0.55, 0, tipX - halfH * 1.25, halfH * 1.35);
        ctx.stroke();
      } else if (sl.zSweep) {
        // Z-axis perspective tapered splash crescent (-z dim/thin -> +z blazing/wide, or upper -> -z fade-out)
        if (sl.rotation) ctx.rotate(sl.rotation);
        ctx.scale(1, sl.scaleY ?? 0.38);
        const segs = 18;
        ctx.lineCap = 'round';
        for (let sIdx = 0; sIdx < segs; sIdx++) {
          const t0 = sIdx / segs;
          const t1 = (sIdx + 1) / segs;
          const tm = (t0 + t1) * 0.5;
          const a0 = sl.startAngle + (sl.endAngle - sl.startAngle) * t0;
          const a1 = sl.startAngle + (sl.endAngle - sl.startAngle) * t1;
          const zFactor =
            sl.zSweep === 'upperToNeg'
              ? 1 - tm * 0.85
              : 0.2 + Math.pow(tm, 0.85) * 1.1;
          const w = sl.thickness * (1 - p * 0.58) * zFactor;
          const segAlpha = alpha * Math.min(1, 0.28 + zFactor * 0.82);

          ctx.strokeStyle = hexAlpha(sl.color, segAlpha);
          ctx.lineWidth = w;
          ctx.beginPath();
          ctx.arc(0, 0, sl.radius, a0, a1, sl.endAngle < sl.startAngle);
          ctx.stroke();

          ctx.strokeStyle = hexAlpha(sl.coreColor, segAlpha);
          ctx.lineWidth = Math.max(1.2, w * 0.38);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = hexAlpha(sl.color, alpha);
        ctx.lineWidth = sl.thickness * (1 - p * 0.65);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, sl.radius, sl.startAngle, sl.endAngle, sl.endAngle < sl.startAngle);
        ctx.stroke();
        ctx.strokeStyle = hexAlpha(sl.coreColor, alpha);
        ctx.lineWidth = sl.thickness * 0.36 * (1 - p * 0.65);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 9. Energy projectiles with tapered motion trails
    for (const pr of this.projectiles) {
      if (pr.trail.length > 1) {
        ctx.strokeStyle = hexAlpha(pr.color, 0.65);
        ctx.lineWidth = pr.radius * 1.25;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pr.trail[0].x, pr.trail[0].y);
        for (let k = 1; k < pr.trail.length; k++) ctx.lineTo(pr.trail[k].x, pr.trail[k].y);
        ctx.stroke();
      }
      ctx.fillStyle = pr.color;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.radius * 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pr.coreColor;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.radius * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    // 10. Shockwave rings
    for (const r of this.rings) {
      const p = r.life / r.maxLife;
      ctx.strokeStyle = hexAlpha(r.color, (1 - p) * 0.85);
      ctx.lineWidth = r.lineWidth * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 11. Impact & Floor Friction Sparks
    for (const sp of this.sparks) {
      const p = sp.life / sp.maxLife;
      ctx.strokeStyle = hexAlpha(sp.core ? '#FFFFFF' : sp.color, 1 - p);
      ctx.lineWidth = sp.size * (1 - p * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(sp.x - sp.vx * 0.025, sp.y - sp.vy * 0.025);
      ctx.stroke();
    }
    ctx.restore();

    // 12. Atmospheric rain & dust drifting in front of combat
    this.rooftop.renderAtmosphereForeground(ctx, btMix);

    ctx.restore();

    // 13. Subtle reticle ring following mouse in screen space during active play (desktop only)
    if (this.phase === 'PLAYING' && !this.isTouchInput) {
      ctx.save();
      ctx.translate(this.mouseScreenX, this.mouseScreenY);
      ctx.strokeStyle = hexAlpha(style.primaryColor, 0.78);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, this.leftDown ? 13 : 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = style.coreColor;
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private emitHud() {
    this.onHud({
      phase: this.phase,
      hp: Math.round(this.hero.hp),
      maxHp: this.hero.maxHp,
      momentum: Math.round(this.hero.momentum),
      activeStyle: this.hero.activeStyle,
      manualStyleLocked: true,
      bulletTimeActive: this.bulletTimeTimer > 0,
      parryReady: this.rightParrying,
      wave: this.wave,
      enemiesRemaining: this.enemies.filter((e) => !e.dead).length,
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      combo: this.combo,
      maxCombo: this.maxCombo,
      airJuggles: this.airJuggles,
      kos: this.kos,
      bannerText: this.bannerText,
      bannerSub: this.bannerSub,
      bannerColor: this.bannerColor,
      bannerVisible: this.bannerTimer > 0,
      moveName: this.moveName,
      moveVisible: this.moveTimer > 0,
      muted: soundEngine.isMuted(),
      bossName: null,
      bossHp: 0,
      bossMaxHp: 0,
    });
  }
}
