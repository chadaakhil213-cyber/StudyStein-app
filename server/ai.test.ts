import { afterEach, describe, expect, it } from 'vitest';
import { generateLesson, providerStatus } from './ai.js';

const original=Object.fromEntries(['GEMINI_API_KEY','GROQ_API_KEY','OPENROUTER_API_KEY'].map(name=>[name,process.env[name]]));

afterEach(()=>{for(const [name,value]of Object.entries(original)){if(value===undefined)delete process.env[name];else process.env[name]=value;}});

describe('provider adapter safety',()=>{
  it('returns only readiness flags rather than secret values',()=>{
    process.env.GEMINI_API_KEY='unit-test-secret';process.env.GROQ_API_KEY='';process.env.OPENROUTER_API_KEY='';
    const status=providerStatus();expect(status.gemini).toBe(true);expect(JSON.stringify(status)).not.toContain('unit-test-secret');
  });
  it('surfaces a specific no-provider-configured message instead of fabricating a lesson',async()=>{
    process.env.GEMINI_API_KEY='';process.env.GROQ_API_KEY='';process.env.OPENROUTER_API_KEY='';
    await expect(generateLesson({topic:'Photosynthesis',prompt:'Explain this for grade 9.',sourceText:''})).rejects.toThrow('No AI provider is configured');
  });
});
