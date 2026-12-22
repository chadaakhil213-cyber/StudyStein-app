import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const geminiMocks = vi.hoisted(() => ({
  createInteraction: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class MockGoogleGenAI {
    interactions = { create: geminiMocks.createInteraction };
  },
}));

import {
  answerQuestion,
  DEFAULT_GEMINI_MODEL,
  generateLesson,
  generateSimulationSpec,
  getProviderHealth,
  ProviderExhaustedError,
  providerStatus,
  resetProviderHealthForTests,
  runWithRequestBudget,
} from './ai.js';
import { DiagramVisualSchema } from './types.js';

const envNames = [
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'GROQ_API_KEY',
  'GROQ_MODEL',
  'MISTRAL_API_KEY',
  'MISTRAL_MODEL',
  'OPENROUTER_API_KEY',
  'OPENROUTER_MODEL',
  'AI_PROVIDER_ORDER',
];
const original = Object.fromEntries(envNames.map(name => [name, process.env[name]]));

beforeEach(() => {
  resetProviderHealthForTests();
  geminiMocks.createInteraction.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetProviderHealthForTests();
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

  it('times out a provider request and falls back immediately without wasting retries', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,openrouter';
    process.env.GROQ_API_KEY = 'groq-test-key';
    process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })));

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });

    expect(result.provider).toBe('openrouter');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain('api.groq.com');
    expect(fetchMock.mock.calls[1][0]).toContain('openrouter.ai');
    expect(getProviderHealth().groq.lastErrorCategory).toBe('timeout');
    expect(getProviderHealth().groq.inCooldown).toBe(true);
  });

  it('defaults Gemini to gemini-helium', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-helium');
  });

  it('supports Mistral JSON mode and array message content chunks without throwing', async () => {
    process.env.AI_PROVIDER_ORDER = 'mistral';
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = '';
    process.env.OPENROUTER_API_KEY = '';
    process.env.MISTRAL_API_KEY = 'mistral-test-secret';
    process.env.MISTRAL_MODEL = 'mistral-small-latest';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({
        choices: [{
          message: {
            content: [{ type: 'text', text: JSON.stringify(validLesson) }],
          },
        }],
        usage: { prompt_tokens: 42, completion_tokens: 88 },
      })),
    );

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(result.provider).toBe('mistral');
    expect(result.lesson.title).toBe('Forces');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('api.mistral.ai/v1/chat/completions');
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { model: string; response_format: { type: string } };
    expect(body.model).toBe('mistral-small-latest');
    expect(body.response_format.type).toBe('json_object');

    const health = getProviderHealth();
    expect(health.mistral.totalRequests).toBe(1);
    expect(health.mistral.totalFailures).toBe(0);
    expect(health.mistral.lastStatus).toBe(200);
    expect(JSON.stringify(health)).not.toContain('mistral-test-secret');
  });

  it('does not retry permanent 400 or 404 errors and falls back immediately to Mistral', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,openrouter,mistral';
    process.env.GROQ_API_KEY = 'groq-test-key';
    process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
    process.env.MISTRAL_API_KEY = 'mistral-test-key';

    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'model not found' } }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })));

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(result.provider).toBe('mistral');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const health = getProviderHealth();
    expect(health.groq.lastErrorCategory).toBe('auth');
    expect(health.groq.inCooldown).toBe(true);
    expect(health.openrouter.lastErrorCategory).toBe('not_found');
    expect(health.mistral.lastStatus).toBe(200);
  });

  it('respects long Retry-After on HTTP 429 by placing the provider in cooldown and falling back without stalling', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,mistral';
    process.env.GROQ_API_KEY = 'groq-test-key';
    process.env.MISTRAL_API_KEY = 'mistral-test-key';

    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), {
        status: 429,
        headers: { 'retry-after': '30' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })));

    const first = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(first.provider).toBe('mistral');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getProviderHealth().groq.inCooldown).toBe(true);

    // Second call skips cooling-down groq and tries healthy mistral first
    const second = await generateLesson({ topic: 'Forces', prompt: 'Explain again', sourceText: '' });
    expect(second.provider).toBe('mistral');
    expect(fetchMock.mock.calls[2][0]).toContain('api.mistral.ai');
  });

  it('handles 5 consecutive tutor calls reliably and surfaces descriptive errors instead of swallowing failures', async () => {
    process.env.AI_PROVIDER_ORDER = 'mistral';
    process.env.MISTRAL_API_KEY = 'mistral-test-key';

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    for (let i = 1; i <= 5; i++) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: `Answer ${i}` } }],
      })));
      const res = await answerQuestion({ question: `Question ${i}`, topic: 'Forces', grade: '9', sourceText: '' });
      expect(res.provider).toBe('mistral');
      expect(res.text).toBe(`Answer ${i}`);
    }
    expect(getProviderHealth().mistral.totalRequests).toBe(5);
    expect(getProviderHealth().mistral.totalFailures).toBe(0);

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Invalid API key sk-secret12345678901234567890' } }), { status: 401 }));
    let caught: unknown;
    try {
      await answerQuestion({ question: 'Question 6', topic: 'Forces', grade: '9', sourceText: '' });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderExhaustedError);
    const exhausted = caught as ProviderExhaustedError;
    expect(exhausted.httpStatus).toBe(503);
    expect(exhausted.message).toContain('MISTRAL_API_KEY');
    expect(exhausted.message).not.toContain('sk-secret12345678901234567890');
  });

  it('strips <think> tags and extracts JSON cleanly even with trailing braces in prose', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const messyContent = `<think>Reasoning with {fake: true} braces</think>\nHere is the lesson:\n\`\`\`json\n${JSON.stringify(validLesson)}\n\`\`\`\nNote: {see chapter 2}.`;
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: messyContent } }] })),
    );

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(result.lesson.title).toBe('Forces');
  });

  it('handles HTTP 200 HTML and empty bodies from providers and falls back immediately without retries', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,openrouter,mistral';
    process.env.GROQ_API_KEY = 'groq-test-key';
    process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
    process.env.MISTRAL_API_KEY = 'mistral-test-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('<html><body>Bad Gateway</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })));

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(result.provider).toBe('mistral');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getProviderHealth().groq.lastErrorCategory).toBe('invalid_response');
    expect(getProviderHealth().openrouter.lastErrorCategory).toBe('invalid_response');
  });

  it('assembles unexpected SSE streaming responses cleanly', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const sseBody = [
      'data: {"choices":[{"delta":{"content":"Hello "}}]}',
      'data: {"choices":[{"delta":{"content":"world!"}}]}',
      'data: [DONE]',
    ].join('\n\n');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(sseBody, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    );

    const res = await answerQuestion({ question: 'Say hi', topic: 'Greeting', grade: '9', sourceText: '' });
    expect(res.text).toBe('Hello world!');
  });

  it('retries OpenRouter once without response_format when HTTP 400 rejects json_object mode', async () => {
    process.env.AI_PROVIDER_ORDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'openrouter-test-key';
    process.env.OPENROUTER_MODEL = 'google/gemma-3-4b-it:free';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'response_format json_object is not supported' } }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })));

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(result.provider).toBe('openrouter');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { response_format?: unknown };
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { response_format?: unknown };
    expect(firstBody.response_format).toEqual({ type: 'json_object' });
    expect(secondBody.response_format).toBeUndefined();
  });

  it('falls back from deprecated GEMINI_MODEL to gemini-helium and reads interaction.steps when output_text is missing', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini';
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.GEMINI_MODEL = 'gemini-1.5-flash';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    geminiMocks.createInteraction.mockResolvedValueOnce({
      steps: [
        { type: 'thought', text: 'internal reasoning' },
        { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(validLesson) }] },
      ],
    });

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(result.provider).toBe('gemini');
    expect(result.lesson.title).toBe('Forces');
    expect(geminiMocks.createInteraction).toHaveBeenCalledWith(
      expect.objectContaining({ model: DEFAULT_GEMINI_MODEL }),
      expect.objectContaining({
        timeout_ms: expect.any(Number),
        retries: { strategy: 'none' },
      }),
    );
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('gemini-1.5-flash'));
  });

  it('uses Groq as the first provider and logs secret-safe timing diagnostics', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,gemini';
    process.env.GROQ_API_KEY = 'gsk_supersecretkey1234567890123456';
    process.env.GEMINI_API_KEY = 'AIzaSuperSecretKey1234567890123456';
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })),
    );

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });
    expect(result.provider).toBe('groq');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(geminiMocks.createInteraction).not.toHaveBeenCalled();

    const logLine = infoSpy.mock.calls.map(c => String(c[0])).find(line => line.includes('provider=groq')) || '';
    expect(logLine).toContain('startedAt=');
    expect(logLine).toContain('durationMs=');
    expect(logLine).toContain('timeoutMs=');
    expect(logLine).toContain('remainingBudgetMs=');
    expect(logLine).toContain('category=ok');
    expect(logLine).not.toContain('gsk_supersecretkey1234567890123456');
  });

  it('cuts off a hanging Gemini call at its allocated timeout so Groq succeeds within the shared budget', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // Simulate Gemini hanging forever (never resolving)
    geminiMocks.createInteraction.mockImplementationOnce(() => new Promise(() => {}));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validLesson) } }] })),
    );

    const result = await runWithRequestBudget(
      () => generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' }),
      { budgetMs: 7_000 },
    );

    expect(result.provider).toBe('groq');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('api.groq.com');
    expect(getProviderHealth().gemini.lastErrorCategory).toBe('timeout');
    const warnLine = warnSpy.mock.calls.map(c => String(c[0])).find(line => line.includes('provider=gemini')) || '';
    expect(warnLine).toContain('category=timeout');
    expect(warnLine).toContain('remainingBudgetMs=');
  }, 10_000);

  it('skips providers cleanly when remaining server request time budget is below the minimum threshold', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq,mistral';
    process.env.GROQ_API_KEY = 'groq-test-key';
    process.env.MISTRAL_API_KEY = 'mistral-test-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    let caught: unknown;
    try {
      await runWithRequestBudget(
        () => generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' }),
        { budgetMs: 1_500 },
      );
    } catch (err) {
      caught = err;
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(caught).toBeInstanceOf(ProviderExhaustedError);
    const exhausted = caught as ProviderExhaustedError;
    expect(exhausted.httpStatus).toBe(504);
    expect(exhausted.failures.map(f => f.category)).toEqual(['budget_exhausted', 'budget_exhausted']);
    expect(exhausted.message).toContain('1500ms remaining');
    const warnLines = warnSpy.mock.calls.map(c => String(c[0]));
    expect(warnLines.some(l => l.includes('provider=groq') && l.includes('outcome=skipped') && l.includes('category=budget_exhausted'))).toBe(true);
  });

  it('fails over cleanly when all providers respond slowly without exceeding the shared budget', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.GROQ_API_KEY = 'groq-test-key';

    geminiMocks.createInteraction.mockImplementationOnce(() => new Promise(() => {}));
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_input, init) => new Promise((_resolve, reject) => {
        const sig = init?.signal;
        if (sig) {
          sig.addEventListener('abort', () => reject(new DOMException('Aborted', 'TimeoutError')));
        }
      }),
    );

    const started = Date.now();
    let caught: unknown;
    try {
      await runWithRequestBudget(
        () => generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' }),
        { budgetMs: 6_500 },
      );
    } catch (err) {
      caught = err;
    }
    const elapsed = Date.now() - started;

    expect(caught).toBeInstanceOf(ProviderExhaustedError);
    const exhausted = caught as ProviderExhaustedError;
    expect(exhausted.httpStatus).toBe(504);
    expect(exhausted.failures.map(f => f.provider)).toEqual(['gemini', 'groq']);
    expect(exhausted.failures.every(f => f.category === 'timeout')).toBe(true);
    expect(elapsed).toBeLessThan(8_500);
  }, 12_000);
});
