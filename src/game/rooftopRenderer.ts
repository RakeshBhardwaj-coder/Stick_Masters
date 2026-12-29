import { JapaneseTreeSystem } from './japaneseTreeSystem';
import { ARENA_LEFT, ARENA_RIGHT, GROUND_Y, WORLD_WIDTH } from './types';

interface LabParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  cyan: boolean;
}

const BG_IMAGE_PATH = '/assets/aistudio/c6c68a7a-db46-49e1-9e1e-f00ef38f27fe_4f188766.jpg';

export class RooftopRenderer {
  public readonly trees = new JapaneseTreeSystem();
  private bgImage: HTMLImageElement | null = null;
  private bgLoaded = false;
  private motes: LabParticle[] = [];

  constructor() {
    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => {
        this.bgLoaded = true;
      };
      img.src = BG_IMAGE_PATH;
      this.bgImage = img;
    }
    this.initAtmosphere();
  }

  private initAtmosphere() {
    for (let i = 0; i < 32; i++) {
      this.motes.push({
        x: Math.random() * WORLD_WIDTH,
        y: 80 + Math.random() * (GROUND_Y - 80),
        vx: -14 + Math.random() * 28,
        vy: -10 - Math.random() * 18,
        size: 1.2 + Math.random() * 2.0,
        alpha: 0.18 + Math.random() * 0.34,
        cyan: Math.random() > 0.3,
      });
    }
  }

  public update(dt: number) {
    this.trees.update(dt);
    for (const d of this.motes) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y < 50) {
        d.y = GROUND_Y - 12;
        d.x = ARENA_LEFT + Math.random() * (ARENA_RIGHT - ARENA_LEFT);
      }
      if (d.x < -80) d.x = WORLD_WIDTH + 80;
      if (d.x > WORLD_WIDTH + 80) d.x = -80;
    }
  }

  public renderBackground(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    _camX: number,
    _camY: number,
    _time: number,
    bulletTimeMix: number,
    styleColor: string,
  ) {
    // Seamless sci-fi lab backdrop gradient behind world space
    const bg = ctx.createLinearGradient(0, 0, 0, viewH);
    bg.addColorStop(0, '#1C1B36');
    bg.addColorStop(0.55, '#2A2F56');
    bg.addColorStop(0.8, '#1A3468');
    bg.addColorStop(1, '#0C1428');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle bullet-time radial shift
    if (bulletTimeMix > 0.01) {
      ctx.fillStyle = `rgba(14, 116, 180, ${0.2 * bulletTimeMix})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // Subtle active combat style edge glow along lower frame
    if (styleColor) {
      const aura = ctx.createLinearGradient(0, viewH * 0.72, 0, viewH);
      aura.addColorStop(0, 'rgba(0,0,0,0)');
      aura.addColorStop(1, this.hexToRgba(styleColor, 0.08));
      ctx.fillStyle = aura;
      ctx.fillRect(0, viewH * 0.72, viewW, viewH * 0.28);
    }
  }

  public renderRooftopWorld(ctx: CanvasRenderingContext2D, _time: number, accentColor: string) {
    const sceneW = 2240;
    const aspect =
      this.bgLoaded && this.bgImage && this.bgImage.naturalWidth > 0
        ? this.bgImage.naturalWidth / this.bgImage.naturalHeight
        : 7857 / 2400;
    const sceneH = sceneW / aspect;
    const imgX = WORLD_WIDTH * 0.5 - sceneW * 0.5;
    // Align the glossy lab floor standing line (~88.5% down the image) cleanly with GROUND_Y
    const imgY = GROUND_Y - sceneH * 0.885;

    // Matching lab ceiling fill well above image top for high aerial finishers
    ctx.fillStyle = '#1E1D3B';
    ctx.fillRect(-1600, -1400, WORLD_WIDTH + 3200, Math.max(0, imgY + 1404));

    // Matching glossy deep blue-slate floor extension below image bottom
    const floorExt = ctx.createLinearGradient(0, imgY + sceneH - 6, 0, imgY + sceneH + 420);
    floorExt.addColorStop(0, '#13244A');
    floorExt.addColorStop(0.45, '#0F1B38');
    floorExt.addColorStop(1, '#091022');
    ctx.fillStyle = floorExt;
    ctx.fillRect(-1600, imgY + sceneH - 4, WORLD_WIDTH + 3200, 1200);

    if (this.bgLoaded && this.bgImage) {
      // Main center lab hall
      ctx.drawImage(this.bgImage, imgX, imgY, sceneW, sceneH);

      // Mirrored side extensions so wide cameras or dashes never show seams or gaps
      ctx.save();
      ctx.translate(imgX, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(this.bgImage, 0, imgY, sceneW, sceneH);
      ctx.restore();

      ctx.save();
      ctx.translate(imgX + sceneW * 2, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(this.bgImage, 0, imgY, sceneW, sceneH);
      ctx.restore();
    }

    // Subtle reflective sheen line along the lab combat lane
    ctx.strokeStyle = this.hexToRgba(accentColor, 0.24);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ARENA_LEFT, GROUND_Y + 1);
    ctx.lineTo(ARENA_RIGHT, GROUND_Y + 1);
    ctx.stroke();

    // Soft arena boundary cues at left and right edges
    const edgeGradL = ctx.createLinearGradient(ARENA_LEFT - 44, 0, ARENA_LEFT + 28, 0);
    edgeGradL.addColorStop(0, this.hexToRgba(accentColor, 0.16));
    edgeGradL.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edgeGradL;
    ctx.fillRect(ARENA_LEFT - 44, GROUND_Y - 210, 72, 210);

    const edgeGradR = ctx.createLinearGradient(ARENA_RIGHT + 44, 0, ARENA_RIGHT - 28, 0);
    edgeGradR.addColorStop(0, this.hexToRgba(accentColor, 0.16));
    edgeGradR.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edgeGradR;
    ctx.fillRect(ARENA_RIGHT - 28, GROUND_Y - 210, 72, 210);

    // Generative Japanese cryo-maples integrated behind combat lane
    this.trees.renderTrees(ctx, accentColor);
  }

  public renderAtmosphereForeground(ctx: CanvasRenderingContext2D, bulletTimeMix: number) {
    // Object-pooled falling & floor-settled maple leaves
    this.trees.renderLeaves(ctx);

    // Subtle drifting cryo-lab ambient particles
    ctx.save();
    for (const d of this.motes) {
      ctx.fillStyle = d.cyan
        ? `rgba(125, 226, 255, ${d.alpha})`
        : `rgba(165, 180, 252, ${d.alpha})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
    }

    if (bulletTimeMix > 0.05) {
      ctx.fillStyle = `rgba(14, 165, 233, ${0.1 * bulletTimeMix})`;
      ctx.fillRect(-1200, -1000, WORLD_WIDTH + 2400, 2200);
    }
    ctx.restore();
  }

  private hexToRgba(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}
