/**
 * @file dinghyBoatModel.ts
 * @author Ruaidhrí Maxwell
 *
 * Composite 3D 2.31m × 1.13m hard-chine flat-bottomed pram-bow junior racing dinghy ("Bathtub"):
 * - Blunt angled bow transom & vertical stern transom with recessed open cockpit, wide gunwale lip,
 *   central midships thwart + mast thwart + daggerboard trunk
 * - Three internal air-filled buoyancy bags (port, starboard, and bow) strapped inside the hull
 * - Dynamic cockpit swamped-water plane + two tethered handheld scoop bailers with shock cords
 * - Vertical non-pivoting daggerboard foil + transom-mounted pivoting rudder, tiller & extension
 * - Unstayed bending aluminium mast, horizontal boom, diagonal sprit pole up to the peak,
 *   loose-footed 3.50 m² quadrilateral sprit sail with live camber/twist/sprit creases & telltales
 * - Running rigging: 4:1 mainsheet through central ratchet block, kicking strap (vang), sprit halyard,
 *   cunningham, outhaul, and floating polypropylene bow painter tied to the mast step
 */

import * as THREE from 'three';
import { BoatState, DinghyRigClass, DINGHY_RIG_SPECS, SailorGender, SailorSetup } from '../sim/dinghyTypes';
import { clamp } from '../sim/dinghyPhysics';
import { createDeckTexture, createSailTexture } from './textures';
import { SailorModel } from './sailorModel';

const SAIL_U_SEGS = 12;
const SAIL_V_SEGS = 16;

interface PramStation {
  z: number;
  bottomHalfW: number;
  gunwaleHalfW: number;
  bottomY: number;
  gunwaleY: number;
}

/**
 * Exact 2.31m LOA × 1.13m beam hard-chine flat-bottomed pram hull stations.
 * Bow transom sits at z = -1.155 (angled blunt pram bow), stern transom at z = +1.155 (vertical).
 */
const PRAM_STATIONS: PramStation[] = [
  { z: -1.155, bottomHalfW: 0.25, gunwaleHalfW: 0.34, bottomY: 0.08, gunwaleY: 0.43 }, // blunt angled bow transom
  { z: -0.78, bottomHalfW: 0.36, gunwaleHalfW: 0.47, bottomY: -0.02, gunwaleY: 0.415 },
  { z: -0.35, bottomHalfW: 0.435, gunwaleHalfW: 0.555, bottomY: -0.055, gunwaleY: 0.40 },
  { z: 0.08, bottomHalfW: 0.455, gunwaleHalfW: 0.565, bottomY: -0.055, gunwaleY: 0.39 }, // max 1.13m beam
  { z: 0.56, bottomHalfW: 0.43, gunwaleHalfW: 0.535, bottomY: -0.035, gunwaleY: 0.385 },
  { z: 1.155, bottomHalfW: 0.365, gunwaleHalfW: 0.465, bottomY: 0.005, gunwaleY: 0.385 }, // vertical stern transom
];

/**
 * Builds an open-topped thick-walled hard-chine pram hull shell (outer skin, wide gunwale lip,
 * inner cockpit walls, flat cockpit floor, angled bow transom, and vertical stern transom).
 */
function buildPramHullGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const wallT = 0.055; // wide gunwale flange thickness around the open bathtub rim
  const floorT = 0.06;

  // Cross-section loop (10 points CCW looking from stern -> bow, forming outer hull + gunwale lip + inner cockpit)
  const profileCount = 10;
  for (let s = 0; s < PRAM_STATIONS.length; s++) {
    const st = PRAM_STATIONS[s];
    const v = s / (PRAM_STATIONS.length - 1);
    // Rake the blunt bow transom bottom aft slightly compared to the top rim
    const bowBottomZ = s === 0 ? st.z + 0.14 : st.z;
    const innerBottomY = st.bottomY + floorT;
    const innerGunwaleW = Math.max(0.18, st.gunwaleHalfW - wallT);
    const innerBottomW = Math.max(0.16, st.bottomHalfW - 0.04);

    const pts: Array<[number, number, number]> = [
      // Outer skin: port gunwale -> port chine -> stbd chine -> stbd gunwale
      [-st.gunwaleHalfW, st.gunwaleY, st.z],
      [-st.bottomHalfW, st.bottomY, bowBottomZ],
      [st.bottomHalfW, st.bottomY, bowBottomZ],
      [st.gunwaleHalfW, st.gunwaleY, st.z],
      // Gunwale top lip inward (starboard)
      [innerGunwaleW, st.gunwaleY, st.z],
      // Inner cockpit wall & flat bottom: stbd inner rim -> stbd inner chine -> port inner chine -> port inner rim
      [innerBottomW, innerBottomY, bowBottomZ],
      [-innerBottomW, innerBottomY, bowBottomZ],
      [-innerGunwaleW, st.gunwaleY, st.z],
      // Subtle molded outer lip ridge (keeps crisp chine normals)
      [-st.gunwaleHalfW, st.gunwaleY, st.z],
      [-st.gunwaleHalfW, st.gunwaleY - 0.025, st.z],
    ];

    for (let p = 0; p < profileCount; p++) {
      positions.push(pts[p][0], pts[p][1], pts[p][2]);
      uvs.push(p / (profileCount - 1), v);
    }
  }

  // Loft sides & floor between stations
  for (let s = 0; s < PRAM_STATIONS.length - 1; s++) {
    const rowA = s * profileCount;
    const rowB = (s + 1) * profileCount;
    for (let p = 0; p < 8; p++) {
      const pNext = (p + 1) % 8;
      const a = rowA + p;
      const b = rowB + p;
      const c = rowB + pNext;
      const d = rowA + pNext;
      indices.push(a, c, b, a, d, c);
    }
  }

  // Helper to add a flat quad cap with explicit outward normal
  const addQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
  ) => {
    const base = positions.length / 3;
    positions.push(...p0, ...p1, ...p2, ...p3);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Blunt angled bow transom (outer face, inner face, and top cap)
  const bow = PRAM_STATIONS[0];
  const bowBotZ = bow.z + 0.14;
  const bowInZ = bow.z + 0.045;
  const bowInBotZ = bowBotZ + 0.045;
  // Outer bow transom (-Z facing)
  addQuad(
    [-bow.gunwaleHalfW, bow.gunwaleY, bow.z],
    [bow.gunwaleHalfW, bow.gunwaleY, bow.z],
    [bow.bottomHalfW, bow.bottomY, bowBotZ],
    [-bow.bottomHalfW, bow.bottomY, bowBotZ],
  );
  // Inner bow transom (+Z facing)
  addQuad(
    [bow.gunwaleHalfW - wallT, bow.gunwaleY, bowInZ],
    [-bow.gunwaleHalfW + wallT, bow.gunwaleY, bowInZ],
    [-bow.bottomHalfW + 0.04, bow.bottomY + floorT, bowInBotZ],
    [bow.bottomHalfW - 0.04, bow.bottomY + floorT, bowInBotZ],
  );
  // Bow transom top lip (+Y facing)
  addQuad(
    [-bow.gunwaleHalfW, bow.gunwaleY, bow.z],
    [-bow.gunwaleHalfW + wallT, bow.gunwaleY, bowInZ],
    [bow.gunwaleHalfW - wallT, bow.gunwaleY, bowInZ],
    [bow.gunwaleHalfW, bow.gunwaleY, bow.z],
  );

  // Vertical stern transom (outer face, inner face, and top cap)
  const stern = PRAM_STATIONS[PRAM_STATIONS.length - 1];
  const stInZ = stern.z - 0.045;
  // Outer stern transom (+Z facing)
  addQuad(
    [stern.gunwaleHalfW, stern.gunwaleY, stern.z],
    [-stern.gunwaleHalfW, stern.gunwaleY, stern.z],
    [-stern.bottomHalfW, stern.bottomY, stern.z],
    [stern.bottomHalfW, stern.bottomY, stern.z],
  );
  // Inner stern transom (-Z facing)
  addQuad(
    [-stern.gunwaleHalfW + wallT, stern.gunwaleY, stInZ],
    [stern.gunwaleHalfW - wallT, stern.gunwaleY, stInZ],
    [stern.bottomHalfW - 0.04, stern.bottomY + floorT, stInZ],
    [-stern.bottomHalfW + 0.04, stern.bottomY + floorT, stInZ],
  );
  // Stern transom top lip (+Y facing)
  addQuad(
    [-stern.gunwaleHalfW, stern.gunwaleY, stern.z],
    [stern.gunwaleHalfW, stern.gunwaleY, stern.z],
    [stern.gunwaleHalfW - wallT, stern.gunwaleY, stInZ],
    [-stern.gunwaleHalfW + wallT, stern.gunwaleY, stInZ],
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class DinghyBoatModel {
  public readonly root: THREE.Group;
  public readonly sailor: SailorModel;

  private readonly hullGroup: THREE.Group;
  private readonly daggerboardMesh: THREE.Mesh;
  private readonly cockpitWaterMesh: THREE.Mesh;
  private readonly bailerPortGroup: THREE.Group;
  private readonly bailerStbdGroup: THREE.Group;
  private readonly bailerCordPort: THREE.Mesh;
  private readonly bailerCordStbd: THREE.Mesh;
  private readonly bowPainterLine: THREE.Mesh;
  private readonly rudderPivot: THREE.Group;
  private readonly tillerExtension: THREE.Mesh;
  private readonly tillerGrip: THREE.Mesh;
  private readonly boomPivot: THREE.Group;
  private readonly boomTube: THREE.Mesh;
  private readonly spritPole: THREE.Mesh;
  private readonly spritHalyardLine: THREE.Mesh;
  private readonly cunninghamLine: THREE.Mesh;
  private readonly outhaulLine: THREE.Mesh;
  private readonly vangLineMesh: THREE.Mesh;
  private readonly sheetRatchetToBoomMesh: THREE.Mesh;
  private readonly sheetBoomMidDownMesh: THREE.Mesh;
  private readonly sheetBoomAftDownMesh: THREE.Mesh;
  private readonly sheetHandTailMesh: THREE.Mesh;
  private readonly mastSegments: THREE.Mesh[] = [];
  private readonly burgeePivot: THREE.Group;
  private readonly sailMesh: THREE.Mesh;
  private readonly sailGeometry: THREE.BufferGeometry;
  private readonly sailMaterial: THREE.MeshStandardMaterial;
  private readonly telltaleWindward: THREE.Mesh;
  private readonly telltaleLeeward: THREE.Mesh;

  private readonly maxAnisotropy: number;
  private readonly sailNumber: string;
  private readonly hullAccentOverride?: string;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly _vStart = new THREE.Vector3();
  private readonly _vEnd = new THREE.Vector3();
  private readonly _vDir = new THREE.Vector3();
  private readonly _upVec = new THREE.Vector3(0, 1, 0);

  constructor(
    initialRigClass: DinghyRigClass,
    maxAnisotropy: number,
    options?: { sailNumber?: string; pfdColorHex?: string; hullAccentHex?: string; gender?: SailorGender },
  ) {
    this.maxAnisotropy = maxAnisotropy;
    this.sailNumber = options?.sailNumber ?? '4210';
    this.hullAccentOverride = options?.hullAccentHex;

    this.root = new THREE.Group();
    this.root.name = 'BathtubPramDinghyRoot';
    this.root.rotation.order = 'YXZ';

    this.hullGroup = new THREE.Group();
    this.root.add(this.hullGroup);

    const deckTex = createDeckTexture(maxAnisotropy);
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: 0xeaf0f6,
      map: deckTex,
      roughness: 0.25,
      metalness: 0.03,
      clearcoat: 0.68,
      clearcoatRoughness: 0.20,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    });
    const gunwaleTrimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(options?.hullAccentHex ?? '#1e3a5f'),
      roughness: 0.42,
      metalness: 0.14,
    });
    const thwartMat = new THREE.MeshStandardMaterial({
      color: 0xdbe3ec,
      roughness: 0.48,
      metalness: 0.04,
    });
    // Three vibrant marine-blue air-filled internal buoyancy bags (port, starboard, bow)
    const buoyancyBagMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      roughness: 0.34,
      metalness: 0.05,
      clearcoat: 0.45,
    });
    const bagStrapMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.88,
    });
    const bailerYellowMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.36,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const bailerOrangeMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.36,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const painterPolyMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.65,
    });
    const anodizedAluMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.28,
      metalness: 0.85,
    });
    const darkHardwareMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.42,
      metalness: 0.38,
    });
    const foilMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbe4ee,
      roughness: 0.20,
      metalness: 0.04,
      clearcoat: 0.82,
    });
    const hikingStrapMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.92,
    });
    const lineVangMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.72 });
    const lineSpritMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.72 });
    const lineSheetMat = new THREE.MeshStandardMaterial({ color: 0x161c24, roughness: 0.76 });
    const lineTrimMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.74 });
    const burgeeMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    const cockpitWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x2c6473,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    this.disposables.push(
      deckTex,
      hullMat,
      gunwaleTrimMat,
      thwartMat,
      buoyancyBagMat,
      bagStrapMat,
      bailerYellowMat,
      bailerOrangeMat,
      painterPolyMat,
      anodizedAluMat,
      darkHardwareMat,
      foilMat,
      hikingStrapMat,
      lineVangMat,
      lineSpritMat,
      lineSheetMat,
      lineTrimMat,
      burgeeMat,
      cockpitWaterMat,
    );

    // 1. Open Hard-Chine Flat-Bottom Pram Hull (2.31m x 1.13m)
    const hullGeo = buildPramHullGeometry();
    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    this.hullGroup.add(hullMesh);
    this.disposables.push(hullGeo);

    // Curved sheer rub-rail accent hugging the exact pram gunwale silhouette (port & starboard)
    const buildSheerRailGeo = (sideSign: number): THREE.TubeGeometry => {
      const pts = PRAM_STATIONS.map(
        (st) => new THREE.Vector3(sideSign * (st.gunwaleHalfW + 0.004), st.gunwaleY + 0.004, st.z),
      );
      const curve = new THREE.CatmullRomCurve3(pts);
      return new THREE.TubeGeometry(curve, 24, 0.015, 8, false);
    };
    const portSheerGeo = buildSheerRailGeo(-1);
    const stbdSheerGeo = buildSheerRailGeo(1);
    const portSheer = new THREE.Mesh(portSheerGeo, gunwaleTrimMat);
    const stbdSheer = new THREE.Mesh(stbdSheerGeo, gunwaleTrimMat);
    this.hullGroup.add(portSheer, stbdSheer);

    // 2. Forward Mast Thwart & Midships Bulkhead Thwart + Daggerboard Case
    const mastThwartGeo = new THREE.BoxGeometry(0.84, 0.04, 0.18);
    const mastThwart = new THREE.Mesh(mastThwartGeo, thwartMat);
    mastThwart.position.set(0, 0.32, -0.78);
    mastThwart.receiveShadow = true;
    this.hullGroup.add(mastThwart);

    const midThwartGeo = new THREE.BoxGeometry(1.00, 0.045, 0.16);
    const midThwart = new THREE.Mesh(midThwartGeo, thwartMat);
    midThwart.position.set(0, 0.25, -0.06);
    midThwart.receiveShadow = true;
    this.hullGroup.add(midThwart);

    const caseGeo = new THREE.BoxGeometry(0.085, 0.30, 0.38);
    const daggerCase = new THREE.Mesh(caseGeo, thwartMat);
    daggerCase.position.set(0, 0.15, -0.05);
    this.hullGroup.add(daggerCase);

    // Dual Central Cockpit Hiking Straps (port & starboard of centerline so helmsman hooks feet cleanly)
    const strapGeo = new THREE.BoxGeometry(0.048, 0.018, 0.88);
    const strapPort = new THREE.Mesh(strapGeo, hikingStrapMat);
    strapPort.position.set(-0.11, 0.075, 0.56);
    const strapStbd = new THREE.Mesh(strapGeo, hikingStrapMat);
    strapStbd.position.set(0.11, 0.075, 0.56);
    this.hullGroup.add(strapPort, strapStbd);

    // Central Ratchet Mainsheet Block pedestal on cockpit floor aft of daggerboard case
    const ratchetGeo = new THREE.CylinderGeometry(0.028, 0.032, 0.07, 10);
    const cockpitRatchet = new THREE.Mesh(ratchetGeo, darkHardwareMat);
    cockpitRatchet.position.set(0, 0.075, 0.20);
    this.hullGroup.add(cockpitRatchet);

    this.disposables.push(portSheerGeo, stbdSheerGeo, mastThwartGeo, midThwartGeo, caseGeo, strapGeo, ratchetGeo);

    // 3. Three Internal Air-Filled Buoyancy Bags (Port, Starboard & Bow) tucked snugly inside cockpit walls
    const sideBagGeo = new THREE.CapsuleGeometry(0.092, 0.62, 8, 14);
    sideBagGeo.rotateX(Math.PI / 2);
    const portBag = new THREE.Mesh(sideBagGeo, buoyancyBagMat);
    portBag.position.set(-0.34, 0.225, 0.42);
    portBag.rotation.y = 0.07;
    portBag.castShadow = true;
    const stbdBag = new THREE.Mesh(sideBagGeo, buoyancyBagMat);
    stbdBag.position.set(0.34, 0.225, 0.42);
    stbdBag.rotation.y = -0.07;
    stbdBag.castShadow = true;

    const bowBagGeo = new THREE.CapsuleGeometry(0.092, 0.34, 8, 14);
    bowBagGeo.rotateZ(Math.PI / 2);
    const bowBag = new THREE.Mesh(bowBagGeo, buoyancyBagMat);
    bowBag.position.set(0, 0.215, -0.92);
    bowBag.castShadow = true;

    // Retaining webbing straps over each side buoyancy bag
    const bagStrapRingGeo = new THREE.TorusGeometry(0.097, 0.010, 6, 16);
    const addBagStraps = (sideSign: number, zPositions: number[]) => {
      for (const z of zPositions) {
        const ring = new THREE.Mesh(bagStrapRingGeo, bagStrapMat);
        const xOff = sideSign * (0.34 - (z - 0.42) * 0.07);
        ring.position.set(xOff, 0.225, z);
        this.hullGroup.add(ring);
      }
    };
    addBagStraps(-1, [0.22, 0.62]);
    addBagStraps(1, [0.22, 0.62]);

    this.hullGroup.add(portBag, stbdBag, bowBag);
    this.disposables.push(sideBagGeo, bowBagGeo, bagStrapRingGeo);

    // 4. Dynamic Swamped Cockpit Water Surface
    const cockpitWaterGeo = new THREE.PlaneGeometry(0.76, 1.88);
    cockpitWaterGeo.rotateX(-Math.PI / 2);
    this.cockpitWaterMesh = new THREE.Mesh(cockpitWaterGeo, cockpitWaterMat);
    this.cockpitWaterMesh.position.set(0, 0.04, 0.06);
    this.cockpitWaterMesh.visible = false;
    this.hullGroup.add(this.cockpitWaterMesh);
    this.disposables.push(cockpitWaterGeo);

    // 5. Two Handheld Scoop Bailers tethered by shock cord inside the cockpit
    const buildBailer = (mat: THREE.Material): THREE.Group => {
      const grp = new THREE.Group();
      const bodyGeo = new THREE.BoxGeometry(0.11, 0.07, 0.16);
      const body = new THREE.Mesh(bodyGeo, mat);
      const handleGeo = new THREE.TorusGeometry(0.032, 0.008, 6, 12, Math.PI);
      handleGeo.rotateY(Math.PI / 2);
      const handle = new THREE.Mesh(handleGeo, mat);
      handle.position.set(0, 0.038, 0.03);
      grp.add(body, handle);
      this.disposables.push(bodyGeo, handleGeo);
      return grp;
    };
    this.bailerPortGroup = buildBailer(bailerYellowMat);
    this.bailerPortGroup.position.set(-0.22, 0.055, 0.78);
    this.bailerPortGroup.rotation.y = 0.35;

    this.bailerStbdGroup = buildBailer(bailerOrangeMat);
    this.bailerStbdGroup.position.set(0.22, 0.055, 0.78);
    this.bailerStbdGroup.rotation.y = -0.35;

    const cordGeo = new THREE.CylinderGeometry(0.004, 0.004, 1, 5);
    cordGeo.translate(0, 0.5, 0);
    this.bailerCordPort = new THREE.Mesh(cordGeo, bagStrapMat);
    this.bailerCordStbd = new THREE.Mesh(cordGeo, bagStrapMat);
    this.hullGroup.add(this.bailerPortGroup, this.bailerStbdGroup, this.bailerCordPort, this.bailerCordStbd);

    // Floating Polypropylene Bow Painter tied around mast step and extending forward over blunt bow transom
    const painterGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 1, 6);
    painterGeo.translate(0, 0.5, 0);
    this.bowPainterLine = new THREE.Mesh(painterGeo, painterPolyMat);
    this.hullGroup.add(this.bowPainterLine);

    const bowCoilGeo = new THREE.TorusGeometry(0.065, 0.012, 6, 14);
    bowCoilGeo.rotateX(Math.PI / 2);
    const bowCoil = new THREE.Mesh(bowCoilGeo, painterPolyMat);
    bowCoil.position.set(0.14, 0.35, -0.78);
    this.hullGroup.add(bowCoil);
    this.disposables.push(cordGeo, painterGeo, bowCoilGeo);

    // 6. Vertical Non-Pivoting Daggerboard (slot-mounted amidships)
    const boardGeo = new THREE.BoxGeometry(0.024, 0.86, 0.29);
    boardGeo.translate(0, -0.43, 0);
    this.daggerboardMesh = new THREE.Mesh(boardGeo, foilMat);
    this.daggerboardMesh.position.set(0, 0.26, -0.05);
    this.daggerboardMesh.castShadow = true;
    // Wooden/anodized top handle stop on daggerboard
    const boardHandleGeo = new THREE.BoxGeometry(0.042, 0.028, 0.34);
    const boardHandle = new THREE.Mesh(boardHandleGeo, gunwaleTrimMat);
    boardHandle.position.set(0, 0.012, 0);
    this.daggerboardMesh.add(boardHandle);
    this.hullGroup.add(this.daggerboardMesh);
    this.disposables.push(boardGeo, boardHandleGeo);

    // 7. Transom-Mounted Pivoting Rudder + Tiller + Hinged Tiller Extension
    this.rudderPivot = new THREE.Group();
    this.rudderPivot.position.set(0, 0.28, 1.165);
    this.hullGroup.add(this.rudderPivot);

    const rudderStockGeo = new THREE.BoxGeometry(0.045, 0.26, 0.10);
    const rudderStock = new THREE.Mesh(rudderStockGeo, anodizedAluMat);
    rudderStock.position.set(0, 0.02, 0.045);
    this.rudderPivot.add(rudderStock);

    const rudderBladeGeo = new THREE.BoxGeometry(0.022, 0.66, 0.22);
    const rudderBlade = new THREE.Mesh(rudderBladeGeo, foilMat);
    rudderBlade.position.set(0, -0.34, 0.085);
    rudderBlade.castShadow = true;
    this.rudderPivot.add(rudderBlade);

    const tillerGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.86, 10);
    tillerGeo.rotateX(Math.PI / 2);
    const tillerMesh = new THREE.Mesh(tillerGeo, anodizedAluMat);
    tillerMesh.position.set(0, 0.16, -0.40);
    this.rudderPivot.add(tillerMesh);

    const extGeo = new THREE.CylinderGeometry(0.0085, 0.010, 1, 8);
    extGeo.translate(0, 0.5, 0);
    this.tillerExtension = new THREE.Mesh(extGeo, darkHardwareMat);
    this.tillerExtension.castShadow = true;
    this.hullGroup.add(this.tillerExtension);

    const gripGeo = new THREE.CylinderGeometry(0.013, 0.012, 0.18, 8);
    gripGeo.translate(0, 0.90, 0);
    this.tillerGrip = new THREE.Mesh(gripGeo, hikingStrapMat);
    this.tillerExtension.add(this.tillerGrip);

    this.disposables.push(rudderStockGeo, rudderBladeGeo, tillerGeo, extGeo, gripGeo);

    // 8. Unstayed Aluminium Mast stepped vertically through Mast Thwart into Keel Step
    const mastBaseZ = -0.78;
    const mastSegCount = 5;
    const mastSegGeo = new THREE.CylinderGeometry(0.021, 0.023, 1, 12);
    mastSegGeo.translate(0, 0.5, 0);
    this.disposables.push(mastSegGeo);

    for (let i = 0; i < mastSegCount; i++) {
      const seg = new THREE.Mesh(mastSegGeo, anodizedAluMat);
      seg.position.set(0, 0.04, mastBaseZ);
      seg.castShadow = true;
      this.hullGroup.add(seg);
      this.mastSegments.push(seg);
    }

    // Masthead Wind Indicator / Burgee
    this.burgeePivot = new THREE.Group();
    const burgeeGeo = new THREE.ConeGeometry(0.036, 0.34, 4);
    burgeeGeo.rotateX(-Math.PI / 2);
    burgeeGeo.translate(0, 0, 0.17);
    const burgeeMesh = new THREE.Mesh(burgeeGeo, burgeeMat);
    this.burgeePivot.add(burgeeMesh);
    this.hullGroup.add(this.burgeePivot);
    this.disposables.push(burgeeGeo);

    // 9. Horizontal Boom + Diagonal Sprit Pole + Running Rigging Lines
    this.boomPivot = new THREE.Group();
    this.boomPivot.position.set(0, 0.78, mastBaseZ);
    this.hullGroup.add(this.boomPivot);

    const boomGeo = new THREE.CylinderGeometry(0.020, 0.020, 1, 10);
    boomGeo.rotateX(Math.PI / 2);
    boomGeo.translate(0, 0, 0.5);
    this.boomTube = new THREE.Mesh(boomGeo, anodizedAluMat);
    this.boomTube.castShadow = true;
    this.boomPivot.add(this.boomTube);

    // Diagonal Aluminium Sprit Pole extending from lower mast snotter loop up to sail peak!
    const spritGeo = new THREE.CylinderGeometry(0.013, 0.015, 1, 10);
    spritGeo.translate(0, 0.5, 0);
    this.spritPole = new THREE.Mesh(spritGeo, anodizedAluMat);
    this.spritPole.castShadow = true;
    this.boomPivot.add(this.spritPole);

    const lineGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 1, 6);
    lineGeo.translate(0, 0.5, 0);
    this.vangLineMesh = new THREE.Mesh(lineGeo, lineVangMat);
    this.spritHalyardLine = new THREE.Mesh(lineGeo, lineSpritMat);
    this.cunninghamLine = new THREE.Mesh(lineGeo, lineTrimMat);
    this.outhaulLine = new THREE.Mesh(lineGeo, lineTrimMat);

    this.sheetRatchetToBoomMesh = new THREE.Mesh(lineGeo, lineSheetMat);
    this.sheetBoomMidDownMesh = new THREE.Mesh(lineGeo, lineSheetMat);
    this.sheetBoomAftDownMesh = new THREE.Mesh(lineGeo, lineSheetMat);
    this.sheetHandTailMesh = new THREE.Mesh(lineGeo, lineSheetMat);

    this.hullGroup.add(
      this.vangLineMesh,
      this.spritHalyardLine,
      this.cunninghamLine,
      this.outhaulLine,
      this.sheetRatchetToBoomMesh,
      this.sheetBoomMidDownMesh,
      this.sheetBoomAftDownMesh,
      this.sheetHandTailMesh,
    );
    this.disposables.push(boomGeo, spritGeo, lineGeo);

    // 10. Loose-Footed 3.50 m² Quadrilateral Sprit Sail Mesh
    this.sailGeometry = this.createSailBufferGeometry();
    const sailTex = createSailTexture(initialRigClass, maxAnisotropy, this.sailNumber, this.hullAccentOverride);
    this.sailMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: sailTex,
      roughness: 0.46,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.sailMesh = new THREE.Mesh(this.sailGeometry, this.sailMaterial);
    this.sailMesh.castShadow = true;
    this.sailMesh.receiveShadow = true;
    this.boomPivot.add(this.sailMesh);
    this.disposables.push(sailTex, this.sailGeometry, this.sailMaterial);

    // Windward & Leeward 3D Wool Telltales
    const telltaleGeo = new THREE.BoxGeometry(0.010, 0.012, 0.20);
    telltaleGeo.translate(0, 0, 0.10);
    const ttWinMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const ttLeeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    this.telltaleWindward = new THREE.Mesh(telltaleGeo, ttWinMat);
    this.telltaleLeeward = new THREE.Mesh(telltaleGeo, ttLeeMat);
    this.boomPivot.add(this.telltaleWindward, this.telltaleLeeward);
    this.disposables.push(telltaleGeo, ttWinMat, ttLeeMat);

    // 11. Articulated Junior Helmsman
    this.sailor = new SailorModel(options?.pfdColorHex ?? '#c92522', options?.gender ?? 'female', maxAnisotropy);
    this.hullGroup.add(this.sailor.root);
  }

  private createSailBufferGeometry(): THREE.BufferGeometry {
    const vertCount = (SAIL_U_SEGS + 1) * (SAIL_V_SEGS + 1);
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    let ptr = 0;
    for (let iv = 0; iv <= SAIL_V_SEGS; iv++) {
      const v = iv / SAIL_V_SEGS;
      for (let iu = 0; iu <= SAIL_U_SEGS; iu++) {
        const u = iu / SAIL_U_SEGS;
        uvs[ptr * 2] = 1 - u;
        uvs[ptr * 2 + 1] = v;
        ptr++;
      }
    }

    for (let iv = 0; iv < SAIL_V_SEGS; iv++) {
      for (let iu = 0; iu < SAIL_U_SEGS; iu++) {
        const a = iv * (SAIL_U_SEGS + 1) + iu;
        const b = a + 1;
        const c = a + (SAIL_U_SEGS + 1);
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  private positionLineBetween(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    this._vDir.subVectors(b, a);
    const len = this._vDir.length();
    if (len < 0.001) return;
    mesh.position.copy(a);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(this._upVec, this._vDir.divideScalar(len));
  }

  public update(state: BoatState, setup: SailorSetup, waveHeightY: number, elapsedSec: number): void {
    const rig = DINGHY_RIG_SPECS[setup.rigClass];

    // Hull buoyancy floatation: 3 internal air bags keep it high even with swamped cockpit water
    const weightSink = ((setup.weightKg - 40) / 30) * 0.025 + (state.swampedWaterKg / 95) * 0.065;
    const planingLift = state.isPlaning ? 0.055 : 0;
    this.root.position.set(state.x, waveHeightY - weightSink + planingLift, state.z);
    this.root.rotation.set(state.pitchAngle, -state.heading, -state.heelAngle);

    // Cockpit Swamped Water surface height
    if (state.swampedWaterKg > 0.6) {
      this.cockpitWaterMesh.visible = true;
      const waterLevel = 0.03 + clamp(state.swampedWaterKg / 95, 0, 1) * 0.16;
      this.cockpitWaterMesh.position.y = waterLevel;
    } else {
      this.cockpitWaterMesh.visible = false;
    }

    // Animate tethered scoop bailers when bailing [G]
    if (state.isBailing) {
      const scoop = Math.sin(elapsedSec * 14) * 0.5 + 0.5;
      this.bailerStbdGroup.position.set(0.18 + scoop * 0.24, 0.14 + scoop * 0.28, 0.45);
      this.bailerStbdGroup.rotation.set(scoop * 0.9, -0.4, -scoop * 1.1);
    } else {
      this.bailerStbdGroup.position.set(0.22, 0.055, 0.78);
      this.bailerStbdGroup.rotation.set(0, -0.35, 0);
    }
    this._vStart.set(-0.18, 0.06, 0.28);
    this._vEnd.copy(this.bailerPortGroup.position);
    this.positionLineBetween(this.bailerCordPort, this._vStart, this._vEnd);

    this._vStart.set(0.18, 0.06, 0.28);
    this._vEnd.copy(this.bailerStbdGroup.position);
    this.positionLineBetween(this.bailerCordStbd, this._vStart, this._vEnd);

    // Floating Bow Painter tied to mast step and leading forward over blunt bow transom
    const mastBaseZ = -0.78;
    this._vStart.set(0.03, 0.34, mastBaseZ);
    this._vEnd.set(0.05, 0.44, -1.16);
    this.positionLineBetween(this.bowPainterLine, this._vStart, this._vEnd);

    // Vertical non-pivoting daggerboard raises straight out of the midships case
    const boardLift = (1 - state.controls.centreboard) * 0.56;
    this.daggerboardMesh.position.y = 0.26 + boardLift;

    // Update junior helmsman before lines so hands track tiller extension & mainsheet tail
    this.sailor.update(state, setup);

    // Transom rudder & hinged tiller extension
    const rudderYaw = state.rudderAngle * 0.85;
    this.rudderPivot.rotation.y = rudderYaw;
    const tillerTipX = -0.82 * Math.sin(rudderYaw);
    const tillerTipY = 0.44;
    const tillerTipZ = 1.165 - 0.82 * Math.cos(rudderYaw);
    this._vStart.set(tillerTipX, tillerTipY, tillerTipZ);
    this.positionLineBetween(this.tillerExtension, this._vStart, this.sailor.aftHandLocal);

    // Unstayed bending aluminium mast
    const mastBaseY = 0.04;
    const segLen = rig.mastHeightM / this.mastSegments.length;
    const bendAmt = state.mastBend * 0.24;
    let curY = mastBaseY;
    let curZ = mastBaseZ;
    for (let i = 0; i < this.mastSegments.length; i++) {
      const t0 = i / this.mastSegments.length;
      const t1 = (i + 1) / this.mastSegments.length;
      const z0 = mastBaseZ + Math.pow(t0, 2.0) * bendAmt;
      const z1 = mastBaseZ + Math.pow(t1, 2.0) * bendAmt;
      const dz = z1 - z0;
      const tilt = Math.atan2(dz, segLen);
      const seg = this.mastSegments[i];
      seg.position.set(0, curY, curZ);
      seg.scale.set(1 - t0 * 0.22, Math.hypot(segLen, dz), 1 - t0 * 0.22);
      seg.rotation.set(tilt, 0, 0);
      curY += segLen;
      curZ = z1;
    }

    const awaRad = (state.awaDeg * Math.PI) / 180;
    this.burgeePivot.position.set(0, curY + 0.06, curZ);
    this.burgeePivot.rotation.y = -awaRad;

    // Horizontal boom + diagonal sprit spar up to sail peak
    this.boomPivot.rotation.y = state.boomAngle;
    this.boomTube.scale.set(1, 1, rig.boomLengthM);

    const sinB = Math.sin(state.boomAngle);
    const cosB = Math.cos(state.boomAngle);

    // Kicking strap (boom vang) from lower mast to boom
    const vangDist = rig.boomLengthM * 0.34;
    this._vStart.set(0, 0.34, mastBaseZ + 0.03);
    this._vEnd.set(sinB * vangDist, 0.77, mastBaseZ + cosB * vangDist);
    this.positionLineBetween(this.vangLineMesh, this._vStart, this._vEnd);

    // Sprit halyard running down lower mast from snotter height to mast thwart cleat
    const snotterLocalY = 0.16 + state.controls.sprit * 0.18; // rises visibly as sprit halyard tensions!
    this._vStart.set(-0.025, 0.33, mastBaseZ + 0.02);
    this._vEnd.set(-0.025, 0.78 + snotterLocalY, mastBaseZ + 0.02);
    this.positionLineBetween(this.spritHalyardLine, this._vStart, this._vEnd);

    // Cunningham line from tack grommet to lower mast cleat
    this._vStart.set(0.025, 0.33, mastBaseZ + 0.02);
    this._vEnd.set(0.025, 0.84 - state.controls.cunningham * 0.05, mastBaseZ + 0.03);
    this.positionLineBetween(this.cunninghamLine, this._vStart, this._vEnd);

    // Outhaul line along boom to clew
    const clewDist = rig.boomLengthM * (0.91 + state.controls.outhaul * 0.07);
    this._vStart.set(sinB * 0.18, 0.76, mastBaseZ + cosB * 0.18);
    this._vEnd.set(sinB * clewDist, 0.77, mastBaseZ + cosB * clewDist);
    this.positionLineBetween(this.outhaulLine, this._vStart, this._vEnd);

    // 4:1 Mainsheet purchase: cockpit ratchet -> sailor hand, + mid-boom & aft-boom bridle purchase
    const midBoomDist = rig.boomLengthM * 0.56;
    const aftBoomDist = rig.boomLengthM * 0.84;
    const ratchetX = 0;
    const ratchetY = 0.105;
    const ratchetZ = 0.20;

    this._vStart.set(ratchetX, ratchetY, ratchetZ);
    this.positionLineBetween(this.sheetHandTailMesh, this._vStart, this.sailor.sheetHandLocal);

    this._vEnd.set(sinB * midBoomDist, 0.77, mastBaseZ + cosB * midBoomDist);
    this.positionLineBetween(this.sheetRatchetToBoomMesh, this._vStart, this._vEnd);

    // Bridle block near cockpit floor/aft deck giving clean 4:1 look
    const bridleX = clamp(sinB * 0.28, -0.32, 0.32);
    const bridleY = 0.14;
    const bridleZ = 0.78;
    this._vStart.set(bridleX, bridleY, bridleZ);
    this._vEnd.set(sinB * midBoomDist, 0.77, mastBaseZ + cosB * midBoomDist);
    this.positionLineBetween(this.sheetBoomMidDownMesh, this._vStart, this._vEnd);

    this._vEnd.set(sinB * aftBoomDist, 0.77, mastBaseZ + cosB * aftBoomDist);
    this.positionLineBetween(this.sheetBoomAftDownMesh, this._vStart, this._vEnd);

    // 11. Deformable Quadrilateral 3.50 m² Sprit Sail Mesh!
    // Unlike a triangular sail, an Optimist/pram sprit sail is a QUADRILATERAL:
    //   Tack = (0, 0.04, 0.04), Throat (top of luff) = (0, luffH, mastBendZ),
    //   Clew = (0, 0.04, footL), Peak (high aft sprit corner!) = (peakX, peakY, peakZ)
    const posAttr = this.sailGeometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const billowSign = state.awaDeg >= 0 ? -1 : 1;
    const luffH = rig.luffLengthM; // ~1.56m at throat
    const footL = clewDist; // ~1.94m along boom
    const headL = rig.boomLengthM * 0.82; // ~1.65m wide top head edge!
    const peakExtraH = 0.56 + state.controls.sprit * 0.14; // diagonal sprit hoists peak cleanly higher than throat

    let peakLocalX = 0;
    let peakLocalY = luffH + peakExtraH;
    let peakLocalZ = headL;

    let idx = 0;
    for (let iv = 0; iv <= SAIL_V_SEGS; iv++) {
      const v = iv / SAIL_V_SEGS;
      const chordAtV = footL + (headL - footL) * v + Math.sin(v * Math.PI) * 0.12;
      const mastZShift = Math.pow(v, 2.0) * bendAmt * 0.82;
      const twistAtV = Math.pow(v, 1.45) * state.sailTwist * billowSign;

      for (let iu = 0; iu <= SAIL_U_SEGS; iu++) {
        const u = iu / SAIL_U_SEGS;
        const zChord = u * chordAtV;
        // Top head edge slopes upward from Throat (u=0, y=luffH) to Peak (u=1, y=luffH + peakExtraH)
        const y = 0.04 + v * (luffH + u * peakExtraH);

        const p = clamp(state.sailDraftPos, 0.25, 0.55);
        const camberShape =
          u < p
            ? Math.sin((u / p) * (Math.PI * 0.5))
            : Math.cos(((u - p) / (1 - p)) * (Math.PI * 0.5));

        const verticalBell = Math.sin(clamp(v * 0.86 + 0.10, 0.08, 0.96) * Math.PI);
        const depth = state.sailCamber * chordAtV * (0.42 + 0.72 * verticalBell);
        let xBillow = billowSign * camberShape * depth;

        xBillow += Math.sin(twistAtV) * zChord;

        // Visible diagonal sprit-halyard wrinkles when sprit is under-tensioned!
        if (state.spritCrease > 0.05) {
          const diagCoord = (u - v) * 11.0;
          const diagEnv = Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
          xBillow += Math.sin(diagCoord) * state.spritCrease * 0.036 * diagEnv;
        }

        if (state.luffing > 0.04) {
          const flutterEnv = Math.sin(u * Math.PI) * (1 - u * 0.4) * Math.sin(v * Math.PI);
          const wave = Math.sin(elapsedSec * 24 - u * 9 + v * 4) * state.luffing * 0.11 * flutterEnv;
          xBillow += wave;
        }

        const finalZ = mastZShift + zChord * Math.cos(twistAtV);
        if (iv === SAIL_V_SEGS && iu === SAIL_U_SEGS) {
          peakLocalX = xBillow;
          peakLocalY = y;
          peakLocalZ = finalZ;
        }

        arr[idx++] = xBillow;
        arr[idx++] = y;
        arr[idx++] = finalZ;
      }
    }
    posAttr.needsUpdate = true;
    this.sailGeometry.computeVertexNormals();

    // Position diagonal Sprit Pole from lower mast snotter loop straight up to the Peak corner!
    const spritSideOff = -billowSign * 0.025;
    this._vStart.set(spritSideOff, snotterLocalY, 0.03);
    this._vEnd.set(peakLocalX + spritSideOff, peakLocalY, peakLocalZ);
    this.positionLineBetween(this.spritPole, this._vStart, this._vEnd);

    // 3D Windward & Leeward Wool Telltales
    const ttV = 0.44;
    const ttY = 0.04 + ttV * (luffH + 0.25 * peakExtraH);
    const ttZ = footL * 0.28;
    const ttX = billowSign * state.sailCamber * footL * 0.62;
    this.telltaleWindward.position.set(ttX - billowSign * 0.03, ttY, ttZ);
    this.telltaleLeeward.position.set(ttX + billowSign * 0.03, ttY, ttZ);

    const winJitter = (1 - state.telltaleWindward) * (0.65 + Math.sin(elapsedSec * 19) * 0.45);
    const leeJitter = (1 - state.telltaleLeeward) * (0.65 + Math.cos(elapsedSec * 16) * 0.45);
    this.telltaleWindward.rotation.set(winJitter, 0, 0);
    this.telltaleLeeward.rotation.set(-leeJitter, 0, 0);
  }

  public dispose(): void {
    this.sailor.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
