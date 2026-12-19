import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Scene3DSpec } from '../types';

const palette: Record<Extract<Scene3DSpec, { status: 'supported' }>['objects'][number]['color'], number> = {
  blue: 0x60a5fa,
  indigo: 0xa5b4fc,
  gold: 0xfbbf24,
  red: 0xef4444,
  green: 0x34d399,
  purple: 0xc084fc,
  gray: 0x94a3b8,
  white: 0xf8fafc,
  orange: 0xfb923c,
};

interface Props {
  spec: Extract<Scene3DSpec, { status: 'supported' }>;
  hiddenIds: Set<string>;
  selectedId: string;
  resetKey: number;
  onSelect: (id: string) => void;
  onRendererError: (message: string) => void;
}

function makeLabelSprite(text: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas text rendering is unavailable.');
  context.fillStyle = 'rgba(23, 37, 84, 0.94)';
  context.beginPath();
  context.roundRect(4, 8, 504, 112, 22);
  context.fill();
  context.strokeStyle = '#a5b4fc';
  context.lineWidth = 5;
  context.stroke();
  context.fillStyle = '#ffffff';
  context.font = 'bold 38px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text.slice(0, 40), 256, 64, 470);
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(1.7, 0.43, 1);
  sprite.renderOrder = 2;
  return sprite;
}

function makeGeometry(primitive: Extract<Scene3DSpec, { status: 'supported' }>['objects'][number]['primitive']) {
  switch (primitive) {
    case 'sphere': return new THREE.SphereGeometry(1, 24, 16);
    case 'box': return new THREE.BoxGeometry(1.5, 1.5, 1.5);
    case 'cylinder': return new THREE.CylinderGeometry(0.7, 0.7, 1.7, 24);
    case 'cone': return new THREE.ConeGeometry(0.85, 1.7, 24);
    case 'torus': return new THREE.TorusGeometry(0.75, 0.24, 12, 32);
    case 'plane': return new THREE.PlaneGeometry(1.5, 1.5);
  }
}

export function Explorer3DScene({ spec, hiddenIds, selectedId, resetKey, onSelect, onRendererError }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const objectsRef = useRef(new Map<string, THREE.Group>());
  const sceneRef = useRef<THREE.Scene | null>(null);
  const drawRef = useRef<(() => void) | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const onSelectRef = useRef(onSelect);
  const onRendererErrorRef = useRef(onRendererError);
  const [ready, setReady] = useState(false);
  onSelectRef.current = onSelect;
  onRendererErrorRef.current = onRendererError;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      onRendererErrorRef.current('This device could not create a WebGL context. Use the text explanation or try another device.');
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1b3d);
    const width = mount.clientWidth || 640;
    const height = mount.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
    camera.position.set(spec.camera.position.x, spec.camera.position.y, spec.camera.position.z);
    camera.lookAt(spec.camera.target.x, spec.camera.target.y, spec.camera.target.z);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.replaceChildren(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x172554, 1.7));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 7, 8);
    scene.add(keyLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.enablePan = true;
    controls.minDistance = 3;
    controls.maxDistance = 24;
    controls.target.set(spec.camera.target.x, spec.camera.target.y, spec.camera.target.z);
    const draw = () => renderer.render(scene, camera);
    controls.addEventListener('change', draw);

    const objectMap = new Map<string, THREE.Group>();
    for (const item of spec.objects) {
      const group = new THREE.Group();
      group.position.set(item.position.x, item.position.y, item.position.z);
      group.scale.set(item.scale.x, item.scale.y, item.scale.z);
      group.userData.objectId = item.id;

      const material = new THREE.MeshStandardMaterial({
        color: palette[item.color],
        roughness: 0.48,
        metalness: 0.04,
        emissive: 0x000000,
      });
      const mesh = new THREE.Mesh(makeGeometry(item.primitive), material);
      mesh.userData.objectId = item.id;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      const label = makeLabelSprite(item.label);
      label.position.y = item.scale.y + 0.5;
      label.userData.objectId = item.id;
      group.add(label);
      scene.add(group);
      objectMap.set(item.id, group);
    }

    for (const relationship of spec.relationships) {
      const from = objectMap.get(relationship.from);
      const to = objectMap.get(relationship.to);
      if (!from || !to) continue;
      const points = [from.position.clone(), to.position.clone()];
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.8 }));
      line.userData = { from: relationship.from, to: relationship.to };
      scene.add(line);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(Array.from(objectMap.values()).flatMap(group => group.children), true);
      const id = hits[0]?.object.userData.objectId as string | undefined;
      if (id) onSelectRef.current(id);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const resizeObserver = new ResizeObserver(() => {
      const nextWidth = mount.clientWidth || 640;
      const nextHeight = mount.clientHeight || 420;
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
      draw();
    });
    resizeObserver.observe(mount);

    objectsRef.current = objectMap;
    sceneRef.current = scene;
    drawRef.current = draw;
    controlsRef.current = controls;
    cameraRef.current = camera;
    rendererRef.current = renderer;
    setReady(true);
    draw();

    return () => {
      setReady(false);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.removeEventListener('change', draw);
      controls.dispose();
      for (const object of objectMap.values()) {
        object.traverse(child => {
          if (child instanceof THREE.Mesh || child instanceof THREE.Sprite) {
            child.geometry?.dispose();
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const item of materials) {
              if (item instanceof THREE.SpriteMaterial) item.map?.dispose();
              item.dispose();
            }
          }
        });
      }
      scene.traverse(child => {
        if (child instanceof THREE.Line) {
          child.geometry.dispose();
          child.material.dispose();
        }
      });
      renderer.dispose();
      mount.replaceChildren();
      objectsRef.current.clear();
      sceneRef.current = null;
      drawRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
    };
  }, [spec]);

  useEffect(() => {
    for (const object of spec.objects) {
      const group = objectsRef.current.get(object.id);
      if (group) group.visible = !hiddenIds.has(object.id);
    }
    for (const child of sceneRef.current?.children || []) {
      if (child instanceof THREE.Line && child.userData.from && child.userData.to) {
        child.visible = !hiddenIds.has(String(child.userData.from)) && !hiddenIds.has(String(child.userData.to));
      }
    }
    drawRef.current?.();
  }, [hiddenIds, spec]);

  useEffect(() => {
    for (const [id, group] of objectsRef.current) {
      group.traverse(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
          child.material.emissive.setHex(selectedId === id ? 0xfbbf24 : 0x000000);
          child.material.emissiveIntensity = selectedId === id ? 0.32 : 0;
        }
      });
    }
    drawRef.current?.();
  }, [selectedId]);

  useEffect(() => {
    if (resetKey === 0 || !cameraRef.current || !controlsRef.current) return;
    cameraRef.current.position.set(spec.camera.position.x, spec.camera.position.y, spec.camera.position.z);
    controlsRef.current.target.set(spec.camera.target.x, spec.camera.target.y, spec.camera.target.z);
    controlsRef.current.update();
  }, [resetKey, spec]);

  return (
    <div
      ref={mountRef}
      role="img"
      aria-label={`Interactive schematic 3D model: ${spec.title}`}
      style={{ position: 'relative', minHeight: 360, height: 'min(58vh, 560px)', borderRadius: 12, overflow: 'hidden', background: '#0f1b3d' }}
      data-render-ready={ready}
    />
  );
}
