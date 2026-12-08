/**
 * @file sailorModel.ts
 * @author Ruaidhrí Maxwell
 *
 * Continuous, organically sculpted 3D junior dinghy sailor:
 * - Single continuous lumbar-flexing wetsuit torso (pelvis -> waist -> ribcage -> trapezius/shoulders -> mock collar)
 * - Four seamless real-time deformable limb meshes (left/right legs, left/right arms) with smooth quadratic
 *   joint fillets at knees and elbows, twist-free parallel-transport frames, and anatomical muscle contours
 * - Procedural 512px satin neoprene wetsuit PBR maps (charcoal-slate, silver-grey, sky-blue chest bib & outer
 *   arm/thigh chevrons, contoured rubberized knee pads with silver piping, flatlock seam stitching)
 * - Sculpted single-mesh anatomical head, continuous layered male hair / sleek female hair with curved tapered
 *   ponytail & sun visor, contoured racing buoyancy aid (PFD), sculpted hands, and neoprene dinghy booties
 * - Exact 2-bone analytical IK locking feet under cockpit hiking straps & gripping mainsheet / tiller extension
 */

import * as THREE from 'three';
import { BoatState, SailorGender, SailorSetup } from '../sim/dinghyTypes';
import { clamp } from '../sim/dinghyPhysics';
import { acquireWetsuitTextures, releaseWetsuitTextures, WetsuitTextureSet } from './textures';

interface LimbRingProfile {
  t: number;
  rx: number; // lateral half-width
  ry: number; // front/back half-depth
  frontShift: number; // anatomical anterior(+)/posterior(-) contour offset
}

const LEG_PROFILE: LimbRingProfile[] = [
  { t: 0.00, rx: 0.036, ry: 0.038, frontShift: 0.000 }, // hip dome cap (nested cleanly in pelvis)
  { t: 0.04, rx: 0.072, ry: 0.076, frontShift: 0.002 },
  { t: 0.12, rx: 0.073, ry: 0.078, frontShift: 0.005 }, // upper quad / glute transition
  { t: 0.22, rx: 0.068, ry: 0.074, frontShift: 0.007 }, // full athletic thigh
  { t: 0.32, rx: 0.062, ry: 0.067, frontShift: 0.005 },
  { t: 0.40, rx: 0.056, ry: 0.060, frontShift: 0.004 }, // lower thigh taper
  { t: 0.46, rx: 0.052, ry: 0.056, frontShift: 0.006 }, // upper knee pad
  { t: 0.50, rx: 0.051, ry: 0.056, frontShift: 0.009 }, // sculpted kneecap (patella contour)
  { t: 0.55, rx: 0.050, ry: 0.054, frontShift: 0.005 }, // below kneecap
  { t: 0.62, rx: 0.052, ry: 0.057, frontShift: -0.004 }, // upper calf swell
  { t: 0.70, rx: 0.053, ry: 0.059, frontShift: -0.009 }, // gastrocnemius calf peak
  { t: 0.78, rx: 0.048, ry: 0.052, frontShift: -0.006 },
  { t: 0.86, rx: 0.041, ry: 0.044, frontShift: -0.002 }, // Achilles taper
  { t: 0.93, rx: 0.037, ry: 0.039, frontShift: 0.000 }, // ankle
  { t: 0.98, rx: 0.036, ry: 0.038, frontShift: 0.000 }, // wetsuit ankle cuff
  { t: 1.00, rx: 0.022, ry: 0.024, frontShift: 0.000 }, // closed inside bootie
];

const ARM_PROFILE: LimbRingProfile[] = [
  { t: 0.00, rx: 0.036, ry: 0.038, frontShift: 0.000 }, // deltoid root nested smoothly inside torso shoulder
  { t: 0.06, rx: 0.058, ry: 0.060, frontShift: 0.005 }, // rounded deltoid cap
  { t: 0.15, rx: 0.052, ry: 0.054, frontShift: 0.004 }, // upper deltoid -> bicep
  { t: 0.26, rx: 0.047, ry: 0.049, frontShift: 0.001 }, // mid bicep / tricep
  { t: 0.37, rx: 0.042, ry: 0.044, frontShift: 0.000 },
  { t: 0.46, rx: 0.039, ry: 0.041, frontShift: 0.002 }, // elbow approach
  { t: 0.50, rx: 0.039, ry: 0.042, frontShift: 0.004 }, // sculpted elbow contour
  { t: 0.56, rx: 0.041, ry: 0.043, frontShift: 0.003 }, // upper forearm brachioradialis
  { t: 0.66, rx: 0.039, ry: 0.041, frontShift: 0.002 }, // athletic forearm belly
  { t: 0.78, rx: 0.034, ry: 0.035, frontShift: 0.000 },
  { t: 0.90, rx: 0.029, ry: 0.029, frontShift: 0.000 }, // slim wrist
  { t: 0.97, rx: 0.028, ry: 0.028, frontShift: 0.000 }, // neoprene wrist cuff
  { t: 1.00, rx: 0.018, ry: 0.018, frontShift: 0.000 }, // closed inside wrist/hand
];

/**
 * Single continuous deformable limb mesh (hip->knee->ankle or shoulder->elbow->wrist).
 * Uses a C1-smooth quadratic Bezier fillet across the joint and twist-free parallel-transport
 * frames so knees and elbows bend organically with zero ball-joints, zero pinching, and zero GC.
 */
class DeformableLimbMesh {
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.BufferGeometry;

  private readonly profile: LimbRingProfile[];
  private readonly radialSegs: number;
  private readonly posArray: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;

  // Pre-allocated scratch buffers (zero per-frame heap allocations)
  private readonly _centers: THREE.Vector3[];
  private readonly _tangents: THREE.Vector3[];
  private readonly _a = new THREE.Vector3();
  private readonly _c = new THREE.Vector3();
  private readonly _nPrev = new THREE.Vector3();
  private readonly _nCur = new THREE.Vector3();
  private readonly _bCur = new THREE.Vector3();
  private readonly _qStep = new THREE.Quaternion();
  private readonly _tmp = new THREE.Vector3();

  constructor(profile: LimbRingProfile[], radialSegs: number, material: THREE.Material) {
    this.profile = profile;
    this.radialSegs = radialSegs;

    const ringCount = profile.length;
    const cols = radialSegs + 1;
    const vertCount = ringCount * cols;

    this.posArray = new Float32Array(vertCount * 3);
    const normArray = new Float32Array(vertCount * 3);
    const uvArray = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i < ringCount; i++) {
      const v = 1.0 - profile[i].t; // v=1 at hip/shoulder (canvas top), v=0 at ankle/wrist (canvas bottom)
      for (let j = 0; j <= radialSegs; j++) {
        const idx = i * cols + j;
        uvArray[idx * 2] = j / radialSegs;
        uvArray[idx * 2 + 1] = v;
        normArray[idx * 3 + 1] = 1;
      }
    }

