import { ARENA_LEFT, ARENA_RIGHT, GROUND_Y } from './types';

const LEAF_POOL_SIZE = 28;

// Muted, non-distracting cryo-lab palette matching the background chamber
const LEAF_FILL_COLORS = [
  'rgba(56, 189, 248, 0.62)',  // soft ice cyan
  'rgba(96, 165, 250, 0.58)',  // cool azure
  'rgba(129, 140, 248, 0.56)', // twilight indigo
  'rgba(167, 139, 250, 0.52)', // muted lavender-violet
] as const;

const CANOPY_BASE_COLORS = [
  'rgba(15, 58, 96, 0.68)',
  'rgba(22, 68, 118, 0.65)',
  'rgba(36, 56, 122, 0.64)',
  'rgba(54, 44, 116, 0.6)',
] as const;

const CANOPY_TIP_COLORS = [
  'rgba(56, 189, 248, 0.38)',
  'rgba(96, 165, 250, 0.36)',
  'rgba(129, 140, 248, 0.34)',
  'rgba(167, 139, 250, 0.32)',
] as const;

interface BranchSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w1: number;
  w2: number;
  sway1: number;
  sway2: number;
}

interface CanopyFrond {
  x: number;
  y: number;
  scale: number;
  rot: number;
  colorIdx: number;
  sway: number;
}

interface GenerativeTree {
  baseX: number;
  baseY: number;
  leanDir: 1 | -1;
  height: number;
  swayPos: number;
  branches: BranchSegment[];
  fronds: CanopyFrond[];
  spawnAnchors: Array<{ x: number; y: number; sway: number; colorIdx: number }>;
}

interface PooledLeaf {
  active: boolean;
  state: 'falling' | 'settled';
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  flutterPhase: number;
  flutterFreq: number;
  size: number;
  colorIdx: number;
  settledAge: number;
  groundOffsetY: number;
}

