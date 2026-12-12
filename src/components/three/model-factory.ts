import * as THREE from 'three';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { PLATFORMS } from '../../lib/catalog/platforms';
import type { GeometryVariant, SlotCategory } from '../../types/component';
import type { PlatformDimensions, PlatformId } from '../../types/platform';
import type { StudioMaterialPool } from './material-pool';

/**
 * Procedural stylized CAD exterior geometry builder for True Precision 3D Pro.
 * All geometry is strictly non-functional, cosmetic exterior product visualization.
 * Coordinate system:
 *   +X = forward (toward muzzle)
 *   -X = rearward (toward grip backstrap)
 *   +Y = up (toward slide top / optic)
 *   +Z = right side
 */

export interface PlatformMechanics {
  isTubularReceiver: boolean;
  slideLockTravel: number;
  barrelPivotX: number;
  barrelPivotY: number;
  slideStopPivot: THREE.Group | null;
  boltSubgroup: THREE.Group | null;
  magDropVector: THREE.Vector3;
  magDropTravel: number;
  weaponLightBeam: THREE.Group | null;
  suppressorBafflesGroup: THREE.Group | null;
}

export interface BuiltPlatformModel {
  root: THREE.Group;
  slotGroups: Partial<Record<SlotCategory, THREE.Group>>;
  xrayEdgesGroup: THREE.Group;
  clickTargets: THREE.Object3D[];
  mechanics: PlatformMechanics;
}

const EXPLODED_OFFSETS: Record<SlotCategory, THREE.Vector3> = {
  SLIDE: new THREE.Vector3(0, 0.55, 0),
  BARREL: new THREE.Vector3(0.45, 0.28, 0),
  MUZZLE: new THREE.Vector3(1.15, 0.28, 0),
  OPTIC: new THREE.Vector3(-0.1, 1.08, 0),
  FRAME: new THREE.Vector3(0, -0.18, 0),
  TRIGGER: new THREE.Vector3(0.08, -0.45, 0.18),
  RAIL: new THREE.Vector3(0.42, -0.48, 0),
  ACCESSORY: new THREE.Vector3(0.55, -0.95, 0),
  MAG: new THREE.Vector3(-0.24, -1.02, 0),
};

