import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Camera, ChevronDown, ChevronUp, Layers, Pause, Play, RotateCcw } from 'lucide-react';
import { Explorer3DStudio } from './Explorer3DStudio';

export type AnatomyModelId = 'heart' | 'brain' | 'cell' | 'lungs';

interface StructureInfo {
  id: string;
  name: string;
  role: string;
  detail: string;
  color: number;
  roughness: number;
  metalness: number;
  explodeDir: [number, number, number];
  build: () => THREE.Object3D;
}

interface ModelSpec {
  id: AnatomyModelId;
  title: string;
  subtitle: string;
  canAnimate: boolean;
  animateLabel: string;
  structures: StructureInfo[];
}

const MODEL_SPECS: Record<AnatomyModelId, ModelSpec> = {
  heart: {
    id: 'heart',
    title: 'Human Heart',
    subtitle: '4-chamber muscular pump & great vessels (interactive 3D anatomy)',
    canAnimate: true,
    animateLabel: 'Cardiac Beat',
    structures: [
      {
        id: 'left-ventricle',
        name: 'Left Ventricle',
        role: 'Systemic Pumping Chamber',
        detail: 'Thick muscular wall generating high pressure to pump oxygenated blood through the aortic valve into the aorta.',
        color: 0xb91c1c,
        roughness: 0.45,
        metalness: 0.05,
        explodeDir: [0.65, -0.45, 0.25],
        build: () => {
          const geo = new THREE.SphereGeometry(0.95, 28, 24);
          geo.scale(0.88, 1.35, 0.86);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45, metalness: 0.05 }));
          m.position.set(0.36, -0.35, 0.12);
          m.rotation.z = 0.22;
          return m;
        },
      },
      {
        id: 'right-ventricle',
        name: 'Right Ventricle',
        role: 'Pulmonary Pumping Chamber',
        detail: 'Pumps deoxygenated blood from the right atrium to the lungs via the pulmonary trunk.',
        color: 0x991b1b,
        roughness: 0.52,
        metalness: 0.04,
        explodeDir: [-0.7, -0.4, 0.3],
        build: () => {
          const geo = new THREE.SphereGeometry(0.82, 24, 20);
          geo.scale(0.85, 1.22, 0.82);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.52, metalness: 0.04 }));
          m.position.set(-0.42, -0.32, 0.22);
          m.rotation.z = -0.18;
          return m;
        },
      },
      {
        id: 'left-atrium',
        name: 'Left Atrium',
        role: 'Oxygenated Blood Receiver',
        detail: 'Receives oxygen-rich blood from the four pulmonary veins and passes it through the mitral valve.',
        color: 0xdc2626,
        roughness: 0.38,
        metalness: 0.08,
        explodeDir: [0.65, 0.5, -0.35],
        build: () => {
          const m = new THREE.Mesh(
            new THREE.SphereGeometry(0.56, 24, 20),
            new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.08 }),
          );
          m.position.set(0.45, 0.62, -0.2);
          return m;
        },
      },
      {
        id: 'right-atrium',
        name: 'Right Atrium',
        role: 'Venous Blood Receiver',
        detail: 'Receives deoxygenated blood from the superior and inferior vena cava; houses the sinoatrial (SA) pacemaker node.',
        color: 0x7f1d1d,
        roughness: 0.58,
        metalness: 0.03,
        explodeDir: [-0.7, 0.45, -0.2],
        build: () => {
          const m = new THREE.Mesh(
            new THREE.SphereGeometry(0.58, 24, 20),
            new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.58, metalness: 0.03 }),
          );
          m.position.set(-0.55, 0.52, 0.02);
          return m;
        },
      },
      {
        id: 'aorta',
        name: 'Aorta & Aortic Arch',
        role: 'Primary Systemic Artery',
        detail: 'Largest elastic artery in the body; curves upward as the aortic arch with carotid and subclavian branches.',
        color: 0xef4444,
        roughness: 0.32,
        metalness: 0.1,
        explodeDir: [0.15, 0.85, -0.2],
        build: () => {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.05, 0.45, 0.05),
            new THREE.Vector3(0.15, 1.35, 0.05),
            new THREE.Vector3(0.42, 1.62, -0.15),
            new THREE.Vector3(0.32, 1.25, -0.52),
            new THREE.Vector3(0.15, -0.5, -0.65),
          ]);
          return new THREE.Mesh(
            new THREE.TubeGeometry(curve, 36, 0.2, 16, false),
            new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.32, metalness: 0.1 }),
          );
        },
      },
      {
        id: 'pulmonary-artery',
        name: 'Pulmonary Trunk',
        role: 'Lung Oxygenation Conduit',
        detail: 'Carries deoxygenated blood from the right ventricle and bifurcates into left and right pulmonary arteries.',
        color: 0x3b82f6,
        roughness: 0.4,
        metalness: 0.06,
        explodeDir: [-0.25, 0.75, 0.45],
        build: () => {
          const group = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.4, metalness: 0.06 });
          const trunk = new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(-0.22, 0.42, 0.35),
              new THREE.Vector3(-0.1, 1.05, 0.24),
              new THREE.Vector3(0.48, 1.08, 0.08),
            ]),
            24,
            0.16,
            14,
            false,
          );
          const leftBranch = new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(-0.1, 1.05, 0.24),
              new THREE.Vector3(-0.72, 1.02, 0.02),
            ]),
            16,
            0.13,
            12,
            false,
          );
          group.add(new THREE.Mesh(trunk, mat), new THREE.Mesh(leftBranch, mat));
          return group;
        },
      },
      {
        id: 'vena-cava',
        name: 'Superior & Inferior Vena Cava',
        role: 'Systemic Venous Return',
        detail: 'Major veins returning deoxygenated blood from the upper and lower body into the right atrium.',
        color: 0x1d4ed8,
        roughness: 0.55,
        metalness: 0.04,
        explodeDir: [-0.95, 0.2, -0.35],
        build: () => {
          const geo = new THREE.CylinderGeometry(0.18, 0.19, 2.2, 18);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.55, metalness: 0.04 }));
          m.position.set(-0.68, 0.35, -0.15);
          return m;
        },
      },
    ],
  },
  brain: {
    id: 'brain',
    title: 'Human Brain',
    subtitle: 'Cerebral hemispheres, cerebellum & brainstem',
    canAnimate: false,
    animateLabel: 'Pulse',
    structures: [
      {
        id: 'left-hemisphere',
        name: 'Left Cerebral Hemisphere',
        role: 'Language, Analytical & Motor Control',
        detail: 'Controls the right side of the body and houses Broca’s and Wernicke’s speech areas in most learners.',
        color: 0xf4a9a8,
        roughness: 0.65,
        metalness: 0.02,
        explodeDir: [-0.85, 0.35, 0],
        build: () => {
          const geo = new THREE.SphereGeometry(0.95, 32, 24);
          geo.scale(0.62, 0.88, 1.24);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf4a9a8, roughness: 0.65, metalness: 0.02 }));
          m.position.set(-0.48, 0.35, 0.05);
          return m;
        },
      },
      {
        id: 'right-hemisphere',
        name: 'Right Cerebral Hemisphere',
        role: 'Spatial Awareness & Visual Processing',
        detail: 'Controls the left side of the body and integrates holistic spatial, musical, and facial perception.',
        color: 0xf09d9b,
        roughness: 0.68,
        metalness: 0.02,
        explodeDir: [0.85, 0.35, 0],
        build: () => {
          const geo = new THREE.SphereGeometry(0.95, 32, 24);
          geo.scale(0.62, 0.88, 1.24);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf09d9b, roughness: 0.68, metalness: 0.02 }));
          m.position.set(0.48, 0.35, 0.05);
          return m;
        },
      },
      {
        id: 'corpus-callosum',
        name: 'Corpus Callosum',
        role: 'Interhemispheric White Matter Tract',
        detail: 'Dense bundle of ~200 million axons bridging left and right cerebral hemispheres for rapid coordination.',
        color: 0xfef3c7,
        roughness: 0.35,
        metalness: 0.06,
        explodeDir: [0, 0.75, 0],
        build: () => {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0.32, 0.45),
            new THREE.Vector3(0, 0.56, 0.05),
            new THREE.Vector3(0, 0.36, -0.45),
          ]);
          return new THREE.Mesh(
            new THREE.TubeGeometry(curve, 24, 0.14, 12, false),
            new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.35, metalness: 0.06 }),
          );
        },
      },
      {
        id: 'cerebellum',
        name: 'Cerebellum',
        role: 'Balance, Posture & Fine Motor Coordination',
        detail: 'Situated beneath the occipital lobes; refines timing, balance, and smooth muscle movement.',
        color: 0xd97777,
        roughness: 0.75,
        metalness: 0.02,
        explodeDir: [0, -0.45, -0.9],
        build: () => {
          const geo = new THREE.SphereGeometry(0.56, 24, 18);
          geo.scale(1.25, 0.68, 0.78);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd97777, roughness: 0.75, metalness: 0.02 }));
          m.position.set(0, -0.42, -0.78);
          return m;
        },
      },
      {
        id: 'brainstem',
        name: 'Brainstem (Pons & Medulla)',
        role: 'Autonomic Life-Support Center',
        detail: 'Relays motor and sensory signals between brain and spinal cord while regulating heart rate and breathing.',
        color: 0xfde68a,
        roughness: 0.42,
        metalness: 0.05,
        explodeDir: [0, -0.9, -0.2],
        build: () => {
          const group = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.42, metalness: 0.05 });
          const pons = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 16), mat);
          pons.position.set(0, -0.45, -0.2);
          const medulla = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.9, 16), mat);
          medulla.position.set(0, -0.95, -0.26);
          medulla.rotation.x = 0.15;
          group.add(pons, medulla);
          return group;
        },
      },
    ],
  },
  cell: {
    id: 'cell',
    title: 'Eukaryotic Animal Cell',
    subtitle: 'Cutaway membrane & interactive organelles',
    canAnimate: true,
    animateLabel: 'Organelle Drift',
    structures: [
      {
        id: 'membrane',
        name: 'Plasma Membrane',
        role: 'Selective Phospholipid Bilayer',
        detail: 'Semi-permeable boundary regulating nutrient uptake, ion balance, and waste export.',
        color: 0x60a5fa,
        roughness: 0.2,
        metalness: 0.05,
        explodeDir: [0, -0.4, 0],
        build: () => {
          const geo = new THREE.SphereGeometry(1.65, 36, 24, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58);
          const mat = new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.2, metalness: 0.05, side: THREE.DoubleSide, transparent: true, opacity: 0.68 });
          return new THREE.Mesh(geo, mat);
        },
      },
      {
        id: 'nucleus',
        name: 'Nucleus & Nucleolus',
        role: 'Genetic Control Center',
        detail: 'Double-membraned organelle housing DNA chromosomes and transcribing mRNA; nucleolus assembles ribosomes.',
        color: 0x4f46e5,
        roughness: 0.35,
        metalness: 0.1,
        explodeDir: [0, 0.85, 0],
        build: () => {
          const group = new THREE.Group();
          const outer = new THREE.Mesh(
            new THREE.SphereGeometry(0.55, 28, 22),
            new THREE.MeshStandardMaterial({ color: 0x4f46e5, roughness: 0.35, metalness: 0.1 }),
          );
          const inner = new THREE.Mesh(
            new THREE.SphereGeometry(0.22, 18, 16),
            new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.2 }),
          );
          inner.position.set(0.12, 0.12, 0.1);
          group.add(outer, inner);
          group.position.set(0, 0.12, 0);
          return group;
        },
      },
      {
        id: 'mitochondria',
        name: 'Mitochondria',
        role: 'ATP Energy Powerhouse',
        detail: 'Site of aerobic cellular respiration (Krebs cycle and oxidative phosphorylation) producing ATP.',
        color: 0xf97316,
        roughness: 0.4,
        metalness: 0.08,
        explodeDir: [0.9, 0.4, 0.4],
        build: () => {
          const group = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4, metalness: 0.08 });
          const m1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.38, 8, 16), mat);
          m1.position.set(0.85, 0.15, 0.38);
          m1.rotation.set(0.4, 0.3, 0.8);
          const m2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.34, 8, 16), mat);
          m2.position.set(-0.78, -0.1, -0.45);
          m2.rotation.set(-0.3, 0.6, 1.1);
          group.add(m1, m2);
          return group;
        },
      },
      {
        id: 'golgi',
        name: 'Golgi Apparatus',
        role: 'Protein Packaging & Secretion',
        detail: 'Stacked cisternae that modify, sort, and package proteins and lipids into secretory vesicles.',
        color: 0x10b981,
        roughness: 0.5,
        metalness: 0.05,
        explodeDir: [-0.85, 0.5, 0.4],
        build: () => {
          const group = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.5, metalness: 0.05 });
          for (let i = 0; i < 4; i++) {
            const sac = new THREE.Mesh(new THREE.TorusGeometry(0.28 + i * 0.05, 0.045, 10, 24, Math.PI * 0.9), mat);
            sac.position.set(-0.72, 0.02 + i * 0.09, 0.42);
            sac.rotation.x = Math.PI / 2;
            group.add(sac);
          }
          return group;
        },
      },
      {
        id: 'er',
        name: 'Endoplasmic Reticulum',
        role: 'Protein & Lipid Synthesis Network',
        detail: 'Folded membrane network wrapping the nucleus; Rough ER carries ribosomes for protein synthesis.',
        color: 0xa5b4fc,
        roughness: 0.55,
        metalness: 0.04,
        explodeDir: [0.3, 0.55, -0.85],
        build: () => {
          const mat = new THREE.MeshStandardMaterial({ color: 0xa5b4fc, roughness: 0.55, metalness: 0.04 });
          const mesh = new THREE.Mesh(new THREE.TorusKnotGeometry(0.45, 0.07, 48, 10, 2, 3), mat);
          mesh.position.set(0.32, 0.05, -0.72);
          mesh.scale.set(0.9, 0.55, 0.75);
          return mesh;
        },
      },
    ],
  },
  lungs: {
    id: 'lungs',
    title: 'Respiratory System',
    subtitle: 'Trachea, bronchial tree, lungs & diaphragm',
    canAnimate: true,
    animateLabel: 'Breathing Cycle',
    structures: [
      {
        id: 'trachea',
        name: 'Trachea & Cartilage Rings',
        role: 'Airway Conduit',
        detail: 'Reinforced by C-shaped hyaline cartilage rings to stay open during inhalation and exhalation.',
        color: 0x93c5fd,
        roughness: 0.35,
        metalness: 0.1,
        explodeDir: [0, 0.85, 0],
        build: () => {
          const group = new THREE.Group();
          const tubeMat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.35, metalness: 0.1 });
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.3, 20), tubeMat);
          tube.position.set(0, 1.05, 0);
          group.add(tube);
          const ringMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.25, metalness: 0.15 });
          for (let i = 0; i < 6; i++) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 8, 20), ringMat);
            ring.position.set(0, 0.58 + i * 0.18, 0);
            ring.rotation.x = Math.PI / 2;
            group.add(ring);
          }
          return group;
        },
      },
      {
        id: 'right-lung',
        name: 'Right Lung (3 Lobes)',
        role: 'Gas Exchange Organ',
        detail: 'Contains superior, middle, and inferior lobes filled with millions of alveoli for O₂/CO₂ diffusion.',
        color: 0xfb7185,
        roughness: 0.62,
        metalness: 0.02,
        explodeDir: [-0.85, 0.1, 0],
        build: () => {
          const geo = new THREE.SphereGeometry(0.75, 28, 22);
          geo.scale(0.85, 1.45, 0.88);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.62, metalness: 0.02 }));
          m.position.set(-0.78, -0.05, 0);
          return m;
        },
      },
      {
        id: 'left-lung',
        name: 'Left Lung (2 Lobes)',
        role: 'Gas Exchange & Cardiac Notch',
        detail: 'Slightly narrower than the right lung to accommodate the cardiac notch where the heart sits.',
        color: 0xf43f5e,
        roughness: 0.6,
        metalness: 0.02,
        explodeDir: [0.85, 0.1, 0],
        build: () => {
          const geo = new THREE.SphereGeometry(0.72, 28, 22);
          geo.scale(0.8, 1.42, 0.85);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.6, metalness: 0.02 }));
          m.position.set(0.78, -0.05, 0);
          return m;
        },
      },
      {
        id: 'diaphragm',
        name: 'Diaphragm Dome',
        role: 'Primary Inspiratory Muscle',
        detail: 'Contracts downward to lower thoracic pressure during inhalation and relaxes upward during exhalation.',
        color: 0xfbbf24,
        roughness: 0.5,
        metalness: 0.08,
        explodeDir: [0, -0.85, 0],
        build: () => {
          const geo = new THREE.SphereGeometry(1.38, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.35);
          geo.scale(1.15, 0.55, 0.72);
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.5, metalness: 0.08, side: THREE.DoubleSide }));
          m.position.set(0, -1.22, 0);
          return m;
        },
      },
    ],
  },
};

