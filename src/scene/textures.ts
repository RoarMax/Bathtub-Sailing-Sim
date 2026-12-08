/**
 * @file textures.ts
 * @author Ruaidhrí Maxwell
 *
 * Procedural CanvasTextures for Bathtub Sailing Sim:
 * - Quadrilateral 3.50 m² woven Dacron sprit sail with clear vision window near the tack,
 *   two leech batten pockets, camber draft stripes, unbranded tub-wave emblem, and sail number
 * - Non-skid flat pram-floor fiberglass gelcoat texture
 * - Tileable ocean micro-ripple bump texture
 */

import * as THREE from 'three';
import { DinghyRigClass } from '../sim/dinghyTypes';

/**
 * Generates an unbranded 3.50 m² quadrilateral sprit mainsail CanvasTexture.
 * UV mapping: u=0 (luff / mast edge) -> uv.x = 1 (right edge of canvas), u=1 (leech) -> uv.x = 0 (left edge).
 * v=0 (foot) -> uv.y = 0 (bottom of canvas), v=1 (head/peak) -> uv.y = 1 (top of canvas).
 */
export function createSailTexture(
  _rigClass: DinghyRigClass,
  maxAnisotropy: number,
  sailNumber = '4210',
  accentOverride?: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const accentColor = accentOverride ?? '#f59e0b';

  // Crisp off-white woven Dacron sailcloth
  ctx.fillStyle = '#f6f7f4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle ripstop weave
  ctx.strokeStyle = 'rgba(175, 186, 198, 0.22)';
  ctx.lineWidth = 1;
  for (let y = 0; y < canvas.height; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Cross-cut quadrilateral panel seams
  ctx.strokeStyle = 'rgba(115, 132, 148, 0.34)';
  ctx.lineWidth = 2;
  const seamYs = [160, 320, 480, 640, 800];
  for (const sy of seamYs) {
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(canvas.width, sy);
    ctx.stroke();
  }

  // Clear Mylar vision window near the tack (lower forward quadrant near luff -> right-bottom of UV)
  ctx.fillStyle = 'rgba(182, 222, 242, 0.50)';
  ctx.fillRect(420, 720, 265, 175);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 7;
  ctx.strokeRect(420, 720, 265, 175);
  // Subtle diagonal window sheen
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(450, 875);
  ctx.lineTo(540, 740);
  ctx.moveTo(510, 875);
  ctx.lineTo(590, 740);
  ctx.stroke();

  // Two distinct leech batten pockets (extending inward from leech edge uv.x = 0)
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 330, 225, 20);
  ctx.fillRect(0, 590, 245, 20);
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 335, 215, 10);
  ctx.fillRect(0, 595, 235, 10);

  // Two crisp black camber draft stripes to read outhaul, cunningham & sprit tension
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(16, 465, 736, 10);
  ctx.fillRect(16, 692, 736, 10);

  // Corner reinforcement patches (Peak top-left, Throat top-right, Clew bottom-left, Tack bottom-right)
  ctx.fillStyle = '#dfe5ec';
  const corners: Array<[number, number, number]> = [
    [0, 0, 118],
    [canvas.width, 0, 108],
    [0, canvas.height, 118],
    [canvas.width, canvas.height, 112],
  ];
  for (const [cx, cy, r] of corners) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Unbranded "Bathtub" racing wave & pram hull crest emblem (upper-middle sail)
  const ex = 430;
  const ey = 250;
  ctx.save();
  ctx.translate(ex, ey);
  ctx.strokeStyle = '#0f2942';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(0, 0, 68, 0, Math.PI * 2);
  ctx.stroke();

  // Stylized flat-bow pram hull + sprit sail icon
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.moveTo(-24, 16);
  ctx.lineTo(-24, -40);
  ctx.lineTo(36, -50);
  ctx.lineTo(30, 16);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0f2942';
  ctx.beginPath();
  ctx.moveTo(-36, 20);
  ctx.lineTo(38, 20);
  ctx.lineTo(28, 34);
  ctx.lineTo(-28, 34);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-42, 44);
  ctx.quadraticCurveTo(0, 54, 42, 42);
  ctx.stroke();
  ctx.restore();

  // Exact Sail Area + Sail Number
  ctx.fillStyle = accentColor;
  ctx.font = '700 84px "Barlow Condensed", sans-serif';
  ctx.fillText('3.50 m²', 298, 424);

  ctx.fillStyle = '#0f172a';
  ctx.font = '700 86px "Barlow Condensed", sans-serif';
  ctx.fillText(sailNumber, 315, 566);

  // Colored foot trim stripe
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, canvas.height - 26, canvas.width, 26);

  // Luff & foot lacing grommet tape (right edge u=0 -> uv.x=1)
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(canvas.width - 24, 0, 24, canvas.height);
  ctx.fillStyle = '#475569';
  for (let y = 70; y < canvas.height - 50; y += 88) {
    ctx.beginPath();
    ctx.arc(canvas.width - 12, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates crisp off-white fiberglass gelcoat & diamond non-skid floor texture for the pram dinghy.
 */
export function createDeckTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(0, 0, 512, 512);

  // Fine molded fiberglass non-skid grip pattern
  ctx.fillStyle = 'rgba(130, 145, 160, 0.22)';
  for (let y = 12; y < 500; y += 10) {
    for (let x = 12; x < 500; x += 10) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a tileable grayscale bump texture for ocean micro-ripples & sun specular glints.
 */
export function createWaterBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const h =
        Math.sin(u * 3 + v * 2) * 0.25 +
        Math.cos(u * 5 - v * 4) * 0.2 +
        Math.sin(u * 8 + v * 7) * 0.15 +
        Math.cos(u * 13 - v * 11) * 0.1;
      const val = Math.max(0, Math.min(255, Math.floor((h * 0.5 + 0.5) * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(36, 36);
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export interface WetsuitTextureSet {
  torsoMap: THREE.CanvasTexture;
  torsoBump: THREE.CanvasTexture;
  legLeftMap: THREE.CanvasTexture;
  legRightMap: THREE.CanvasTexture;
  legBump: THREE.CanvasTexture;
  armMap: THREE.CanvasTexture;
  armBump: THREE.CanvasTexture;
  hairMap: THREE.CanvasTexture;
  faceMap: THREE.CanvasTexture;
}

let cachedWetsuitTextures: WetsuitTextureSet | null = null;
let wetsuitTextureRefCount = 0;

function addNeopreneMicroGrain(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.045): void {
  ctx.save();
  ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
  for (let y = 0; y < h; y += 4) {
    const offset = (y % 8 === 0) ? 0 : 2;
    for (let x = offset; x < w; x += 4) {
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }
  ctx.fillStyle = `rgba(15, 20, 26, ${alpha * 1.15})`;
  for (let y = 2; y < h; y += 4) {
    const offset = (y % 8 === 2) ? 2 : 0;
    for (let x = offset; x < w; x += 4) {
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }
  ctx.restore();
}

function strokeFlatlockSeam(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  drawPath: (c: CanvasRenderingContext2D) => void,
): void {
  // Subtle dark groove + fine light silver-grey flatlock stitching
  ctx.save();
  ctx.strokeStyle = 'rgba(26, 31, 38, 0.72)';
  ctx.lineWidth = 4.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawPath(ctx);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(203, 213, 224, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  drawPath(ctx);
  ctx.stroke();
  ctx.restore();

  bumpCtx.save();
  bumpCtx.strokeStyle = '#383838';
  bumpCtx.lineWidth = 4.5;
  bumpCtx.lineJoin = 'round';
  drawPath(bumpCtx);
  bumpCtx.stroke();
  bumpCtx.strokeStyle = '#d8d8d8';
  bumpCtx.lineWidth = 1.8;
  drawPath(bumpCtx);
  bumpCtx.stroke();
  bumpCtx.restore();
}

function buildWetsuitTorsoTextures(maxAnisotropy: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = S;
  b.height = S;
  const bCtx = b.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);

  // UV convention: u=0.5 is front chest (-Z), u=0/1 is back (+Z), v=0 bottom pelvis (canvas y=S), v=1 collar top (canvas y=0)
  // Base charcoal-slate neoprene
  const baseGrad = ctx.createLinearGradient(0, 0, 0, S);
  baseGrad.addColorStop(0.0, '#464d56');
  baseGrad.addColorStop(0.45, '#4c535d');
  baseGrad.addColorStop(1.0, '#3f454e');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, S, S);

  // Silver-grey athletic abdomen / lower front torso & hip panel (sweeps up around chest bib)
  const drawSilverFront = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(S * 0.25, S * 0.98);
    g.bezierCurveTo(S * 0.24, S * 0.72, S * 0.28, S * 0.42, S * 0.34, S * 0.24);
    g.quadraticCurveTo(S * 0.50, S * 0.19, S * 0.66, S * 0.24);
    g.bezierCurveTo(S * 0.72, S * 0.42, S * 0.76, S * 0.72, S * 0.75, S * 0.98);
    g.closePath();
  };
  const silverGrad = ctx.createLinearGradient(S * 0.25, S * 0.2, S * 0.75, S * 0.95);
  silverGrad.addColorStop(0.0, '#9aa2ac');
  silverGrad.addColorStop(0.5, '#8c949e');
  silverGrad.addColorStop(1.0, '#7a828c');
  ctx.fillStyle = silverGrad;
  drawSilverFront(ctx);
  ctx.fill();
  strokeFlatlockSeam(ctx, bCtx, drawSilverFront);

  // Subtle sculpted charcoal lateral flank wedges curving down from underarms to outer hips
  const drawFlank = (side: -1 | 1) => (g: CanvasRenderingContext2D) => {
    const cx = S * 0.5;
    const s = side;
    g.beginPath();
    g.moveTo(cx + s * S * 0.18, S * 0.34);
    g.bezierCurveTo(cx + s * S * 0.25, S * 0.54, cx + s * S * 0.27, S * 0.78, cx + s * S * 0.23, S * 1.0);
    g.lineTo(cx + s * S * 0.33, S * 1.0);
    g.bezierCurveTo(cx + s * S * 0.34, S * 0.74, cx + s * S * 0.32, S * 0.48, cx + s * S * 0.24, S * 0.30);
    g.closePath();
  };
  for (const s of [-1, 1] as const) {
    ctx.fillStyle = '#474e57';
    drawFlank(s)(ctx);
    ctx.fill();
  }

  // Sweeping sky-blue outer-hip accent chevrons flowing down into the upper legs
  const drawHipStripe = (side: -1 | 1) => (g: CanvasRenderingContext2D) => {
    const cx = S * 0.5;
    const s = side;
    g.beginPath();
    g.moveTo(cx + s * S * 0.20, S * 0.72);
    g.quadraticCurveTo(cx + s * S * 0.24, S * 0.86, cx + s * S * 0.19, S * 1.0);
    g.lineTo(cx + s * S * 0.25, S * 1.0);
    g.quadraticCurveTo(cx + s * S * 0.29, S * 0.85, cx + s * S * 0.23, S * 0.69);
    g.closePath();
  };
  for (const s of [-1, 1] as const) {
    ctx.fillStyle = '#6da9cc';
    drawHipStripe(s)(ctx);
    ctx.fill();
    strokeFlatlockSeam(ctx, bCtx, drawHipStripe(s));
  }

  // Signature contoured sky-blue V-shaped front chest bib (matching reference wetsuit!)
  const drawChestBib = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(S * 0.43, S * 0.11);
    g.bezierCurveTo(S * 0.36, S * 0.23, S * 0.36, S * 0.40, S * 0.455, S * 0.56);
    g.quadraticCurveTo(S * 0.50, S * 0.62, S * 0.545, S * 0.56);
    g.bezierCurveTo(S * 0.64, S * 0.40, S * 0.64, S * 0.23, S * 0.57, S * 0.11);
    g.closePath();
  };
  const bibGrad = ctx.createLinearGradient(S * 0.38, S * 0.12, S * 0.62, S * 0.62);
  bibGrad.addColorStop(0.0, '#7eb8d9');
  bibGrad.addColorStop(0.55, '#68a4c7');
  bibGrad.addColorStop(1.0, '#5a94b8');
  ctx.fillStyle = bibGrad;
  drawChestBib(ctx);
  ctx.fill();
  strokeFlatlockSeam(ctx, bCtx, drawChestBib);

  // Sculpted back upper-spine slate-blue V yoke (visible from chase camera when sailor sits inboard)
  const drawBackYoke = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(0, S * 0.12);
    g.lineTo(S * 0.09, S * 0.12);
    g.quadraticCurveTo(S * 0.08, S * 0.36, 0, S * 0.46);
    g.closePath();
    g.moveTo(S, S * 0.12);
    g.lineTo(S * 0.91, S * 0.12);
    g.quadraticCurveTo(S * 0.92, S * 0.36, S, S * 0.46);
    g.closePath();
  };
  ctx.fillStyle = '#5a8cad';
  drawBackYoke(ctx);
  ctx.fill();
  strokeFlatlockSeam(ctx, bCtx, drawBackYoke);

  // Snug sky-blue / slate mock-neck collar band at top (v = 0.88..1.0 -> y = 0..0.12*S)
  const collarGrad = ctx.createLinearGradient(0, 0, 0, S * 0.12);
  collarGrad.addColorStop(0.0, '#5d90b0');
  collarGrad.addColorStop(0.5, '#6fa6c7');
  collarGrad.addColorStop(1.0, '#4c7694');
  ctx.fillStyle = collarGrad;
  ctx.fillRect(0, 0, S, S * 0.115);
  strokeFlatlockSeam(ctx, bCtx, (g) => {
    g.beginPath();
    g.moveTo(0, S * 0.115);
    g.lineTo(S, S * 0.115);
  });

  // Back zip track at u = 0 / 1
  ctx.fillStyle = '#252a30';
  ctx.fillRect(0, 0, 6, S * 0.54);
  ctx.fillRect(S - 6, 0, 6, S * 0.54);

  // Shoulder raglan flatlock seams
  strokeFlatlockSeam(ctx, bCtx, (g) => {
    g.beginPath();
    g.moveTo(S * 0.38, S * 0.12);
    g.quadraticCurveTo(S * 0.28, S * 0.24, S * 0.24, S * 0.36);
    g.moveTo(S * 0.62, S * 0.12);
    g.quadraticCurveTo(S * 0.72, S * 0.24, S * 0.76, S * 0.36);
  });

  addNeopreneMicroGrain(ctx, S, S, 0.035);
  addNeopreneMicroGrain(bCtx, S, S, 0.14);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;
  bump.anisotropy = maxAnisotropy;
  bump.needsUpdate = true;

  return { map, bump };
}

function buildWetsuitLegTextures(
  maxAnisotropy: number,
  outerSideSign: -1 | 1,
  sharedBumpCanvas?: HTMLCanvasElement,
): { map: THREE.CanvasTexture; bumpCanvas: HTMLCanvasElement } {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const b = sharedBumpCanvas ?? document.createElement('canvas');
  const drawBump = !sharedBumpCanvas;
  if (drawBump) {
    b.width = S;
    b.height = S;
  }
  const bCtx = b.getContext('2d')!;
  if (drawBump) {
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, S, S);
  }

  // UV convention: u=0.5 is front (quad/kneecap/shin), v=0 (y=0) is hip, v=0.5 (y=0.5*S) is knee, v=1.0 (y=S) is ankle
  const baseGrad = ctx.createLinearGradient(0, 0, 0, S);
  baseGrad.addColorStop(0.0, '#4a515b');
  baseGrad.addColorStop(0.5, '#434952');
  baseGrad.addColorStop(1.0, '#3a4048');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, S, S);

  // Silver-grey front/inner upper thigh panel (matching reference wetsuit!)
  const drawFrontThigh = (g: CanvasRenderingContext2D) => {
    const innerBias = -outerSideSign * S * 0.05;
    g.beginPath();
    g.moveTo(S * 0.28 + innerBias, 0);
    g.quadraticCurveTo(S * 0.30 + innerBias, S * 0.24, S * 0.42, S * 0.44);
    g.quadraticCurveTo(S * 0.50, S * 0.48, S * 0.58, S * 0.44);
    g.quadraticCurveTo(S * 0.70 + innerBias, S * 0.24, S * 0.72 + innerBias, 0);
    g.closePath();
  };
  const thighSilver = ctx.createLinearGradient(0, 0, 0, S * 0.48);
  thighSilver.addColorStop(0.0, '#969ea8');
  thighSilver.addColorStop(1.0, '#818993');
  ctx.fillStyle = thighSilver;
  drawFrontThigh(ctx);
  ctx.fill();
  strokeFlatlockSeam(ctx, bCtx, drawFrontThigh);

  // Sweeping sky-blue diagonal thigh accent stripe on outer thigh leading toward knee
  const drawOuterBlue = (g: CanvasRenderingContext2D) => {
    const os = outerSideSign;
    const cx = S * 0.5;
    g.beginPath();
    g.moveTo(cx + os * S * 0.25, S * 0.02);
    g.quadraticCurveTo(cx + os * S * 0.22, S * 0.22, cx + os * S * 0.07, S * 0.43);
    g.lineTo(cx + os * S * 0.16, S * 0.45);
    g.quadraticCurveTo(cx + os * S * 0.30, S * 0.24, cx + os * S * 0.32, S * 0.02);
    g.closePath();
  };
  ctx.fillStyle = '#6da9cc';
  drawOuterBlue(ctx);
  ctx.fill();
  strokeFlatlockSeam(ctx, bCtx, drawOuterBlue);

  // Ergonomic contoured rubberized knee pad (hour-glass / peanut contour with silver-grey piping!)
  const drawKneePad = (g: CanvasRenderingContext2D) => {
    const cx = S * 0.5;
    g.beginPath();
    g.moveTo(cx - S * 0.11, S * 0.44);
    g.bezierCurveTo(cx - S * 0.15, S * 0.48, cx - S * 0.12, S * 0.53, cx - S * 0.09, S * 0.57);
    g.bezierCurveTo(cx - S * 0.11, S * 0.62, cx - S * 0.07, S * 0.66, cx, S * 0.67);
    g.bezierCurveTo(cx + S * 0.07, S * 0.66, cx + S * 0.11, S * 0.62, cx + S * 0.09, S * 0.57);
    g.bezierCurveTo(cx + S * 0.12, S * 0.53, cx + S * 0.15, S * 0.48, cx + S * 0.11, S * 0.44);
    g.quadraticCurveTo(cx, S * 0.41, cx - S * 0.11, S * 0.44);
    g.closePath();
  };
  ctx.fillStyle = '#5c636c';
  drawKneePad(ctx);
  ctx.fill();

  // Inner embossed knee shield cushion
  ctx.save();
  drawKneePad(ctx);
  ctx.clip();
  ctx.fillStyle = '#757d87';
  ctx.beginPath();
  ctx.ellipse(S * 0.5, S * 0.51, S * 0.068, S * 0.048, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(S * 0.5, S * 0.60, S * 0.048, S * 0.038, 0, 0, Math.PI * 2);
  ctx.fill();
  // Grip dots on knee pad
  ctx.fillStyle = 'rgba(30, 35, 42, 0.35)';
  for (let y = S * 0.45; y < S * 0.65; y += 8) {
    for (let x = S * 0.38; x < S * 0.62; x += 8) {
      ctx.fillRect(x, y, 3, 3);
    }
  }
  ctx.restore();

  // Crisp light silver-grey outline piping around knee pad
  ctx.strokeStyle = '#aeb6bf';
  ctx.lineWidth = 3.2;
  drawKneePad(ctx);
  ctx.stroke();

  if (drawBump) {
    bCtx.fillStyle = '#b6b6b6';
    drawKneePad(bCtx);
    bCtx.fill();
    bCtx.strokeStyle = '#303030';
    bCtx.lineWidth = 4;
    drawKneePad(bCtx);
    bCtx.stroke();
  }

  // Sweeping lower-shin silver-grey chevron lines (matching reference wetsuit calves!)
  const drawShinLine = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(S * 0.34, S * 0.72);
    g.quadraticCurveTo(S * 0.50, S * 0.79, S * 0.66, S * 0.72);
    g.moveTo(S * 0.38, S * 0.85);
    g.quadraticCurveTo(S * 0.50, S * 0.89, S * 0.62, S * 0.85);
  };
  ctx.strokeStyle = '#9aa2ac';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  drawShinLine(ctx);
  ctx.stroke();

  // Dark reinforced ankle cuff trim
  ctx.fillStyle = '#2d3239';
  ctx.fillRect(0, S * 0.94, S, S * 0.06);

  addNeopreneMicroGrain(ctx, S, S, 0.035);
  if (drawBump) {
    addNeopreneMicroGrain(bCtx, S, S, 0.15);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;

  return { map, bumpCanvas: b };
}

function buildWetsuitArmTextures(maxAnisotropy: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = S;
  b.height = S;
  const bCtx = b.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);

  // UV convention: u=0.5 is outer/dorsal arm, v=0 (y=0) is deltoid shoulder, v=0.5 is elbow, v=1.0 is wrist
  const baseGrad = ctx.createLinearGradient(0, 0, 0, S);
  baseGrad.addColorStop(0.0, '#4c535d');
  baseGrad.addColorStop(0.5, '#424851');
  baseGrad.addColorStop(1.0, '#3a4048');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, S, S);

  // Subtle silver-grey inner/anterior sleeve flex panel
  ctx.fillStyle = '#6c747e';
  ctx.fillRect(0, S * 0.24, S * 0.16, S * 0.62);
  ctx.fillRect(S * 0.84, S * 0.24, S * 0.16, S * 0.62);

  // Iconic sky-blue outer arm racing stripe (tapering cleanly from upper deltoid down forearm to wrist cuff!)
  const drawSleeveStripe = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(S * 0.45, S * 0.08);
    g.bezierCurveTo(S * 0.37, S * 0.28, S * 0.34, S * 0.54, S * 0.39, S * 0.94);
    g.lineTo(S * 0.61, S * 0.94);
    g.bezierCurveTo(S * 0.66, S * 0.54, S * 0.63, S * 0.28, S * 0.55, S * 0.08);
    g.closePath();
  };
  const stripeGrad = ctx.createLinearGradient(S * 0.35, S * 0.1, S * 0.65, S * 0.94);
  stripeGrad.addColorStop(0.0, '#7ab4d6');
  stripeGrad.addColorStop(0.55, '#68a3c6');
  stripeGrad.addColorStop(1.0, '#5a95b8');
  ctx.fillStyle = stripeGrad;
  drawSleeveStripe(ctx);
  ctx.fill();
  strokeFlatlockSeam(ctx, bCtx, drawSleeveStripe);

  // Subtle elbow flex crease arc
  strokeFlatlockSeam(ctx, bCtx, (g) => {
    g.beginPath();
    g.moveTo(S * 0.18, S * 0.50);
    g.quadraticCurveTo(S * 0.50, S * 0.46, S * 0.82, S * 0.50);
  });

  // Dark snug neoprene wrist cuff
  ctx.fillStyle = '#2a2f36';
  ctx.fillRect(0, S * 0.93, S, S * 0.07);

  addNeopreneMicroGrain(ctx, S, S, 0.035);
  addNeopreneMicroGrain(bCtx, S, S, 0.14);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;
  bump.anisotropy = maxAnisotropy;
  bump.needsUpdate = true;

  return { map, bump };
}

function buildHairTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0.0, '#4f3524');
  grad.addColorStop(0.5, '#3d281b');
  grad.addColorStop(1.0, '#2c1c12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Fine organic hair strand highlights & shadow streaks
  for (let i = 0; i < 180; i++) {
    const x = (i / 180) * S + Math.sin(i * 1.7) * 3;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(116, 82, 54, 0.34)' : 'rgba(26, 16, 10, 0.32)';
    ctx.lineWidth = 1.2 + (i % 2) * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + Math.sin(i) * 6, S * 0.33, x - Math.cos(i) * 6, S * 0.66, x, S);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;
  return map;
}

function buildFaceTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  // Warm sun-kissed natural junior sailor skin base
  // UV: u=0.5 is dead front (-Z), v=0.5 is nose/mid-face (canvas y=S*0.5), v=1 top of head (y=0)
  const skinGrad = ctx.createLinearGradient(0, 0, 0, S);
  skinGrad.addColorStop(0.0, '#e3b897');
  skinGrad.addColorStop(0.5, '#dfb08e');
  skinGrad.addColorStop(1.0, '#cfa07f');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 0, S, S);

  // Subtle sun-kissed cheek & nose warmth
  const cheekGradL = ctx.createRadialGradient(S * 0.43, S * 0.56, 4, S * 0.43, S * 0.56, 36);
  cheekGradL.addColorStop(0, 'rgba(214, 128, 106, 0.24)');
  cheekGradL.addColorStop(1, 'rgba(214, 128, 106, 0)');
  ctx.fillStyle = cheekGradL;
  ctx.fillRect(S * 0.34, S * 0.48, S * 0.18, S * 0.18);

  const cheekGradR = ctx.createRadialGradient(S * 0.57, S * 0.56, 4, S * 0.57, S * 0.56, 36);
  cheekGradR.addColorStop(0, 'rgba(214, 128, 106, 0.24)');
  cheekGradR.addColorStop(1, 'rgba(214, 128, 106, 0)');
  ctx.fillStyle = cheekGradR;
  ctx.fillRect(S * 0.48, S * 0.48, S * 0.18, S * 0.18);

  // Soft eye socket shading
  for (const ex of [S * 0.445, S * 0.555]) {
    const sg = ctx.createRadialGradient(ex, S * 0.48, 3, ex, S * 0.48, 22);
    sg.addColorStop(0, 'rgba(135, 92, 68, 0.24)');
    sg.addColorStop(1, 'rgba(135, 92, 68, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(ex, S * 0.48, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Natural sculpted eyebrows (painted cleanly into the brow ridge — zero floating boxes!)
  ctx.strokeStyle = '#473020';
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(S * 0.415, S * 0.446);
  ctx.quadraticCurveTo(S * 0.448, S * 0.432, S * 0.478, S * 0.444);
  ctx.moveTo(S * 0.585, S * 0.446);
  ctx.quadraticCurveTo(S * 0.552, S * 0.432, S * 0.522, S * 0.444);
  ctx.stroke();

  // Natural subtle eyes with sclera, warm dark iris & catchlight
  for (const ex of [S * 0.447, S * 0.553]) {
    ctx.fillStyle = '#f2ece6';
    ctx.beginPath();
    ctx.ellipse(ex, S * 0.484, 11, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#3b2b20';
    ctx.beginPath();
    ctx.arc(ex, S * 0.484, 5.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#18120e';
    ctx.beginPath();
    ctx.arc(ex, S * 0.484, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(ex - 1.6, S * 0.481, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Subtle upper lash line
    ctx.strokeStyle = '#332219';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ex - 11, S * 0.484);
    ctx.quadraticCurveTo(ex, S * 0.474, ex + 11, S * 0.484);
    ctx.stroke();
  }

  // Subtle natural nose shadow underneath tip
  ctx.fillStyle = 'rgba(135, 92, 68, 0.22)';
  ctx.beginPath();
  ctx.ellipse(S * 0.50, S * 0.562, 9, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Natural gentle lips (painted cleanly onto sculpted lip curve — zero pasted capsule!)
  ctx.strokeStyle = '#b47763';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(S * 0.468, S * 0.618);
  ctx.quadraticCurveTo(S * 0.50, S * 0.629, S * 0.532, S * 0.618);
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;
  return map;
}

/**
 * Ref-counted shared procedural wetsuit PBR texture suite so all 6 dinghy sailors share
 * the same crisp 512px neoprene maps without redundant GPU uploads.
 */
export function acquireWetsuitTextures(maxAnisotropy = 4): WetsuitTextureSet {
  if (!cachedWetsuitTextures) {
    const torso = buildWetsuitTorsoTextures(maxAnisotropy);
    const legL = buildWetsuitLegTextures(maxAnisotropy, -1);
    const legR = buildWetsuitLegTextures(maxAnisotropy, 1, legL.bumpCanvas);
    const legBump = new THREE.CanvasTexture(legL.bumpCanvas);
    legBump.wrapS = THREE.RepeatWrapping;
    legBump.wrapT = THREE.ClampToEdgeWrapping;
    legBump.anisotropy = maxAnisotropy;
    legBump.needsUpdate = true;
    const arm = buildWetsuitArmTextures(maxAnisotropy);
    cachedWetsuitTextures = {
      torsoMap: torso.map,
      torsoBump: torso.bump,
      legLeftMap: legL.map,
      legRightMap: legR.map,
      legBump,
      armMap: arm.map,
      armBump: arm.bump,
      hairMap: buildHairTexture(maxAnisotropy),
      faceMap: buildFaceTexture(maxAnisotropy),
    };
  }
  wetsuitTextureRefCount++;
  return cachedWetsuitTextures;
}

export function releaseWetsuitTextures(): void {
  wetsuitTextureRefCount = Math.max(0, wetsuitTextureRefCount - 1);
  if (wetsuitTextureRefCount === 0 && cachedWetsuitTextures) {
    cachedWetsuitTextures.torsoMap.dispose();
    cachedWetsuitTextures.torsoBump.dispose();
    cachedWetsuitTextures.legLeftMap.dispose();
    cachedWetsuitTextures.legRightMap.dispose();
    cachedWetsuitTextures.legBump.dispose();
    cachedWetsuitTextures.armMap.dispose();
    cachedWetsuitTextures.armBump.dispose();
    cachedWetsuitTextures.hairMap.dispose();
    cachedWetsuitTextures.faceMap.dispose();
    cachedWetsuitTextures = null;
  }
}