function tagSlot(obj: THREE.Object3D, slot: SlotCategory): void {
  obj.userData.slot = slot;
  obj.traverse((child) => {
    child.userData.slot = slot;
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function createExtrudedRoundedRect(
  width: number,
  height: number,
  depth: number,
  radius: number,
  bevel = 0.018
): THREE.ExtrudeGeometry {
  const r = Math.min(radius, width * 0.45, height * 0.45);
  const hw = width / 2;
  const hh = height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, depth - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.center();
  return geo;
}

export interface FrameErgonomicsOptions {
  undercut?: 'standard' | 'single-undercut' | 'double-undercut';
  flaredMagwell?: boolean;
}

function buildFrameGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool,
  ergonomics?: FrameErgonomicsOptions
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('FRAME');
  const frameMat = variant === 'frame-alloy-match' ? mats.primary : mats.primary;
  const gripMat = variant === 'frame-alloy-match' ? mats.secondary : mats.grip;
  const undercut = ergonomics?.undercut ?? 'standard';
  const forceFlaredMagwell = Boolean(ergonomics?.flaredMagwell);

  // 1. Dust cover / upper frame rail chassis
  const dustLen = dim.slideLength * 0.94;
  const dustH = 0.24;
  const dustW = dim.slideWidth * 0.98;
  const dustGeo = createExtrudedRoundedRect(dustLen, dustH, dustW, 0.035, 0.014);
  const dustMesh = new THREE.Mesh(dustGeo, frameMat);
  dustMesh.position.set(0.04, 0.02, 0);
  g.add(dustMesh);

  // 2. Sculpted ergonomic grip using ExtrudeGeometry profile
  const gH = dim.gripHeight;
  const gD = dim.gripDepth;
  const tanA = Math.tan(dim.gripAngle);
  const backX = -dim.slideLength * 0.44;

  const gripShape = new THREE.Shape();
  gripShape.moveTo(backX, 0.08);
  // Subtle beavertail rear curve
  gripShape.quadraticCurveTo(backX - 0.14, 0.06, backX - 0.11, -0.05);
  // Rear backstrap down to heel
  gripShape.lineTo(backX - gH * tanA, -gH);
  // Bottom heel line
  gripShape.lineTo(backX - gH * tanA + gD, -gH - 0.05);
  // Front strap up with gentle ergonomic swell
  gripShape.quadraticCurveTo(
    backX + gD - gH * tanA * 0.45 + 0.03,
    -gH * 0.48,
    backX + gD + 0.02,
    -0.14
  );
  // High undercut behind trigger guard
  gripShape.quadraticCurveTo(backX + gD + 0.05, -0.04, backX + gD + 0.12, -0.04);
  gripShape.lineTo(backX + gD + 0.12, 0.08);
  gripShape.closePath();

  const gripGeo = new THREE.ExtrudeGeometry(gripShape, {
    depth: dim.gripWidth - 0.04,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.02,
    bevelSegments: 4,
    curveSegments: 10,
  });
  gripGeo.translate(0, 0, -(dim.gripWidth - 0.04) / 2);
  const gripMesh = new THREE.Mesh(gripGeo, frameMat);
  g.add(gripMesh);

  // 3. Textured side grip panels (contrasting roughness/stipple)
  const panelShape = new THREE.Shape();
  const pTop = -0.18;
  const pBot = -gH + 0.14;
  panelShape.moveTo(backX - 0.08 - 0.14 * tanA, pTop);
  panelShape.lineTo(backX - (-pBot) * tanA + 0.06, pBot);
  panelShape.lineTo(backX - (-pBot) * tanA + gD - 0.08, pBot - 0.03);
  panelShape.lineTo(backX + gD - 0.09, pTop);
  panelShape.closePath();

  const panelGeo = new THREE.ExtrudeGeometry(panelShape, {
    depth: dim.gripWidth + 0.012,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  panelGeo.translate(0, 0, -(dim.gripWidth + 0.012) / 2);
  const panelMesh = new THREE.Mesh(panelGeo, gripMat);
  g.add(panelMesh);

  // 4. Trigger guard bow (hollowed contoured loop with optional single/double undercut relief)
  const tgStartX = backX + gD + 0.06;
  const tgLen = 0.56;
  const tgH = undercut === 'standard' ? 0.34 : 0.31;
  const rearRelief = undercut === 'standard' ? 0 : 0.055;
  const frontRelief = undercut === 'double-undercut' ? 0.048 : 0;
  const tgOuter = new THREE.Shape();
  tgOuter.moveTo(tgStartX, -0.05);
  tgOuter.lineTo(tgStartX + tgLen, -0.05);
  tgOuter.lineTo(tgStartX + tgLen - 0.05, -tgH + frontRelief);
  if (undercut === 'double-undercut') {
    tgOuter.quadraticCurveTo(
      tgStartX + tgLen * 0.56,
      -tgH + 0.045,
      tgStartX + tgLen * 0.34,
      -tgH + 0.008
    );
    tgOuter.quadraticCurveTo(
      tgStartX + 0.08,
      -tgH + rearRelief + 0.02,
      tgStartX - 0.06,
      -tgH + rearRelief
    );
  } else if (undercut === 'single-undercut') {
    tgOuter.lineTo(tgStartX + tgLen * 0.35, -tgH);
    tgOuter.quadraticCurveTo(
      tgStartX + 0.08,
      -tgH + rearRelief + 0.02,
      tgStartX - 0.06,
      -tgH + rearRelief
    );
  } else {
    tgOuter.lineTo(tgStartX - 0.06, -tgH);
  }
  tgOuter.closePath();

  const tgHole = new THREE.Path();
  tgHole.moveTo(tgStartX + 0.05, -0.1);
  tgHole.lineTo(tgStartX + tgLen - 0.08, -0.1);
  tgHole.lineTo(tgStartX + tgLen - 0.12, -tgH + 0.065 + frontRelief * 0.5);
  tgHole.lineTo(tgStartX + 0.01, -tgH + 0.065 + rearRelief * 0.45);
  tgHole.closePath();
  tgOuter.holes.push(tgHole);

  const tgGeo = new THREE.ExtrudeGeometry(tgOuter, {
    depth: dim.gripWidth * 0.54,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  tgGeo.translate(0, 0, -(dim.gripWidth * 0.54) / 2);
  const tgMesh = new THREE.Mesh(tgGeo, frameMat);
  g.add(tgMesh);

  // 5. Recessed cosmetic frame pins & slide release accent detail
  const pinGeo = new THREE.CylinderGeometry(0.024, 0.024, dim.slideWidth + 0.018, 12);
  pinGeo.rotateX(Math.PI / 2);
  const pin1 = new THREE.Mesh(pinGeo, mats.secondary);
  pin1.position.set(tgStartX + 0.04, 0.03, 0);
  g.add(pin1);

  const pin2 = new THREE.Mesh(pinGeo, mats.secondary);
  pin2.position.set(backX + 0.12, 0.01, 0);
  g.add(pin2);

  // 6. Variant-specific or custom flared competition magwell collar
  if (
    forceFlaredMagwell ||
    variant === 'frame-alloy-match' ||
    variant === 'frame-stippled-ergo'
  ) {
    const isCompetitionFlared = forceFlaredMagwell || variant === 'frame-alloy-match';
    const mwW = gD + (isCompetitionFlared ? 0.22 : 0.08);
    const mwD = dim.gripWidth + (isCompetitionFlared ? 0.18 : 0.06);
    const mwH = isCompetitionFlared ? 0.145 : 0.12;
    const mwGeo = createExtrudedRoundedRect(mwW, mwH, mwD, 0.042, 0.018);
    const mwMesh = new THREE.Mesh(
      mwGeo,
      isCompetitionFlared ? mats.secondary : frameMat
    );
    mwMesh.position.set(backX - gH * tanA + gD * 0.5, -gH - 0.045, 0);
    mwMesh.rotation.z = -0.07;
    g.add(mwMesh);

    if (forceFlaredMagwell) {
      // Lower beveled competition reload funnel lip
      const lipGeo = createExtrudedRoundedRect(mwW + 0.07, 0.05, mwD + 0.07, 0.03, 0.012);
      const lipMesh = new THREE.Mesh(lipGeo, mats.secondary);
      lipMesh.position.set(backX - gH * tanA + gD * 0.49, -gH - 0.11, 0);
      lipMesh.rotation.z = -0.07;
      g.add(lipMesh);
    }
  }

  // 7. Non-tubular upper chassis mechanical details (exposed during slide-lock chamber check)
  if (!dim.isTubularReceiver) {
    // Recoil guide rod & captured spring coils projecting beneath the exposed barrel
    const rodStartX = 0.04;
    const rodEndX = dim.slideLength * 0.485;
    const rodLen = Math.max(0.4, rodEndX - rodStartX);
    const rodY = 0.14 + dim.slideHeight * 0.23;
    const rodRadius = dim.barrelRadius * 0.44;

    const rodGeo = new THREE.CylinderGeometry(rodRadius, rodRadius, rodLen, 16);
    rodGeo.rotateZ(Math.PI / 2);
    const rodMesh = new THREE.Mesh(rodGeo, mats.secondary);
    rodMesh.position.set(rodStartX + rodLen * 0.5, rodY, 0);
    g.add(rodMesh);

    // Captive guide rod tip cap
    const capGeo = new THREE.CylinderGeometry(rodRadius * 1.25, rodRadius * 1.25, 0.04, 16);
    capGeo.rotateZ(Math.PI / 2);
    const capMesh = new THREE.Mesh(capGeo, mats.secondary);
    capMesh.position.set(rodEndX, rodY, 0);
    g.add(capMesh);

    // Recoil spring coil accents along the forward guide rod
    const coilCount = 7;
    const coilGeo = new THREE.TorusGeometry(rodRadius * 1.32, 0.011, 8, 18);
    coilGeo.rotateY(Math.PI / 2);
    for (let i = 0; i < coilCount; i++) {
      const coil = new THREE.Mesh(coilGeo, mats.secondary);
      const t = (i + 0.6) / (coilCount + 0.5);
      coil.position.set(rodStartX + 0.08 + t * (rodLen - 0.16), rodY, 0);
      g.add(coil);
    }

    // Recessed chamber breech bay & angled feed ramp (visible when slide locks open)
    const bayGeo = createExtrudedRoundedRect(0.44, 0.09, dim.slideWidth * 0.66, 0.014, 0.004);
    const bayMesh = new THREE.Mesh(bayGeo, mats.grip);
    bayMesh.position.set(-0.18, 0.145, 0);
    g.add(bayMesh);

    const rampGeo = new THREE.BoxGeometry(0.18, 0.025, dim.slideWidth * 0.44);
    const rampMesh = new THREE.Mesh(rampGeo, mats.secondary);
    rampMesh.position.set(-0.14, 0.19, 0);
    rampMesh.rotation.z = 0.56;
    g.add(rampMesh);

    // Articulated left-side slide-stop lock lever (pivots upward when slide locks back)
    const slideStopPivot = new THREE.Group();
    slideStopPivot.name = 'slide-stop-pivot';
    slideStopPivot.position.set(tgStartX + 0.04, 0.085, -(dim.slideWidth * 0.5 + 0.012));

    const leverBar = new THREE.Mesh(
      createExtrudedRoundedRect(0.26, 0.052, 0.028, 0.012, 0.005),
      mats.secondary
    );
    leverBar.position.set(-0.04, 0.01, 0);
    slideStopPivot.add(leverBar);

    const leverThumb = new THREE.Mesh(
      createExtrudedRoundedRect(0.085, 0.068, 0.044, 0.012, 0.006),
      mats.secondary
    );
    leverThumb.position.set(-0.14, 0.005, -0.008);
    slideStopPivot.add(leverThumb);

    const leverLug = new THREE.Mesh(
      createExtrudedRoundedRect(0.06, 0.05, 0.032, 0.008, 0.004),
      mats.secondary
    );
    leverLug.position.set(0.08, 0.025, 0.004);
    slideStopPivot.add(leverLug);

    g.add(slideStopPivot);
    g.userData.slideStopPivot = slideStopPivot;
  }

  tagSlot(g, 'FRAME');
  return g;
}

function buildSlideGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('SLIDE');
  const slideY = 0.14 + dim.slideHeight / 2;

  if (dim.isTubularReceiver) {
    // Precision cylindrical rimfire sporting upper receiver (fixed housing)
    const recGeo = new THREE.CylinderGeometry(
      dim.slideWidth * 0.46,
      dim.slideWidth * 0.46,
      dim.slideLength,
      28
    );
    recGeo.rotateZ(Math.PI / 2);
    const recMesh = new THREE.Mesh(recGeo, mats.primary);
    recMesh.position.set(-0.22, slideY, 0);
    g.add(recMesh);

    // Side ejection port recess cutout (dark interior opening exposed when bolt locks back)
    const portRecessGeo = createExtrudedRoundedRect(0.48, 0.15, 0.05, 0.02, 0.005);
    const portRecess = new THREE.Mesh(portRecessGeo, mats.grip);
    portRecess.position.set(-0.08, slideY + 0.02, dim.slideWidth * 0.415);
    g.add(portRecess);

    // Reciprocating inner bolt & rear bolt ears subgroup for slide-lock chamber check
    const boltSubgroup = new THREE.Group();
    boltSubgroup.name = 'rimfire-bolt-subgroup';

    const boltCoreGeo = new THREE.CylinderGeometry(
      dim.slideWidth * 0.36,
      dim.slideWidth * 0.36,
      dim.slideLength * 0.62,
      20
    );
    boltCoreGeo.rotateZ(Math.PI / 2);
    const boltCore = new THREE.Mesh(boltCoreGeo, mats.secondary);
    boltCore.position.set(-0.22 - dim.slideLength * 0.16, slideY, 0.028);
    boltSubgroup.add(boltCore);

    // Rear cylindrical bolt ears
    const earGeo = createExtrudedRoundedRect(0.24, 0.18, dim.slideWidth + 0.14, 0.04, 0.014);
    const earMesh = new THREE.Mesh(earGeo, mats.secondary);
    earMesh.position.set(-0.22 - dim.slideLength / 2 - 0.06, slideY, 0);
    boltSubgroup.add(earMesh);

    g.add(boltSubgroup);
    g.userData.boltSubgroup = boltSubgroup;

    tagSlot(g, 'SLIDE');
    return g;
  }

  // Sculpted chamfered slide cross-section (beveled top crown) split cleanly around ejection port
  const hw = dim.slideWidth / 2;
  const hh = dim.slideHeight / 2;
  const ch = 0.065; // Top chamfer
  const cross = new THREE.Shape();
  cross.moveTo(-hw, -hh);
  cross.lineTo(hw, -hh);
  cross.lineTo(hw, hh - ch);
  cross.lineTo(hw - ch, hh);
  cross.lineTo(-hw + ch, hh);
  cross.lineTo(-hw, hh - ch);
  cross.closePath();

  const makeSlideSegment = (segLen: number, centerX: number) => {
    const segGeo = new THREE.ExtrudeGeometry(cross, {
      depth: Math.max(0.08, segLen - 0.03),
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.01,
      bevelSegments: 3,
    });
    // Extrude builds along +Z; rotate so length runs along +X
    segGeo.rotateY(Math.PI / 2);
    segGeo.center();
    const mesh = new THREE.Mesh(segGeo, mats.primary);
    mesh.position.set(centerX, slideY, 0);
    return mesh;
  };

  const halfL = dim.slideLength / 2;
  const portLen = Math.min(0.44, dim.slideLength * 0.2);
  const portCenterX = dim.slideLength * 0.05;
  const portMinX = portCenterX - portLen / 2;
  const portMaxX = portCenterX + portLen / 2;

  // Front slide section ahead of ejection port
  const frontLen = Math.max(0.35, halfL - portMaxX);
  g.add(makeSlideSegment(frontLen, portMaxX + frontLen / 2));

  // Rear slide section behind ejection port
  const rearLen = Math.max(0.45, portMinX + halfL);
  g.add(makeSlideSegment(rearLen, -halfL + rearLen / 2));

  // Continuous left-side spine wall spanning the ejection port (-Z side)
  const leftWallThick = dim.slideWidth * 0.22;
  const leftBridgeGeo = createExtrudedRoundedRect(
    portLen + 0.06,
    dim.slideHeight - 0.012,
    leftWallThick,
    0.018,
    0.008
  );
  const leftBridge = new THREE.Mesh(leftBridgeGeo, mats.primary);
  leftBridge.position.set(portCenterX, slideY - 0.004, -hw + leftWallThick / 2);
  g.add(leftBridge);

  // Lower right rail lip under the ejection port (+Z side)
  const rightLipH = dim.slideHeight * 0.32;
  const rightLipThick = dim.slideWidth * 0.16;
  const rightLipGeo = createExtrudedRoundedRect(
    portLen + 0.06,
    rightLipH,
    rightLipThick,
    0.012,
    0.006
  );
  const rightLip = new THREE.Mesh(rightLipGeo, mats.primary);
  rightLip.position.set(portCenterX, slideY - hh + rightLipH / 2, hw - rightLipThick / 2);
  g.add(rightLip);

  // Subtle extractor claw detail on right side behind ejection port
  const extractorGeo = createExtrudedRoundedRect(0.24, 0.06, 0.025, 0.01, 0.004);
  const extractorMesh = new THREE.Mesh(extractorGeo, mats.secondary);
  extractorMesh.position.set(portMinX - 0.12, slideY + 0.03, hw + 0.003);
  g.add(extractorMesh);

  // Machined slide-stop notch accent on lower-left rail (-Z)
  const notchGeo = new THREE.BoxGeometry(0.085, 0.055, 0.024);
  const notchMesh = new THREE.Mesh(notchGeo, mats.grip);
  notchMesh.position.set(portMinX - 0.04, slideY - hh + 0.03, -hw - 0.002);
  g.add(notchMesh);

  // Rear cocking serration ribs (both sides)
  const serrationCount = variant === 'slide-aero-serrated' ? 7 : 5;
  const ribGeo = new THREE.BoxGeometry(0.028, dim.slideHeight * 0.72, dim.slideWidth + 0.022);
  for (let i = 0; i < serrationCount; i++) {
    const rib = new THREE.Mesh(ribGeo, mats.secondary);
    const xPos = -dim.slideLength * 0.42 + i * 0.062;
    rib.position.set(xPos, slideY - 0.01, 0);
    if (variant === 'slide-aero-serrated') {
      rib.rotation.z = -0.18;
    }
    g.add(rib);
  }

  // Front serrations or side lightening window cutouts (cosmetic recessed pockets)
  if (variant === 'slide-window-pro' || variant === 'slide-aero-serrated') {
    for (let i = 0; i < 4; i++) {
      const frontRib = new THREE.Mesh(ribGeo, mats.secondary);
      const xPos = dim.slideLength * 0.28 + i * 0.056;
      frontRib.position.set(xPos, slideY - 0.01, 0);
      if (variant === 'slide-aero-serrated') {
        frontRib.rotation.z = -0.18;
      }
      g.add(frontRib);
    }

    // Recessed window bevel accents on forward flanks & top crown (ahead of ejection port)
    const winX = portMaxX + frontLen * 0.42;
    const winGeo = createExtrudedRoundedRect(
      Math.min(0.32, frontLen * 0.46),
      0.11,
      dim.slideWidth + 0.026,
      0.03,
      0.008
    );
    const winMesh = new THREE.Mesh(winGeo, mats.secondary);
    winMesh.position.set(winX, slideY + 0.02, 0);
    g.add(winMesh);

    // Top lightening pocket
    const topPocketGeo = createExtrudedRoundedRect(
      Math.min(0.36, frontLen * 0.5),
      0.025,
      dim.slideWidth * 0.46,
      0.02,
      0.005
    );
    const topPocket = new THREE.Mesh(topPocketGeo, mats.secondary);
    topPocket.position.set(winX, slideY + hh + 0.006, 0);
    g.add(topPocket);
  }

  // Rear slide backplate
  const backGeo = createExtrudedRoundedRect(0.03, dim.slideHeight * 0.84, dim.slideWidth * 0.82, 0.02, 0.005);
  const backMesh = new THREE.Mesh(backGeo, mats.secondary);
  backMesh.position.set(-dim.slideLength / 2 - 0.01, slideY, 0);
  g.add(backMesh);

  tagSlot(g, 'SLIDE');
  return g;
}

function attachSlideLaserEngraving(
  slideGroup: THREE.Group,
  dim: PlatformDimensions,
  text: string,
  fontStyle: 'sans' | 'serif' | 'mono'
): void {
  const clean = text.trim().slice(0, 22);
  if (!clean || dim.isTubularReceiver) return;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const fontFamily =
    fontStyle === 'serif'
      ? 'Georgia, "Times New Roman", serif'
      : fontStyle === 'mono'
        ? '"JetBrains Mono", ui-monospace, monospace'
        : 'Inter, system-ui, sans-serif';

  ctx.font = `700 40px ${fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Etched dark recessed shadow + satin laser-ablated metallic highlight
  ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.fillText(clean.toUpperCase(), canvas.width / 2 + 1.5, canvas.height / 2 + 1.5);
  ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
  ctx.fillText(clean.toUpperCase(), canvas.width / 2, canvas.height / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.35,
    metalness: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const planeW = Math.min(dim.slideLength * 0.44, 0.95);
  const planeH = dim.slideHeight * 0.38;
  const planeGeo = new THREE.PlaneGeometry(planeW, planeH);
  const slideY = 0.14 + dim.slideHeight * 0.52;
  const xPos = -dim.slideLength * 0.04;
  const zOffset = dim.slideWidth * 0.5 + 0.015;

  const leftDecal = new THREE.Mesh(planeGeo, mat);
  leftDecal.position.set(xPos, slideY, zOffset);
  leftDecal.userData = { slot: 'SLIDE', skipXrayEdge: true };
  leftDecal.castShadow = false;

  const rightDecal = new THREE.Mesh(planeGeo, mat);
  rightDecal.position.set(xPos, slideY, -zOffset);
  rightDecal.rotation.y = Math.PI;
  rightDecal.userData = { slot: 'SLIDE', skipXrayEdge: true };
  rightDecal.castShadow = false;

  slideGroup.add(leftDecal, rightDecal);
}

function buildBarrelGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('BARREL');
  const barrelY = 0.14 + dim.slideHeight * 0.56;

  const extraLength =
    variant === 'barrel-threaded-pro' ? 0.34 : variant === 'barrel-fluted-match' ? 0.08 : 0.03;
  const totalLen = dim.barrelLength + extraLength;
  const r = dim.barrelRadius;

  // Main cylindrical precision lathe barrel profile with stepped crown
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(r * 0.62, 0),
    new THREE.Vector2(r * 1.16, 0),
    new THREE.Vector2(r * 1.16, totalLen * 0.24),
    new THREE.Vector2(r, totalLen * 0.26),
    new THREE.Vector2(r, totalLen - 0.08),
    new THREE.Vector2(r * 0.88, totalLen),
    new THREE.Vector2(r * 0.56, totalLen),
    new THREE.Vector2(r * 0.56, totalLen - 0.12),
  ];
  const latheGeo = new THREE.LatheGeometry(pts, 28);
  latheGeo.rotateZ(-Math.PI / 2);

  const startX = dim.isTubularReceiver ? -0.22 + dim.slideLength * 0.1 : -dim.slideLength * 0.42;
  const barrelMesh = new THREE.Mesh(latheGeo, mats.primary);
  barrelMesh.position.set(startX, barrelY, 0);
  g.add(barrelMesh);

  // Exposed chamber hood block aligned cleanly with the machined slide ejection port
  if (!dim.isTubularReceiver) {
    const portLen = Math.min(0.44, dim.slideLength * 0.2);
    const portCenterX = dim.slideLength * 0.05;
    const hoodLen = portLen - 0.024;
    const hoodGeo = createExtrudedRoundedRect(hoodLen, 0.185, dim.slideWidth * 0.68, 0.02, 0.008);
    const hoodMesh = new THREE.Mesh(hoodGeo, mats.primary);
    hoodMesh.position.set(portCenterX, barrelY + 0.068, 0);
    g.add(hoodMesh);

    // Dark recessed empty chamber throat opening at the rear breech face (revealed during chamber check)
    const throatGeo = new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.05, 18);
    throatGeo.rotateZ(Math.PI / 2);
    const throatMesh = new THREE.Mesh(throatGeo, mats.grip);
    throatMesh.position.set(portCenterX - hoodLen * 0.5 - 0.012, barrelY + 0.005, 0);
    g.add(throatMesh);

    // Subtle machined lower locking lug beneath chamber hood
    const lugGeo = createExtrudedRoundedRect(0.24, 0.11, dim.slideWidth * 0.42, 0.012, 0.005);
    const lugMesh = new THREE.Mesh(lugGeo, mats.secondary);
    lugMesh.position.set(portCenterX - 0.02, barrelY - 0.085, 0);
    g.add(lugMesh);
  }

  // Fluting accent ridges for fluted/threaded match barrels
  if (variant === 'barrel-fluted-match' || variant === 'barrel-threaded-pro') {
    const fluteCount = 6;
    const fluteLen = dim.isTubularReceiver ? totalLen * 0.62 : totalLen * 0.48;
    const fluteGeo = new THREE.CylinderGeometry(r * 0.16, r * 0.16, fluteLen, 8);
    fluteGeo.rotateZ(Math.PI / 2);

    for (let i = 0; i < fluteCount; i++) {
      const angle = (i / fluteCount) * Math.PI * 2;
      const flute = new THREE.Mesh(fluteGeo, mats.secondary);
      flute.position.set(
        startX + totalLen * 0.58,
        barrelY + Math.cos(angle) * (r * 0.94),
        Math.sin(angle) * (r * 0.94)
      );
      g.add(flute);
    }
  }

  // Machined forward collar rings on threaded pro barrel
  if (variant === 'barrel-threaded-pro') {
    const ringGeo = new THREE.TorusGeometry(r * 0.95, 0.011, 8, 20);
    ringGeo.rotateY(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(ringGeo, mats.primary);
      ring.position.set(startX + totalLen - 0.18 + i * 0.042, barrelY, 0);
      g.add(ring);
    }
  }

  tagSlot(g, 'BARREL');
  return g;
}

function buildMuzzleGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  barrelVariant: GeometryVariant | null,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('MUZZLE');
  const barrelY = 0.14 + dim.slideHeight * 0.56;
  const extraB = barrelVariant === 'barrel-threaded-pro' ? 0.24 : 0.04;
  const startX = dim.isTubularReceiver
    ? -0.22 + dim.slideLength * 0.1 + dim.barrelLength + extraB
    : dim.slideLength * 0.5 + extraB;

  if (variant === 'muzzle-thread-protector') {
    const capGeo = new THREE.CylinderGeometry(
      dim.barrelRadius * 1.18,
      dim.barrelRadius * 1.18,
      0.22,
      20
    );
    capGeo.rotateZ(Math.PI / 2);
    const cap = new THREE.Mesh(capGeo, mats.primary);
    cap.position.set(startX + 0.08, barrelY, 0);
    g.add(cap);

    const ringGeo = new THREE.CylinderGeometry(
      dim.barrelRadius * 1.24,
      dim.barrelRadius * 1.24,
      0.1,
      12
    );
    ringGeo.rotateZ(Math.PI / 2);
    const knurl = new THREE.Mesh(ringGeo, mats.secondary);
    knurl.position.set(startX + 0.08, barrelY, 0);
    g.add(knurl);
  } else if (variant === 'muzzle-dual-comp') {
    // Sculpted angular billet dual-port compensator
    const compLen = 0.44;
    const compH = dim.slideHeight * 0.92;
    const compW = dim.slideWidth * 0.94;
    const bodyGeo = createExtrudedRoundedRect(compLen, compH, compW, 0.04, 0.018);
    const body = new THREE.Mesh(bodyGeo, mats.primary);
    body.position.set(startX + compLen * 0.5 - 0.02, 0.14 + dim.slideHeight * 0.5, 0);
    g.add(body);

    // Top dual port vents
    const portGeo = createExtrudedRoundedRect(0.11, 0.04, compW * 0.62, 0.015, 0.005);
    const p1 = new THREE.Mesh(portGeo, mats.secondary);
    p1.position.set(startX + 0.13, 0.14 + dim.slideHeight * 0.96, 0);
    const p2 = new THREE.Mesh(portGeo, mats.secondary);
    p2.position.set(startX + 0.29, 0.14 + dim.slideHeight * 0.96, 0);
    g.add(p1, p2);

    // Side chamfer ports
    const sidePortGeo = createExtrudedRoundedRect(0.14, 0.11, compW + 0.014, 0.02, 0.004);
    const sp = new THREE.Mesh(sidePortGeo, mats.secondary);
    sp.position.set(startX + 0.22, barrelY, 0);
    g.add(sp);
  } else {
    // Linear fluted cylindrical match shroud
    const len = 0.56;
    const r = dim.barrelRadius * 1.48;
    const shroudGeo = new THREE.CylinderGeometry(r * 0.92, r, len, 24);
    shroudGeo.rotateZ(Math.PI / 2);
    const shroud = new THREE.Mesh(shroudGeo, mats.primary);
    shroud.position.set(startX + len * 0.48, barrelY, 0);
    g.add(shroud);

    // Crown flutes
    const slotGeo = new THREE.BoxGeometry(len * 0.65, 0.032, r * 2.04);
    for (let i = 0; i < 3; i++) {
      const slot = new THREE.Mesh(slotGeo, mats.secondary);
      slot.position.set(startX + len * 0.52, barrelY, 0);
      slot.rotation.x = (i * Math.PI) / 3;
      g.add(slot);
    }
  }

  // Machined internal baffle cross-section stack (revealed in X-Ray diagnostic mode)
  if (variant === 'muzzle-linear-brake' || variant === 'muzzle-dual-comp') {
    const bafflesGroup = new THREE.Group();
    bafflesGroup.name = 'suppressor-baffles';
    bafflesGroup.visible = false;
    const baffleMat = new THREE.MeshStandardMaterial({
      color: '#F59E0B',
      emissive: '#D97706',
      emissiveIntensity: 0.45,
      metalness: 0.78,
      roughness: 0.28,
      side: THREE.DoubleSide,
    });
    const count = variant === 'muzzle-linear-brake' ? 5 : 3;
    const spacing = variant === 'muzzle-linear-brake' ? 0.095 : 0.11;
    const baffleR = dim.barrelRadius * (variant === 'muzzle-linear-brake' ? 1.24 : 1.05);

    for (let i = 0; i < count; i++) {
      const coneGeo = new THREE.ConeGeometry(baffleR, 0.075, 18, 1, true);
      coneGeo.rotateZ(Math.PI / 2);
      const cone = new THREE.Mesh(coneGeo, baffleMat);
      cone.position.set(startX + 0.1 + i * spacing, barrelY, 0);
      cone.userData = { slot: 'MUZZLE', skipXrayEdge: true };
      bafflesGroup.add(cone);

      const spacerGeo = new THREE.CylinderGeometry(
        baffleR * 0.98,
        baffleR * 0.98,
        0.022,
        18,
        1,
        true
      );
      spacerGeo.rotateZ(Math.PI / 2);
      const spacer = new THREE.Mesh(spacerGeo, baffleMat);
      spacer.position.set(startX + 0.07 + i * spacing, barrelY, 0);
      spacer.userData = { slot: 'MUZZLE', skipXrayEdge: true };
      bafflesGroup.add(spacer);
    }

    g.userData.suppressorBafflesGroup = bafflesGroup;
    g.add(bafflesGroup);
  }

  tagSlot(g, 'MUZZLE');
  return g;
}

function buildOpticGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('OPTIC');
  const topY = 0.14 + dim.slideHeight;
  const lensMat = pool.getLensMaterial();
  const dotMat = pool.getAccentDotMaterial();

  if (variant === 'optic-iron-sights') {
    // Rear notched dovetail blade
    const rearBase = new THREE.Mesh(
      createExtrudedRoundedRect(0.14, 0.07, dim.slideWidth * 0.72, 0.015, 0.005),
      mats.primary
    );
    rearBase.position.set(-dim.slideLength * 0.38, topY + 0.035, 0);
    g.add(rearBase);

    const rearLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.065), mats.primary);
    rearLeft.position.set(-dim.slideLength * 0.39, topY + 0.085, -0.07);
    const rearRight = rearLeft.clone();
    rearRight.position.z = 0.07;
    g.add(rearLeft, rearRight);

    // Front fiber blade
    const frontX = dim.isTubularReceiver
      ? -0.22 + dim.slideLength * 0.1 + dim.barrelLength - 0.18
      : dim.slideLength * 0.43;
    const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.095, 0.045), mats.primary);
    frontPost.position.set(frontX, topY + 0.045, 0);
    g.add(frontPost);

    const fiber = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), dotMat);
    fiber.position.set(frontX - 0.052, topY + 0.075, 0);
    g.add(fiber);
  } else if (variant === 'optic-micro-reflex') {
    const ox = -dim.slideLength * 0.18;
    const base = new THREE.Mesh(
      createExtrudedRoundedRect(0.54, 0.075, dim.slideWidth * 0.88, 0.02, 0.006),
      mats.primary
    );
    base.position.set(ox, topY + 0.04, 0);
    g.add(base);

    // Sculpted curved hood arch
    const hoodW = dim.slideWidth * 0.86;
    const hoodH = 0.28;
    const hoodOuter = new THREE.Shape();
    hoodOuter.moveTo(-hoodW / 2, 0);
    hoodOuter.lineTo(hoodW / 2, 0);
    hoodOuter.lineTo(hoodW / 2, hoodH * 0.72);
    hoodOuter.quadraticCurveTo(hoodW / 2, hoodH, 0, hoodH);
    hoodOuter.quadraticCurveTo(-hoodW / 2, hoodH, -hoodW / 2, hoodH * 0.72);
    hoodOuter.closePath();

    const hoodHole = new THREE.Path();
    const iw = hoodW * 0.78;
    const ih = hoodH * 0.78;
    hoodHole.moveTo(-iw / 2, 0.03);
    hoodHole.lineTo(iw / 2, 0.03);
    hoodHole.lineTo(iw / 2, ih * 0.72);
    hoodHole.quadraticCurveTo(iw / 2, ih, 0, ih);
    hoodHole.quadraticCurveTo(-iw / 2, ih, -iw / 2, ih * 0.72);
    hoodHole.closePath();
    hoodOuter.holes.push(hoodHole);

    const hoodGeo = new THREE.ExtrudeGeometry(hoodOuter, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    hoodGeo.rotateY(Math.PI / 2);
    hoodGeo.translate(ox + 0.08, topY + 0.06, 0);
    const hood = new THREE.Mesh(hoodGeo, mats.primary);
    g.add(hood);

    // Multi-coated optical lens pane
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.018, ih * 0.86, iw * 0.94), lensMat);
    lens.position.set(ox + 0.14, topY + 0.06 + ih * 0.5, 0);
    g.add(lens);

    // Subtle emitter dot
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 10), dotMat);
    dot.position.set(ox + 0.14, topY + 0.06 + ih * 0.52, 0);
    g.add(dot);

    // Side elevation adjustment dial
    const dialGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 14);
    dialGeo.rotateX(Math.PI / 2);
    const dial = new THREE.Mesh(dialGeo, mats.secondary);
    dial.position.set(ox - 0.06, topY + 0.055, hoodW * 0.46);
    g.add(dial);
  } else {
    // Enclosed box-profile match competition optic
    const ox = -dim.slideLength * 0.12;
    const len = 0.64;
    const h = 0.34;
    const w = dim.slideWidth * 0.96;

    const mount = new THREE.Mesh(
      createExtrudedRoundedRect(len * 0.88, 0.07, w * 0.88, 0.018, 0.006),
      mats.secondary
    );
    mount.position.set(ox, topY + 0.035, 0);
    g.add(mount);

    // Hollowed box shell
    const boxOuter = new THREE.Shape();
    boxOuter.moveTo(-w / 2, -h / 2);
    boxOuter.lineTo(w / 2, -h / 2);
    boxOuter.lineTo(w / 2, h / 2);
    boxOuter.lineTo(-w / 2, h / 2);
    boxOuter.closePath();

    const boxHole = new THREE.Path();
    const iw = w * 0.74;
    const ih = h * 0.72;
    boxHole.moveTo(-iw / 2, -ih / 2);
    boxHole.lineTo(iw / 2, -ih / 2);
    boxHole.lineTo(iw / 2, ih / 2);
    boxHole.lineTo(-iw / 2, ih / 2);
    boxHole.closePath();
    boxOuter.holes.push(boxHole);

    const shellGeo = new THREE.ExtrudeGeometry(boxOuter, {
      depth: len,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.014,
      bevelSegments: 3,
    });
    shellGeo.rotateY(Math.PI / 2);
    shellGeo.center();
    const shell = new THREE.Mesh(shellGeo, mats.primary);
    shell.position.set(ox, topY + 0.06 + h / 2, 0);
    g.add(shell);

    // Front & rear optical lenses
    const lensFront = new THREE.Mesh(new THREE.BoxGeometry(0.016, ih, iw), lensMat);
    lensFront.position.set(ox + len * 0.44, topY + 0.06 + h / 2, 0);
    const lensRear = lensFront.clone();
    lensRear.position.x = ox - len * 0.44;
    g.add(lensFront, lensRear);

    // Top turret cap
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16), mats.secondary);
    turret.position.set(ox + 0.05, topY + 0.07 + h, 0);
    g.add(turret);
  }

  tagSlot(g, 'OPTIC');
  return g;
}

function buildRailGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('RAIL');
  const railX = dim.slideLength * 0.24;
  const railY = -0.11;

  if (variant === 'rail-flush') {
    // Integrated under-dustcover 3-slot notches
    const bar = new THREE.Mesh(
      createExtrudedRoundedRect(dim.railLength, 0.055, dim.slideWidth * 0.72, 0.01, 0.005),
      mats.secondary
    );
    bar.position.set(railX, railY, 0);
    g.add(bar);

    for (let i = 0; i < 3; i++) {
      const lug = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.032, dim.slideWidth * 0.76),
        mats.primary
      );
      lug.position.set(railX - dim.railLength * 0.3 + i * (dim.railLength * 0.3), railY - 0.02, 0);
      g.add(lug);
    }
  } else if (variant === 'rail-picatinny-ext') {
    const rLen = dim.railLength + 0.24;
    const yPos = dim.isTubularReceiver ? 0.14 + dim.slideHeight + 0.01 : railY - 0.01;
    const xPos = dim.isTubularReceiver ? -0.1 : railX + 0.04;
    const bar = new THREE.Mesh(
      createExtrudedRoundedRect(rLen, 0.065, dim.slideWidth * 0.78, 0.012, 0.006),
      mats.primary
    );
    bar.position.set(xPos, yPos, 0);
    g.add(bar);

    const slots = 6;
    for (let i = 0; i < slots; i++) {
      const lug = new THREE.Mesh(
        new THREE.BoxGeometry(0.058, 0.036, dim.slideWidth * 0.82),
        mats.secondary
      );
      lug.position.set(
        xPos - rLen * 0.4 + (i / (slots - 1)) * rLen * 0.8,
        yPos + (dim.isTubularReceiver ? 0.03 : -0.028),
        0
      );
      g.add(lug);
    }
  } else {
    // Tungsten balance forward rail weight block
    const len = dim.railLength + 0.18;
    const block = new THREE.Mesh(
      createExtrudedRoundedRect(len, 0.16, dim.slideWidth * 0.92, 0.028, 0.014),
      mats.primary
    );
    block.position.set(railX + 0.08, railY - 0.05, 0);
    g.add(block);

    const accent = new THREE.Mesh(
      createExtrudedRoundedRect(len * 0.72, 0.05, dim.slideWidth * 0.96, 0.01, 0.004),
      mats.secondary
    );
    accent.position.set(railX + 0.08, railY - 0.05, 0);
    g.add(accent);
  }

  tagSlot(g, 'RAIL');
  return g;
}

function buildMagGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('MAG');
  const gH = dim.gripHeight;
  const gD = dim.gripDepth;
  const tanA = Math.tan(dim.gripAngle);
  const backX = -dim.slideLength * 0.44;
  const baseX = backX - gH * tanA + gD * 0.5;
  const baseY = -gH - 0.06;

  // Inner metallic magazine body sleeve (visible when magazine drops or in exploded/X-Ray views)
  const sleeveGeo = createExtrudedRoundedRect(gD * 0.74, gH * 0.92, dim.gripWidth * 0.68, 0.02, 0.006);
  const sleeve = new THREE.Mesh(sleeveGeo, mats.secondary);
  sleeve.position.set(baseX + gH * 0.45 * tanA, baseY + gH * 0.47, 0);
  sleeve.rotation.z = -dim.gripAngle;
  g.add(sleeve);

  // Witness-hole round indicator dots on side of magazine body
  const witnessDotMat = new THREE.MeshStandardMaterial({
    color: '#D4AF37',
    metalness: 0.88,
    roughness: 0.24,
  });
  for (let i = 0; i < 3; i++) {
    const t = 0.25 + i * 0.24;
    const dotGeo = new THREE.CylinderGeometry(0.018, 0.018, dim.gripWidth * 0.71, 10);
    dotGeo.rotateX(Math.PI / 2);
    const dot = new THREE.Mesh(dotGeo, witnessDotMat);
    dot.position.set(baseX + gH * t * tanA, baseY + gH * t, 0);
    dot.userData = { slot: 'MAG', skipXrayEdge: true };
    g.add(dot);
  }

  // Visible brass dummy top cartridge seated under magazine feed lips (revealed on Mag Drop)
  const topX = baseX + gH * 0.92 * tanA;
  const topY = baseY + gH * 0.94;
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#D4AF37',
    metalness: 0.92,
    roughness: 0.2,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: '#B87333',
    metalness: 0.88,
    roughness: 0.24,
  });
  const caseGeo = new THREE.CylinderGeometry(0.044, 0.046, 0.22, 14);
  caseGeo.rotateZ(Math.PI / 2);
  const brassCase = new THREE.Mesh(caseGeo, brassMat);
  brassCase.position.set(topX - 0.02, topY + 0.02, 0);
  brassCase.rotation.z = 0.08;
  brassCase.userData = { slot: 'MAG', skipXrayEdge: true };

  const noseGeo = new THREE.SphereGeometry(0.043, 14, 12);
  noseGeo.scale(1.65, 0.96, 0.96);
  const copperNose = new THREE.Mesh(noseGeo, copperMat);
  copperNose.position.set(topX + 0.1, topY + 0.03, 0);
  copperNose.rotation.z = 0.08;
  copperNose.userData = { slot: 'MAG', skipXrayEdge: true };

  g.add(brassCase, copperNose);

  const extHeight =
    variant === 'mag-plus5-comp' ? 0.36 : variant === 'mag-plus2-billet' ? 0.2 : 0.085;
  const padGeo = createExtrudedRoundedRect(
    gD + (variant === 'mag-flush' ? 0.02 : 0.07),
    extHeight,
    dim.gripWidth + (variant === 'mag-flush' ? 0.01 : 0.06),
    0.032,
    0.014
  );
  const pad = new THREE.Mesh(padGeo, mats.primary);
  pad.position.set(baseX - extHeight * 0.32 * tanA, baseY - extHeight * 0.48, 0);
  pad.rotation.z = -0.07;
  g.add(pad);

  if (variant === 'mag-plus5-comp' || variant === 'mag-plus2-billet') {
    // Side lightening index grooves
    const groove = new THREE.Mesh(
      createExtrudedRoundedRect(gD * 0.66, extHeight * 0.38, dim.gripWidth + 0.072, 0.012, 0.004),
      mats.secondary
    );
    groove.position.copy(pad.position);
    groove.rotation.copy(pad.rotation);
    g.add(groove);
  }

  tagSlot(g, 'MAG');
  return g;
}

function buildTriggerGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('TRIGGER');
  const backX = -dim.slideLength * 0.44;
  const tgStartX = backX + dim.gripDepth + 0.06;
  const tx = tgStartX + 0.25;
  const ty = -0.17;

  if (variant === 'trigger-curved') {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(tx + 0.03, ty + 0.08, 0),
      new THREE.Vector3(tx - 0.05, ty - 0.02, 0),
      new THREE.Vector3(tx + 0.03, ty - 0.12, 0)
    );
    const tubeGeo = new THREE.TubeGeometry(curve, 14, 0.028, 10, false);
    const mesh = new THREE.Mesh(tubeGeo, mats.primary);
    mesh.scale.set(1, 1, 1.35);
    g.add(mesh);
  } else if (variant === 'trigger-flat-match') {
    const blade = new THREE.Mesh(
      createExtrudedRoundedRect(0.055, 0.22, 0.085, 0.012, 0.008),
      mats.primary
    );
    blade.position.set(tx, ty - 0.015, 0);
    blade.rotation.z = 0.08;
    g.add(blade);

    // Center safety blade accent
    const safety = new THREE.Mesh(
      createExtrudedRoundedRect(0.035, 0.14, 0.032, 0.006, 0.003),
      mats.secondary
    );
    safety.position.set(tx + 0.026, ty - 0.02, 0);
    safety.rotation.z = 0.08;
    g.add(safety);
  } else {
    // Skeletonized competition shoe with lower toe stop
    const topBar = new THREE.Mesh(
      createExtrudedRoundedRect(0.06, 0.06, 0.09, 0.01, 0.006),
      mats.primary
    );
    topBar.position.set(tx, ty + 0.06, 0);
    const botBar = new THREE.Mesh(
      createExtrudedRoundedRect(0.085, 0.055, 0.095, 0.01, 0.006),
      mats.primary
    );
    botBar.position.set(tx + 0.015, ty - 0.1, 0);

    const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.024), mats.primary);
    strutL.position.set(tx, ty - 0.02, -0.028);
    const strutR = strutL.clone();
    strutR.position.z = 0.028;

    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.12, 0.026), mats.secondary);
    accent.position.set(tx + 0.018, ty - 0.02, 0);

    g.add(topBar, botBar, strutL, strutR, accent);
  }

  tagSlot(g, 'TRIGGER');
  return g;
}

function buildAccessoryGroup(
  dim: PlatformDimensions,
  variant: GeometryVariant,
  pool: StudioMaterialPool
): THREE.Group {
  const g = new THREE.Group();
  const mats = pool.getSlotMaterials('ACCESSORY');
  const lensMat = pool.getLensMaterial();
  const railX = dim.slideLength * 0.25;
  const railY = -0.14;

  if (variant === 'acc-compact-light') {
    // Compact anodized rail light housing + beveled optical bezel
    const body = new THREE.Mesh(
      createExtrudedRoundedRect(0.68, 0.24, dim.slideWidth * 0.86, 0.05, 0.014),
      mats.primary
    );
    body.position.set(railX + 0.06, railY - 0.14, 0);
    g.add(body);

    const bezelGeo = new THREE.CylinderGeometry(0.115, 0.11, 0.24, 22);
    bezelGeo.rotateZ(Math.PI / 2);
    const bezel = new THREE.Mesh(bezelGeo, mats.secondary);
    bezel.position.set(railX + 0.44, railY - 0.14, 0);
    g.add(bezel);

    const lensGeo = new THREE.CylinderGeometry(0.092, 0.092, 0.025, 20);
    lensGeo.rotateZ(Math.PI / 2);
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(railX + 0.56, railY - 0.14, 0);
    g.add(lens);

    // Dual rear paddle switches
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, dim.slideWidth * 0.94), mats.secondary);
    paddle.position.set(railX - 0.3, railY - 0.12, 0);
    g.add(paddle);

    // Animated volumetric tactical LED weapon light beam (visible when enabled, dramatic in Low-Light mode)
    const beamGroup = new THREE.Group();
    beamGroup.name = 'weapon-light-beam';

    const emitterGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.088, 0.014, 20).rotateZ(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#F8FAFC' })
    );
    emitterGlow.position.set(railX + 0.575, railY - 0.14, 0);
    emitterGlow.userData = { slot: 'ACCESSORY', skipXrayEdge: true };

    const beamLen = 3.2;
    const coneGeo = new THREE.ConeGeometry(0.76, beamLen, 28, 1, true);
    coneGeo.rotateZ(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      color: '#E0F2FE',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outerCone = new THREE.Mesh(coneGeo, coneMat);
    outerCone.position.set(railX + 0.57 + beamLen * 0.5, railY - 0.14, 0);
    outerCone.userData = { slot: 'ACCESSORY', skipXrayEdge: true };

    const coreGeo = new THREE.ConeGeometry(0.28, beamLen * 0.86, 20, 1, true);
    coreGeo.rotateZ(Math.PI / 2);
    const coreMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const innerCone = new THREE.Mesh(coreGeo, coreMat);
    innerCone.position.set(railX + 0.57 + beamLen * 0.43, railY - 0.14, 0);
    innerCone.userData = { slot: 'ACCESSORY', skipXrayEdge: true };

    const spotLight = new THREE.PointLight('#E0F2FE', 2.4, 5.5, 1.6);
    spotLight.position.set(railX + 1.05, railY - 0.14, 0);

    beamGroup.add(emitterGlow, outerCone, innerCone, spotLight);
    g.userData.weaponLightBeam = beamGroup;
    g.add(beamGroup);
  } else if (variant === 'acc-laser-module') {
    const pod = new THREE.Mesh(
      createExtrudedRoundedRect(0.56, 0.17, dim.slideWidth * 0.78, 0.03, 0.012),
      mats.primary
    );
    pod.position.set(railX + 0.04, railY - 0.11, 0);
    g.add(pod);

    const emitter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.06, 16).rotateZ(Math.PI / 2),
      pool.getAccentDotMaterial()
    );
    emitter.position.set(railX + 0.32, railY - 0.11, 0);
    g.add(emitter);

    // Crisp visible green/indigo aiming laser beam ray
    const beamGroup = new THREE.Group();
    beamGroup.name = 'weapon-light-beam';
    const laserLen = 3.8;
    const laserGeo = new THREE.CylinderGeometry(0.008, 0.008, laserLen, 10);
    laserGeo.rotateZ(Math.PI / 2);
    const laserMat = new THREE.MeshBasicMaterial({
      color: '#10B981',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserRay = new THREE.Mesh(laserGeo, laserMat);
    laserRay.position.set(railX + 0.34 + laserLen * 0.5, railY - 0.11, 0);
    laserRay.userData = { slot: 'ACCESSORY', skipXrayEdge: true };

    const laserGlow = new THREE.PointLight('#34D399', 1.1, 3.2);
    laserGlow.position.set(railX + 0.55, railY - 0.11, 0);

    beamGroup.add(laserRay, laserGlow);
    g.userData.weaponLightBeam = beamGroup;
    g.add(beamGroup);
  } else {
    // Indexed competition side thumb pedestal
    const mount = new THREE.Mesh(
      createExtrudedRoundedRect(0.42, 0.09, dim.slideWidth * 0.88, 0.015, 0.008),
      mats.secondary
    );
    mount.position.set(railX - 0.12, railY - 0.03, 0);
    g.add(mount);

    const shelf = new THREE.Mesh(
      createExtrudedRoundedRect(0.36, 0.048, 0.24, 0.016, 0.008),
      mats.primary
    );
    shelf.position.set(railX - 0.1, railY + 0.06, -(dim.slideWidth * 0.5 + 0.1));
    shelf.rotation.x = 0.26;
    shelf.rotation.z = -0.14;
    g.add(shelf);
  }

  tagSlot(g, 'ACCESSORY');
  // Disable shadow casting on volumetric light cones/laser rays
  const beam = g.userData.weaponLightBeam as THREE.Group | undefined;
  if (beam) {
    beam.traverse((c) => {
      c.castShadow = false;
      c.receiveShadow = false;
    });
  }
  return g;
}

export function buildPlatformModel(params: {
  platformId: PlatformId;
  equipped: Record<SlotCategory, string | null>;
  previewComponentId: string | null;
  materialPool: StudioMaterialPool;
  slideEngravingText?: string;
  slideEngravingFont?: 'sans' | 'serif' | 'mono';
  frameErgonomics?: FrameErgonomicsOptions;
  variantOverrides?: Partial<Record<SlotCategory, GeometryVariant>>;
}): BuiltPlatformModel {
  const {
    platformId,
    equipped,
    previewComponentId,
    materialPool,
    slideEngravingText = '',
    slideEngravingFont = 'sans',
    frameErgonomics,
    variantOverrides,
  } = params;
  const platform = PLATFORMS[platformId];
  const dim = platform.dimensions;

  const effectiveEquipped = { ...equipped };
  if (previewComponentId) {
    const previewComp = COMPONENT_BY_ID[previewComponentId];
    if (previewComp && previewComp.compatiblePlatforms.includes(platformId)) {
      effectiveEquipped[previewComp.category] = previewComp.id;
    }
  }

  const root = new THREE.Group();
  root.name = `platform-${platformId}`;
  const slotGroups: Partial<Record<SlotCategory, THREE.Group>> = {};
  const clickTargets: THREE.Object3D[] = [];

  const getVariant = (slot: SlotCategory): GeometryVariant | null => {
    const override = variantOverrides?.[slot];
    if (override) return override;
    const id = effectiveEquipped[slot];
    if (!id) return null;
    return COMPONENT_BY_ID[id]?.geometryVariant ?? null;
  };

  const barrelVariant = getVariant('BARREL');

  const builders: Array<[SlotCategory, () => THREE.Group | null]> = [
    ['FRAME', () => {
      const v = getVariant('FRAME');
      return v ? buildFrameGroup(dim, v, materialPool, frameErgonomics) : null;
    }],
    ['SLIDE', () => {
      const v = getVariant('SLIDE');
      if (!v) return null;
      const sg = buildSlideGroup(dim, v, materialPool);
      if (slideEngravingText.trim()) {
        attachSlideLaserEngraving(sg, dim, slideEngravingText, slideEngravingFont);
      }
      return sg;
    }],
    ['BARREL', () => {
      return barrelVariant ? buildBarrelGroup(dim, barrelVariant, materialPool) : null;
    }],
    ['MUZZLE', () => {
      const v = getVariant('MUZZLE');
      return v ? buildMuzzleGroup(dim, v, barrelVariant, materialPool) : null;
    }],
    ['OPTIC', () => {
      const v = getVariant('OPTIC');
      return v ? buildOpticGroup(dim, v, materialPool) : null;
    }],
    ['RAIL', () => {
      const v = getVariant('RAIL');
      return v ? buildRailGroup(dim, v, materialPool) : null;
    }],
    ['MAG', () => {
      const v = getVariant('MAG');
      return v ? buildMagGroup(dim, v, materialPool) : null;
    }],
    ['TRIGGER', () => {
      const v = getVariant('TRIGGER');
      return v ? buildTriggerGroup(dim, v, materialPool) : null;
    }],
    ['ACCESSORY', () => {
      const v = getVariant('ACCESSORY');
      return v ? buildAccessoryGroup(dim, v, materialPool) : null;
    }],
  ];

  for (const [slot, builder] of builders) {
    const group = builder();
    if (!group) continue;
    group.name = `slot-${slot}`;
    group.userData.slot = slot;
    group.userData.basePosition = group.position.clone();
    group.userData.explodedOffset = EXPLODED_OFFSETS[slot].clone();
    slotGroups[slot] = group;
    root.add(group);
    clickTargets.push(group);
  }

  // Temporarily hide volumetric weapon light beam while computing clean bounding box centering
  const weaponLightBeam =
    (slotGroups.ACCESSORY?.userData.weaponLightBeam as THREE.Group | undefined) ?? null;
  if (weaponLightBeam) weaponLightBeam.visible = false;

  // Center the model cleanly above the studio ground plane (y = 0)
  const box = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  box.getCenter(center);
  root.position.set(-center.x, -box.min.y + 0.36, -center.z);

  if (weaponLightBeam) weaponLightBeam.visible = true;

  // Subtle CAD wireframe edge overlay group for X-Ray visual mode
  const xrayEdgesGroup = new THREE.Group();
  xrayEdgesGroup.name = 'xray-edges';
  xrayEdgesGroup.visible = false;
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x6366f1,
    transparent: true,
    opacity: 0.42,
  });

  for (const [slot, group] of Object.entries(slotGroups)) {
    if (!group) continue;
    const slotEdges = new THREE.Group();
    slotEdges.userData.slot = slot;
    group.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry && !child.userData.skipXrayEdge) {
        const edgesGeo = new THREE.EdgesGeometry(child.geometry, 28);
        const lines = new THREE.LineSegments(edgesGeo, edgeMat);
        // Preserve nested subgroup hierarchy transforms relative to slot group
        child.updateMatrix();
        if (child.parent && child.parent !== group) {
          child.parent.updateMatrix();
          const relMat = new THREE.Matrix4().multiplyMatrices(child.parent.matrix, child.matrix);
          relMat.decompose(lines.position, lines.quaternion, lines.scale);
        } else {
          lines.position.copy(child.position);
          lines.rotation.copy(child.rotation);
          lines.scale.copy(child.scale);
        }
        slotEdges.add(lines);
      }
    });
    group.userData.edgeMirror = slotEdges;
    xrayEdgesGroup.add(slotEdges);
  }
  root.add(xrayEdgesGroup);

  const slideStopPivot =
    (slotGroups.FRAME?.userData.slideStopPivot as THREE.Group | undefined) ?? null;
  const boltSubgroup =
    (slotGroups.SLIDE?.userData.boltSubgroup as THREE.Group | undefined) ?? null;
  const suppressorBafflesGroup =
    (slotGroups.MUZZLE?.userData.suppressorBafflesGroup as THREE.Group | undefined) ?? null;

  // Unit vector pointing downward along grip magwell angle for smooth magazine drop
  const magDropVector = new THREE.Vector3(
    -Math.sin(dim.gripAngle),
    -Math.cos(dim.gripAngle),
    0
  ).normalize();

  const mechanics: PlatformMechanics = {
    isTubularReceiver: Boolean(dim.isTubularReceiver),
    slideLockTravel: dim.isTubularReceiver ? 0.44 : dim.slideLength * 0.34,
    barrelPivotX: dim.slideLength * 0.05,
    barrelPivotY: 0.14 + dim.slideHeight * 0.56,
    slideStopPivot,
    boltSubgroup,
    magDropVector,
    magDropTravel: dim.gripHeight * 0.92,
    weaponLightBeam,
    suppressorBafflesGroup,
  };

  return { root, slotGroups, xrayEdgesGroup, clickTargets, mechanics };
}

export function getSlotFocusOffset(slot: SlotCategory): {
  offset: [number, number, number];
  target: [number, number, number];
} {
  switch (slot) {
    case 'MUZZLE':
      return { offset: [2.1, 1.45, 1.85], target: [1.15, 1.32, 0] };
    case 'OPTIC':
      return { offset: [-0.45, 2.05, 1.7], target: [-0.25, 1.65, 0] };
    case 'BARREL':
      return { offset: [1.35, 1.75, 1.9], target: [0.45, 1.38, 0] };
    case 'SLIDE':
      return { offset: [0.2, 1.85, 2.3], target: [0.0, 1.38, 0] };
    case 'TRIGGER':
      return { offset: [0.25, 0.95, 1.65], target: [-0.08, 0.96, 0] };
    case 'MAG':
      return { offset: [-0.95, 0.48, 1.85], target: [-0.68, 0.38, 0] };
    case 'FRAME':
      return { offset: [-0.35, 0.92, 2.35], target: [-0.25, 0.88, 0] };
    case 'RAIL':
      return { offset: [1.15, 0.92, 1.75], target: [0.58, 1.04, 0] };
    case 'ACCESSORY':
      return { offset: [1.45, 0.85, 1.8], target: [0.68, 0.96, 0] };
  }
}
