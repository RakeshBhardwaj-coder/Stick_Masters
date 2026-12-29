import { CombatStyleDef, EnemyKind, GROUND_Y } from './types';

export interface Vec2 {
  x: number;
  y: number;
}

export interface StickPose {
  hipX: number;
  hipY: number;
  torsoAngle: number;  // 0 = straight upright, + = leaning toward facing direction
  headAngle: number;   // relative tilt
  eyeLookX: number;    // -1..1 offset toward cursor
  eyeLookY: number;    // -1..1 offset toward cursor
  eyeNarrow: number;   // 0..1 intensity
  lShoulder: Vec2;
  rShoulder: Vec2;
  lElbow: Vec2;
  rElbow: Vec2;
  lHand: Vec2;
  rHand: Vec2;
  lKnee: Vec2;
  rKnee: Vec2;
  lFoot: Vec2;
  rFoot: Vec2;
  swordAngles: [number, number]; // world-space angles (radians) for dual energy swords
  gunAngles: [number, number];   // world-space angles (radians) for dual blasters
}

export interface Afterimage {
  pose: StickPose;
  facing: 1 | -1;
  color: string;
  alpha: number;
  scale: number;
  weapon: 'none' | 'sword' | 'gun' | 'rifle' | 'blaster';
}

export interface LimbMetrics {
  torsoLen: number;
  thighLen: number;
  shinLen: number;
  upperArmLen: number;
  foreArmLen: number;
  headRadius: number;
  limbWidth: number;
  torsoWidth: number;
}

export const HERO_METRICS: LimbMetrics = {
  torsoLen: 50,
  thighLen: 36,
  shinLen: 37,
  upperArmLen: 27,
  foreArmLen: 27,
  headRadius: 14.5,
  limbWidth: 10.5,
  torsoWidth: 15,
};

/**
 * Exact 2-bone analytic Inverse Kinematics solver.
 * Used for Ground-Stick physics so feet stay DEAD-PLANTED on GROUND_Y
 * while hips drop/lean and knees bend organically!
 */
export function solveTwoBoneIK(
  root: Vec2,
  target: Vec2,
  len1: number,
  len2: number,
  bendDir: 1 | -1, // +1 bends joint right/forward, -1 bends left/backward
): { mid: Vec2; end: Vec2 } {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const maxReach = len1 + len2 - 0.5;
  const minReach = Math.abs(len1 - len2) + 0.5;
  const rawDist = Math.hypot(dx, dy) || 0.0001;
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  const nx = dx / rawDist;
  const ny = dy / rawDist;
  const end = {
    x: root.x + nx * dist,
    y: root.y + ny * dist,
  };

  // Law of cosines for bend offset
  const cosA = Math.max(-1, Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist)));
  const angleA = Math.acos(cosA);
  const baseAngle = Math.atan2(ny, nx);
  const midAngle = baseAngle + bendDir * angleA;

  return {
    mid: {
      x: root.x + Math.cos(midAngle) * len1,
      y: root.y + Math.sin(midAngle) * len1,
    },
    end,
  };
}

/**
 * Constrained 2-bone IK solver enforcing a forward pole target and angular hinge limits
 * (e.g. knee flexion clamped cleanly to [0°, maxBendDeg] with zero hyperextension).
 */
export function solveTwoBoneIKConstrained(
  root: Vec2,
  target: Vec2,
  len1: number,
  len2: number,
  bendDir: 1 | -1,
  minFlexDeg = 4,
  maxFlexDeg = 95,
): { mid: Vec2; end: Vec2 } {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const rawDist = Math.hypot(dx, dy) || 0.0001;

  // Map hinge flexion angle bounds (0° = straight, 180° = fully folded) to valid root->end distances
  const minFlexRad = (Math.max(0.5, Math.min(170, minFlexDeg)) * Math.PI) / 180;
  const maxFlexRad = (Math.max(minFlexDeg + 1, Math.min(172, maxFlexDeg)) * Math.PI) / 180;
  const distForFlex = (flexRad: number) =>
    Math.sqrt(Math.max(1, len1 * len1 + len2 * len2 + 2 * len1 * len2 * Math.cos(flexRad)));

  const maxDist = Math.min(len1 + len2 - 0.5, distForFlex(minFlexRad));
  const minDist = Math.max(Math.abs(len1 - len2) + 0.5, distForFlex(maxFlexRad));
  const dist = Math.max(minDist, Math.min(maxDist, rawDist));

  const nx = dx / rawDist;
  const ny = dy / rawDist;
  const end = {
    x: root.x + nx * dist,
    y: root.y + ny * dist,
  };

  const cosA = Math.max(-1, Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist)));
  const angleA = Math.acos(cosA);
  const baseAngle = Math.atan2(ny, nx);
  const midAngle = baseAngle + bendDir * angleA;

  return {
    mid: {
      x: root.x + Math.cos(midAngle) * len1,
      y: root.y + Math.sin(midAngle) * len1,
    },
    end,
  };
}

export function drawTaperedCapsule(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  rA: number,
  rB: number,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    ctx.beginPath();
    ctx.arc(a.x, a.y, rA, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const nx = -dy / len;
  const ny = dx / len;
  ctx.beginPath();
  ctx.moveTo(a.x + nx * rA, a.y + ny * rA);
  ctx.lineTo(b.x + nx * rB, b.y + ny * rB);
  const endAngle = Math.atan2(dy, dx);
  ctx.arc(b.x, b.y, rB, endAngle - Math.PI * 0.5, endAngle + Math.PI * 0.5, false);
  ctx.lineTo(a.x - nx * rA, a.y - ny * rA);
  ctx.arc(a.x, a.y, rA, endAngle + Math.PI * 0.5, endAngle - Math.PI * 0.5, false);
  ctx.closePath();
  ctx.fill();
}

function traceBodyLimb(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2, c: Vec2) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
}

