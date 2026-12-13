import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertCircle,
  Box,
  Check,
  Download,
  FlipHorizontal2,
  Layers,
  Loader2,
  RotateCw,
  Scan,
  Sparkles,
  X,
} from 'lucide-react';
import { CATALOG_COMPONENTS } from '../../lib/catalog/components';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import type {
  ActiveReconstructedModel,
  ImageTo3DBlueprint,
  ImageTo3DDetailPreset,
  ReconstructedViewImage,
} from '../../types/image-to-3d';
import type { FinishDefinition } from '../../types/platform';
import {
  buildReconstructed3DModel,
  exportGroupToGlbBlob,
  type BuiltReconstructedModel,
} from '../three/image-to-3d-builder';
import { detectSoftwareWebGL, isWebGLAvailable } from '../three/webgl-utils';
import {
  compressViewImagesForStorage,
  MultiAnglePhotoUploader,
  type UploadedAnglePhoto,
} from '../ui/multi-angle-photo-uploader';
import { useScanProgress, type ScanStage } from '../ui/photo-laser-scan-overlay';

const STUDIO_3D_SCAN_STAGES: ScanStage[] = [
  { threshold: 0, label: 'Cross-referencing multi-angle views...' },
  { threshold: 28, label: 'Calibrating PBR material zones...' },
  { threshold: 60, label: 'Sculpting volumetric 3D mesh...' },
  { threshold: 84, label: 'Baking Front, Back & AO maps...' },
];

interface ImageTo3DDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const PRESETS: Array<{
  id: ImageTo3DDetailPreset;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'photoreal-studio',
    label: 'Photoreal Studio',
    subtitle: 'Balanced PBR sheen, crisp bevels & true photo albedo',
  },
  {
    id: 'high-relief',
    label: 'High-Relief Sculpt',
    subtitle: 'Deeper chamfer contours & pronounced hardware relief',
  },
  {
    id: 'modular-cad',
    label: 'Modular CAD Sync',
    subtitle: 'Calibrated proportions for one-click Studio build sync',
  },
];

function slugifyFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'studio-3d-model';
}