    for (let i = 0; i < ringCount - 1; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * cols + j;
        const b = (i + 1) * cols + j;
        const c = (i + 1) * cols + (j + 1);
        const d = i * cols + (j + 1);
        indices.push(a, b, c, a, c, d);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArray, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(normArray, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
    this.geometry.setIndex(indices);

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    this._centers = Array.from({ length: ringCount }, () => new THREE.Vector3());
    this._tangents = Array.from({ length: ringCount }, () => new THREE.Vector3());
  }

  public deform(
    pStart: THREE.Vector3,
    pJoint: THREE.Vector3,
    pEnd: THREE.Vector3,
    frontHint: THREE.Vector3,
    radialScale: number,
  ): void {
    const ringCount = this.profile.length;
    const cols = this.radialSegs + 1;

    // Quadratic Bezier fillet anchors across joint zone t in [0.34, 0.66]
    const tFilletStart = 0.34;
    const tFilletEnd = 0.66;
    this._a.lerpVectors(pStart, pJoint, 0.68);
    this._c.lerpVectors(pJoint, pEnd, 0.32);

    // 1. Evaluate smooth centerline positions
    for (let i = 0; i < ringCount; i++) {
      const t = this.profile[i].t;
      const out = this._centers[i];
      if (t <= tFilletStart) {
        const u = t / tFilletStart;
        out.lerpVectors(pStart, this._a, u);
      } else if (t >= tFilletEnd) {
        const u = (t - tFilletEnd) / (1.0 - tFilletEnd);
        out.lerpVectors(this._c, pEnd, u);
      } else {
        const u = (t - tFilletStart) / (tFilletEnd - tFilletStart);
        const inv = 1.0 - u;
        out
          .set(0, 0, 0)
          .addScaledVector(this._a, inv * inv)
          .addScaledVector(pJoint, 2 * inv * u)
          .addScaledVector(this._c, u * u);
      }
    }

    // 2. Smooth central-difference tangents
    for (let i = 0; i < ringCount; i++) {
      const prev = this._centers[Math.max(0, i - 1)];
      const next = this._centers[Math.min(ringCount - 1, i + 1)];
      const tan = this._tangents[i].subVectors(next, prev);
      const len = tan.length();
      if (len > 1e-5) {
        tan.divideScalar(len);
      } else if (i > 0) {
        tan.copy(this._tangents[i - 1]);
      } else {
        tan.set(0, -1, 0);
      }
    }

    // 3. Initial normal projected from stable frontHint orthogonal to T_0
    const t0 = this._tangents[0];
    this._nPrev.copy(frontHint).addScaledVector(t0, -frontHint.dot(t0));
    if (this._nPrev.lengthSq() < 1e-5) {
      this._nPrev.set(0, 1, 0).addScaledVector(t0, -t0.y);
      if (this._nPrev.lengthSq() < 1e-5) {
        this._nPrev.set(1, 0, 0);
      }
    }
    this._nPrev.normalize();

    // 4. Parallel transport frames down the limb & write contoured ring vertices
    for (let i = 0; i < ringCount; i++) {
      const tan = this._tangents[i];
      if (i === 0) {
        this._nCur.copy(this._nPrev);
      } else {
        this._qStep.setFromUnitVectors(this._tangents[i - 1], tan);
        this._nCur.copy(this._nPrev).applyQuaternion(this._qStep);
        this._nCur.addScaledVector(tan, -this._nCur.dot(tan));
        if (this._nCur.lengthSq() > 1e-6) {
          this._nCur.normalize();
        } else {
          this._nCur.copy(this._nPrev);
        }
        this._nPrev.copy(this._nCur);
      }

      this._bCur.crossVectors(tan, this._nCur).normalize();

      const prof = this.profile[i];
      const rx = prof.rx * radialScale;
      const ry = prof.ry * radialScale;
      const shift = prof.frontShift * radialScale;
      const center = this._centers[i];

      for (let j = 0; j <= this.radialSegs; j++) {
        const theta = (j / this.radialSegs) * Math.PI * 2;
        // At u=0.5 (theta=PI): -cos(theta) = +1 -> faces cleanly along +N (front kneecap / outer sleeve stripe)
        const nComp = -Math.cos(theta) * ry + shift;
        const bComp = Math.sin(theta) * rx;

        this._tmp
          .copy(center)
          .addScaledVector(this._nCur, nComp)
          .addScaledVector(this._bCur, bComp);

        const pIdx = (i * cols + j) * 3;
        this.posArray[pIdx] = this._tmp.x;
        this.posArray[pIdx + 1] = this._tmp.y;
        this.posArray[pIdx + 2] = this._tmp.z;
      }
    }

    this.posAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}

interface TorsoStation {
  y: number;
  v: number;
  rx: number; // lateral half-width (X)
  rzFront: number; // anterior (-Z) half-depth
  rzBack: number; // posterior (+Z) half-depth
  zCenter: number; // natural spinal S-curve shift
  chestSculpt: number; // subtle pectoral/rib fullness on front-lateral
  gluteSculpt: number; // natural seat/glute contour on lower back
}

const TORSO_STATIONS: TorsoStation[] = [
  { y: -0.095, v: 0.00, rx: 0.068, rzFront: 0.054, rzBack: 0.062, zCenter: 0.006, chestSculpt: 0.0, gluteSculpt: 0.0 },
  { y: -0.065, v: 0.04, rx: 0.138, rzFront: 0.092, rzBack: 0.114, zCenter: 0.010, chestSculpt: 0.0, gluteSculpt: 0.012 },
  { y: -0.025, v: 0.09, rx: 0.162, rzFront: 0.106, rzBack: 0.128, zCenter: 0.008, chestSculpt: 0.0, gluteSculpt: 0.018 },
  { y: 0.020,  v: 0.15, rx: 0.164, rzFront: 0.108, rzBack: 0.120, zCenter: 0.004, chestSculpt: 0.0, gluteSculpt: 0.012 },
  { y: 0.075,  v: 0.22, rx: 0.152, rzFront: 0.102, rzBack: 0.104, zCenter: -0.002, chestSculpt: 0.0, gluteSculpt: 0.003 },
  { y: 0.135,  v: 0.30, rx: 0.140, rzFront: 0.098, rzBack: 0.096, zCenter: -0.006, chestSculpt: 0.0, gluteSculpt: 0.0 }, // athletic waist
  { y: 0.200,  v: 0.39, rx: 0.148, rzFront: 0.104, rzBack: 0.102, zCenter: -0.004, chestSculpt: 0.004, gluteSculpt: 0.0 }, // lower ribs
  { y: 0.270,  v: 0.49, rx: 0.166, rzFront: 0.114, rzBack: 0.112, zCenter: 0.000, chestSculpt: 0.010, gluteSculpt: 0.0 }, // mid ribcage
  { y: 0.340,  v: 0.60, rx: 0.184, rzFront: 0.122, rzBack: 0.118, zCenter: 0.003, chestSculpt: 0.014, gluteSculpt: 0.0 }, // chest / lats
  { y: 0.405,  v: 0.70, rx: 0.198, rzFront: 0.118, rzBack: 0.115, zCenter: 0.004, chestSculpt: 0.012, gluteSculpt: 0.0 }, // upper chest
  { y: 0.460,  v: 0.79, rx: 0.204, rzFront: 0.102, rzBack: 0.104, zCenter: 0.004, chestSculpt: 0.006, gluteSculpt: 0.0 }, // sculpted deltoid shelf
  { y: 0.498,  v: 0.85, rx: 0.158, rzFront: 0.084, rzBack: 0.088, zCenter: 0.004, chestSculpt: 0.002, gluteSculpt: 0.0 }, // trapezius slope
  { y: 0.528,  v: 0.89, rx: 0.072, rzFront: 0.064, rzBack: 0.068, zCenter: 0.004, chestSculpt: 0.0, gluteSculpt: 0.0 }, // collar base
  { y: 0.562,  v: 0.94, rx: 0.059, rzFront: 0.056, rzBack: 0.059, zCenter: 0.004, chestSculpt: 0.0, gluteSculpt: 0.0 }, // wetsuit mock collar
  { y: 0.592,  v: 0.99, rx: 0.055, rzFront: 0.053, rzBack: 0.055, zCenter: 0.004, chestSculpt: 0.0, gluteSculpt: 0.0 }, // snug collar rim
  { y: 0.596,  v: 1.00, rx: 0.044, rzFront: 0.044, rzBack: 0.044, zCenter: 0.004, chestSculpt: 0.0, gluteSculpt: 0.0 }, // tucked inner collar lip
];

/**
 * Single continuous sculpted pelvis-through-collar wetsuit torso mesh with live lumbar flexion.
 * Smoothly blends vertex pitch from 0 at the pelvis seat up to full torsoPitch above the waist,
 * matching torsoGroup/headGroup/PFD with zero seams or creases even while hiking hard or crouching.
 */
class OrganicTorsoMesh {
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.BufferGeometry;

  private readonly restPositions: Float32Array;
  private readonly flexWeights: Float32Array;
  private readonly posArray: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly vertCount: number;
  private lastPitch = Number.NaN;

  constructor(material: THREE.Material) {
    const radialSegs = 28;
    const cols = radialSegs + 1;
    const ringCount = TORSO_STATIONS.length;
    this.vertCount = ringCount * cols;

    this.restPositions = new Float32Array(this.vertCount * 3);
    this.flexWeights = new Float32Array(this.vertCount);
    this.posArray = new Float32Array(this.vertCount * 3);
    const normArray = new Float32Array(this.vertCount * 3);
    const uvArray = new Float32Array(this.vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i < ringCount; i++) {
      const st = TORSO_STATIONS[i];
      // Smooth lumbar spine flex weight: 0 at pelvis seat (y <= 0.01), 1 above waist (y >= 0.22)
      const rawW = clamp((st.y - 0.01) / 0.21, 0, 1);
      const flexW = rawW * rawW * (3 - 2 * rawW);

      for (let j = 0; j <= radialSegs; j++) {
        const u = j / radialSegs;
        const theta = u * Math.PI * 2;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);

        // Front (-Z) uses cosT < 0; Back (+Z) uses cosT > 0
        const frontFactor = Math.max(0, -cosT);
        const backFactor = Math.max(0, cosT);
        const rz = cosT < 0 ? st.rzFront : st.rzBack;

        // Subtle anatomical contour: pectoral/rib curve in front, spine groove & rounded glutes in back
        const pecCurve = st.chestSculpt * frontFactor * (0.45 + 0.55 * Math.sin(Math.min(1, Math.abs(sinT)) * Math.PI));
        const spineIndent = st.y > 0.06 && st.y < 0.46 ? 0.008 * Math.pow(backFactor, 5) : 0;
        const gluteCurve = st.gluteSculpt * backFactor * (0.35 + 0.65 * Math.sin(Math.min(1, Math.abs(sinT)) * Math.PI));

        const x = -sinT * st.rx;
        const z = st.zCenter + cosT * rz - pecCurve + gluteCurve - spineIndent;

        const idx = i * cols + j;
        this.restPositions[idx * 3] = x;
        this.restPositions[idx * 3 + 1] = st.y;
        this.restPositions[idx * 3 + 2] = z;

        this.posArray[idx * 3] = x;
        this.posArray[idx * 3 + 1] = st.y;
        this.posArray[idx * 3 + 2] = z;

        this.flexWeights[idx] = flexW;

        uvArray[idx * 2] = u;
        uvArray[idx * 2 + 1] = st.v;
        normArray[idx * 3 + 2] = -1;
      }
    }

    for (let i = 0; i < ringCount - 1; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * cols + j;
        const b = (i + 1) * cols + j;
        const c = (i + 1) * cols + (j + 1);
        const d = i * cols + (j + 1);
        indices.push(a, b, c, a, c, d);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArray, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(normArray, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
    this.geometry.setIndex(indices);

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.applyFlex(0);
  }

  public applyFlex(torsoPitch: number): void {
    if (Math.abs(torsoPitch - this.lastPitch) < 0.0015) return;
    this.lastPitch = torsoPitch;

    const pivotY = 0.06;
    for (let i = 0; i < this.vertCount; i++) {
      const w = this.flexWeights[i];
      const rx = this.restPositions[i * 3];
      const ry = this.restPositions[i * 3 + 1];
      const rz = this.restPositions[i * 3 + 2];

      if (w <= 0.0001) {
        this.posArray[i * 3] = rx;
        this.posArray[i * 3 + 1] = ry;
        this.posArray[i * 3 + 2] = rz;
      } else {
        const a = torsoPitch * w;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const dy = ry - pivotY;
        this.posArray[i * 3] = rx;
        this.posArray[i * 3 + 1] = pivotY + dy * ca - rz * sa;
        this.posArray[i * 3 + 2] = dy * sa + rz * ca;
      }
    }
    this.posAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}

/**
 * Builds a sleek, athletic high-cut racing buoyancy aid (PFD) sculpted tightly to the organic ribcage,
 * with a clean front V-neck cut so the sky-blue wetsuit bib & collar show naturally above the vest.
 */
function buildContouredPfdGeometry(): THREE.BufferGeometry {
  const radialSegs = 28;
  const cols = radialSegs + 1;
  // Local coordinates match torsoGroup (which sits at y = 0.06 on pelvisGroup)
  const rings: Array<{ y: number; rx: number; rzFront: number; rzBack: number; neckDip: number }> = [
    { y: 0.105, rx: 0.146, rzFront: 0.108, rzBack: 0.106, neckDip: 0.000 }, // tucked lower lip
    { y: 0.122, rx: 0.162, rzFront: 0.132, rzBack: 0.128, neckDip: 0.000 }, // lower padded hem
    { y: 0.175, rx: 0.174, rzFront: 0.142, rzBack: 0.136, neckDip: 0.000 }, // lower foam panel
    { y: 0.245, rx: 0.186, rzFront: 0.148, rzBack: 0.142, neckDip: 0.000 }, // mid buoyancy panel
    { y: 0.315, rx: 0.186, rzFront: 0.146, rzBack: 0.140, neckDip: 0.012 }, // armhole taper begins
    { y: 0.370, rx: 0.164, rzFront: 0.136, rzBack: 0.132, neckDip: 0.044 }, // sculpted V-neck & cutaway armholes
    { y: 0.404, rx: 0.140, rzFront: 0.114, rzBack: 0.114, neckDip: 0.058 }, // top beveled edge
    { y: 0.408, rx: 0.126, rzFront: 0.098, rzBack: 0.100, neckDip: 0.058 }, // inner top tuck
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const v = i / (rings.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const frontAmt = Math.max(0, -cosT);
      const sideAmt = Math.abs(sinT);

      // Sleek foam sculpting: slimmer under the arms (sideAmt), fuller buoyant pads on chest & back
      const sideSlim = 1.0 - 0.07 * Math.pow(sideAmt, 3);
      const rz = (cosT < 0 ? r.rzFront : r.rzBack) * sideSlim;
      const rx = r.rx * sideSlim;

      // Sculpted V-neck front dip & gentle side armhole scoop at upper rings
      const vNeckCut = r.neckDip * Math.pow(frontAmt, 2.2);
      const armScoop = i >= 4 ? (i - 3) * 0.011 * Math.pow(sideAmt, 3) : 0;

      const x = -sinT * rx;
      const y = r.y - vNeckCut - armScoop;
      const z = cosT * rz;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds ONE continuous sculpted anatomical head + jaw + chin + nose bridge + subtle ears + upper neck.
 * Zero pasted chin balls, cone noses, or floating brow boxes.
 */
function buildOrganicHeadGeometry(): THREE.BufferGeometry {
  const latSegs = 24;
  const lonSegs = 30;
  const cols = lonSegs + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let ip = 0; ip <= latSegs; ip++) {
    const vNorm = ip / latSegs; // 0 = crown top, 1 = base of neck
    const phi = vNorm * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    for (let it = 0; it <= lonSegs; it++) {
      const u = it / lonSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Base cranium ellipsoid (face looks toward -Z where theta = PI, cosT = -1)
      let x = -sinT * sinP * 0.084;
      let y = cosP * 0.108 + 0.104;
      let z = cosT * sinP * 0.095;

      const front = Math.max(0, -cosT);
      const absSinT = Math.abs(sinT);

      // Taper jaw & rounded chin cleanly on lower half of face
      if (cosP < 0.05) {
        const jawT = clamp((0.05 - cosP) / 0.85, 0, 1);
        x *= 1.0 - jawT * 0.24;
        // Gentle chin projection forward & smooth jaw transition
        if (cosP > -0.78) {
          const chinBell = Math.exp(-Math.pow((cosP + 0.56) / 0.24, 2));
          z -= front * front * chinBell * 0.012;
        }
        // Lower pole tapers smoothly into the natural neck seated cleanly inside the wetsuit mock-collar
        if (cosP < -0.68) {
          const neckT = clamp((-0.68 - cosP) / 0.32, 0, 1);
          const neckSmooth = neckT * neckT * (3 - 2 * neckT);
          x = THREE.MathUtils.lerp(x, -sinT * 0.049, neckSmooth);
          z = THREE.MathUtils.lerp(z, cosT * 0.050 + 0.006, neckSmooth);
          y -= neckSmooth * 0.052;
        }
      }

      // Subtle brow ridge & gently recessed eye sockets
      const browBell = Math.exp(-Math.pow((cosP - 0.16) / 0.14, 2));
      z -= front * front * browBell * 0.0045;

      const eyeYBell = Math.exp(-Math.pow((cosP - 0.02) / 0.11, 2));
      const eyeXBell = Math.exp(-Math.pow((absSinT - 0.34) / 0.15, 2));
      z += front * eyeYBell * eyeXBell * 0.0045;

      // Sculpted organic nose bridge & tip directly from the head mesh (zero pasted cone!)
      const noseCenter = Math.exp(-Math.pow(absSinT / 0.13, 2));
      const noseProfile = Math.exp(-Math.pow((cosP + 0.16) / 0.18, 2));
      const noseTip = Math.exp(-Math.pow((cosP + 0.22) / 0.09, 2));
      z -= Math.pow(front, 3) * noseCenter * (noseProfile * 0.013 + noseTip * 0.008);

      // Subtle sculpted cheekbone contour
      const cheekY = Math.exp(-Math.pow((cosP + 0.18) / 0.18, 2));
      const cheekX = Math.exp(-Math.pow((absSinT - 0.62) / 0.22, 2));
      x += Math.sign(x) * cheekY * cheekX * 0.0035;
      z -= front * cheekY * cheekX * 0.003;

      // Subtle sculpted ear contour on the sides of the head
      const earY = Math.exp(-Math.pow((cosP + 0.08) / 0.16, 2));
      const earSide = Math.exp(-Math.pow((absSinT - 0.99) / 0.12, 2)) * Math.exp(-Math.pow((cosT - 0.08) / 0.22, 2));
      x += Math.sign(x) * earY * earSide * 0.011;

      positions.push(x, y, z);
      uvs.push(u, 1.0 - vNorm);
    }
  }

  for (let ip = 0; ip < latSegs; ip++) {
    for (let it = 0; it < lonSegs; it++) {
      const a = ip * cols + it;
      const b = ip * cols + (it + 1);
      const c = (ip + 1) * cols + (it + 1);
      const d = (ip + 1) * cols + it;
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds ONE continuous organically sculpted hair volume (either wavy layered male hair
 * or sleek swept athletic female hair) — zero pasted floating curl spheres!
 */
function buildSculptedHairCapGeometry(style: 'male' | 'female'): THREE.BufferGeometry {
  const latSegs = 20;
  const lonSegs = 28;
  const cols = lonSegs + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let ip = 0; ip <= latSegs; ip++) {
    const vNorm = ip / latSegs; // 0 = crown, 1 = hairline rim
    for (let it = 0; it <= lonSegs; it++) {
      const u = it / lonSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const front = Math.max(0, -cosT);
      const back = Math.max(0, cosT);

      // Vary hairline height cleanly around the head: higher across forehead, dipping neatly down nape in back
      const maxPhi =
        style === 'male'
          ? 0.44 * Math.PI * front + 0.62 * Math.PI * (1 - front) + 0.14 * Math.PI * back
          : 0.42 * Math.PI * front + 0.65 * Math.PI * (1 - front) + 0.16 * Math.PI * back;

      const phi = vNorm * maxPhi;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      // Organic volumetric thickness & directional wave ripples (no floating balls!)
      let lift = style === 'male' ? 0.014 : 0.010;
      if (style === 'male') {
        const crownFullness = Math.exp(-Math.pow(vNorm / 0.62, 2)) * 0.011;
        const fringeWave = front * Math.sin(vNorm * Math.PI) * 0.008;
        const organicWave =
          (Math.sin(theta * 5.0 + phi * 4.5) * 0.0038 +
            Math.cos(theta * 9.0 - phi * 6.0) * 0.0022) *
          Math.sin(vNorm * Math.PI);
        lift += crownFullness + fringeWave + organicWave;
      } else {
        // Sleek combed-back athletic hair contour with subtle swept texture
        const sleekWave = Math.sin(theta * 12.0) * 0.0012 * Math.sin(vNorm * Math.PI);
        const napeSweep = back * Math.sin(vNorm * Math.PI) * 0.006;
        lift += sleekWave + napeSweep;
      }

      // Taper neatly inward at the bottom hairline edge so it hugs the scalp cleanly
      const rimTuck = vNorm > 0.86 ? ((vNorm - 0.86) / 0.14) * 0.009 : 0;

      const rx = 0.085 + lift - rimTuck;
      const ry = 0.109 + lift * 0.9 - rimTuck * 0.5;
      const rz = 0.096 + lift - rimTuck;

      const x = -sinT * sinP * rx;
      const y = cosP * ry + 0.106;
      const z = cosT * sinP * rz + 0.004;

      positions.push(x, y, z);
      uvs.push(u * 2.0, vNorm);
    }
  }

  for (let ip = 0; ip < latSegs; ip++) {
    for (let it = 0; it < lonSegs; it++) {
      const a = ip * cols + it;
      const b = ip * cols + (it + 1);
      const c = (ip + 1) * cols + (it + 1);
      const d = (ip + 1) * cols + it;
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds ONE continuous flowing tapered curved ponytail mesh (zero capsule + cone seams).
 */
function buildFlowingPonytailGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.004, 0.0),
    new THREE.Vector3(0, 0.010, 0.048),
    new THREE.Vector3(0, -0.012, 0.105),
    new THREE.Vector3(0, -0.056, 0.160),
    new THREE.Vector3(0, -0.112, 0.198),
  ]);

  const segs = 16;
  const radialSegs = 12;
  const cols = radialSegs + 1;
  const frames = curve.computeFrenetFrames(segs, false);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, pt);
    // Natural fuller upper ponytail tapering organically to a wispy tip (clamped >= 0 to prevent NaN)
    const tipFade = Math.max(0, 1.0 - (t - 0.18) / 0.82);
    const radius =
      t < 0.18
        ? THREE.MathUtils.lerp(0.020, 0.033, t / 0.18)
        : 0.033 * Math.pow(tipFade, 0.85);
    const rx = Math.max(0.002, radius * 1.12);
    const ry = Math.max(0.002, radius * 0.86);

    n.copy(frames.normals[i]);
    b.copy(frames.binormals[i]);

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const strandRipple = 1.0 + 0.06 * Math.sin(theta * 5 + t * 4);
      const px = pt.x + (Math.cos(theta) * n.x * ry + Math.sin(theta) * b.x * rx) * strandRipple;
      const py = pt.y + (Math.cos(theta) * n.y * ry + Math.sin(theta) * b.y * rx) * strandRipple;
      const pz = pt.z + (Math.cos(theta) * n.z * ry + Math.sin(theta) * b.z * rx) * strandRipple;
      positions.push(px, py, pz);
      uvs.push(u, t);
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const bIdx = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, c, bIdx, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds ONE sculpted continuous contoured hand (wrist blend -> palm -> curved gripping fingers & thumb).
 * Oriented along +Y (wrist at y = -0.015, fingers curving around y = +0.085) so it aligns seamlessly with the forearm.
 */
function buildSculptedHandGeometry(sideSign: -1 | 1): THREE.BufferGeometry {
  const stations: Array<{ y: number; rx: number; rz: number; zShift: number; xShift: number }> = [
    { y: -0.015, rx: 0.025, rz: 0.021, zShift: 0.000, xShift: 0.000 }, // wrist seated inside wetsuit cuff
    { y: 0.008,  rx: 0.032, rz: 0.020, zShift: 0.002, xShift: sideSign * 0.003 }, // palm base / thumb pad
    { y: 0.034,  rx: 0.037, rz: 0.019, zShift: 0.004, xShift: sideSign * 0.005 }, // broad palm & thumb base
    { y: 0.056,  rx: 0.034, rz: 0.017, zShift: 0.009, xShift: 0.000 }, // knuckles starting grip curl
    { y: 0.076,  rx: 0.030, rz: 0.018, zShift: 0.018, xShift: 0.000 }, // curled fingers
    { y: 0.088,  rx: 0.021, rz: 0.015, zShift: 0.022, xShift: 0.000 }, // fingertips
    { y: 0.092,  rx: 0.006, rz: 0.006, zShift: 0.018, xShift: 0.000 }, // closed tip
  ];
  const radialSegs = 12;
  const cols = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const v = i / (stations.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const x = st.xShift - Math.sin(theta) * st.rx;
      const z = st.zShift + Math.cos(theta) * st.rz;
      positions.push(x, st.y, z);
      uvs.push(u, v);
    }
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds ONE sculpted continuous low-profile neoprene dinghy sailing bootie
 * (rounded toe box, ergonomic instep arch, heel cup & snug ankle collar blending seamlessly into the wetsuit ankle).
 */
function buildNeopreneBootieGeometry(): THREE.BufferGeometry {
  // Loft from heel (+Z = +0.065) forward to rounded toe (-Z = -0.145)
  const stations: Array<{ z: number; rx: number; yBot: number; yTop: number }> = [
    { z: 0.068,  rx: 0.016, yBot: 0.008, yTop: 0.044 }, // heel cap
    { z: 0.052,  rx: 0.036, yBot: -0.002, yTop: 0.070 }, // heel cup & Achilles
    { z: 0.016,  rx: 0.040, yBot: -0.004, yTop: 0.082 }, // ankle collar (meets wetsuit leg)
    { z: -0.025, rx: 0.041, yBot: -0.003, yTop: 0.062 }, // instep arch
    { z: -0.072, rx: 0.044, yBot: -0.004, yTop: 0.044 }, // ball of foot
    { z: -0.115, rx: 0.040, yBot: -0.002, yTop: 0.034 }, // forefoot
    { z: -0.142, rx: 0.024, yBot: 0.004, yTop: 0.024 }, // rounded toe tip
    { z: -0.148, rx: 0.006, yBot: 0.010, yTop: 0.016 }, // closed toe cap
  ];

  const radialSegs = 14;
  const cols = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const v = i / (stations.length - 1);
    const yMid = (st.yBot + st.yTop) * 0.5;
    const ry = (st.yTop - st.yBot) * 0.5;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      // Flatten the sole slightly at bottom (cosT < 0) for authentic grippy dinghy boot sole
      const soleFlat = cosT < -0.35 ? -0.35 + (cosT + 0.35) * 0.45 : cosT;
      const x = sinT * st.rx;
      const y = yMid + soleFlat * ry;
      positions.push(x, y, st.z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, c, b, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Organically sculpted 3D junior dinghy sailor wearing a continuous contoured charcoal, silver & sky-blue
 * neoprene wetsuit, sleek high-cut buoyancy aid (PFD), sculpted head & hair (female ponytail + sun visor
 * or male layered waves), gripping bare hands, neoprene booties, and live 2-bone analytical IK.
 */
export class SailorModel {
  public readonly root: THREE.Group;
  public readonly aftHandLocal = new THREE.Vector3(0.42, 0.56, 0.88);
  public readonly sheetHandLocal = new THREE.Vector3(0.14, 0.62, 0.54);

  private readonly pelvisGroup: THREE.Group;
  private readonly torsoGroup: THREE.Group;
  private readonly organicTorso: OrganicTorsoMesh;
  private readonly headGroup: THREE.Group;
  private readonly maleHairGroup: THREE.Group;
  private readonly femaleHairGroup: THREE.Group;
  private readonly ponytailPivot: THREE.Group;
  private readonly eyeAnchor: THREE.Object3D;

  private readonly leftLeg: DeformableLimbMesh;
  private readonly rightLeg: DeformableLimbMesh;
  private readonly leftArm: DeformableLimbMesh;
  private readonly rightArm: DeformableLimbMesh;

  private readonly leftFootMesh: THREE.Mesh;
  private readonly rightFootMesh: THREE.Mesh;
  private readonly leftHandMesh: THREE.Mesh;
  private readonly rightHandMesh: THREE.Mesh;

  private readonly textures: WetsuitTextureSet;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private disposed = false;

  // Pre-allocated scratch vectors for zero per-frame GC
  private readonly _hipL = new THREE.Vector3();
  private readonly _hipR = new THREE.Vector3();
  private readonly _footL = new THREE.Vector3();
  private readonly _footR = new THREE.Vector3();
  private readonly _knee = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _sideVec = new THREE.Vector3();
  private readonly _pole = new THREE.Vector3();
  private readonly _armFrontHint = new THREE.Vector3();
  private readonly _upY = new THREE.Vector3(0, 1, 0);
  private readonly _shoulderW = new THREE.Vector3();
  private readonly _handTarget = new THREE.Vector3();
  private readonly _elbow = new THREE.Vector3();
  private readonly _forearmDir = new THREE.Vector3();

  constructor(pfdColorHex = '#c92522', initialGender: SailorGender = 'female', maxAnisotropy = 4) {
    this.root = new THREE.Group();
    this.root.name = 'DinghySailor';

    this.textures = acquireWetsuitTextures(maxAnisotropy);

    // Satin neoprene wetsuit PBR materials (matching smooth rubberized sheen & flatlock seam relief)
    const wetsuitTorsoMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.torsoMap,
      bumpMap: this.textures.torsoBump,
      bumpScale: 0.0032,
      roughness: 0.44,
      metalness: 0.03,
      clearcoat: 0.22,
      clearcoatRoughness: 0.44,
      sheen: 0.30,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color(0xcbd5e1),
    });
    const wetsuitLegLMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.legLeftMap,
      bumpMap: this.textures.legBump,
      bumpScale: 0.0038,
      roughness: 0.46,
      metalness: 0.03,
      clearcoat: 0.20,
      clearcoatRoughness: 0.46,
      sheen: 0.28,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(0xcbd5e1),
    });
    const wetsuitLegRMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.legRightMap,
      bumpMap: this.textures.legBump,
      bumpScale: 0.0038,
      roughness: 0.46,
      metalness: 0.03,
      clearcoat: 0.20,
      clearcoatRoughness: 0.46,
      sheen: 0.28,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(0xcbd5e1),
    });
    const wetsuitArmMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.armMap,
      bumpMap: this.textures.armBump,
      bumpScale: 0.0030,
      roughness: 0.44,
      metalness: 0.03,
      clearcoat: 0.22,
      clearcoatRoughness: 0.44,
      sheen: 0.30,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color(0xcbd5e1),
    });
    const bootieMat = new THREE.MeshPhysicalMaterial({
      color: 0x2d333b,
      roughness: 0.68,
      metalness: 0.04,
      clearcoat: 0.12,
      clearcoatRoughness: 0.55,
    });

    const pfdMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(pfdColorHex),
      roughness: 0.52,
      metalness: 0.04,
    });
    const pfdTrimMat = new THREE.MeshStandardMaterial({
      color: 0x1b2028,
      roughness: 0.72,
      metalness: 0.06,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.textures.faceMap,
      roughness: 0.56,
      metalness: 0.0,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xdfb08e,
      roughness: 0.56,
      metalness: 0.0,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      map: this.textures.hairMap,
      roughness: 0.82,
      metalness: 0.04,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.34,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const hairTieMat = new THREE.MeshStandardMaterial({
      color: 0x161b22,
      roughness: 0.72,
    });

    this.disposables.push(
      wetsuitTorsoMat,
      wetsuitLegLMat,
      wetsuitLegRMat,
      wetsuitArmMat,
      bootieMat,
      pfdMat,
      pfdTrimMat,
      faceMat,
      skinMat,
      hairMat,
      visorMat,
      hairTieMat,
    );

    // 1. Pelvis root + Continuous Lumbar-Flexing Sculpted Wetsuit Torso (Pelvis -> Collar)
    this.pelvisGroup = new THREE.Group();
    this.root.add(this.pelvisGroup);

    this.organicTorso = new OrganicTorsoMesh(wetsuitTorsoMat);
    this.pelvisGroup.add(this.organicTorso.mesh);
    this.disposables.push(this.organicTorso);

    // 2. Torso Pivot Group (carries contoured PFD & HeadGroup locked to upper chest)
    this.torsoGroup = new THREE.Group();
    this.torsoGroup.position.set(0, 0.06, 0);
    this.pelvisGroup.add(this.torsoGroup);

    const pfdGeo = buildContouredPfdGeometry();
    const pfdMesh = new THREE.Mesh(pfdGeo, pfdMat);
    pfdMesh.castShadow = true;
    pfdMesh.receiveShadow = true;
    this.torsoGroup.add(pfdMesh);

    // Flush curved webbing shoulder straps hugging the exact trapezius contour of the torso
    const buildShoulderStrap = (sideSign: -1 | 1): THREE.BufferGeometry => {
      const s = sideSign;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.112, 0.340, -0.112),
        new THREE.Vector3(s * 0.114, 0.392, -0.074),
        new THREE.Vector3(s * 0.108, 0.418, 0.004),
        new THREE.Vector3(s * 0.112, 0.390, 0.076),
        new THREE.Vector3(s * 0.110, 0.340, 0.112),
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, 16, 0.013, 8, false);
      tubeGeo.scale(1.18, 0.94, 1.0);
      return tubeGeo;
    };
    const lStrapGeo = buildShoulderStrap(-1);
    const rStrapGeo = buildShoulderStrap(1);
    const lStrap = new THREE.Mesh(lStrapGeo, pfdTrimMat);
    const rStrap = new THREE.Mesh(rStrapGeo, pfdTrimMat);
    lStrap.castShadow = true;
    rStrap.castShadow = true;
    this.torsoGroup.add(lStrap, rStrap);

    // Flush contoured waist cinch belt around the lower PFD hem
    const waistBeltGeo = new THREE.TorusGeometry(0.156, 0.011, 8, 28);
    waistBeltGeo.rotateX(Math.PI / 2);
    waistBeltGeo.scale(1.06, 1.0, 0.87);
    const waistBelt = new THREE.Mesh(waistBeltGeo, pfdTrimMat);
    waistBelt.position.set(0, 0.145, 0);
    this.torsoGroup.add(waistBelt);

    // Slim flush contoured front chest pocket (curved cylinder segment hugging chest)
    const pocketGeo = new THREE.CylinderGeometry(0.156, 0.154, 0.062, 14, 1, false, Math.PI * 0.82, Math.PI * 0.36);
    pocketGeo.scale(1.02, 1.0, 0.96);
    const pocketMesh = new THREE.Mesh(pocketGeo, pfdTrimMat);
    pocketMesh.position.set(0, 0.255, 0.005);
    this.torsoGroup.add(pocketMesh);

    this.disposables.push(pfdGeo, lStrapGeo, rStrapGeo, waistBeltGeo, pocketGeo);

    // 3. Sculpted Continuous Head, Natural Face & Continuous Hair (Male / Female)
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.542, 0.004);
    this.torsoGroup.add(this.headGroup);

