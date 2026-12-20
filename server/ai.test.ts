import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateLesson, generateSimulationSpec, providerStatus } from './ai.js';
import { DiagramVisualSchema } from './types.js';

const envNames = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'AI_PROVIDER_ORDER', 'GROQ_MODEL', 'OPENROUTER_MODEL'];
const original = Object.fromEntries(envNames.map(name => [name, process.env[name]]));

afterEach(() => {
  vi.restoreAllMocks();
  for (const [name, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const validLesson = {
  title: 'Forces',
  overview: 'Forces can change an object’s motion.',
  keyConcepts: [{ term: 'Force', explanation: 'A push or pull.' }],
  slides: Array.from({ length: 3 }, (_, index) => ({ title: `Slide ${index + 1}`, bullets: ['One clear idea'] })),
  scenes: Array.from({ length: 2 }, (_, index) => ({ title: `Scene ${index + 1}`, narration: 'Explain the idea.', visual: 'Show the relationship.' })),
  quiz: [{ question: 'What can a force change?', choices: ['Motion', 'Color'], answerIndex: 0, explanation: 'Forces change motion.' }],
  sources: [],
};

describe('provider adapter safety',()=>{
  it('accepts allow-listed diagram data and rejects dangling connections', () => {
    const diagram = {
      title: 'Water cycle',
      subtitle: 'How water moves through the environment',
      nodes: [
        { id: 'evaporation', label: 'Evaporation', detail: 'Liquid water becomes vapour.', color: 'blue' },
        { id: 'clouds', label: 'Clouds', detail: 'Water vapour cools and condenses.', color: 'indigo' },
      ],
      connections: [{ from: 'evaporation', to: 'clouds', label: 'condenses' }],
    };

    expect(DiagramVisualSchema.parse(diagram)).toEqual(diagram);
    expect(() => DiagramVisualSchema.parse({
      ...diagram,
      connections: [{ from: 'evaporation', to: 'rain', label: 'falls' }],
    })).toThrow();
  });

  it('routes generated simulation data through schema validation and a text provider fallback', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const specification = {
      status: 'ready',
      simulation: {
        title: 'Pendulum motion',
        topic: 'Pendulum',
        subject: 'Physics',
        grade: '9',
        explanation: 'A pendulum swings because gravity pulls its bob toward the lowest point.',
        limitationsNote: 'This renderer uses the small-angle approximation and omits air resistance.',
        model: 'pendulum',
        parameters: { initialAngleDeg: 20, lengthM: 1.2, gravityMps2: 9.81 },
      },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(specification) } }] })),
    );

    const result = await generateSimulationSpec({
      request: 'Show how a pendulum moves',
      topic: 'Pendulum',
      subject: 'Physics',
      grade: '9',
      context: '',
    });

    expect(result.provider).toBe('groq');
    expect(result.result.status).toBe('ready');
    if (result.result.status === 'ready' && result.result.simulation.model === 'pendulum') {
      expect(result.result.simulation.parameters.lengthM).toBe(1.2);
    } else {
      throw new Error('Expected the generated pendulum specification.');
    }
    expect(fetchMock.mock.calls[0][0]).toContain('api.groq.com');
  });

  it('returns only readiness flags rather than secret values',()=>{
    process.env.GEMINI_API_KEY='unit-test-secret';process.env.GROQ_API_KEY='';process.env.OPENROUTER_API_KEY='';
    const status=providerStatus();expect(status.gemini).toBe(true);expect(JSON.stringify(status)).not.toContain('unit-test-secret');
  });
  it('surfaces a specific no-provider-configured message instead of fabricating a lesson',async()=>{
    process.env.GEMINI_API_KEY='';process.env.GROQ_API_KEY='';process.env.OPENROUTER_API_KEY='';
    await expect(generateLesson({topic:'Photosynthesis',prompt:'Explain this for grade 9.',sourceText:''})).rejects.toThrow('No AI provider is configured');
  });

  it('sends authenticated OpenRouter JSON requests server-side after an auth failure on the first provider', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,openrouter';
    process.env.GROQ_API_KEY = 'groq-test-key';
    process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
    process.env.OPENROUTER_MODEL = 'google/gemma-3-4b-it:free';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'denied' } }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })));

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });

    expect(result.lesson.title).toBe('Forces');
    expect(result.provider).toBe('openrouter');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain('api.groq.com');
    expect(fetchMock.mock.calls[1][0]).toContain('openrouter.ai');
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer groq-test-key');
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('authorization')).toBe('Bearer openrouter-test-key');
    const requestBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { model: string; response_format: { type: string } };
    expect(requestBody.model).toBe('google/gemma-3-4b-it:free');
    expect(requestBody.response_format.type).toBe('json_object');
  });

  it('times out a provider request and falls back without fabricating a response', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,openrouter';
    process.env.GROQ_API_KEY = 'groq-test-key';
    process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })));

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });

    expect(result.provider).toBe('openrouter');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toContain('openrouter.ai');
  });
});
