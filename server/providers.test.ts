import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoiceCapabilities, sendEmailWithResend, synthesizeWithElevenLabs, transcribeAudio } from './providers.js';

const envNames = ['DEEPGRAM_API_KEY', 'GROQ_API_KEY', 'ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID', 'ELEVENLABS_MODEL', 'RESEND_API_KEY'];
const originalEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]));

afterEach(() => {
  vi.restoreAllMocks();
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('external voice service adapters', () => {
  it('falls back to Groq Whisper when Deepgram times out', async () => {
    process.env.DEEPGRAM_API_KEY = 'deepgram-test-key';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ text: 'What is gravity?' }), { status: 200 }));

    const result = await transcribeAudio(Buffer.from('audio bytes'), 'audio/webm');

    expect(result).toEqual({ text: 'What is gravity?', provider: 'groq-whisper' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain('api.deepgram.com/v1/listen');
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('authorization')).toBe('Bearer groq-test-key');
    expect(fetchMock.mock.calls[1][1]?.body).toBeInstanceOf(FormData);
    const body = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(body.get('file')).toBeInstanceOf(Blob);
    expect((body.get('file') as File).name).toBe('speech.webm');
  });

  it('reports an upstream failure instead of misreporting missing credentials', async () => {
    process.env.DEEPGRAM_API_KEY = 'deepgram-test-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }));

    await expect(transcribeAudio(Buffer.from('audio bytes'), 'audio/webm'))
      .rejects.toThrow('Deepgram returned HTTP 401');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses the server-configured ElevenLabs voice when the client omits one', async () => {
    process.env.ELEVENLABS_API_KEY = 'elevenlabs-test-key';
    process.env.ELEVENLABS_VOICE_ID = 'configured-voice';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(new Uint8Array([73, 68, 51]), { status: 200 }));

    await synthesizeWithElevenLabs({ text: 'A short lesson.' });

    expect(String(fetchMock.mock.calls[0][0])).toContain('/text-to-speech/configured-voice');
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('xi-api-key')).toBe('elevenlabs-test-key');
  });

  it('uses browser speech when ElevenLabs capability verification fails', async () => {
    process.env.ELEVENLABS_API_KEY = 'elevenlabs-test-key';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('unauthorized', { status: 401 }));

    const capabilities = await getVoiceCapabilities();

    expect(capabilities.tts.provider).toBe('browser');
    expect(capabilities.tts.supportsAudioDownload).toBe(false);
  });

  it('rejects an empty ElevenLabs audio body instead of returning a successful empty file', async () => {
    process.env.ELEVENLABS_API_KEY = 'elevenlabs-test-key';
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(new Uint8Array(), { status: 200 }));

    await expect(synthesizeWithElevenLabs({ text: 'A short lesson.' }))
      .rejects.toThrow('ElevenLabs returned an empty audio response.');
  });

  it('does not report email success when Resend omits its message ID', async () => {
    process.env.RESEND_API_KEY = 'resend-test-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));

    await expect(sendEmailWithResend({
      to: 'student@example.test',
      subject: 'Lesson',
      html: '<p>Lesson</p>',
    })).rejects.toThrow('Resend returned an invalid success response.');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.resend.com/emails');
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer resend-test-key');
  });

  it('does not return a Resend error body that may contain submitted personal data', async () => {
    process.env.RESEND_API_KEY = 'resend-test-key';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('student@example.test', { status: 401 }));

    await expect(sendEmailWithResend({
      to: 'student@example.test',
      subject: 'Lesson',
      html: '<p>Lesson</p>',
    })).rejects.toThrow('Resend returned HTTP 401');
  });
});