    const headGeo = buildOrganicHeadGeometry();
    const headMesh = new THREE.Mesh(headGeo, faceMat);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    this.headGroup.add(headMesh);

    // Male Hair: single sculpted continuous wavy hair cap (zero floating spheres!)
    this.maleHairGroup = new THREE.Group();
    this.headGroup.add(this.maleHairGroup);
    const maleHairGeo = buildSculptedHairCapGeometry('male');
    const maleHairMesh = new THREE.Mesh(maleHairGeo, hairMat);
    maleHairMesh.castShadow = true;
    this.maleHairGroup.add(maleHairMesh);

    // Female Hair: single sculpted swept hair cap + flowing tapered curved ponytail + sleek white sun visor
    this.femaleHairGroup = new THREE.Group();
    this.headGroup.add(this.femaleHairGroup);
    const femaleHairGeo = buildSculptedHairCapGeometry('female');
    const femaleHairMesh = new THREE.Mesh(femaleHairGeo, hairMat);
    femaleHairMesh.castShadow = true;
    this.femaleHairGroup.add(femaleHairMesh);

    // Curved sleek sun visor headband (sized cleanly outside the hair cap to prevent Z-clipping) + sculpted bill
    const visorBandGeo = new THREE.CylinderGeometry(0.101, 0.103, 0.024, 28, 1, true);
    visorBandGeo.scale(0.95, 1.0, 1.08);
    const visorBand = new THREE.Mesh(visorBandGeo, visorMat);
    visorBand.position.set(0, 0.146, 0.004);
    visorBand.rotation.x = -0.15;
    visorBand.castShadow = true;
    this.femaleHairGroup.add(visorBand);