function drawSeamlessLimb(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  c: Vec2,
  width: number,
  fill: string,
  rimColor: string,
  rimShiftX: number,
  withRim: boolean | number = true,
) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const rimAlpha = typeof withRim === 'number' ? withRim : withRim ? 1 : 0;
  if (rimAlpha > 0.01) {
    ctx.strokeStyle = rimColor;
    ctx.globalAlpha = 0.55 * rimAlpha;
    ctx.lineWidth = width + 2.6;
    ctx.save();
    ctx.translate(rimShiftX * 1.15, -0.9);
    traceBodyLimb(ctx, a, b, c);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = fill;
  ctx.lineWidth = width;
  traceBodyLimb(ctx, a, b, c);
  ctx.stroke();
}

function drawTaperedSegment(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  wA: number,
  wB: number,
  fill: string,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(a.x, a.y, wA * 0.5, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const ang = Math.atan2(dy, dx);
  const rA = wA * 0.5;
  const rB = wB * 0.5;
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, -rA);
  ctx.lineTo(len, -rB);
  ctx.arc(len, 0, rB, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.lineTo(0, rA);
  ctx.arc(0, 0, rA, Math.PI * 0.5, Math.PI * 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTaperedArm(
  ctx: CanvasRenderingContext2D,
  shoulder: Vec2,
  elbow: Vec2,
  wrist: Vec2,
  upperW: number,
  elbowW: number,
  wristW: number,
  fill: string,
  rimColor: string,
  rimShiftX: number,
  withRim: boolean | number = true,
) {
  const rimAlpha = typeof withRim === 'number' ? withRim : withRim ? 1 : 0;
  if (rimAlpha > 0.01) {
    ctx.save();
    ctx.translate(rimShiftX * 1.1, -0.8);
    ctx.globalAlpha = 0.55 * rimAlpha;
    drawTaperedSegment(ctx, shoulder, elbow, upperW + 2.4, elbowW + 2.4, rimColor);
    drawTaperedSegment(ctx, elbow, wrist, elbowW + 2.2, wristW + 2.0, rimColor);
    ctx.restore();
  }
  drawTaperedSegment(ctx, shoulder, elbow, upperW, elbowW, fill);
  drawTaperedSegment(ctx, elbow, wrist, elbowW, wristW, fill);
}

function drawSculptedFist(
  ctx: CanvasRenderingContext2D,
  elbow: Vec2,
  hand: Vec2,
  fill: string,
  rimColor: string,
  scale: number,
  facing: 1 | -1,
  isHero: boolean,
  unarmed: boolean,
  accentColor: string,
  alpha = 1,
) {
  if (alpha <= 0.02) return;
  const ang = Math.atan2(hand.y - elbow.y, hand.x - elbow.x);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(hand.x, hand.y);
  ctx.rotate(ang);

  if (unarmed) {
    // Sleek athletic wrapped boxing fist extending naturally forward from wrist
    const fistL = (isHero ? 9.2 : 7.8) * scale;
    const fistH = (isHero ? 8.2 : 7.2) * scale;

    // Subtle crisp wrist tape cuff on hero hands
    if (isHero) {
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.roundRect(-2.6 * scale, -3.1 * scale, 3.2 * scale, 6.2 * scale, 1.4 * scale);
      ctx.fill();
      ctx.fillStyle = accentColor;
      ctx.fillRect(-1.1 * scale, -3.1 * scale, 1.3 * scale, 6.2 * scale);
    }

    // Main sculpted knuckle silhouette
    ctx.fillStyle = fill;
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 1.05 * scale;
    ctx.beginPath();
    ctx.roundRect(-0.5 * scale, -fistH * 0.5, fistL, fistH, 3.1 * scale);
    ctx.fill();
    ctx.stroke();

    // Knuckle ridge & tucked thumb side cue (gives unmistakable hand direction!)
    const thumbSign = Math.cos(ang) >= 0 ? -facing : facing;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(1.2 * scale, thumbSign > 0 ? fistH * 0.14 : -fistH * 0.56, 4.6 * scale, 3.0 * scale, 1.4 * scale);
    ctx.fill();

    // Bright knuckle strike highlight (replaces floating hollow ring!)
    ctx.fillStyle = isHero ? accentColor : rimColor;
    ctx.globalAlpha = alpha * (isHero ? 0.9 : 0.48);
    ctx.beginPath();
    ctx.roundRect(fistL - 3.0 * scale, -fistH * 0.34, 2.1 * scale, fistH * 0.68, 1.0 * scale);
    ctx.fill();
  } else {
    // Compact rounded gripping hand so weapon hilts stay cleanly visible
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, 3.4 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawSeamlessSegment(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  width: number,
  fill: string,
  rimColor: string,
  rimShiftX: number,
) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rimColor;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = width + 2.6;
  ctx.save();
  ctx.translate(rimShiftX * 1.15, -0.9);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = fill;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function distPointToSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/**
 * Draw a sleek single-handed curved katana inspired by traditional steel design
 * (wrapped tsuka hilt, gold tsuba guard & habaki, gently curved blade + crisp edge sheen)
 */
export function drawEnergySword(
  ctx: CanvasRenderingContext2D,
  hand: Vec2,
  angle: number,
  style: CombatStyleDef,
  time: number,
  bladeLength = 98,
  isEnemy = false,
  zDepth = 0,
  rollX = 0,
  drawGripOverlay = false,
) {
  ctx.save();
  ctx.translate(hand.x, hand.y);
  ctx.rotate(angle);

  const hasRollX = Math.abs(rollX) > 0.001;
  const xCos = Math.cos(rollX);
  const xSin = Math.sin(rollX);
  // Always keep blade curve right-side up when facing left or right, then apply subtle X-axis blade turn
  const facingFlip = Math.cos(angle) < 0 ? -1 : 1;
  const edgeFlip = hasRollX ? facingFlip * (xCos >= 0 ? 1 : -1) : facingFlip;
  const xThickness = hasRollX ? Math.max(0.45, Math.abs(xCos)) : 1;

  const depthScale = Math.max(0.76, Math.min(1.16, 1 + zDepth * 0.14));
  ctx.scale(depthScale, depthScale * xThickness * edgeFlip);

  // Subtle upward curve matching classic Japanese katana silhouette
  const curve = -Math.min(10, bladeLength * 0.1);
  const hiltLen = isEnemy ? 24 : 32;

  // Tsuka (wrapped hilt extending clearly behind hand so handle is always readable)
  ctx.fillStyle = isEnemy ? '#4C1D24' : '#38221D';
  ctx.strokeStyle = isEnemy ? '#FDA4AF' : '#94A3B8';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(-hiltLen, -3.8, hiltLen, 7.6, 2);
  ctx.fill();
  ctx.stroke();

  // Bright gold kashira pommel cap at the back end of the handle
  ctx.fillStyle = '#E6C875';
  ctx.fillRect(-hiltLen - 2, -4.1, 3.2, 8.2);

  // Diamond tsuka-ito lacing accents along the hilt
  ctx.fillStyle = '#FFF7ED';
  const laceCount = isEnemy ? 4 : 5;
  for (let i = 0; i < laceCount; i++) {
    const dx = -hiltLen + 4.8 + i * 5.0;
    ctx.beginPath();
    ctx.moveTo(dx, -1.7);
    ctx.lineTo(dx + 2.1, 0);
    ctx.lineTo(dx, 1.7);
    ctx.lineTo(dx - 2.1, 0);
    ctx.closePath();
    ctx.fill();
  }

  // Gold tsuba guard & habaki blade collar (foreshortened subtly during X-axis roll!)
  const tsubaH = 20 * (0.45 + 0.55 * xThickness);
  ctx.fillStyle = '#B8913D';
  ctx.fillRect(0, -tsubaH * 0.5, 4.2, tsubaH);
  ctx.fillStyle = '#FDE68A';
  ctx.fillRect(1, -tsubaH * 0.42, 2.2, tsubaH * 0.84);
  ctx.fillStyle = '#CFA94E';
  ctx.fillRect(4.2, -4.1, 7.5, 8.2);

  // Crisp subtle energy sheen around blade
  const edgeTint = isEnemy ? '#F43F5E' : style.primaryColor;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hexAlpha(edgeTint, 0.34);
  ctx.lineWidth = 7.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(11.5, 0);
  ctx.quadraticCurveTo(bladeLength * 0.56, curve * 0.35, bladeLength, curve);
  ctx.stroke();
  ctx.restore();

  // Dark metallic spine (mune) of curved steel blade
  ctx.fillStyle = isEnemy ? '#475569' : '#64748B';
  ctx.beginPath();
  ctx.moveTo(11.5, -3.6);
  ctx.quadraticCurveTo(bladeLength * 0.55, -3.2 + curve * 0.32, bladeLength - 11, -1.8 + curve * 0.85);
  ctx.lineTo(bladeLength + 2, curve);
  ctx.quadraticCurveTo(bladeLength * 0.55, 3.3 + curve * 0.32, 11.5, 3.4);
  ctx.closePath();
  ctx.fill();

  // Bright polished steel cutting edge (ha)
  ctx.fillStyle = isEnemy ? '#FFE4E6' : '#F1F5F9';
  ctx.beginPath();
  ctx.moveTo(12, 0.3);
  ctx.quadraticCurveTo(bladeLength * 0.56, 2.8 + curve * 0.34, bladeLength - 10, 1.2 + curve * 0.86);
  ctx.lineTo(bladeLength + 2, curve);
  ctx.quadraticCurveTo(bladeLength * 0.56, 0.6 + curve * 0.32, 12, -0.4);
  ctx.closePath();
  ctx.fill();

  // Crisp animated specular glint reacting to X-axis rotation angle
  const glint = 0.35 + Math.sin(time * 9 + hand.x * 0.04) * 0.18 + Math.abs(xSin) * 0.42;
  ctx.strokeStyle = hexAlpha(isEnemy ? '#FFF1F2' : style.coreColor, Math.min(1, glint));
  ctx.lineWidth = hasRollX ? 1.8 + Math.abs(xSin) * 1.4 : 1.6;
  ctx.beginPath();
  ctx.moveTo(bladeLength * (0.2 + Math.abs(xSin) * 0.12), curve * 0.14);
  ctx.quadraticCurveTo(bladeLength * 0.66, curve * 0.5, bladeLength - 2, curve + 0.4);
  ctx.stroke();

  // Optional tiny fist-wrap cap covering only the center grip so pommel & front wrap stay visible!
  if (drawGripOverlay) {
    ctx.fillStyle = isEnemy ? '#16111D' : '#0F1219';
    ctx.beginPath();
    ctx.roundRect(-8.5, -4.8, 7.2, 9.6, 3);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw a hip-connected katana scabbard (saya) holder.
 * When `sheathed` is true, renders the wrapped hilt & gold tsuba resting inside the holder.
 */
function drawHipScabbard(
  ctx: CanvasRenderingContext2D,
  hip: Vec2,
  facing: 1 | -1,
  scale: number,
  sheathed: boolean,
  isEnemy: boolean,
  time: number,
) {
  // Authentic samurai obi placement: scabbard tip angled BACK and DOWN behind rear hip,
  // gold mouth (koiguchi) at waist, wrapped handle (tsuka) rising FORWARD and UP clearly past torso!
  const angle = facing > 0 ? -0.34 : Math.PI + 0.34;
  const sayaLen = 58 * scale;
  const hiltLen = 24 * scale;

  ctx.save();
  ctx.translate(hip.x - facing * 1.5 * scale, hip.y - 3.5 * scale);

  // Clean obi / waist sash wrap tying the scabbard firmly to the samurai's hip
  ctx.fillStyle = isEnemy ? '#3B121F' : '#1E293B';
  ctx.beginPath();
  ctx.roundRect(-8.5 * scale, -4.2 * scale, 17 * scale, 7.2 * scale, 2.5 * scale);
  ctx.fill();
  ctx.strokeStyle = isEnemy ? 'rgba(253, 164, 175, 0.5)' : 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.0;
  ctx.stroke();

  ctx.rotate(angle);
  if (facing < 0) ctx.scale(1, -1);

  // Scabbard body (saya) angled back-down behind hip
  ctx.fillStyle = isEnemy ? '#1B1622' : '#141B29';
  ctx.strokeStyle = isEnemy ? 'rgba(244, 63, 94, 0.65)' : 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(5 * scale, -3.4 * scale);
  ctx.quadraticCurveTo(-sayaLen * 0.5, -2.2 * scale, -sayaLen, -5.2 * scale);
  ctx.lineTo(-sayaLen, 1.2 * scale);
  ctx.quadraticCurveTo(-sayaLen * 0.5, 4.2 * scale, 5 * scale, 3.4 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Gold koiguchi (scabbard mouth ring)
  ctx.fillStyle = '#E6C875';
  ctx.fillRect(3 * scale, -4.4 * scale, 4.8 * scale, 8.8 * scale);

  // Metal kojiri tip cap
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(-sayaLen - 1.5 * scale, -5.2 * scale, 4 * scale, 6.4 * scale);

  if (sheathed) {
    // Gold tsuba guard seated right against the scabbard mouth
    ctx.fillStyle = '#B8913D';
    ctx.fillRect(7.8 * scale, -9.5 * scale, 3.8 * scale, 19 * scale);
    ctx.fillStyle = '#FDE68A';
    ctx.fillRect(8.8 * scale, -8 * scale, 1.8 * scale, 16 * scale);

    // Clearly visible wrapped tsuka hilt sticking forward past the hip silhouette
    ctx.fillStyle = isEnemy ? '#4C1D24' : '#38221D';
    ctx.strokeStyle = isEnemy ? '#FDA4AF' : '#94A3B8';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.roundRect(11.4 * scale, -3.7 * scale, hiltLen, 7.4 * scale, 2 * scale);
    ctx.fill();
    ctx.stroke();

    // Bright gold kashira pommel cap at the tip of the handle
    ctx.fillStyle = '#FDE68A';
    ctx.fillRect(11.4 * scale + hiltLen - 1.2 * scale, -4 * scale, 3.4 * scale, 8 * scale);

    ctx.fillStyle = '#FFF7ED';
    for (let i = 0; i < 4; i++) {
      const dx = (14.4 + i * 4.8) * scale;
      ctx.beginPath();
      ctx.moveTo(dx, -1.6 * scale);
      ctx.lineTo(dx + 2.0 * scale, 0);
      ctx.lineTo(dx, 1.6 * scale);
      ctx.lineTo(dx - 2.0 * scale, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle ready-to-draw glint on the tsuba
    const glint = 0.35 + Math.sin(time * 5.2) * 0.22;
    ctx.fillStyle = hexAlpha(isEnemy ? '#FFF1F2' : '#E0F2FE', glint);
    ctx.beginPath();
    ctx.arc(9.5 * scale, -2.5 * scale, 2.4 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawEnergyGun(
  ctx: CanvasRenderingContext2D,
  hand: Vec2,
  angle: number,
  style: CombatStyleDef,
) {
  ctx.save();
  ctx.translate(hand.x, hand.y);
  ctx.rotate(angle);

  // Sleek sci-fi twin blaster silhouette
  ctx.fillStyle = '#0F1521';
  ctx.fillRect(-4, -5, 28, 10);
  ctx.fillRect(-6, 1, 8, 9);
  ctx.fillStyle = '#334155';
  ctx.fillRect(-2, -4, 24, 2.5);

  // Glowing barrel strip
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = style.primaryColor;
  ctx.fillRect(6, -1.5, 18, 3);
  ctx.fillStyle = style.coreColor;
  ctx.fillRect(22, -2.8, 6, 5.6);
  ctx.restore();
}

export function drawTacticalRifle(
  ctx: CanvasRenderingContext2D,
  triggerHand: Vec2,
  foreHand: Vec2,
  angle: number,
  style: CombatStyleDef,
  isEnemy = true,
  scale = 1,
) {
  const accent = isEnemy ? '#F43F5E' : style.primaryColor;
  const core = isEnemy ? '#FFE4E6' : style.coreColor;
  const bodyWhite = '#E2E8F0';
  const bodySlate = '#94A3B8';
  const darkMetal = '#1E293B';
  const gripDark = '#0F172A';

  ctx.save();
  ctx.translate(triggerHand.x, triggerHand.y);
  ctx.rotate(angle);
  const flipY = Math.cos(angle) < 0 ? -1 : 1;
  ctx.scale(scale, scale * flipY);

  // Stock extending rearward behind trigger hand (thumbhole sci-fi stock)
  ctx.fillStyle = darkMetal;
  ctx.beginPath();
  ctx.moveTo(-22, -7);
  ctx.lineTo(-4, -7);
  ctx.lineTo(-2, -1);
  ctx.lineTo(-10, 1);
  ctx.lineTo(-14, 9);
  ctx.lineTo(-22, 8);
  ctx.closePath();
  ctx.fill();

  // Brushed white stock upper spine & heel frame
  ctx.fillStyle = bodyWhite;
  ctx.beginPath();
  ctx.moveTo(-20, -6.2);
  ctx.lineTo(-3, -6.2);
  ctx.lineTo(-3, -2.5);
  ctx.lineTo(-18, -2.5);
  ctx.lineTo(-14, 7.2);
  ctx.lineTo(-20, 6.8);
  ctx.closePath();
  ctx.fill();

  // Ergonomic pistol / trigger grip anchored cleanly inside triggerHand (0,0)
  ctx.fillStyle = bodySlate;
  ctx.beginPath();
  ctx.moveTo(-2.5, -1);
  ctx.lineTo(3.5, -1);
  ctx.lineTo(1.5, 9.5);
  ctx.lineTo(-4.5, 8.8);
  ctx.closePath();
  ctx.fill();

  // Trigger guard
  ctx.strokeStyle = darkMetal;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(2, 2);
  ctx.lineTo(8, 2);
  ctx.lineTo(6.5, -1);
  ctx.stroke();

  // Dark underbarrel shroud & foregrip rail (front hand holds around +19, +2)
  ctx.fillStyle = darkMetal;
  ctx.beginPath();
  ctx.moveTo(6, -1);
  ctx.lineTo(34, -2);
  ctx.lineTo(34, 4.8);
  ctx.lineTo(25, 5.2);
  ctx.lineTo(21, 7.5);
  ctx.lineTo(11, 7.5);
  ctx.lineTo(7, 3.5);
  ctx.closePath();
  ctx.fill();

  // Sleek white-titanium main chassis / upper receiver
  ctx.fillStyle = bodyWhite;
  ctx.beginPath();
  ctx.moveTo(-4, -8);
  ctx.lineTo(33, -7.5);
  ctx.lineTo(35, -3);
  ctx.lineTo(29, 2.8);
  ctx.lineTo(12, 2.8);
  ctx.lineTo(7, -1);
  ctx.lineTo(-4, -1);
  ctx.closePath();
  ctx.fill();

  // Top Picatinny rail notches & sight
  ctx.fillStyle = darkMetal;
  ctx.fillRect(-1, -9.2, 28, 1.4);
  ctx.fillRect(0, -10.6, 3.5, 2);
  ctx.fillRect(28.5, -9.8, 3, 2.2);

  // Mid segmented energy coil window
  ctx.fillStyle = gripDark;
  ctx.fillRect(9, -5.2, 13, 4.8);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // Glowing segmented plasma coils + side receiver trim line (reference signature!)
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 === 0 ? core : accent;
    ctx.fillRect(10.2 + i * 2.3, -4.6, 1.4, 3.6);
  }
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-14, -4.2);
  ctx.lineTo(-2, -4.2);
  ctx.moveTo(6, 0.2);
  ctx.lineTo(12, 3.6);
  ctx.lineTo(25, 3.6);
  ctx.lineTo(30, -0.5);
  ctx.stroke();

  // Muzzle tip glow vent
  ctx.fillStyle = core;
  ctx.fillRect(33.5, -4.5, 3.2, 3.4);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(-16, -2.5, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Clean dark gloved trigger hand wrap over (0, 0) grip
  ctx.fillStyle = gripDark;
  ctx.beginPath();
  ctx.arc(0, 1.2, 4.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Front supporting hand wrapping cleanly around foregrip at foreHand
  ctx.save();
  ctx.fillStyle = gripDark;
  ctx.strokeStyle = isEnemy ? '#FB7185' : style.rimColor;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(foreHand.x, foreHand.y, 4.2 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function renderAfterimage(ctx: CanvasRenderingContext2D, ghost: Afterimage) {
  const { pose, color, alpha, weapon } = ghost;
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha * 0.55;
  ctx.fillStyle = color;

  const hip = { x: pose.hipX, y: pose.hipY };
  const neck = {
    x: (pose.lShoulder.x + pose.rShoulder.x) * 0.5,
    y: (pose.lShoulder.y + pose.rShoulder.y) * 0.5,
  };
  drawTaperedCapsule(ctx, hip, neck, 6, 8);
  drawTaperedCapsule(ctx, hip, pose.lKnee, 5, 4);
  drawTaperedCapsule(ctx, pose.lKnee, pose.lFoot, 4, 3);
  drawTaperedCapsule(ctx, hip, pose.rKnee, 5, 4);
  drawTaperedCapsule(ctx, pose.rKnee, pose.rFoot, 4, 3);
  drawTaperedCapsule(ctx, pose.lShoulder, pose.lElbow, 4, 3.5);
  drawTaperedCapsule(ctx, pose.lElbow, pose.lHand, 3.5, 3);
  drawTaperedCapsule(ctx, pose.rShoulder, pose.rElbow, 4, 3.5);
  drawTaperedCapsule(ctx, pose.rElbow, pose.rHand, 3.5, 3);

  const hx = neck.x + Math.sin(pose.torsoAngle) * 18;
  const hy = neck.y - Math.cos(pose.torsoAngle) * 18;
  ctx.beginPath();
  ctx.arc(hx, hy, 12.5 * ghost.scale, 0, Math.PI * 2);
  ctx.fill();

  if (weapon === 'sword') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(pose.rHand.x, pose.rHand.y);
    ctx.lineTo(pose.rHand.x + Math.cos(pose.swordAngles[1]) * 94, pose.rHand.y + Math.sin(pose.swordAngles[1]) * 94);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderFighter(
  ctx: CanvasRenderingContext2D,
  opts: {
    pose: StickPose;
    facing: 1 | -1;
    style: CombatStyleDef;
    isHero: boolean;
    enemyKind?: EnemyKind;
    time: number;
    weapon: 'none' | 'sword' | 'gun' | 'rifle' | 'blaster';
    scale?: number;
    hitFlash?: number;
    parryActive?: boolean;
    chargeLevel?: number; // 0..1 for blaster charge
    isSuperman?: boolean;
    eyeColor?: string;
    drawReflection?: boolean;
    viewRect?: { left: number; top: number; right: number; bottom: number };
    swordSheathed?: boolean;
    swordZDepth?: number;
    swordRollX?: number;
  },
) {
  const {
    pose,
    facing,
    style,
    isHero,
    enemyKind = 'brawler',
    time,
    weapon,
    scale = 1,
    hitFlash = 0,
    parryActive = false,
    chargeLevel = 0,
    isSuperman = false,
    eyeColor,
    drawReflection = true,
    viewRect,
    swordSheathed = false,
    swordZDepth = 0,
    swordRollX = 0,
  } = opts;

  const hip = { x: pose.hipX, y: pose.hipY };
  const neck = {
    x: (pose.lShoulder.x + pose.rShoulder.x) * 0.5,
    y: (pose.lShoulder.y + pose.rShoulder.y) * 0.5,
  };

  // Subtle wet rooftop puddle reflection directly beneath fighter
  if (drawReflection) {
    const heightAboveGround = Math.max(0, GROUND_Y - Math.max(pose.lFoot.y, pose.rFoot.y));
    const reflAlpha = Math.max(0, 0.24 - heightAboveGround * 0.0009);
    if (reflAlpha > 0.02) {
      ctx.save();
      ctx.translate(0, GROUND_Y * 2 + 12);
      ctx.scale(1, -0.36);
      ctx.globalAlpha = reflAlpha;
      ctx.fillStyle = isHero ? style.primaryColor : '#EF4444';
      drawTaperedCapsule(ctx, hip, neck, 8, 10);
      drawTaperedCapsule(ctx, hip, pose.lFoot, 5, 4);
      drawTaperedCapsule(ctx, hip, pose.rFoot, 5, 4);
      ctx.restore();
    }

    // Grounded contact shadow ellipse
    const footMidX = (pose.lFoot.x + pose.rFoot.x) * 0.5;
    const shadowScale = Math.max(0.28, 1 - heightAboveGround / 280);
    ctx.save();
    ctx.fillStyle = `rgba(4, 7, 14, ${0.58 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(footMidX, GROUND_Y + 4, 42 * scale * shadowScale, 8 * scale * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Palette based on hero vs enemy type
  const bodyFill =
    hitFlash > 0.08
      ? '#FFFFFF'
      : isHero
        ? '#0E121A'
        : enemyKind === 'enforcer'
          ? '#1A1118'
          : '#16131A';
  const rim =
    hitFlash > 0.08
      ? '#FFFFFF'
      : isHero
        ? style.rimColor
        : enemyKind === 'enforcer'
          ? '#F97316'
          : enemyKind === 'gunner'
            ? '#FB7185'
            : '#F87171';
  const glowEye = eyeColor ?? (isHero ? style.primaryColor : enemyKind === 'enforcer' ? '#FB923C' : '#F43F5E');

  const m = HERO_METRICS;
  const rimDir = facing;

  // Back aura glow for hero in high-momentum style
  if (isHero && (weapon === 'blaster' || parryActive || isSuperman)) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const auraR = isSuperman ? 78 : parryActive ? 68 : 64 + Math.sin(time * 18) * 6;
    const ag = ctx.createRadialGradient(neck.x, neck.y + 18, 6, neck.x, neck.y + 18, auraR);
    ag.addColorStop(0, hexAlpha(style.coreColor, 0.35));
    ag.addColorStop(0.5, hexAlpha(style.primaryColor, 0.25));
    ag.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.arc(neck.x, neck.y + 18, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Precompute head coordinates so we can accurately cull the background hand when occluded behind body/head/front arm
  const fullSpin = Math.abs(pose.torsoAngle) > 0.85;
  const clampedHeadAngle = Math.max(-0.45, Math.min(0.45, pose.headAngle));
  const headOrbitAng = fullSpin ? pose.torsoAngle : pose.torsoAngle + clampedHeadAngle * 0.5;
  const headX = neck.x + Math.sin(headOrbitAng) * (m.headRadius + 4.5) * scale;
  const headY = neck.y - Math.cos(headOrbitAng) * (m.headRadius + 4.5) * scale;
  const hr = m.headRadius * scale;

  // BACK ARM & BACK LEG (slightly darker solid silhouette for depth — zero skeleton seams!)
  const backFill = hitFlash > 0.08 ? '#FFFFFF' : '#080B10';
  const mainFill = hitFlash > 0.08 ? '#FFFFFF' : bodyFill;
  const legW = 10.6 * scale;
  const armW = 9.0 * scale;
  const torsoW = 12.6 * scale;

  const viewClearance = (p: Vec2) =>
    !viewRect
      ? 100
      : Math.min(
          p.x - viewRect.left,
          viewRect.right - p.x,
          p.y - viewRect.top,
          viewRect.bottom - p.y,
        );

  const foregroundClearance = (p: Vec2) =>
    Math.min(
      Math.hypot(p.x - headX, p.y - headY) - hr,
      distPointToSeg(p, hip, neck) - torsoW * 0.5,
      distPointToSeg(p, pose.rShoulder, pose.rElbow) - armW * 0.5,
      distPointToSeg(p, pose.rElbow, pose.rHand) - armW * 0.5,
      distPointToSeg(p, hip, pose.rKnee) - legW * 0.5,
      distPointToSeg(p, pose.rKnee, pose.rFoot) - legW * 0.5,
    );

  const lHandViewClear = viewClearance(pose.lHand);
  const lHandFgClear = foregroundClearance(pose.lHand);
  const lElbowFgClear = foregroundClearance(pose.lElbow);
  const lHandClear = Math.min(lHandFgClear, lHandViewClear);
  const backArmRimAlpha = Math.max(0, Math.min(1, (Math.max(lHandClear, lElbowFgClear) + 1.5) / 5.5));
  const backWrapAlpha = Math.max(0, Math.min(1, (lHandClear - 2.0) / 6.0));
  const armAnyInView =
    !viewRect ||
    viewClearance(pose.lShoulder) > -24 ||
    viewClearance(pose.lElbow) > -24 ||
    lHandViewClear > -24;

  const upperArmW = 9.4 * scale;
  const elbowW = 7.8 * scale;
  const wristW = 5.4 * scale;

  // Back arm drawn behind torso/head/front arm so foreground body naturally occludes without flicker
  if (armAnyInView) {
    drawTaperedArm(
      ctx,
      pose.lShoulder,
      pose.lElbow,
      pose.lHand,
      upperArmW * 0.94,
      elbowW * 0.94,
      wristW * 0.94,
      backFill,
      rim,
      -rimDir * 0.5,
      backArmRimAlpha,
    );
    drawSculptedFist(
      ctx,
      pose.lElbow,
      pose.lHand,
      backFill,
      rim,
      scale * 0.96,
      facing,
      isHero,
      weapon === 'none',
      style.primaryColor,
      weapon === 'none' ? Math.max(0.25, backArmRimAlpha) : backWrapAlpha,
    );
  }

  drawSeamlessLimb(ctx, hip, pose.lKnee, pose.lFoot, legW * 0.95, backFill, rim, -rimDir * 0.5, true);

  // Clean sleek back boot
  const drawSleekBoot = (knee: Vec2, foot: Vec2, fill: string, bw: number, len: number) => {
    const sdx = foot.x - knee.x;
    const sdy = foot.y - knee.y;
    const isDownward = sdy > 14 && Math.abs(sdx) < sdy * 0.95;
    let bx = facing * len;
    let by = 0;
    if (!isDownward) {
      const sl = Math.hypot(sdx, sdy) || 1;
      bx = (sdx / sl) * (len * 0.85);
      by = (sdy / sl) * (len * 0.85);
    }
    ctx.strokeStyle = fill;
    ctx.lineWidth = bw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(foot.x + bx, foot.y + by);
    ctx.stroke();
  };

  drawSleekBoot(pose.lKnee, pose.lFoot, backFill, legW * 0.78, 10 * scale);

  // Back-hand weapon (ONLY guns are dual-wielded; katana is gripped with both hands!)
  if (weapon === 'gun' && lHandViewClear > -16) {
    drawEnergyGun(ctx, pose.lHand, pose.gunAngles[0], style);
  }

  // Far-side (-z) enemy sword drawn BEHIND torso & front arm so body naturally hides the blade!
  const swordBehindBody = weapon === 'sword' && !isHero && !swordSheathed && swordZDepth < -0.15;
  if (swordBehindBody) {
    drawEnergySword(
      ctx,
      pose.rHand,
      pose.swordAngles[1],
      style,
      time + 0.4,
      64 * scale,
      true,
      swordZDepth,
      swordRollX,
      false,
    );
  }

  // Unified sleek athletic TORSO (no chest gap / no waist rings!)
  drawSeamlessSegment(ctx, hip, neck, torsoW, mainFill, rim, rimDir);

  // Subtle hero chest glow dot (tiny crisp core)
  if (isHero) {
    const cx = hip.x + (neck.x - hip.x) * 0.72 + facing * 2.5;
    const cy = hip.y + (neck.y - hip.y) * 0.72;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = style.primaryColor;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // FRONT LEG (seamless hip -> knee -> foot continuous silhouette)
  drawSeamlessLimb(ctx, hip, pose.rKnee, pose.rFoot, legW, mainFill, rim, rimDir, true);

  // Clean sleek front boot
  drawSleekBoot(pose.rKnee, pose.rFoot, mainFill, legW * 0.8, 11 * scale);

  // HEAD (sleek dark metallic helmet dome with rim edge & expressive glowing eye!)
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(fullSpin ? pose.torsoAngle : pose.torsoAngle * 0.62 + pose.headAngle);

  // Subtle clean rim halo behind helmet
  ctx.fillStyle = rim;
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.arc(facing * 1.4, -1.2, hr + 1.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.fillStyle = mainFill;
  ctx.beginPath();
  ctx.ellipse(0, 0, hr * 0.96, hr * 1.05, 0, 0, Math.PI * 2);
  ctx.fill();

  // Enforcer boss horn crest silhouette
  if (!isHero && enemyKind === 'enforcer') {
    ctx.fillStyle = '#2A141D';
    ctx.beginPath();
    ctx.moveTo(facing * 2, -hr + 1);
    ctx.lineTo(facing * -11, -hr - 14);
    ctx.lineTo(facing * -2, -hr + 3);
    ctx.closePath();
    ctx.fill();
  }

  // Sharp, expressive tapered anime eye slit cleanly inside the forward face
  const lookX = Math.max(-0.75, Math.min(0.75, pose.eyeLookX * 0.75));
  const lookY = Math.max(-0.95, Math.min(0.95, pose.eyeLookY * 0.95));
  const ex = facing * hr * 0.34 + lookX;
  const ey = -hr * 0.05 + lookY;
  const eyeW = hr * 0.45;
  const eyeH = hr * (0.21 - Math.min(0.95, Math.max(0, pose.eyeNarrow)) * 0.085);

  const traceEyeWedge = (padX: number, padY: number) => {
    const w = Math.max(1.6, eyeW + padX);
    const h = Math.max(0.55, eyeH + padY);
    ctx.beginPath();
    ctx.moveTo(ex - facing * w * 0.45, ey - h * 0.85);
    ctx.quadraticCurveTo(ex + facing * w * 0.14, ey - h * 0.25, ex + facing * w * 0.55, ey + h * 0.38);
    ctx.quadraticCurveTo(ex - facing * w * 0.04, ey + h * 0.7, ex - facing * w * 0.45, ey - h * 0.85);
    ctx.closePath();
  };

  // Subtle colored edge glow tightly hugging the eye slit
  ctx.fillStyle = hexAlpha(glowEye, 0.4);
  traceEyeWedge(hr * 0.06, hr * 0.045);
  ctx.fill();

  // Crisp glowing eye body
  ctx.fillStyle = glowEye;
  traceEyeWedge(0, 0);
  ctx.fill();

  // Bright razor core highlight inside the eye
  ctx.fillStyle = isHero ? '#ECFEFF' : '#FFF1F2';
  traceEyeWedge(-hr * 0.1, -hr * 0.045);
  ctx.fill();

  ctx.restore();

  // Hip-connected scabbard / katana holder (stays on hips when drawn or sheathed!)
  if (weapon === 'sword' && !isHero) {
    drawHipScabbard(ctx, hip, facing, scale, swordSheathed, true, time);
  }

  // FRONT ARM (tapered shoulder -> elbow -> trim wrist -> sculpted boxing fist!)
  drawTaperedArm(
    ctx,
    pose.rShoulder,
    pose.rElbow,
    pose.rHand,
    upperArmW,
    elbowW,
    wristW,
    mainFill,
    rim,
    rimDir,
    true,
  );
  drawSculptedFist(
    ctx,
    pose.rElbow,
    pose.rHand,
    mainFill,
    rim,
    scale,
    facing,
    isHero,
    weapon === 'none',
    style.primaryColor,
    1,
  );

  // Weapons: curved katana (front +z layer), dual energy guns, or two-handed sci-fi tactical rifle
  if (weapon === 'sword' && (!swordSheathed || isHero) && !swordBehindBody) {
    const bladeLen = isHero ? 88 * scale : 64 * scale;
    drawEnergySword(
      ctx,
      pose.rHand,
      pose.swordAngles[1],
      style,
      time + 0.4,
      bladeLen,
      !isHero,
      isHero ? 0 : swordZDepth,
      isHero ? 0 : swordRollX,
      !isHero,
    );
  } else if (weapon === 'gun') {
    drawEnergyGun(ctx, pose.rHand, pose.gunAngles[1], style);
  } else if (weapon === 'rifle') {
    const rifleAngle = Math.atan2(pose.lHand.y - pose.rHand.y, pose.lHand.x - pose.rHand.x);
    drawTacticalRifle(ctx, pose.rHand, pose.lHand, rifleAngle, style, !isHero, scale);
  }

  // Blaster charging sphere right between hero hands
  if (isHero && chargeLevel > 0.05) {
    const cx = (pose.lHand.x + pose.rHand.x) * 0.5 + facing * 12;
    const cy = (pose.lHand.y + pose.rHand.y) * 0.5;
    const rad = 10 + chargeLevel * 26 + Math.sin(time * 50) * 3;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad * 1.9);
    g.addColorStop(0, style.coreColor);
    g.addColorStop(0.45, hexAlpha(style.primaryColor, 0.85));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Defensive Parry energy shield dome
  if (isHero && parryActive) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 3.5;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(hip.x + facing * 14, hip.y - 26, 62, facing > 0 ? -Math.PI * 0.48 : Math.PI * 0.52, facing > 0 ? Math.PI * 0.48 : Math.PI * 1.48);
    ctx.stroke();

    ctx.strokeStyle = '#E0F7FF';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(hip.x + facing * 14, hip.y - 26, 56, facing > 0 ? -Math.PI * 0.44 : Math.PI * 0.56, facing > 0 ? Math.PI * 0.44 : Math.PI * 1.44);
    ctx.stroke();
    ctx.restore();
  }
}

export function hexAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
