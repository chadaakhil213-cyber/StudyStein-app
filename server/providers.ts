import 'dotenv/config';

const timeoutMs = 20_000;

export interface YoutubeVideo {
  id: string;
  title: string;
  channel: string;
  description: string;
  thumbnail?: string;
  url: string;
  publishedAt: string;
  duration?: string;
}

export interface OpenAlexPaper {
  id: string;
  title: string;
  year?: number;
  authors: string[];
  venue?: string;
  citedByCount: number;
  openAccessUrl?: string;
  doiUrl?: string;
  abstractSnippet?: string;
}

export interface VoiceOption {
  id: string;
  name: string;
  language?: string;
  accent?: string;
  category?: string;
  previewUrl?: string;
  provider: 'elevenlabs' | 'browser';
}

function parseIsoDuration(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return undefined;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const s = Number(m[3] || 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(min)}:${pad(s)}` : `${min}:${pad(s)}`;
}

export async function searchYoutubeVideos(query: string): Promise<{ videos: YoutubeVideo[]; source: string }> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    throw new Error('YouTube discovery is not configured. Add YOUTUBE_API_KEY to the environment.');
  }
  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('maxResults', '8');
  searchUrl.searchParams.set('q', query);
  searchUrl.searchParams.set('safeSearch', 'strict');
  searchUrl.searchParams.set('key', key);

  const response = await fetch(searchUrl, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`YouTube API returned HTTP ${response.status}`);

  const data = await response.json() as {
    items?: Array<{
      id: { videoId: string };
      snippet: {
        title: string;
        channelTitle: string;
        description: string;
        publishedAt: string;
        thumbnails: Record<string, { url: string }>;
      };
    }>;
  };

  const rawVideos = data.items || [];
  const ids = rawVideos.map(x => x.id?.videoId).filter(Boolean);
  const durations = new Map<string, string>();

  if (ids.length > 0) {
    try {
      const detailsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
      detailsUrl.searchParams.set('part', 'contentDetails');
      detailsUrl.searchParams.set('id', ids.join(','));
      detailsUrl.searchParams.set('key', key);
      const detailsRes = await fetch(detailsUrl, { signal: AbortSignal.timeout(8_000) });
      if (detailsRes.ok) {
        const detailsData = await detailsRes.json() as {
          items?: Array<{ id: string; contentDetails?: { duration?: string } }>;
        };
        for (const item of detailsData.items || []) {
          const formatted = parseIsoDuration(item.contentDetails?.duration);
          if (formatted) durations.set(item.id, formatted);
        }
      }
    } catch {
      // Duration enrichment is optional; keep search results intact.
    }
  }

  const videos: YoutubeVideo[] = rawVideos.map(x => ({
    id: x.id.videoId,
    title: x.snippet.title,
    channel: x.snippet.channelTitle,
    description: x.snippet.description,
    thumbnail: x.snippet.thumbnails.high?.url || x.snippet.thumbnails.default?.url,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(x.id.videoId)}`,
    publishedAt: x.snippet.publishedAt,
    duration: durations.get(x.id.videoId),
  }));

  return { videos, source: 'YouTube Data API v3' };
}

function reconstructAbstract(inverted: Record<string, number[]> | null | undefined): string | undefined {
  if (!inverted) return undefined;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(inverted)) {
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  const text = words.filter(Boolean).join(' ').trim();
  return text ? text.slice(0, 340) : undefined;
}

export async function searchOpenAlex(query: string): Promise<{ papers: OpenAlexPaper[]; source: string }> {
  const url = new URL('https://api.openalex.org/works');
  url.searchParams.set('search', query);
  url.searchParams.set('per-page', '8');
  url.searchParams.set('select', 'id,title,publication_year,cited_by_count,doi,open_access,primary_location,authorships,abstract_inverted_index');
  if (process.env.OPENALEX_MAILTO) {
    url.searchParams.set('mailto', process.env.OPENALEX_MAILTO);
  }
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': 'StudyStein/1.0 (https://studystein.app)',
  };
  if (process.env.OPENALEX_API_KEY) {
    headers.authorization = `Bearer ${process.env.OPENALEX_API_KEY}`;
  }

  const response = await fetch(url, { signal: AbortSignal.timeout(12_000), headers });
  if (!response.ok) throw new Error(`OpenAlex returned HTTP ${response.status}`);

  const data = await response.json() as {
    results?: Array<{
      id: string;
      title?: string;
      publication_year?: number;
      cited_by_count?: number;
      doi?: string;
      open_access?: { oa_url?: string };
      primary_location?: { source?: { display_name?: string } };
      authorships?: Array<{ author?: { display_name?: string } }>;
      abstract_inverted_index?: Record<string, number[]>;
    }>;
  };

  const papers: OpenAlexPaper[] = (data.results || [])
    .filter(item => item.title)
    .map(item => ({
      id: item.id,
      title: String(item.title),
      year: item.publication_year,
      authors: (item.authorships || []).slice(0, 4).map(a => a.author?.display_name || '').filter(Boolean),
      venue: item.primary_location?.source?.display_name,
      citedByCount: item.cited_by_count || 0,
      openAccessUrl: item.open_access?.oa_url,
      doiUrl: item.doi || item.id,
      abstractSnippet: reconstructAbstract(item.abstract_inverted_index),
    }));

  return { papers, source: 'OpenAlex API' };
}

