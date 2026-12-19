import { describe, expect, it } from 'vitest';
import {
  centralGravityAcceleration,
  pendulumAngularAcceleration,
  projectileAcceleration,
  vacuumProjectileMetrics,
} from './simulationMath.js';
import { Scene3DSpecSchema, SimulationSpecSchema } from './types.js';

describe('validated visual-learning specifications', () => {
  it('accepts a bounded schematic scene and rejects invalid geometry or relationships', () => {
    const scene = {
      status: 'supported',
      topic: 'Moon phases',
      subject: 'Astronomy',
      grade: '8',
      title: 'Moon phases',
      sceneType: 'schematic',
      explanation: 'The scene shows the relative positions of the Sun, Earth, and Moon.',
      limitationsNote: 'Sizes and distances are simplified and are not to scale.',
      sourceQuotes: [],
      camera: { position: { x: 0, y: 4, z: 8 }, target: { x: 0, y: 0, z: 0 } },
      objects: [
        { id: 'sun', primitive: 'sphere', label: 'Sun', explanation: 'Light source.', position: { x: -3, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, color: 'gold', canHide: true },
        { id: 'earth', primitive: 'sphere', label: 'Earth', explanation: 'Observer location.', position: { x: 0, y: 0, z: 0 }, scale: { x: 0.6, y: 0.6, z: 0.6 }, color: 'blue', canHide: false },
      ],
      relationships: [{ from: 'sun', to: 'earth', label: 'illuminates' }],
    };
    expect(Scene3DSpecSchema.safeParse(scene).success).toBe(true);
    expect(Scene3DSpecSchema.safeParse({
      ...scene,
      objects: scene.objects.map(object => ({ ...object, primitive: 'custom-code' })),
    }).success).toBe(false);
    expect(Scene3DSpecSchema.safeParse({
      ...scene,
      relationships: [{ from: 'sun', to: 'missing', label: 'invalid' }],
    }).success).toBe(false);
  });

  it('allows only supported deterministic simulation models with bounded parameters', () => {
    const spec = {
      status: 'supported',
      topic: 'Simple pendulum',
      subject: 'Physics',
      grade: '9',
      title: 'Pendulum period',
      explanation: 'Change length and compare the resulting pendulum motion.',
      limitationsNote: 'The model assumes a rigid, massless rod and no friction.',
      model: { id: 'pendulum', parameters: { lengthM: 1.5, gravity: 9.81, initialAngleDeg: 25 } },
    };
    expect(SimulationSpecSchema.safeParse(spec).success).toBe(true);
    expect(SimulationSpecSchema.safeParse({
      ...spec,
      model: { id: 'arbitrary-equation', parameters: {} },
    }).success).toBe(false);
    expect(SimulationSpecSchema.safeParse({
      ...spec,
      model: { id: 'pendulum', parameters: { ...spec.model.parameters, lengthM: -1 } },
    }).success).toBe(false);
  });
});

describe('deterministic simulation equations', () => {
  it('uses the nonlinear pendulum equation and validates its inputs', () => {
    expect(pendulumAngularAcceleration(0, 9.81, 2)).toBeCloseTo(0);
    expect(pendulumAngularAcceleration(Math.PI / 2, 9.81, 2)).toBeCloseTo(-4.905);
    expect(() => pendulumAngularAcceleration(0, 9.81, 0)).toThrow(RangeError);
  });

  it('calculates gravity and quadratic drag acceleration with correct signs', () => {
    expect(projectileAcceleration(3, 4, 10)).toEqual({ x: -0, y: -10 });
    const withDrag = projectileAcceleration(3, 4, 10, 0.02);
    expect(withDrag.x).toBeCloseTo(-0.3);
    expect(withDrag.y).toBeCloseTo(-10.4);
    expect(() => projectileAcceleration(1, 1, 0)).toThrow(RangeError);
  });

  it('matches the vacuum projectile range at 45 degrees', () => {
    const metrics = vacuumProjectileMetrics(20, Math.PI / 4, 10);
    expect(metrics.flightTimeS).toBeCloseTo(2 * Math.sqrt(2));
    expect(metrics.rangeM).toBeCloseTo(40);
  });

  it('uses an inverse-square central gravitational acceleration', () => {
    expect(centralGravityAcceleration(1, 0, 2)).toEqual({ x: -2, y: -0 });
    expect(centralGravityAcceleration(2, 0, 2)).toEqual({ x: -0.5, y: -0 });
    expect(() => centralGravityAcceleration(0, 0, 2)).toThrow(RangeError);
  });
});
