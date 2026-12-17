import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { makePptx, makePdf, makeDocx, makeInteractiveZip, makeMp4 } from './exports.js';
import { LessonSchema, type Lesson } from './types.js';

const lesson:Lesson=LessonSchema.parse({
  title:'How plants make food',overview:'Photosynthesis turns light energy into chemical energy stored in sugars.',
  keyConcepts:[{term:'Chlorophyll',explanation:'The green pigment that absorbs light in plant cells.'}],
  slides:[{title:'Start with sunlight',bullets:['Leaves capture light energy','Chlorophyll absorbs some wavelengths'],visual:'Light to leaf'},{title:'Build sugar',bullets:['Carbon dioxide and water are inputs','Glucose stores chemical energy'],visual:'Inputs to glucose'},{title:'Release oxygen',bullets:['Oxygen is released to the air','Plants use sugars for growth'],visual:'Products'}],
  scenes:[{title:'Sunlight reaches a leaf',narration:'Chlorophyll captures part of the sunlight.',visual:'Light energy enters the leaf'},{title:'Sugar stores energy',narration:'The plant uses water and carbon dioxide to make sugar.',visual:'Inputs become glucose'},{title:'Oxygen leaves',narration:'Oxygen is released while sugars support growth.',visual:'Oxygen returns to the air'}],
  quiz:[{question:'Which pigment absorbs light?',choices:['Chlorophyll','Hemoglobin'],answerIndex:0,explanation:'Chlorophyll absorbs light energy.'}],sources:[]
});

describe('StudyStein export pipelines',()=>{
  it('writes a valid, editable PPTX package',async()=>{
    const buffer=await makePptx(lesson);const zip=await JSZip.loadAsync(buffer);const slide=await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(buffer.subarray(0,2).toString()).toBe('PK');expect(slide).toContain('How plants make food');expect(slide).toContain('<p:sp>');
  });
  it('adds actual PowerPoint timing and fade transition markup to animated PPTX',async()=>{
    const zip=await JSZip.loadAsync(await makePptx(lesson,true));const slides=Object.keys(zip.files).filter(x=>/^ppt\/slides\/slide\d+\.xml$/.test(x));
    expect(slides.length).toBeGreaterThanOrEqual(5);const xml=await zip.file(slides[1])!.async('string');
    expect(xml).toContain('<p:timing>');expect(xml).toContain('<p:animEffect transition="in" filter="fade">');expect(xml).toContain('<p:transition spd="med" advClick="1"><p:fade/></p:transition>');expect(xml).toContain('<p:spTgt spid=');
  });
  it('writes a valid PDF document',async()=>{const pdf=await makePdf(lesson);expect(pdf.subarray(0,5).toString()).toBe('%PDF-');expect(pdf.includes(Buffer.from('%%EOF'))).toBe(true);});
  it('writes an Office Open XML DOCX file',async()=>{const zip=await JSZip.loadAsync(await makeDocx(lesson));const xml=await zip.file('word/document.xml')!.async('string');expect(xml).toContain('Photosynthesis turns light energy');expect(xml).toContain('Chlorophyll');});
  it('packages the interactive player and lesson without remote assets',async()=>{const folder=await fs.mkdtemp(path.join(os.tmpdir(),'studystein-zip-'));const target=path.join(folder,'lesson.zip');try{await makeInteractiveZip(lesson,target);const zip=await JSZip.loadAsync(await fs.readFile(target));const html=await zip.file('index.html')!.async('string');expect(html).toContain('Next scene');expect(html).toContain('KNOWLEDGE CHECK');expect(html).not.toContain('https://');}finally{await fs.rm(folder,{recursive:true,force:true});}});
  it('renders a playable H.264 MP4 using the bundled FFmpeg',async()=>{const folder=await fs.mkdtemp(path.join(os.tmpdir(),'studystein-mp4-'));const target=path.join(folder,'lesson.mp4');try{await makeMp4(lesson,target);const mp4=await fs.readFile(target);expect(mp4.length).toBeGreaterThan(2048);expect(mp4.subarray(4,8).toString()).toBe('ftyp');}finally{await fs.rm(folder,{recursive:true,force:true});}},120_000);
});