function createPrng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class JapaneseTreeSystem {
  private tree: GenerativeTree;
  private leaves: PooledLeaf[] = [];
  private poolCursor = 0;
  private windTime = 0;
  private ambientWindX = 0;
  private dropTimer = 0.6;

  constructor() {
    // Fixed small pre-allocated leaf pool (zero heap allocations during gameplay)
    for (let i = 0; i < LEAF_POOL_SIZE; i++) {
      this.leaves.push({
        active: false,
        state: 'settled',
        x: 0,
        y: GROUND_Y,
        vx: 0,
        vy: 0,
        angle: 0,
        vAngle: 0,
        flutterPhase: 0,
        flutterFreq: 3,
        size: 5.5,
        colorIdx: 0,
        settledAge: 0,
        groundOffsetY: 0,
      });
    }

    // Single graceful generative Japanese maple tree framing the left side of the lab arena
    this.tree = this.buildTree(395, GROUND_Y, 1, 248, 1337);

    // Light sparse scatter of settled maple leaves around the tree base for atmosphere
    const rand = createPrng(9042);
    for (let i = 0; i < 10; i++) {
      const lx = Math.max(ARENA_LEFT + 24, Math.min(ARENA_RIGHT - 24, this.tree.baseX + (rand() - 0.35) * 280));
      this.spawnPooledLeaf(
        lx,
        GROUND_Y + (rand() - 0.2) * 4,
        0,
        0,
        Math.floor(rand() * LEAF_FILL_COLORS.length),
        'settled',
        4.6 + rand() * 2.2,
        rand() * Math.PI * 2,
      );
    }
  }

  private buildTree(
    baseX: number,
    baseY: number,
    leanDir: 1 | -1,
    height: number,
    seed: number,
  ): GenerativeTree {
    const rand = createPrng(seed);
    const branches: BranchSegment[] = [];
    const fronds: CanopyFrond[] = [];
    const spawnAnchors: Array<{ x: number; y: number; sway: number; colorIdx: number }> = [];

    const addBranch = (
      x1: number,
      y1: number,
      angle: number,
      len: number,
      w1: number,
      depth: number,
      maxDepth: number,
    ) => {
      const x2 = x1 + Math.sin(angle) * len;
      const y2 = y1 - Math.cos(angle) * len;
      const w2 = Math.max(1.6, w1 * 0.65);
      const sway1 = Math.max(0, (baseY - y1) / height);
      const sway2 = Math.max(0, (baseY - y2) / height);
      branches.push({ x1, y1, x2, y2, w1, w2, sway1, sway2 });

      if (depth >= maxDepth - 1) {
        // Pointed, layered Japanese maple foliage fronds (no round blobs!)
        const count = depth === maxDepth ? 3 : 2;
        for (let i = 0; i < count; i++) {
          const ox = (rand() - 0.5) * 34;
          const oy = (rand() - 0.5) * 16 - 4;
          const colorIdx = Math.floor(rand() * LEAF_FILL_COLORS.length);
          const cx = x2 + ox;
          const cy = y2 + oy;
          fronds.push({
            x: cx,
            y: cy,
            scale: 16 + rand() * 14,
            rot: (rand() - 0.5) * 0.9,
            colorIdx,
            sway: sway2,
          });
          spawnAnchors.push({ x: cx, y: cy, sway: sway2, colorIdx });
        }
      }

      if (depth >= maxDepth) return;

      const spread = 0.42 + rand() * 0.24;
      const nextLen = len * (0.69 + rand() * 0.08);
      addBranch(x2, y2, angle - spread + leanDir * 0.08, nextLen, w2, depth + 1, maxDepth);
      addBranch(x2, y2, angle + spread + leanDir * 0.1, nextLen * 0.94, w2, depth + 1, maxDepth);
      if (depth === 1 && rand() > 0.25) {
        addBranch(
          x2,
          y2,
          angle + leanDir * (0.56 + rand() * 0.2),
          nextLen * 0.88,
          w2 * 0.9,
          depth + 1,
          maxDepth,
        );
      }
    };

    const trunk1Angle = leanDir * 0.22;
    const trunk1Len = height * 0.32;
    const tx1 = baseX + Math.sin(trunk1Angle) * trunk1Len;
    const ty1 = baseY - Math.cos(trunk1Angle) * trunk1Len;
    branches.push({
      x1: baseX,
      y1: baseY + 2,
      x2: tx1,
      y2: ty1,
      w1: 16.5,
      w2: 11.5,
      sway1: 0,
      sway2: (baseY - ty1) / height,
    });

    const trunk2Angle = -leanDir * 0.08;
    const trunk2Len = height * 0.26;
    const tx2 = tx1 + Math.sin(trunk2Angle) * trunk2Len;
    const ty2 = ty1 - Math.cos(trunk2Angle) * trunk2Len;
    branches.push({
      x1: tx1,
      y1: ty1,
      x2: tx2,
      y2: ty2,
      w1: 11.5,
      w2: 8.2,
      sway1: (baseY - ty1) / height,
      sway2: (baseY - ty2) / height,
    });

    addBranch(tx1, ty1, -leanDir * 0.72, height * 0.25, 7.2, 1, 3);
    addBranch(tx2, ty2, leanDir * 0.56, height * 0.26, 7.6, 1, 3);
    addBranch(tx2, ty2, -leanDir * 0.24, height * 0.24, 7.0, 1, 3);

    return {
      baseX,
      baseY,
      leanDir,
      height,
      swayPos: 0,
      branches,
      fronds,
      spawnAnchors,
    };
  }

  private spawnPooledLeaf(
    x: number,
    y: number,
    vx: number,
    vy: number,
    colorIdx: number,
    state: 'falling' | 'settled' = 'falling',
    size = 4.8 + Math.random() * 2.2,
    angle = Math.random() * Math.PI * 2,
  ) {
    let slot: PooledLeaf | null = null;
    for (let i = 0; i < LEAF_POOL_SIZE; i++) {
      const idx = (this.poolCursor + i) % LEAF_POOL_SIZE;
      if (!this.leaves[idx].active) {
        slot = this.leaves[idx];
        this.poolCursor = (idx + 1) % LEAF_POOL_SIZE;
        break;
      }
    }

    if (!slot) {
      let bestAge = -1;
      let bestIdx = this.poolCursor;
      for (let i = 0; i < LEAF_POOL_SIZE; i++) {
        const l = this.leaves[i];
        const ageScore = l.state === 'settled' ? l.settledAge + 100 : l.settledAge;
        if (ageScore > bestAge) {
          bestAge = ageScore;
          bestIdx = i;
        }
      }
      slot = this.leaves[bestIdx];
      this.poolCursor = (bestIdx + 1) % LEAF_POOL_SIZE;
    }

    slot.active = true;
    slot.state = state;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.angle = angle;
    slot.vAngle = (Math.random() - 0.5) * 2.4;
    slot.flutterPhase = Math.random() * Math.PI * 2;
    slot.flutterFreq = 2.4 + Math.random() * 2.0;
    slot.size = size;
    slot.colorIdx = colorIdx % LEAF_FILL_COLORS.length;
    slot.settledAge = state === 'settled' ? Math.random() * 4 : 0;
    slot.groundOffsetY = (Math.random() - 0.2) * 5;
  }

  public update(dt: number) {
    this.windTime += dt;
    // Gentle, peaceful ambient breeze (completely independent of combat)
    this.ambientWindX = Math.sin(this.windTime * 0.85) * 16 + Math.cos(this.windTime * 0.37) * 10;
    this.tree.swayPos += (this.ambientWindX * 0.16 - this.tree.swayPos) * Math.min(1, dt * 3);

    this.dropTimer -= dt;
    if (this.dropTimer <= 0) {
      this.dropTimer = 1.35 + Math.random() * 1.4;
      if (this.tree.spawnAnchors.length > 0) {
        const anchor =
          this.tree.spawnAnchors[Math.floor(Math.random() * this.tree.spawnAnchors.length)];
        this.spawnPooledLeaf(
          anchor.x + this.tree.swayPos * anchor.sway + (Math.random() - 0.5) * 16,
          anchor.y + (Math.random() - 0.5) * 10,
          this.ambientWindX * 0.6 + (Math.random() - 0.5) * 18,
          16 + Math.random() * 14,
          anchor.colorIdx,
          'falling',
        );
      }
    }

    for (let i = 0; i < LEAF_POOL_SIZE; i++) {
      const l = this.leaves[i];
      if (!l.active) continue;

      if (l.state === 'settled') {
        l.settledAge += dt;
        continue;
      }

      l.flutterPhase += l.flutterFreq * dt;
      const flutterX = Math.sin(l.flutterPhase) * 34;
      const targetVx = this.ambientWindX + flutterX;
      l.vx += (targetVx - l.vx) * Math.min(1, dt * 2.4);

      const terminalVy = 38 + Math.cos(l.flutterPhase * 0.7) * 10;
      l.vy += (terminalVy - l.vy) * Math.min(1, dt * 3.2);

      l.x += l.vx * dt;
      l.y += l.vy * dt;
      l.angle += (l.vAngle + Math.cos(l.flutterPhase) * 0.8) * dt;

      if (l.y >= GROUND_Y + l.groundOffsetY) {
        l.y = GROUND_Y + l.groundOffsetY;
        l.vx = 0;
        l.vy = 0;
        l.vAngle = 0;
        l.state = 'settled';
        l.settledAge = 0;
      }
    }
  }

  public renderTrees(ctx: CanvasRenderingContext2D, accentColor: string) {
    const tree = this.tree;
    ctx.save();

    // Subtle ground shadow & sleek floor anchor
    ctx.fillStyle = 'rgba(6, 10, 22, 0.45)';
    ctx.beginPath();
    ctx.ellipse(tree.baseX, tree.baseY + 3, 40, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(tree.baseX, tree.baseY + 2, 28, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle trunk floor reflection
    ctx.save();
    ctx.translate(0, tree.baseY * 2 + 8);
    ctx.scale(1, -0.25);
    ctx.globalAlpha = 0.14;
    ctx.strokeStyle = accentColor || '#38BDF8';
    ctx.lineCap = 'round';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(tree.baseX, tree.baseY);
    ctx.lineTo(tree.baseX + tree.leanDir * 22, tree.baseY - 76);
    ctx.stroke();
    ctx.restore();

    // Generative curved branches
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const b of tree.branches) {
      const sx1 = b.x1 + tree.swayPos * b.sway1;
      const sx2 = b.x2 + tree.swayPos * b.sway2;

      ctx.strokeStyle = 'rgba(96, 165, 250, 0.2)';
      ctx.lineWidth = (b.w1 + b.w2) * 0.5 + 1.8;
      ctx.beginPath();
      ctx.moveTo(sx1 + tree.leanDir * 1.1, b.y1 - 0.8);
      ctx.lineTo(sx2 + tree.leanDir * 1.1, b.y2 - 0.8);
      ctx.stroke();

      ctx.strokeStyle = '#111831';
      ctx.lineWidth = (b.w1 + b.w2) * 0.5;
      ctx.beginPath();
      ctx.moveTo(sx1, b.y1);
      ctx.lineTo(sx2, b.y2);
      ctx.stroke();
    }

    // Crisp pointed Japanese maple foliage fronds (no rounded oval blobs!)
    for (const fr of tree.fronds) {
      const fx = fr.x + tree.swayPos * fr.sway;
      ctx.save();
      ctx.translate(fx, fr.y);
      ctx.rotate(fr.rot + tree.swayPos * 0.002);
      ctx.scale(1.18, 0.72);

      ctx.fillStyle = CANOPY_BASE_COLORS[fr.colorIdx];
      this.traceMapleLeaf(ctx, fr.scale, false);
      ctx.fill();

      ctx.fillStyle = CANOPY_TIP_COLORS[fr.colorIdx];
      ctx.translate(tree.leanDir * 2, -2);
      this.traceMapleLeaf(ctx, fr.scale * 0.72, false);
      ctx.fill();

      ctx.restore();
    }

    ctx.restore();
  }

  public renderLeaves(ctx: CanvasRenderingContext2D) {
    ctx.save();
    for (let i = 0; i < LEAF_POOL_SIZE; i++) {
      const l = this.leaves[i];
      if (!l.active) continue;

      ctx.save();
      ctx.translate(l.x, l.y);

      if (l.state === 'settled') {
        ctx.rotate(l.angle * 0.25);
        ctx.scale(1, 0.45);
        ctx.fillStyle = LEAF_FILL_COLORS[l.colorIdx];
        this.traceMapleLeaf(ctx, l.size, true);
        ctx.fill();
      } else {
        const tilt = 0.42 + 0.58 * Math.abs(Math.cos(l.flutterPhase));
        ctx.rotate(l.angle);
        ctx.scale(1, tilt);
        ctx.fillStyle = LEAF_FILL_COLORS[l.colorIdx];
        this.traceMapleLeaf(ctx, l.size, true);
        ctx.fill();
      }

      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Sharp 5-lobed Japanese maple (Momiji) silhouette with slender pointed tips and stem.
   */
  private traceMapleLeaf(ctx: CanvasRenderingContext2D, r: number, withStem: boolean) {
    ctx.beginPath();
    // Top center slender lobe
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(r * 0.16, -r * 0.36);
    // Upper-right slender lobe
    ctx.lineTo(r * 0.88, -r * 0.62);
    ctx.lineTo(r * 0.34, -r * 0.06);
    // Lower-right slender lobe
    ctx.lineTo(r * 1.05, r * 0.18);
    ctx.lineTo(r * 0.32, r * 0.28);
    // Bottom-right short spur
    ctx.lineTo(r * 0.52, r * 0.78);
    ctx.lineTo(r * 0.08, r * 0.42);
    // Delicate petiole stem at base
    if (withStem) {
      ctx.lineTo(r * 0.03, r * 0.96);
      ctx.lineTo(-r * 0.03, r * 0.96);
    }
    ctx.lineTo(-r * 0.08, r * 0.42);
    // Bottom-left short spur
    ctx.lineTo(-r * 0.52, r * 0.78);
    ctx.lineTo(-r * 0.32, r * 0.28);
    // Lower-left slender lobe
    ctx.lineTo(-r * 1.05, r * 0.18);
    ctx.lineTo(-r * 0.34, -r * 0.06);
    // Upper-left slender lobe
    ctx.lineTo(-r * 0.88, -r * 0.62);
    ctx.lineTo(-r * 0.16, -r * 0.36);
    ctx.closePath();
  }
}