    const visorBrimGeo = new THREE.CylinderGeometry(0.132, 0.142, 0.010, 20, 1, false, Math.PI * 0.70, Math.PI * 0.60);
    visorBrimGeo.scale(0.98, 1.0, 1.28);
    const visorBrim = new THREE.Mesh(visorBrimGeo, visorMat);
    visorBrim.position.set(0, 0.142, -0.022);
    visorBrim.rotation.x = 0.07;
    visorBrim.castShadow = true;
    this.femaleHairGroup.add(visorBrim);

    // Continuous curved tapered ponytail animated smoothly in the apparent wind
    this.ponytailPivot = new THREE.Group();
    this.ponytailPivot.position.set(0, 0.136, 0.098);
    this.femaleHairGroup.add(this.ponytailPivot);

    const hairTieGeo = new THREE.TorusGeometry(0.021, 0.0065, 8, 14);
    const hairTie = new THREE.Mesh(hairTieGeo, hairTieMat);
    hairTie.rotation.x = Math.PI * 0.10;
    this.ponytailPivot.add(hairTie);

    const ponytailGeo = buildFlowingPonytailGeometry();
    const ponytailMesh = new THREE.Mesh(ponytailGeo, hairMat);
    ponytailMesh.castShadow = true;
    this.ponytailPivot.add(ponytailMesh);