export const ImageTo3DDialog: React.FC<ImageTo3DDialogProps> = ({ open, onOpenChange }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const setReconstructedModel = useViewportStore((s) => s.setReconstructedModel);
  const clearReconstructedModel = useViewportStore((s) => s.clearReconstructedModel);
  const selectSlot = useViewportStore((s) => s.selectSlot);

  const setPlatform = useCustomizationStore((s) => s.setPlatform);
  const setGlobalFinish = useCustomizationStore((s) => s.setGlobalFinish);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);

  const saveCustomFinish = useFinishStore((s) => s.saveCustomFinish);
  const registerTemporaryFinishes = useFinishStore((s) => s.registerTemporaryFinishes);

  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const previewMountRef = useRef<HTMLDivElement | null>(null);
  const builtRef = useRef<BuiltReconstructedModel | null>(null);
  const cameraControlsRef = useRef<{
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    center: THREE.Vector3;
  } | null>(null);

  const [photos, setPhotos] = useState<UploadedAnglePhoto[]>([]);
  const [viewImages, setViewImages] = useState<ReconstructedViewImage[]>([]);
  const [detailPreset, setDetailPreset] = useState<ImageTo3DDetailPreset>('photoreal-studio');
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [exportingGlb, setExportingGlb] = useState(false);
  const [syncingModular, setSyncingModular] = useState(false);

  const [blueprint, setBlueprint] = useState<ImageTo3DBlueprint | null>(null);
  const [modelUsed, setModelUsed] = useState<string>('gemini-4-hydrogen');
  const [reliefMultiplier, setReliefMultiplier] = useState<number>(1.0);
  const [resculpting, setResculpting] = useState(false);
  const [builtStats, setBuiltStats] = useState<{
    triangleCount: number;
    fusedViewCount: number;
    hasDualSideTextures: boolean;
    albedoPreviewUrl: string;
    reverseAlbedoPreviewUrl?: string;
    normalPreviewUrl: string;
    roughnessPreviewUrl: string;
    metalnessPreviewUrl: string;
    aoPreviewUrl: string;
  } | null>(null);
  const [builtVersion, setBuiltVersion] = useState(0);
  const [autoSpin, setAutoSpin] = useState(true);
  const [xrayPreview, setXrayPreview] = useState(false);
  const [flippedSide, setFlippedSide] = useState(false);
  const scan = useScanProgress(loading, STUDIO_3D_SCAN_STAGES);

  const autoSpinRef = useRef(autoSpin);
  autoSpinRef.current = autoSpin;

  const xrayPreviewRef = useRef(xrayPreview);
  xrayPreviewRef.current = xrayPreview;

  const requestPreviewRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (builtRef.current) {
        builtRef.current.dispose();
        builtRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (builtRef.current) {
      builtRef.current.xrayEdgesGroup.visible = xrayPreview;
    }
    requestPreviewRenderRef.current?.();
  }, [xrayPreview, autoSpin, builtVersion]);

  useEffect(() => {
    const container = previewMountRef.current;
    const built = builtRef.current;
    if (!open || !container || !built || !isWebGLAvailable()) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 280);
    const height = Math.max(container.clientHeight, 240);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f6fa);

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 40);
    camera.position.set(2.55, 1.55, 3.35);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.outline = 'none';
    container.innerHTML = '';
    container.appendChild(canvas);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(3.4, 5.2, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0e7ff, 1.1);
    rimLight.position.set(-3.5, 2.8, -3.6);
    scene.add(rimLight);

    const floorGeo = new THREE.PlaneGeometry(14, 14);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.14 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.28;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(6, 16, 0xcbd5e1, 0xe2e8f0);
    grid.position.y = 0.282;
    scene.add(grid);

    built.xrayEdgesGroup.visible = xrayPreviewRef.current;
    scene.add(built.root);

    const box = new THREE.Box3().setFromObject(built.root);
    const center = new THREE.Vector3();
    box.getCenter(center);

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(center);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.6;
    controls.maxDistance = 7.2;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.autoRotate = !isSoftwareGl && autoSpinRef.current;
    controls.autoRotateSpeed = 1.8;
    controls.update();

    cameraControlsRef.current = { camera, controls, center: center.clone() };

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 65);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 75);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.autoRotate = !isSoftwareGl && autoSpinRef.current;
        const moved = controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || (!isSoftwareGl && (moved || autoSpinRef.current)))) {
            requestRender();
          }
        };
        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    };

    controls.addEventListener('change', requestRender);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 200);
      const h = Math.max(Math.floor(entry.contentRect.height), 200);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    });
    resizeObserver.observe(container);

    requestPreviewRenderRef.current = requestRender;
    requestRender();

    return () => {
      disposed = true;
      requestPreviewRenderRef.current = null;
      cameraControlsRef.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      scene.remove(built.root);
      floorGeo.dispose();
      floorMat.dispose();
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) {
        grid.material.forEach((m) => m.dispose());
      } else {
        grid.material.dispose();
      }
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [open, builtVersion]);

  const handlePhotosChange = (next: UploadedAnglePhoto[]) => {
    setPhotos(next);
    if (builtRef.current) {
      builtRef.current.dispose();
      builtRef.current = null;
    }
    setBlueprint(null);
    setBuiltStats(null);
    setViewImages([]);
  };

  const handleFlipCameraSide = () => {
    const camRig = cameraControlsRef.current;
    if (!camRig) return;
    setAutoSpin(false);
    const nextFlipped = !flippedSide;
    setFlippedSide(nextFlipped);
    camRig.camera.position.set(
      nextFlipped ? -1.4 : 1.4,
      1.35,
      nextFlipped ? -3.4 : 3.4
    );
    camRig.controls.target.copy(camRig.center);
    camRig.controls.update();
    requestPreviewRenderRef.current?.();
  };

  const handleGenerate = async () => {
    if (photos.length === 0) return;

    setLoading(true);
    setError(null);
    setStatusLabel(
      photos.length > 1
        ? `Analyzing ${photos.length} angle photos together with Gemini 4 Vision...`
        : 'Analyzing silhouette, depth & PBR materials with Gemini 4 Vision...'
    );

    try {
      const res = await fetch('/api/ai/image-to-3d', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: photos.map((p) => ({
            imageBase64: p.base64,
            mimeType: p.mimeType,
            viewAngle: p.viewAngle,
          })),
          detailPreset,
          notes: notes.trim() || undefined,
        }),
      });

      const payload = (await res.json()) as {
        blueprint?: ImageTo3DBlueprint;
        model?: string;
        error?: string;
      };

      if (!res.ok || !payload.blueprint) {
        throw new Error(payload.error || '3D reconstruction request failed.');
      }

      setStatusLabel(
        photos.length > 1
          ? `Fusing ${photos.length} views & baking dual-side PBR maps...`
          : 'Sculpting volumetric 3D mesh & baking 5 PBR maps...'
      );

      const compressedViews = await compressViewImagesForStorage(photos, 820);
      const primaryIdx =
        typeof payload.blueprint.primaryViewIndex === 'number' &&
        payload.blueprint.primaryViewIndex >= 0 &&
        payload.blueprint.primaryViewIndex < compressedViews.length
          ? payload.blueprint.primaryViewIndex
          : 0;
      const primaryUrl = compressedViews[primaryIdx]?.dataUrl ?? photos[0].dataUrl;

      const built = await buildReconstructed3DModel({
        imageDataUrl: primaryUrl,
        viewImages: compressedViews,
        blueprint: payload.blueprint,
        detailPreset,
        reliefMultiplier,
      });

      if (builtRef.current) {
        builtRef.current.dispose();
      }
      builtRef.current = built;
      setViewImages(compressedViews);
      setBlueprint(payload.blueprint);
      setModelUsed(payload.model || 'gemini-4-hydrogen');
      setBuiltStats({
        triangleCount: built.triangleCount,
        fusedViewCount: built.fusedViewCount,
        hasDualSideTextures: built.hasDualSideTextures,
        albedoPreviewUrl: built.albedoPreviewUrl,
        reverseAlbedoPreviewUrl: built.reverseAlbedoPreviewUrl,
        normalPreviewUrl: built.normalPreviewUrl,
        roughnessPreviewUrl: built.roughnessPreviewUrl,
        metalnessPreviewUrl: built.metalnessPreviewUrl,
        aoPreviewUrl: built.aoPreviewUrl,
      });
      setBuiltVersion((v) => v + 1);
      studioAudio.playEquipClick(audioEnabled, audioVolume);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reconstruct 3D model from these images.'
      );
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const handleResculptRelief = async (nextRelief: number) => {
    setReliefMultiplier(nextRelief);
    if (photos.length === 0 || !blueprint || loading || resculpting) return;
    setResculpting(true);
    try {
      const views = viewImages.length > 0 ? viewImages : await compressViewImagesForStorage(photos, 820);
      const primaryUrl = views[blueprint.primaryViewIndex ?? 0]?.dataUrl ?? photos[0].dataUrl;
      const built = await buildReconstructed3DModel({
        imageDataUrl: primaryUrl,
        viewImages: views,
        blueprint,
        detailPreset,
        reliefMultiplier: nextRelief,
      });
      if (builtRef.current) {
        builtRef.current.dispose();
      }
      builtRef.current = built;
      setBuiltStats({
        triangleCount: built.triangleCount,
        fusedViewCount: built.fusedViewCount,
        hasDualSideTextures: built.hasDualSideTextures,
        albedoPreviewUrl: built.albedoPreviewUrl,
        reverseAlbedoPreviewUrl: built.reverseAlbedoPreviewUrl,
        normalPreviewUrl: built.normalPreviewUrl,
        roughnessPreviewUrl: built.roughnessPreviewUrl,
        metalnessPreviewUrl: built.metalnessPreviewUrl,
        aoPreviewUrl: built.aoPreviewUrl,
      });
      setBuiltVersion((v) => v + 1);
    } finally {
      setResculpting(false);
    }
  };

  const handleMountInStudio = () => {
    if (!blueprint || photos.length === 0) return;
    const views =
      viewImages.length > 0
        ? viewImages
        : photos.map((p) => ({ dataUrl: p.dataUrl, viewAngle: p.viewAngle }));
    const primaryUrl = views[blueprint.primaryViewIndex ?? 0]?.dataUrl ?? photos[0].dataUrl;
    const activeModel: ActiveReconstructedModel = {
      id: `recon-${Date.now().toString(36)}`,
      title: blueprint.title,
      imageDataUrl: primaryUrl,
      viewImages: views,
      detailPreset,
      reliefMultiplier,
      blueprint,
      modelUsed,
      createdAt: new Date().toISOString(),
    };
    setReconstructedModel(activeModel);
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `Mounted ${blueprint.title}`,
      description:
        views.length > 1
          ? `Fused ${views.length} angles in 3D Studio. Orbit 360°, toggle X-Ray, or export .GLB.`
          : 'Inspect in 3D Studio, toggle X-Ray / CAD callouts, or export .GLB anytime.',
      tone: 'success',
    });
    onOpenChange(false);
    if (location.pathname !== '/') {
      navigate('/');
    }
  };

  const handleSyncModularBuild = async () => {
    if (!blueprint) return;
    setSyncingModular(true);
    try {
      const targetPlatform = blueprint.recommendedPlatformId;
      setPlatform(targetPlatform);

      const primary = blueprint.materials.primary;
      const slug = slugifyFilename(blueprint.modelName || blueprint.title).slice(0, 20);
      const customFinishId = `custom-img3d-${slug}-${Date.now().toString(36).slice(-4)}` as const;
      const customFinish: FinishDefinition = {
        id: customFinishId,
        name: `${blueprint.manufacturer} ${primary.name}`.slice(0, 44),
        shortName: primary.name.slice(0, 14),
        description: `PBR surface sampled via Gemini 4 Image-to-3D (${primary.surfaceType}).`,
        swatchHex: primary.colorHex,
        colorHex: primary.colorHex,
        metalness: primary.metalness,
        roughness: primary.roughness,
        clearcoat: primary.clearcoat,
        clearcoatRoughness: Math.max(0.08, primary.roughness * 0.6),
        anisotropy: primary.anisotropy,
        iridescence: primary.surfaceType === 'pvd-gloss' ? 0.25 : 0,
        iridescenceIOR: 1.3,
        envMapIntensity: 1.05,
        priceDelta: 0,
        isCustom: true,
      };

      registerTemporaryFinishes([customFinish]);
      await saveCustomFinish(customFinish);
      setGlobalFinish(customFinishId);

      const compat = CATALOG_COMPONENTS.filter((c) => c.compatiblePlatforms.includes(targetPlatform));
      const findMatch = (category: string, matcher: (name: string) => boolean) =>
        compat.find((c) => c.category === category && matcher(`${c.name} ${c.description}`.toLowerCase()));

      const feat = blueprint.detectedFeatures;
      if (feat.hasOptic) {
        const optic = findMatch('OPTIC', (s) => s.includes('optic') || s.includes('red dot') || s.includes('reflex'));
        if (optic) equipComponent(optic.id);
      }
      if (feat.hasThreadedBarrel) {
        const barrel = findMatch('BARREL', (s) => s.includes('threaded'));
        if (barrel) equipComponent(barrel.id);
      }
      if (feat.hasCompensator) {
        const muzzle = findMatch('MUZZLE', (s) => s.includes('comp'));
        if (muzzle) equipComponent(muzzle.id);
      }
      if (feat.hasExtendedMag) {
        const mag = findMatch('MAG', (s) => s.includes('extended') || s.includes('+'));
        if (mag) equipComponent(mag.id);
      }
      if (feat.hasSlideWindows) {
        const slide = findMatch('SLIDE', (s) => s.includes('window') || s.includes('axiom') || s.includes('cut'));
        if (slide) equipComponent(slide.id);
      }

      clearReconstructedModel();
      selectSlot('SLIDE', null);
      studioAudio.playEquipClick(audioEnabled, audioVolume);
      pushToast({
        title: `Synced ${PLATFORMS[targetPlatform].code} modular build`,
        description: `Applied sampled ${primary.name} PBR finish and matched compatible components.`,
        tone: 'success',
      });
      onOpenChange(false);
      if (location.pathname !== '/') {
        navigate('/');
      }
    } finally {
      setSyncingModular(false);
    }
  };

  const handleExportGlb = async () => {
    const built = builtRef.current;
    if (!built || !blueprint) return;
    setExportingGlb(true);
    try {
      const blob = await exportGroupToGlbBlob(built.root);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugifyFilename(blueprint.title)}.glb`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      pushToast({
        title: 'Exported .GLB 3D model',
        description: `Saved ${slugifyFilename(blueprint.title)}.glb with embedded multi-view PBR textures.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Unable to serialize .GLB asset.',
        tone: 'error',
      });
    } finally {
      setExportingGlb(false);
    }
  };

  const activeFeatures = blueprint
    ? [
        blueprint.detectedFeatures.hasOptic && 'Optic',
        blueprint.detectedFeatures.hasAccessoryRail && 'Accessory Rail',
        blueprint.detectedFeatures.hasThreadedBarrel && 'Threaded Barrel',
        blueprint.detectedFeatures.hasCompensator && 'Compensator',
        blueprint.detectedFeatures.hasExtendedMag && 'Extended Mag',
        blueprint.detectedFeatures.hasSlideWindows && 'Slide Windows',
        blueprint.detectedFeatures.hasFrontSerrations && 'Front Serrations',
        blueprint.detectedFeatures.isTubularReceiver && 'Tubular Receiver',
      ].filter((x): x is string => Boolean(x))
    : [];

  const textureTiles = builtStats
    ? [
        { label: 'Front', url: builtStats.albedoPreviewUrl },
        ...(builtStats.reverseAlbedoPreviewUrl
          ? [{ label: 'Back (-Z)', url: builtStats.reverseAlbedoPreviewUrl }]
          : []),
        { label: 'Normal', url: builtStats.normalPreviewUrl },
        { label: 'Rough', url: builtStats.roughnessPreviewUrl },
        { label: 'Metal', url: builtStats.metalnessPreviewUrl },
        { label: 'AO', url: builtStats.aoPreviewUrl },
      ]
    : [];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/45" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[96vw] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl focus:outline-none">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                <Box className="h-4 w-4" />
              </div>
              <div>
                <Dialog.Title className="text-sm font-semibold text-[#111827]">
                  Multi-Image to Realistic 3D Studio
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#64748B]">
                  Upload 1–4 angle photos for multi-view Gemini 4 Vision spatial fusion &amp; dual-sided PBR 3D mesh sculpting
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close Image to 3D Studio"
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Two-column body */}
          <div className="studio-scroll grid flex-1 grid-cols-1 divide-y divide-[#E5E7EB] overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Left column: Multi-photo upload & reconstruction controls */}
            <aside className="flex flex-col gap-4 p-5 lg:col-span-5">
              <MultiAnglePhotoUploader
                photos={photos}
                onChange={handlePhotosChange}
                onError={setError}
                scanning={loading}
                scanProgress={scan.progress}
                scanStageLabel={scan.stageLabel}
                compact
                showAlignmentGuide
                enableAiAutoCrop
                helperText="Select or drop multiple Side, Opposite Side, Top, and Front angle photos together for true 360° 3D geometry & dual-sided PBR textures."
              />

              {/* Detail preset selector */}
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#111827]">
                  Reconstruction Profile
                </p>
                <div className="space-y-1.5">
                  {PRESETS.map((preset) => {
                    const active = detailPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDetailPreset(preset.id)}
                        className={`flex w-full items-start justify-between rounded-lg border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-[#6366F1] bg-[#EEF2FF]/65'
                            : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-semibold text-[#111827]">{preset.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#64748B]">{preset.subtitle}</p>
                        </div>
                        {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Studio Notes */}
              <div>
                <label
                  htmlFor="img3d-notes"
                  className="mb-1.5 block text-xs font-semibold text-[#111827]"
                >
                  Studio Notes <span className="font-normal text-[#64748B]">(optional)</span>
                </label>
                <input
                  id="img3d-notes"
                  type="text"
                  value={notes}
                  maxLength={240}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Satin nitride slide, opposite ejection port, optic cut"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Generate CTA */}
              <button
                type="button"
                disabled={photos.length === 0 || loading}
                onClick={handleGenerate}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F46E5] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Fusing {photos.length} View{photos.length === 1 ? '' : 's'} into 3D...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    {photos.length > 1
                      ? `Generate 3D from ${photos.length} Images`
                      : 'Generate Realistic 3D Model'}
                  </>
                )}
              </button>

              {loading && statusLabel && (
                <p className="text-[11px] text-[#4F46E5]">{statusLabel}</p>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-xs text-[#B91C1C]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Engine note */}
              <div className="mt-auto rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5 text-[11px] leading-relaxed text-[#64748B]">
                Powered by <span className="font-medium text-[#111827]">Gemini 4 Vision</span> +
                Multi-View Photogrammetric Volumetric PBR Sculptor (independent front/back side projection, Z-profile contouring &amp; 5-map PBR baking).
              </div>
            </aside>

            {/* Right column: Live 3D Preview + PBR Maps + Blueprint details */}
            <div className="flex flex-col gap-4 bg-[#F8FAFC]/50 p-5 lg:col-span-7">
              <div className="relative overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F4F6FA]">
                <div
                  ref={previewMountRef}
                  className="h-[268px] w-full"
                  aria-label="Reconstructed 3D Model Preview"
                />

                {!builtStats && !loading && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#94A3B8] shadow-xs">
                      <Box className="h-5 w-5" />
                    </div>
                    <p className="mt-3 text-xs font-semibold text-[#111827]">
                      Multi-View 3D Reconstruction Preview
                    </p>
                    <p className="mt-1 max-w-xs text-[11px] text-[#64748B]">
                      Upload 1 to 4 angle photos and generate to inspect your dual-sided 3D mesh,
                      width profile, and baked PBR maps.
                    </p>
                  </div>
                )}

                {loading && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/85 p-6 text-center">
                    <Loader2 className="h-6 w-6 animate-spin text-[#4F46E5]" />
                    <p className="mt-2.5 text-xs font-semibold text-[#111827]">
                      Building Multi-Angle Photorealistic 3D Mesh
                    </p>
                    <p className="mt-1 max-w-xs text-[11px] text-[#64748B]">{statusLabel}</p>
                  </div>
                )}

                {builtStats && blueprint && (
                  <>
                    <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#111827] shadow-xs tabular-nums">
                        {builtStats.triangleCount.toLocaleString()} tris
                      </span>
                      <span className="rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4338CA] shadow-xs tabular-nums">
                        {builtStats.fusedViewCount} view{builtStats.fusedViewCount === 1 ? '' : 's'}
                        {builtStats.hasDualSideTextures ? ' · 2-side UV' : ''}
                      </span>
                      <span className="rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-[#4F46E5] shadow-xs tabular-nums">
                        {Math.round(blueprint.confidence * 100)}% conf
                      </span>
                    </div>
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleFlipCameraSide}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[10px] font-medium text-[#475569] shadow-xs transition-colors hover:text-[#111827]"
                      >
                        <FlipHorizontal2 className="h-3 w-3" />
                        Flip
                      </button>
                      <button
                        type="button"
                        onClick={() => setXrayPreview((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium shadow-xs transition-colors ${
                          xrayPreview
                            ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                            : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                        }`}
                      >
                        <Scan className="h-3 w-3" />
                        Wire
                      </button>
                      <button
                        type="button"
                        onClick={() => setAutoSpin((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium shadow-xs transition-colors ${
                          autoSpin
                            ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                            : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                        }`}
                      >
                        <RotateCw className="h-3 w-3" />
                        Spin
                      </button>
                    </div>
                  </>
                )}
              </div>

              {blueprint && builtStats && (
                <div className="space-y-3.5">
                  {/* Title & summary */}
                  <div className="rounded-xl border border-[#E5E7EB] bg-white p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold text-[#111827]">{blueprint.title}</h3>
                        <p className="text-[11px] text-[#64748B]">
                          {blueprint.manufacturer} · {blueprint.modelName} · Studio match:{' '}
                          <span className="font-medium text-[#111827]">
                            {PLATFORMS[blueprint.recommendedPlatformId].code}
                          </span>
                        </p>
                      </div>
                      <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 font-mono text-[10px] text-[#475569]">
                        {blueprint.sculptedParts.length} 3D accents
                      </span>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-[#475569]">
                      {blueprint.summary}
                    </p>
                    {blueprint.multiViewNotes && (
                      <p className="mt-1.5 rounded-md bg-[#EEF2FF]/60 px-2.5 py-1.5 text-[11px] text-[#3730A3]">
                        <span className="font-semibold">Multi-View Fusion:</span>{' '}
                        {blueprint.multiViewNotes}
                      </p>
                    )}

                    {(activeFeatures.length > 0 || blueprint.markings.length > 0) && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#F1F5F9] pt-2.5">
                        {activeFeatures.map((feat) => (
                          <span
                            key={feat}
                            className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#334155]"
                          >
                            {feat}
                          </span>
                        ))}
                        {blueprint.markings.map((mark) => (
                          <span
                            key={mark}
                            className="rounded border border-[#C7D2FE] bg-[#EEF2FF] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#4338CA]"
                          >
                            {mark}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Baked PBR Maps + Extracted Material Swatches */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-[#111827]">
                          Baked PBR Maps ({textureTiles.length})
                        </p>
                        <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                          {resculpting ? 'Sculpting...' : `${reliefMultiplier.toFixed(1)}x relief`}
                        </span>
                      </div>
                      <div
                        className={`grid gap-1.5 ${
                          textureTiles.length >= 6 ? 'grid-cols-6' : 'grid-cols-5'
                        }`}
                      >
                        {textureTiles.map((map) => (
                          <div key={map.label} className="text-center">
                            <div className="overflow-hidden rounded-md border border-[#E5E7EB] bg-[#F8FAFC]">
                              <img
                                src={map.url}
                                alt={`${map.label} PBR map`}
                                className="h-12 w-full object-contain"
                              />
                            </div>
                            <span className="mt-1 block truncate text-[9px] font-medium text-[#64748B]">
                              {map.label}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="border-t border-[#F1F5F9] pt-2">
                        <div className="mb-1 flex items-center justify-between text-[10px]">
                          <label htmlFor="img3d-relief-slider" className="font-medium text-[#111827]">
                            Surface Relief &amp; Normal Depth
                          </label>
                          <span className="font-mono text-[#4F46E5] tabular-nums">
                            {reliefMultiplier.toFixed(1)}x
                          </span>
                        </div>
                        <input
                          id="img3d-relief-slider"
                          type="range"
                          min={0.6}
                          max={1.6}
                          step={0.1}
                          value={reliefMultiplier}
                          disabled={resculpting || loading}
                          onChange={(e) => void handleResculptRelief(Number(e.target.value))}
                          className="h-1.5 w-full cursor-pointer accent-[#4F46E5]"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
                      <p className="mb-2 text-[11px] font-semibold text-[#111827]">
                        Sampled PBR Material Zones
                      </p>
                      <div className="space-y-1.5">
                        {(
                          [
                            ['Primary', blueprint.materials.primary],
                            ['Secondary', blueprint.materials.secondary],
                            ['Grip', blueprint.materials.grip],
                            ['Accent', blueprint.materials.accent],
                          ] as const
                        ).map(([zoneLabel, mat]) => (
                          <div
                            key={zoneLabel}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-3.5 w-3.5 shrink-0 rounded border border-black/15"
                                style={{ backgroundColor: mat.colorHex }}
                              />
                              <span className="truncate font-medium text-[#111827]">
                                {mat.name}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[10px] text-[#64748B] tabular-nums">
                              M:{mat.metalness.toFixed(2)} R:{mat.roughness.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] bg-white px-5 py-3">
            <span className="text-[11px] text-[#64748B]">
              {blueprint
                ? `Ready to mount in Studio viewport or export binary .GLB (${modelUsed})`
                : 'Upload 1 to 4 angle photographs to begin multi-view 3D reconstruction'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!builtStats || exportingGlb}
                onClick={handleExportGlb}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {exportingGlb ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Export .GLB
              </button>
              <button
                type="button"
                disabled={!blueprint || syncingModular}
                onClick={handleSyncModularBuild}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-3 py-1.5 text-xs font-semibold text-[#4338CA] transition-colors hover:bg-[#E0E7FF] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {syncingModular ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Layers className="h-3.5 w-3.5" />
                )}
                Sync Modular Build
              </button>
              <button
                type="button"
                disabled={!blueprint || !builtStats}
                onClick={handleMountInStudio}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#334155] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Box className="h-3.5 w-3.5" />
                Mount in 3D Studio
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