export async function transcribeAudio(bytes: Buffer, mimeType: string): Promise<{ text: string; provider: string }> {
  const failures: string[] = [];
  if (process.env.DEEPGRAM_API_KEY) {
    try {
      const response = await fetch('https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true', {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          authorization: `Token ${process.env.DEEPGRAM_API_KEY}`,
          'content-type': mimeType || 'audio/webm',
        },
        body: new Uint8Array(bytes),
      });
      if (!response.ok) {
        failures.push(`Deepgram returned HTTP ${response.status}`);
      } else {
        const data = await response.json() as {
          results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
        };
        const text = data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() || '';
        if (text) return { text, provider: 'deepgram' };
        failures.push('Deepgram returned no transcript');
      }
    } catch (error) {
      failures.push(`Deepgram ${error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'request failed'}`);
    }
  }

  if (process.env.GROQ_API_KEY) {
    try {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(bytes)], { type: mimeType || 'audio/webm' }), 'speech.webm');
      form.append('model', 'whisper-large-v3-turbo');
      const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: form,
      });
      if (!response.ok) {
        failures.push(`Groq Whisper returned HTTP ${response.status}`);
      } else {
        const data = await response.json() as { text?: string };
        const text = data.text?.trim() || '';
        if (text) return { text, provider: 'groq-whisper' };
        failures.push('Groq Whisper returned no transcript');
      }
    } catch (error) {
      failures.push(`Groq Whisper ${error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'request failed'}`);
    }
  }

  if (failures.length) {
    throw new Error(`Speech transcription failed (${failures.join('; ')}). Try browser speech recognition or text input.`);
  }
  throw new Error('Speech transcription requires DEEPGRAM_API_KEY or GROQ_API_KEY, or use the browser speech/text input.');
}

export async function getVoiceCapabilities() {
  let hasElevenLabs = Boolean(process.env.ELEVENLABS_API_KEY);
  const hasDeepgram = Boolean(process.env.DEEPGRAM_API_KEY);
  const hasGroqStt = Boolean(process.env.GROQ_API_KEY);
  const voices: VoiceOption[] = [];

  if (hasElevenLabs) {
    try {
      const response = await fetch('https://api.elevenlabs.io/v1/voices', {
        signal: AbortSignal.timeout(8_000),
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! },
      });
      if (response.ok) {
        const data = await response.json() as {
          voices?: Array<{
            voice_id: string;
            name: string;
            category?: string;
            preview_url?: string;
            labels?: { accent?: string; language?: string; description?: string };
          }>;
        };
        if (!Array.isArray(data.voices)) throw new Error('ElevenLabs returned an invalid voice list.');
        for (const v of (data.voices || []).slice(0, 24)) {
          if (!v || typeof v.voice_id !== 'string' || typeof v.name !== 'string') continue;
          voices.push({
            id: v.voice_id,
            name: v.name,
            accent: v.labels?.accent,
            language: v.labels?.language || 'Multilingual',
            category: v.category,
            previewUrl: v.preview_url,
            provider: 'elevenlabs',
          });
        }
      } else hasElevenLabs = false;
    } catch {
      hasElevenLabs = false;
    }
  }

  return {
    tts: {
      provider: hasElevenLabs ? 'elevenlabs' : 'browser',
      supportsAudioDownload: hasElevenLabs,
      supportsStyleControl: hasElevenLabs,
      supportsStabilityControl: hasElevenLabs,
      supportsSpeedControl: true,
      supportsPauseTags: true,
      voices,
    },
    stt: {
      deepgram: hasDeepgram,
      groqWhisper: hasGroqStt,
      browserSpeechRecognition: true,
    },
  };
}

export async function synthesizeWithElevenLabs(input: {
  text: string;
  voiceId?: string;
  speed?: number;
  stability?: number;
  similarityBoost?: number;
  style?: number;
}): Promise<{ audio: Buffer; contentType: string }> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error('ElevenLabs is not configured. Add ELEVENLABS_API_KEY on the server or use browser voice playback.');
  }
  const voiceId = (input.voiceId || process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL').replace(/[^a-zA-Z0-9_-]/g, '');
  const modelId = process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';

  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: {
      'xi-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: input.text.slice(0, 3500),
      model_id: modelId,
      voice_settings: {
        stability: input.stability ?? 0.55,
        similarity_boost: input.similarityBoost ?? 0.75,
        style: input.style ?? 0.25,
        use_speaker_boost: true,
        speed: input.speed ?? 1.0,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`ElevenLabs returned HTTP ${response.status}`);
  }
  const arrayBuf = await response.arrayBuffer();
  if (arrayBuf.byteLength === 0) {
    throw new Error('ElevenLabs returned an empty audio response.');
  }
  return { audio: Buffer.from(arrayBuf), contentType: 'audio/mpeg' };
}

export async function sendEmailWithResend(input: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ id: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error('Email sharing is not configured. Add RESEND_API_KEY to the environment.');
  }
  const from = process.env.RESEND_FROM_EMAIL || 'StudyStein <onboarding@resend.dev>';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject.slice(0, 200),
      html: input.html,
    }),
  });
  if (!response.ok) {
    throw new Error(`Resend returned HTTP ${response.status}`);
  }
  const data = await response.json() as { id?: string };
  if (typeof data.id !== 'string' || !data.id.trim()) {
    throw new Error('Resend returned an invalid success response.');
  }
  return { id: data.id };
}
