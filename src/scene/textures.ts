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