    this.maleHairGroup.visible = initialGender === 'male';
    this.femaleHairGroup.visible = initialGender !== 'male';

    this.eyeAnchor = new THREE.Object3D();
    this.eyeAnchor.position.set(0, 0.66, -0.072);
    this.torsoGroup.add(this.eyeAnchor);

    this.disposables.push(
      headGeo,
      maleHairGeo,
      femaleHairGeo,
      visorBandGeo,
      visorBrimGeo,
      hairTieGeo,
      ponytailGeo,
    );

    // 4. Four Continuous Seamless Deformable Limbs (Zero Ball-Joints, Zero Pasted Cylinders!)
    this.leftLeg = new DeformableLimbMesh(LEG_PROFILE, 14, wetsuitLegLMat);
    this.rightLeg = new DeformableLimbMesh(LEG_PROFILE, 14, wetsuitLegRMat);
    this.leftArm = new DeformableLimbMesh(ARM_PROFILE, 12, wetsuitArmMat);
    this.rightArm = new DeformableLimbMesh(ARM_PROFILE, 12, wetsuitArmMat);

    // Sculpted neoprene sailing booties & gripping bare hands
    const bootieGeo = buildNeopreneBootieGeometry();
    this.leftFootMesh = new THREE.Mesh(bootieGeo, bootieMat);
    this.leftFootMesh.castShadow = true;
    this.leftFootMesh.receiveShadow = true;

