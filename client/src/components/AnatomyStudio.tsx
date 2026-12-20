import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AlertCircle, LoaderCircle, RotateCcw, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { ExplorerComponent, ExplorerScene } from '../types';

interface Props {
  scene: ExplorerScene | null;
  onSceneChange: (scene: ExplorerScene) => void;
  topic: string;
  grade: string;
  context: string;
}

interface SceneResponse {
  result: { status: 'ready'; scene: ExplorerScene } | { status: 'clarification'; question: string };
  provider: string;
}

const palette: Record<ExplorerComponent['color'], number> = {
  navy: 0x172554,
  blue: 0x60a5fa,
  indigo: 0xa5b4fc,
  gold: 0xfbbf24,
  red: 0xef4444,
  green: 0x22c55e,
  slate: 0x64748b,
};

function geometryFor(component: ExplorerComponent): THREE.BufferGeometry {
  const [width, height, depth] = component.dimensions;
  switch (component.geometry) {
    case 'box': return new THREE.BoxGeometry(width, height, depth);
    case 'sphere': {
      const sphere = new THREE.SphereGeometry(1, 28, 20);
      sphere.scale(width, height, depth);
      return sphere;
    }
    case 'cylinder': return new THREE.CylinderGeometry(width, width, height, 28);
    case 'cone': return new THREE.ConeGeometry(width, height, 28);
    case 'torus': return new THREE.TorusGeometry(width, Math.max(0.05, depth / 4), 16, 36);
  }
}

function disposeGroup(group: THREE.Group) {
  for (const object of group.children) {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => material.dispose());
    }
  }
  group.clear();
}

