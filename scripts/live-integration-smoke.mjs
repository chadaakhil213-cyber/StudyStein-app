import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

const configured = (name) => Boolean(process.env[name]?.trim());

const results = {
  groq: 'not-tested',
  gemini: 'not-tested',
  supabase: 'not-tested',
};

if (configured('GROQ_API_KEY')) {
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Return only a JSON object.' },
          { role: 'user', content: 'Return {"provider":"groq","status":"ok"}.' },
        ],
      }),
      signal: AbortSignal.timeout(55_000),
    });
    if (!response.ok) throw new Error(`Groq HTTP ${response.status}`);
    const json = await response.json();
    const content = json.choices?.[0]?.message?.content;
    JSON.parse(String(content));
    results.groq = 'passed';
  } catch (error) {
    results.groq = `failed: ${error instanceof Error ? error.message : 'unknown error'}`;
  }
}

if (configured('GEMINI_API_KEY')) {
  try {
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { timeout: 55_000 },
    });
    const interaction = await ai.interactions.create({
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      input: 'Return a JSON object with provider "gemini" and status "ok".',
      system_instruction: 'Return only JSON.',
      store: false,
      response_format: { type: 'text', mime_type: 'application/json' },
    });
    JSON.parse(String(interaction.output_text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim());
    results.gemini = 'passed';
  } catch (error) {
    results.gemini = `failed: ${error instanceof Error ? error.message : 'unknown error'}`;
  }
}

if (configured('SUPABASE_URL') && configured('SUPABASE_SERVICE_ROLE_KEY')) {
  try {
    const admin = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
    if (error) throw new Error(error.message);
    const requiredTables = ['profiles', 'projects', 'materials', 'exports', 'learning_sessions'];
    for (const table of requiredTables) {
      const { error: tableError } = await admin.from(table).select('*').limit(1);
      if (tableError) throw new Error(`${table}: ${tableError.message}`);
    }
    results.supabase = `passed (${data.users.length} user probe returned)`;
  } catch (error) {
    results.supabase = `failed: ${error instanceof Error ? error.message : 'unknown error'}`;
  }
}

console.log(JSON.stringify(results));