    this.rightFootMesh = new THREE.Mesh(bootieGeo, bootieMat);
    this.rightFootMesh.castShadow = true;
    this.rightFootMesh.receiveShadow = true;

    const lHandGeo = buildSculptedHandGeometry(-1);
    const rHandGeo = buildSculptedHandGeometry(1);
    this.leftHandMesh = new THREE.Mesh(lHandGeo, skinMat);
    this.leftHandMesh.castShadow = true;
    this.rightHandMesh = new THREE.Mesh(rHandGeo, skinMat);
    this.rightHandMesh.castShadow = true;

    this.disposables.push(
      this.leftLeg,
      this.rightLeg,
      this.leftArm,
      this.rightArm,
      bootieGeo,
      lHandGeo,
      rHandGeo,
    );

    this.root.add(
      this.leftLeg.mesh,
      this.rightLeg.mesh,
      this.leftArm.mesh,
      this.rightArm.mesh,
      this.leftFootMesh,
      this.rightFootMesh,
      this.leftHandMesh,
      this.rightHandMesh,
    );
  }

  public setFirstPersonMode(isFirstPerson: boolean): void {
    this.headGroup.visible = !isFirstPerson;
  }

  public getEyeWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.root.updateWorldMatrix(true, true);
    return this.eyeAnchor.getWorldPosition(target);
  }

  private solveTwoBoneIK(
    start: THREE.Vector3,
    end: THREE.Vector3,
    l1: number,
    l2: number,
    poleDir: THREE.Vector3,
    outJoint: THREE.Vector3,
  ): void {
    this._dir.subVectors(end, start);
    const rawDist = this._dir.length();
    const minDist = Math.abs(l1 - l2) + 0.025;
    const maxDist = l1 + l2 - 0.015;
    const d = clamp(rawDist, minDist, maxDist);

    if (rawDist > 0.0001) {
      this._dir.divideScalar(rawDist);
    } else {
      this._dir.set(0, -1, 0);
    }

    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const perpSq = Math.max(0, l1 * l1 - along * along);
    const perp = Math.sqrt(perpSq);

    const dot = poleDir.dot(this._dir);
    this._pole.copy(poleDir).addScaledVector(this._dir, -dot);
    if (this._pole.lengthSq() < 0.0001) {
      this._pole.set(0, 1, 0);
    } else {
      this._pole.normalize();
    }

    outJoint.copy(start).addScaledVector(this._dir, along).addScaledVector(this._pole, perp);
  }

  public update(state: BoatState, setup: SailorSetup): void {
    const isFemale = (setup.gender ?? 'female') === 'female';
    this.maleHairGroup.visible = !isFemale;
    this.femaleHairGroup.visible = isFemale;
    if (isFemale) {
      const windSway = Math.sin(state.sessionTimeSec * 4.2) * 0.06;
      const leewardStream = clamp((-(state.awaDeg * Math.PI) / 180) * 0.22, -0.35, 0.35);
      this.ponytailPivot.rotation.set(Math.sin(state.sessionTimeSec * 5.8) * 0.04, leewardStream + windSway, 0);
    }

    const heightScale = clamp(setup.heightCm / 178, 0.64, 0.89);
    const bmi = setup.weightKg / Math.pow(setup.heightCm / 100, 2);
    const bulkScale = clamp(Math.sqrt(bmi / 20.5), 0.78, 1.08);

    this.pelvisGroup.scale.set(bulkScale, heightScale, bulkScale);

    const lat = state.body.lateral;
    const fore = state.body.foreAft;
    const crouch = clamp(state.crouchFactor ?? 0, 0, 1);
    const absLat = Math.abs(lat);
    const side = lat >= 0 ? 1 : -1;

    // 2.31m pram cockpit spans z = -0.06 (midships thwart) to +1.155 (stern transom)
    const zPos = clamp(0.42 - fore * 0.36, 0.05, 0.78);
    const gunwaleX = 0.47;
    const maxHikeOutboard = gunwaleX + 0.26 * heightScale;
    const rawHipX =
      side *
      (absLat <= 0.52
        ? (absLat / 0.52) * gunwaleX
        : gunwaleX + ((absLat - 0.52) / 0.48) * (maxHikeOutboard - gunwaleX));
    // During tack/gybe crouch under the low 0.78m boom, pull hips inboard and down into the cockpit
    const hipX = rawHipX * (1 - crouch * 0.55);
    const baseHipY =
      absLat <= 0.52
        ? 0.415 - (absLat / 0.52) * 0.015
        : 0.40 - ((absLat - 0.52) / 0.48) * 0.025;
    const hipY = baseHipY - crouch * 0.17;

    this.pelvisGroup.position.set(hipX, hipY, zPos);

    const faceInward = clamp(absLat / 0.22, 0, 1) * (1 - crouch * 0.4);
    const pelvisYaw = faceInward * (Math.PI * 0.44) * side;
    this.pelvisGroup.rotation.set(0, pelvisYaw, 0);

    const hikeIntensity = clamp((absLat - 0.42) / 0.58, 0, 1) * (1 - crouch);
    // Positive X rotation leans outboard when hiking; negative leans forward to duck under low boom
    const torsoPitch = -0.08 + hikeIntensity * 1.08 - crouch * 0.58;
    this.torsoGroup.rotation.set(torsoPitch, 0, 0);
    this.organicTorso.applyFlex(torsoPitch);
    this.headGroup.rotation.set(-hikeIntensity * 0.85 + crouch * 0.28, -faceInward * side * 0.46, 0);

    // Update pelvis & torso local matrices before reading anatomical hip & shoulder sockets
    this.pelvisGroup.updateMatrix();
    this.torsoGroup.updateMatrix();

    const thighLen = 0.41 * heightScale;
    const shinLen = 0.40 * heightScale;

    // Anatomical hip socket coordinates locked cleanly inside the sculpted pelvis
    this._hipL.set(-0.088, -0.012, -0.012).applyMatrix4(this.pelvisGroup.matrix);
    this._hipR.set(0.088, -0.012, -0.012).applyMatrix4(this.pelvisGroup.matrix);

    // Feet hook firmly under the dual central cockpit hiking straps (x ≈ ±0.11, y ≈ 0.09)
    const footX = absLat < 0.18 ? -side * 0.09 : -side * 0.06;
    const footY = 0.095;
    const footZForwardShift = (1 - faceInward) * 0.22;
    const footZSpread = 0.105 * bulkScale * faceInward;
    // Left hip rotates aft (+Z) on starboard tack (side > 0) and forward (-Z) on port tack (side < 0)
    this._footL.set(
      footX - (1 - faceInward) * 0.085,
      footY,
      clamp(zPos + side * footZSpread - footZForwardShift, 0.08, 1.00),
    );
    this._footR.set(
      footX + (1 - faceInward) * 0.085,
      footY,
      clamp(zPos - side * footZSpread - footZForwardShift, 0.08, 1.00),
    );

    // Leg pole vector (knees point up and slightly inboard over the gunwale)
    this._pole.set(-side * 0.18, 1.0, -0.10).normalize();
    const minKneeY = absLat > 0.32 ? 0.39 : 0.27;

    // Left continuous leg + bootie
    this.solveTwoBoneIK(this._hipL, this._footL, thighLen, shinLen, this._pole, this._knee);
    if (this._knee.y < minKneeY) this._knee.y = minKneeY;
    this.leftLeg.deform(this._hipL, this._knee, this._footL, this._pole, bulkScale);
    this.leftFootMesh.position.copy(this._footL);
    this.leftFootMesh.rotation.set(0, pelvisYaw, 0);
    this.leftFootMesh.scale.setScalar(bulkScale * 0.88);

    // Right continuous leg + bootie
    this.solveTwoBoneIK(this._hipR, this._footR, thighLen, shinLen, this._pole, this._knee);
    if (this._knee.y < minKneeY) this._knee.y = minKneeY;
    this.rightLeg.deform(this._hipR, this._knee, this._footR, this._pole, bulkScale);
    this.rightFootMesh.position.copy(this._footR);
    this.rightFootMesh.rotation.set(0, pelvisYaw, 0);
    this.rightFootMesh.scale.setScalar(bulkScale * 0.88);

    // Continuous Arms + Gripping Hands
    const upperArmLen = 0.27 * heightScale;
    const foreArmLen = 0.26 * heightScale;

    const placeContinuousArm = (
      shoulderLocalX: number,
      targetX: number,
      targetY: number,
      targetZ: number,
      armMesh: DeformableLimbMesh,
      handMesh: THREE.Mesh,
      elbowSideSign: number,
    ) => {
      // Shoulder socket nested smoothly inside the sculpted deltoid pocket (y = 0.388 on torsoGroup)
      this._shoulderW
        .set(shoulderLocalX, 0.388, 0.002)
        .applyMatrix4(this.torsoGroup.matrix)
        .applyMatrix4(this.pelvisGroup.matrix);
      this._handTarget.set(targetX, targetY, targetZ);
      this._sideVec.set(side * 0.35, -0.55, elbowSideSign * 0.55).normalize();
      this.solveTwoBoneIK(
        this._shoulderW,
        this._handTarget,
        upperArmLen,
        foreArmLen,
        this._sideVec,
        this._elbow,
      );

      // Outer/dorsal arm orientation hint so sky-blue outer sleeve stripe faces cleanly upward/outward
      this._armFrontHint.set(side * 0.45, 0.78, elbowSideSign * 0.38).normalize();
      armMesh.deform(this._shoulderW, this._elbow, this._handTarget, this._armFrontHint, bulkScale);

      // Orient sculpted gripping hand smoothly along the forearm axis right at the wrist cuff
      this._forearmDir.subVectors(this._handTarget, this._elbow);
      const fLen = this._forearmDir.length();
      if (fLen > 0.001) {
        this._forearmDir.divideScalar(fLen);
        handMesh.position.copy(this._handTarget).addScaledVector(this._forearmDir, -0.012);
        handMesh.quaternion.setFromUnitVectors(this._upY, this._forearmDir);
        handMesh.scale.setScalar(bulkScale * 0.88);
      }
    };

    // Forward hand trims 4:1 mainsheet from central ratchet, or scoops swamped water when bailing!
    let sheetHandX = side * 0.14;
    let sheetHandY = 0.46 - crouch * 0.12;
    let sheetHandZ = clamp(zPos - 0.13, 0.06, 0.52);

    if (state.isBailing) {
      const scoop = Math.sin(state.sessionTimeSec * 12.5);
      sheetHandX = side * (0.20 + Math.max(0, scoop) * 0.24);
      sheetHandY = 0.24 + Math.max(0, scoop) * 0.26;
      sheetHandZ = clamp(zPos - 0.04, 0.18, 0.66);
    }

    const tillerHandX = side * clamp(0.24 + absLat * 0.18, 0.16, 0.46) - state.rudderAngle * 0.14;
    const tillerHandY = 0.45 - crouch * 0.10;
    const tillerHandZ = clamp(zPos + 0.14, 0.38, 0.94);

    this.sheetHandLocal.set(sheetHandX, sheetHandY, sheetHandZ);
    this.aftHandLocal.set(tillerHandX, tillerHandY, tillerHandZ);

    if (side >= 0) {
      placeContinuousArm(0.158, sheetHandX, sheetHandY, sheetHandZ, this.rightArm, this.rightHandMesh, -1);
      placeContinuousArm(-0.158, tillerHandX, tillerHandY, tillerHandZ, this.leftArm, this.leftHandMesh, 1);
    } else {
      placeContinuousArm(-0.158, sheetHandX, sheetHandY, sheetHandZ, this.leftArm, this.leftHandMesh, -1);
      placeContinuousArm(0.158, tillerHandX, tillerHandY, tillerHandZ, this.rightArm, this.rightHandMesh, 1);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const d of this.disposables) {
      d.dispose();
    }
    releaseWetsuitTextures();
  }
}
