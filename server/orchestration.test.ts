import { describe, expect, it } from 'vitest';
import {
  LearningMemorySchema,
  OrchestrationIntentSchema,
  OrchestrationRequestSchema,
  appendTutorTurn,
  createLearningMemory,
  updateLearningMemory,
} from './orchestration.js';
import { ExplorerSceneSchema, SimulationSpecSchema } from './types.js';

const request = OrchestrationRequestSchema.parse({
  sessionId: '00000000-0000-4000-8000-000000000001',
  message: 'Explain photosynthesis.',
});

const intent = OrchestrationIntentSchema.parse({
  intent: 'explain_concept',
  topic: 'Photosynthesis',
  subject: 'Biology',
  grade: '9',
  contextSource: 'latest_message',
  outputType: 'text',
  parameters: {},
  requiredCapabilities: ['text_generation'],
  confidence: 0.96,
  requiresClarification: false,
  clarificationQuestion: null,
});

describe('contextual orchestration memory', () => {
  it('rejects invalid session identifiers and unsupported intent shapes', () => {
    expect(OrchestrationRequestSchema.safeParse({ ...request, sessionId: 'not-a-uuid' }).success).toBe(false);
    expect(OrchestrationIntentSchema.safeParse({ ...intent, outputType: 'arbitrary-code' }).success).toBe(false);
  });

  describe('validated simulation specifications', () => {
    it('accepts only bounded parameters for allow-listed deterministic solvers', () => {
      const valid = {
        title: 'Pendulum motion',
        topic: 'Pendulum',
        subject: 'Physics',
        grade: '9',
        explanation: 'A pendulum swings because gravity pulls its bob toward the lowest point.',
        limitationsNote: 'This renderer uses the small-angle approximation and omits air resistance.',
        model: 'pendulum',
        parameters: { initialAngleDeg: 20, lengthM: 1.2, gravityMps2: 9.81 },
      };
      expect(SimulationSpecSchema.safeParse(valid).success).toBe(true);
      expect(SimulationSpecSchema.safeParse({
        ...valid,
        parameters: { ...valid.parameters, code: 'alert(1)' },
      }).success).toBe(false);
      expect(SimulationSpecSchema.safeParse({
        ...valid,
        parameters: { ...valid.parameters, lengthM: 500 },
      }).success).toBe(false);
      expect(SimulationSpecSchema.safeParse({ ...valid, model: 'arbitrary-script' }).success).toBe(false);
    });

    it('accepts only bounded scene primitives with valid component relationships', () => {
      const scene = {
        title: 'Illustrative smartphone breakdown',
        topic: 'Smartphone',
        components: [
          {
            id: 'shell',
            name: 'Outer shell',
            function: 'Protects and supports the internal components.',
            geometry: 'box',
            position: [0, 0, 0],
            dimensions: [1, 1.8, 0.3],
            explodeDirection: [0, 0, 0],
            color: 'navy',
          },
          {
            id: 'battery',
            name: 'Battery',
            function: 'Stores electrical energy for the device.',
            parentId: 'shell',
            geometry: 'box',
            position: [0, 0, 0],
            dimensions: [0.7, 0.9, 0.12],
            explodeDirection: [0, -1, 0],
            color: 'gold',
          },
        ],
        accuracyNote: 'Illustrative layout; exact commercial device internals are not verified.',
      };
      expect(ExplorerSceneSchema.safeParse(scene).success).toBe(true);
      expect(ExplorerSceneSchema.safeParse({
        ...scene,
        components: scene.components.map((component, index) => index ? { ...component, parentId: 'missing' } : component),
      }).success).toBe(false);
      expect(ExplorerSceneSchema.safeParse({
        ...scene,
        components: scene.components.map((component, index) => index ? { ...component, geometry: 'script' } : component),
      }).success).toBe(false);
    });
  });

  it('keeps bounded, topic-aware session state and redacts contact details', () => {
    let memory = createLearningMemory();
    memory = updateLearningMemory(memory, {
      ...request,
      message: 'Actually, use this email learner@example.com and explain photosynthesis.',
    }, intent);
    memory = appendTutorTurn(memory, 'The process starts when a plant absorbs light.');

    expect(memory.topic).toBe('Photosynthesis');
    expect(memory.recentTurns).toHaveLength(2);
    expect(JSON.stringify(memory)).not.toContain('learner@example.com');
    expect(memory.userCorrections).toHaveLength(1);

    for (let index = 0; index < 12; index += 1) {
      memory = updateLearningMemory(memory, { ...request, message: `Follow-up question ${index}?` }, intent);
      memory = appendTutorTurn(memory, `Reply ${index}`);
    }

    expect(LearningMemorySchema.parse(memory)).toBeDefined();
    expect(memory.recentTurns).toHaveLength(8);
    expect(memory.recentQuestions.length).toBeLessThanOrEqual(8);
  });
});