export function AnatomyStudio({ scene, onSceneChange, topic, grade, context }: Props) {
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [provider, setProvider] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [explosion, setExplosion] = useState(0);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const modelTopic = topic || request;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth || 640, 430);
    renderer.setClearColor(0xf8fafc);
    host.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(42, (host.clientWidth || 640) / 430, 0.1, 100);
    camera.position.set(6, 5, 8);
    const world = new THREE.Scene();
    world.background = new THREE.Color(0xf8fafc);
    world.add(new THREE.HemisphereLight(0xffffff, 0x64748b, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2.2);
    light.position.set(5, 8, 6);
    world.add(light);
    world.add(new THREE.GridHelper(8, 16, 0xcbd5e1, 0xe2e8f0));
    const group = new THREE.Group();
    world.add(group);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0, 0);

    rendererRef.current = renderer;
    cameraRef.current = camera;
    controlsRef.current = controls;
    groupRef.current = group;
    let frame = 0;
    const animate = () => {
      controls.update();
      renderer.render(world, camera);
      frame = requestAnimationFrame(animate);
    };
    animate();

    const resizeObserver = new ResizeObserver(() => {
      const width = host.clientWidth || 640;
      renderer.setSize(width, 430);
      camera.aspect = width / 430;
      camera.updateProjectionMatrix();
    });
    resizeObserver.observe(host);
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      controls.dispose();
      disposeGroup(group);
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = groupRef.current;
    if (!group || !scene) return;
    disposeGroup(group);
    for (const component of scene.components) {
      const material = new THREE.MeshStandardMaterial({
        color: palette[component.color],
        roughness: 0.55,
        metalness: 0.12,
        emissive: component.id === selectedId ? 0x334155 : 0x000000,
      });
      const mesh = new THREE.Mesh(geometryFor(component), material);
      const offset = component.explodeDirection.map(value => value * explosion);
      mesh.position.set(
        component.position[0] + offset[0],
        component.position[1] + offset[1],
        component.position[2] + offset[2],
      );
      mesh.userData.componentId = component.id;
      mesh.visible = !hiddenIds.includes(component.id);
      group.add(mesh);
    }
  }, [scene, selectedId, hiddenIds, explosion]);

  useEffect(() => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const group = groupRef.current;
    if (!renderer || !camera || !group) return;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const selectObject = (event: PointerEvent) => {
      const bounds = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(group.children, false)[0];
      if (hit?.object.userData.componentId) setSelectedId(String(hit.object.userData.componentId));
    };
    renderer.domElement.addEventListener('pointerup', selectObject);
    return () => renderer.domElement.removeEventListener('pointerup', selectObject);
  }, [scene]);

  const generate = async () => {
    const requested = request.trim() || topic.trim();
    if (requested.length < 3) {
      setError('Describe an object or system to break down.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await api<SceneResponse>('/api/explorer/spec', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ request: requested, topic: topic || requested, grade, context }),
      });
      setProvider(response.provider);
      if (response.result.status === 'clarification') {
        setError(response.result.question);
        return;
      }
      onSceneChange(response.result.scene);
      setSelectedId(response.result.scene.components[0]?.id || '');
      setHiddenIds([]);
      setExplosion(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : '3D scene generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const resetScene = () => {
    setExplosion(0);
    setHiddenIds([]);
    setSelectedId('');
    cameraRef.current?.position.set(6, 5, 8);
    controlsRef.current?.target.set(0, 0, 0);
    controlsRef.current?.update();
  };

  const selectedComponent = scene?.components.find(component => component.id === selectedId);

  return (
    <div className="panel studio-card">
      <div className="panel-heading compact-inline">
        <div className="step-number"><Sparkles size={15} /></div>
        <div>
          <h2>Dynamic 3D Explorer</h2>
          <p>Ask for an object breakdown. AI returns bounded component data rendered with allow-listed Three.js primitives.</p>
        </div>
        {provider && <span className="pill-tag">{provider}</span>}
      </div>
      <div className="studio-form-row">
        <input
          className="studio-input studio-grow"
          value={request}
          onChange={event => setRequest(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') void generate();
          }}
          placeholder={modelTopic ? `Break down ${modelTopic}…` : 'e.g. /breakthrough smartphone'}
          aria-label="3D object breakdown request"
        />
        <button type="button" className="primary-btn" onClick={() => void generate()} disabled={busy}>
          {busy ? <><LoaderCircle size={14} className="spin" /> Building…</> : <><Sparkles size={14} /> Break Down</>}
        </button>
      </div>
      {error && <p className="inline-error"><AlertCircle size={14} /> {error}</p>}
      {!scene ? (
        <div className="studio-empty">
          <b>Start with any object or system</b>
          <p>Examples include devices, machines, vehicles, cells, and organs. Commercial-product details are schematic unless grounded in supplied source material.</p>
        </div>
      ) : (
        <div className="explorer-layout">
          <div className="explorer-main">
            <div className="lesson-meta">
              <span>{scene.topic}</span>
              <span>AI-generated, check against your textbook.</span>
            </div>
            <h3>{scene.title}</h3>
            <div ref={hostRef} className="explorer-canvas" aria-label="Interactive 3D scene. Drag to rotate; scroll to zoom." />
            <div className="simulation-controls">
              <label className="simulation-control">
                <span>Exploded view: {explosion.toFixed(1)}×</span>
                <input type="range" min="0" max="1.5" step="0.1" value={explosion} onChange={event => setExplosion(Number(event.target.value))} />
              </label>
              <button type="button" className="secondary-btn" onClick={resetScene}><RotateCcw size={14} /> Reset view</button>
            </div>
            <p className="muted-copy">{scene.accuracyNote}</p>
          </div>
          <aside className="explorer-components">
            <h4>Components</h4>
            <div className="explorer-component-list">
              {scene.components.map(component => {
                const parent = scene.components.find(item => item.id === component.parentId);
                const isHidden = hiddenIds.includes(component.id);
                return (
                  <div key={component.id} className={`explorer-component ${selectedId === component.id ? 'selected' : ''}`}>
                    <button type="button" className="explorer-component-select" onClick={() => setSelectedId(component.id)}>
                      <b>{component.name}</b>
                      {parent && <small>Part of {parent.name}</small>}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setHiddenIds(ids => isHidden ? ids.filter(id => id !== component.id) : [...ids, component.id])}
                    >
                      {isHidden ? 'Show' : 'Hide'}
                    </button>
                  </div>
                );
              })}
            </div>
            {selectedComponent && (
              <div className="explorer-inspector">
                <span className="pill-tag">Selected component</span>
                <h4>{selectedComponent.name}</h4>
                <p>{selectedComponent.function}</p>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
