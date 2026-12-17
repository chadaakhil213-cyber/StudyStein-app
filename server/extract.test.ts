import { describe, expect, it } from 'vitest';
import { makeDocx, makePdf, makePptx } from './exports.js';
import { extractMaterial } from './extract.js';
import { LessonSchema } from './types.js';

const fixture=LessonSchema.parse({title:'Water cycle',overview:'Water changes state and moves between Earth surfaces.',keyConcepts:[{term:'Evaporation',explanation:'Liquid water changes into water vapour.'}],slides:[{title:'Evaporation and condensation',bullets:['Sunlight warms water','Water vapour cools into droplets']},{title:'Precipitation',bullets:['Droplets gather in clouds','Water falls as rain or snow']},{title:'Collection',bullets:['Water returns to rivers and oceans','The cycle continues']}],scenes:[{title:'Warm water',narration:'The Sun warms water.',visual:'Heat enters'} ,{title:'Cloud droplets',narration:'Water vapour cools.',visual:'Condensation'}],quiz:[{question:'What drives evaporation?',choices:['Heat','Sound'],answerIndex:0,explanation:'Heat gives water molecules energy.'}],sources:[]});

describe('material extraction',()=>{
  it('extracts text from a real PDF with a readable page reference marker',async()=>{const result=await extractMaterial(await makePdf(fixture),'application/pdf','water-cycle.pdf');expect(result.text).toContain('Water cycle');expect(result.text).toContain('[Page 1]');expect(result.pageCount).toBeGreaterThan(0);});
  it('extracts text from a real DOCX',async()=>{const result=await extractMaterial(await makeDocx(fixture),'application/vnd.openxmlformats-officedocument.wordprocessingml.document','water-cycle.docx');expect(result.text).toContain('Water cycle');});
  it('extracts editable slide text from a generated PPTX with slide references',async()=>{const result=await extractMaterial(await makePptx(fixture),'application/vnd.openxmlformats-officedocument.presentationml.presentation','water-cycle.pptx');expect(result.text).toContain('[Slide 1]');expect(result.text).toContain('Evaporation');});
});
