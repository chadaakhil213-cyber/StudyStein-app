import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateDiagramVisual, generateLesson, generateScene3DSpec, generateSimulationSpec, providerStatus } from './ai.js';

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
const validDiagram = {
  title: 'Water cycle',
  subtitle: 'A simplified process',
  nodes: [
    { id: 'evaporation', label: 'Evaporation', detail: 'Liquid water becomes vapour.', color: 'blue' },
    { id: 'condensation', label: 'Condensation', detail: 'Water vapour cools into droplets.', color: 'indigo' },
  ],
  connections: [{ from: 'evaporation', to: 'condensation', label: 'cools' }],
};
const validScene = {
  status: 'supported',
  topic: 'Moon phases',
  subject: 'Astronomy',
  grade: '8',
  title: 'Moon phases',
  sceneType: 'schematic',
  explanation: 'The scene shows the relative positions of the Sun and Earth.',
  limitationsNote: 'Object sizes and distances are simplified and not to scale.',
  sourceQuotes: [],
  camera: { position: { x: 0, y: 4, z: 8 }, target: { x: 0, y: 0, z: 0 } },
  objects: [
    { id: 'sun', primitive: 'sphere', label: 'Sun', explanation: 'Light source.', position: { x: -3, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, color: 'gold', canHide: true },
    { id: 'earth', primitive: 'sphere', label: 'Earth', explanation: 'Observer location.', position: { x: 0, y: 0, z: 0 }, scale: { x: 0.6, y: 0.6, z: 0.6 }, color: 'blue', canHide: false },
  ],
  relationships: [{ from: 'sun', to: 'earth', label: 'illuminates' }],
};

describe('provider adapter safety',()=>{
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

  it('validates diagram nodes and references, then retries once with schema feedback', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const invalidDiagram = {
      ...validDiagram,
      connections: [{ from: 'evaporation', to: 'missing-node', label: 'bad edge' }],
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(invalidDiagram) } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validDiagram) } }] })));

    const result = await generateDiagramVisual({ topic: 'Water cycle', diagramType: 'Process', grade: '7' });

    expect(result.title).toBe('Water cycle');
    expect(result.svg).toContain('Condensation');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { messages: Array<{ content: string }> };
    expect(retryBody.messages[1].content).toContain('Connections must reference existing node IDs.');
  });

  it('rejects a 3D response that changes the requested study context and retries', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...validScene, topic: 'Lunar phases' }) } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validScene) } }] })));
    const result = await generateScene3DSpec({ topic: 'Moon phases', subject: 'Astronomy', grade: '8', sourceText: '' });
    expect(result.spec.topic).toBe('Moon phases');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { messages: Array<{ content: string }> };
    expect(retryBody.messages[1].content).toContain('must preserve the requested topic, subject, and grade');
  });

  it('restricts generated simulation requests to validated deterministic engines', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq';
    process.env.GROQ_API_KEY = 'groq-test-key';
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
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(spec) } }] })),
    );
    const result = await generateSimulationSpec({ topic: 'Simple pendulum', subject: 'Physics', grade: '9', sourceText: '' });
    expect(result.spec.status).toBe('supported');
    if (result.spec.status === 'supported') expect(result.spec.model.id).toBe('pendulum');
  });

  it('exposes only allow-listed provider names in configured order', () => {
    process.env.AI_PROVIDER_ORDER = ' groq,openrouter,groq,private-test-value ';
    expect(providerStatus().order).toEqual(['groq', 'openrouter']);
  });
});