function AnatomyModelStudio({ initialModel = 'heart' }: { initialModel?: AnatomyModelId }) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [modelId, setModelId] = useState<AnatomyModelId>(initialModel);
  const [selectedId, setSelectedId] = useState<string>(MODEL_SPECS[initialModel].structures[0].id);
  const [explode, setExplode] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [labels, setLabels] = useState<Array<{ id: string; name: string; x: number; y: number; visible: boolean }>>([]);

  const spec = MODEL_SPECS[modelId];
  const selectedStructure = useMemo(
    () => spec.structures.find(s => s.id === selectedId) || spec.structures[0],
    [spec, selectedId],
  );

  const explodeRef = useRef(explode);
  const animatingRef = useRef(animating);
  const selectedIdRef = useRef(selectedId);
  const requestRenderRef = useRef<() => void>(() => {});
  const resetViewRef = useRef<() => void>(() => {});
  const exportPngRef = useRef<() => void>(() => {});

  useEffect(() => {
    explodeRef.current = explode;
    requestRenderRef.current();
  }, [explode]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    requestRenderRef.current();
  }, [selectedId]);

  useEffect(() => {
    animatingRef.current = animating;
    requestRenderRef.current();
  }, [animating]);

  useEffect(() => {
    setSelectedId(MODEL_SPECS[modelId].structures[0].id);
    setExplode(0);
    setAnimating(false);
  }, [modelId]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = mount.clientWidth || 720;
    const height = mount.clientHeight || 460;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1b3d);
    scene.fog = new THREE.Fog(0x0f1b3d, 7, 16);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 40);
    camera.position.set(0.4, 0.7, 5.1);

    const renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x172554, 0.8);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e6, 1.55);
    keyLight.position.set(4, 6, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    rimLight.position.set(-4, 2, -4);
    scene.add(rimLight);

    // Ground contact disc
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 48),
      new THREE.MeshStandardMaterial({ color: 0x172554, roughness: 0.9, metalness: 0.05 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.05;
    floor.receiveShadow = true;
    scene.add(floor);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.4;
    controls.maxDistance = 9.5;
    controls.target.set(0, 0, 0);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const partObjects: Array<{ info: StructureInfo; obj: THREE.Object3D; basePos: THREE.Vector3 }> = [];
    const clickableMeshes: THREE.Mesh[] = [];

    for (const info of MODEL_SPECS[modelId].structures) {
      const obj = info.build();
      obj.userData.structureId = info.id;
      obj.traverse(child => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.userData.structureId = info.id;
          mesh.castShadow = !isSoftwareGl;
          mesh.receiveShadow = !isSoftwareGl;
          clickableMeshes.push(mesh);
        }
      });
      partObjects.push({ info, obj, basePos: obj.position.clone() });
      rootGroup.add(obj);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const _proj = new THREE.Vector3();
    const _boxCenter = new THREE.Vector3();
    const _box = new THREE.Box3();
    const clock = new THREE.Clock();

    let currentExplode = 0;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const updateTransformsAndLabels = (dt: number, elapsed: number) => {
      currentExplode = THREE.MathUtils.damp(currentExplode, explodeRef.current, 7, Math.min(dt, 0.1));
      const beatScale =
        animatingRef.current && MODEL_SPECS[modelId].canAnimate
          ? 1 + Math.sin(elapsed * (modelId === 'heart' ? 5.2 : 2.2)) * 0.055
          : 1;
      rootGroup.scale.setScalar(beatScale);

      const nextLabels: Array<{ id: string; name: string; x: number; y: number; visible: boolean }> = [];
      const canvasW = mount.clientWidth || 720;
      const canvasH = mount.clientHeight || 460;

      for (const part of partObjects) {
        const [ex, ey, ez] = part.info.explodeDir;
        part.obj.position.set(
          part.basePos.x + ex * currentExplode,
          part.basePos.y + ey * currentExplode,
          part.basePos.z + ez * currentExplode,
        );
        const isSel = part.info.id === selectedIdRef.current;
        part.obj.traverse(child => {
          if ((child as THREE.Mesh).isMesh) {
            const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
            if (mat && 'emissive' in mat) {
              mat.emissive.setHex(isSel ? 0xfbbf24 : 0x000000);
              mat.emissiveIntensity = isSel ? 0.28 : 0;
            }
          }
        });
        _box.setFromObject(part.obj);
        _box.getCenter(_boxCenter);
        _proj.copy(_boxCenter).project(camera);
        nextLabels.push({
          id: part.info.id,
          name: part.info.name,
          x: ((_proj.x + 1) / 2) * canvasW,
          y: ((-_proj.y + 1) / 2) * canvasH,
          visible: _proj.z < 1,
        });
      }
      setLabels(nextLabels);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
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
        const dt = clock.getDelta();
        const elapsed = clock.getElapsedTime();
        controls.update();
        updateTransformsAndLabels(dt || 0.016, elapsed);
        renderer.render(scene, camera);

        const stillSettling =
          Math.abs(currentExplode - explodeRef.current) > 0.01 ||
          (animatingRef.current && MODEL_SPECS[modelId].canAnimate);

        const done = () => {
          renderBusy = false;
          if (renderDirty || stillSettling) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    resetViewRef.current = () => {
      camera.position.set(0.4, 0.7, 5.1);
      controls.target.set(0, 0, 0);
      setExplode(0);
      requestRender();
    };
    exportPngRef.current = () => {
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `studystein-3d-${modelId}.png`;
      a.click();
    };

    controls.addEventListener('change', requestRender);

    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.structureId as string | undefined;
        if (hitId) setSelectedId(hitId);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || 720;
      const h = mount.clientHeight || 460;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) renderer.compile(scene, camera);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      rootGroup.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach(x => x.dispose());
          else m.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, [modelId]);

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <div className="panel" style={{ padding: '16px 18px', display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <span className="field-label">3D ANATOMY & CELLULAR STUDIO</span>
          <h2 style={{ margin: '4px 0 0', fontSize: '18px', color: '#172554' }}>{spec.title}</h2>
          <p style={{ margin: '3px 0 0', fontSize: '11px', color: '#64748b' }}>{spec.subtitle}</p>
          <p className="honesty-note">Simplified illustrative model only; not a medically accurate reference or to scale. Check structure names and positions against your textbook.</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {(Object.keys(MODEL_SPECS) as AnatomyModelId[]).map(id => (
            <button
              key={id}
              type="button"
              className={modelId === id ? 'primary-btn' : 'secondary-btn'}
              onClick={() => setModelId(id)}
            >
              {MODEL_SPECS[id].title}
            </button>
          ))}
        </div>
      </div>

      {/* Unobstructed 3D Viewport + Collapsible Bottom Dock */}
      <div style={{ position: 'relative', height: '480px', borderRadius: '14px', overflow: 'hidden', border: '1px solid #1e3a8a', background: '#0f1b3d' }}>
        <div ref={canvasMountRef} style={{ width: '100%', height: '100%' }} />

        {/* Projected 3D labels */}
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
          {labels.filter(l => l.visible).map(lbl => (
            <button
              key={lbl.id}
              type="button"
              onClick={() => setSelectedId(lbl.id)}
              style={{
                pointerEvents: 'auto',
                position: 'absolute',
                left: `${lbl.x}px`,
                top: `${lbl.y}px`,
                transform: 'translate(-50%, -50%)',
                padding: '3px 8px',
                borderRadius: '6px',
                border: selectedId === lbl.id ? '1px solid #fbbf24' : '1px solid rgba(165, 180, 252, 0.45)',
                background: selectedId === lbl.id ? '#172554' : 'rgba(15, 27, 61, 0.88)',
                color: selectedId === lbl.id ? '#fbbf24' : '#e2e8f0',
                fontSize: '10px',
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {lbl.name}
            </button>
          ))}
        </div>

        {/* Collapsible bottom control dock (solid rgba surface, zero backdrop-filter over WebGL) */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: '12px',
            transform: dockCollapsed ? 'translate(-50%, calc(100% - 28px))' : 'translate(-50%, 0)',
            transition: 'transform 0.22s ease',
            width: 'min(92%, 780px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <button
            type="button"
            onClick={() => setDockCollapsed(c => !c)}
            style={{
              border: '1px solid #334155',
              borderBottom: 0,
              borderRadius: '8px 8px 0 0',
              padding: '4px 12px',
              background: 'rgba(23, 37, 84, 0.94)',
              color: '#cbd5e1',
              fontSize: '10px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            {dockCollapsed ? <><ChevronUp size={13} /> Show Controls</> : <><ChevronDown size={13} /> Hide Controls</>}
          </button>
          <div
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: '12px',
              border: '1px solid #334155',
              background: 'rgba(23, 37, 84, 0.95)',
              color: '#f8fafc',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '12px',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
              <Layers size={14} color="#60a5fa" />
              <span>Exploded View</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={explode}
                onChange={e => setExplode(Number(e.target.value))}
              />
            </label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {spec.canAnimate && (
                <button type="button" className="secondary-btn" onClick={() => setAnimating(a => !a)}>
                  {animating ? <><Pause size={13} /> Pause {spec.animateLabel}</> : <><Play size={13} /> {spec.animateLabel}</>}
                </button>
              )}
              <button type="button" className="secondary-btn" onClick={() => resetViewRef.current()}>
                <RotateCcw size={13} /> Reset Camera
              </button>
              <button type="button" className="secondary-btn" onClick={() => exportPngRef.current()}>
                <Camera size={13} /> Snapshot PNG
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Clickable structure index & explanation */}
      <div className="panel" style={{ padding: '16px 18px', display: 'grid', gridTemplateColumns: 'minmax(220px, 0.85fr) minmax(260px, 1.15fr)', gap: '16px' }}>
        <div>
          <span className="field-label">ANATOMICAL STRUCTURES (CLICK IN 3D OR LIST)</span>
          <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
            {spec.structures.map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedId(st.id)}
                className={`output-option ${selectedId === st.id ? 'checked' : ''}`}
              >
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: `#${st.color.toString(16).padStart(6, '0')}` }} />
                <span>{st.name}</span>
              </button>
            ))}
          </div>
        </div>
        <div style={{ background: '#f8fafc', borderRadius: '10px', padding: '14px', border: '1px solid #e2e8f0' }}>
          <span className="field-label">{selectedStructure.role.toUpperCase()}</span>
          <h3 style={{ margin: '6px 0', fontSize: '16px', color: '#172554' }}>{selectedStructure.name}</h3>
          <p style={{ margin: 0, fontSize: '12px', color: '#334155', lineHeight: 1.65 }}>{selectedStructure.detail}</p>
          <p style={{ margin: '10px 0 0', fontSize: '10px', color: '#64748b' }}>Drag to rotate · Scroll to zoom · Right-drag to pan · Click any anatomical part for details.</p>
        </div>
      </div>
    </div>
  );
}

interface AnatomyStudioProps {
  initialModel?: AnatomyModelId;
  topic?: string;
  subject?: string;
  grade?: string;
  sourceText?: string;
}

export function AnatomyStudio({
  initialModel = 'heart',
  topic = '',
  subject = 'Science',
  grade = '9',
  sourceText = '',
}: AnatomyStudioProps) {
  const [mode, setMode] = useState<'explorer' | 'anatomy'>('explorer');

  return (
    <div className="studio-stack">
      <div className="studio-tab-bar" role="tablist" aria-label="3D learning modes">
        <button type="button" role="tab" aria-selected={mode === 'explorer'} className={`studio-tab-btn ${mode === 'explorer' ? 'active' : ''}`} onClick={() => setMode('explorer')}>
          AI 3D Explorer
        </button>
        <button type="button" role="tab" aria-selected={mode === 'anatomy'} className={`studio-tab-btn ${mode === 'anatomy' ? 'active' : ''}`} onClick={() => setMode('anatomy')}>
          Anatomy Models
        </button>
      </div>
      {mode === 'explorer'
        ? <Explorer3DStudio topic={topic} subject={subject} grade={grade} sourceText={sourceText} />
        : <AnatomyModelStudio initialModel={initialModel} />}
    </div>
  );
}
