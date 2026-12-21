import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import JSZip from 'jszip';
import sharp from 'sharp';
import { db, exportDir, isVercel, tmpDir, nowIso } from './db.js';
import {
  LessonSchema,
  SmartNotesSchema,
  TeacherAssessmentSchema,
  type Lesson,
  type OutputFormat,
  type SmartNotes,
  type TeacherAssessment,
} from './types.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const safeName = (value: string) => value.normalize('NFKD').replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'lesson';
const styles = { navy: '172554', blue: '60A5FA', indigo: 'A5B4FC', gold: 'FBBF24', ink: '1E293B', muted: '64748B', pale: 'F4F7FC', white: 'FFFFFF' };
const require = createRequire(import.meta.url);

function diagramSvg(title: string, labels: string[]) {
  const items = labels.slice(0, 4);
  const nodes = items.map((label, i) => {
    const x = 64 + i * 270;
    return `<g><rect x="${x}" y="94" width="220" height="98" rx="18" fill="${i % 2 ? '#EEF2FF' : '#EFF6FF'}" stroke="${i % 2 ? '#A5B4FC' : '#60A5FA'}" stroke-width="2"/><circle cx="${x + 28}" cy="122" r="12" fill="${i === 0 ? '#FBBF24' : '#60A5FA'}"/><text x="${x + 20}" y="157" fill="#172554" font-size="18" font-family="Arial" font-weight="700">${escapeHtml(label.slice(0, 24))}</text>${i < items.length - 1 ? `<path d="M${x + 222} 143h40m-10-8 10 8-10 8" fill="none" stroke="#64748B" stroke-width="3"/>` : ''}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="280" viewBox="0 0 1160 280"><rect width="1160" height="280" rx="24" fill="#F8FAFC"/><text x="64" y="55" fill="#172554" font-size="22" font-family="Arial" font-weight="700">${escapeHtml(title.slice(0, 50))}</text>${nodes}</svg>`;
}

export async function makePptx(lessonInput: Lesson, animated = false): Promise<Buffer> {
  const lesson = LessonSchema.parse(lessonInput);
  const PptxConstructor = require('pptxgenjs') as new () => any;
  const pptx = new PptxConstructor();
  pptx.layout = 'LAYOUT_WIDE'; pptx.author = 'StudyStein'; pptx.subject = 'Educational lesson'; pptx.title = lesson.title; pptx.company = 'Productivity Paradise';
  pptx.theme = { headFontFace: 'Aptos Display', bodyFontFace: 'Aptos', lang: 'en-US' };
  const title = pptx.addSlide(); title.background = { color: styles.navy };
  title.addText('STUDYSTEIN  /  LEARNING STUDIO', { x: 0.72, y: 0.62, w: 5.8, h: 0.3, fontFace: 'Aptos', fontSize: 11, bold: true, charSpacing: 1.7, color: styles.blue, margin: 0 });
  title.addText(lesson.title, { x: 0.72, y: 1.62, w: 11.3, h: 1.25, fontFace: 'Aptos Display', fontSize: 34, bold: true, color: styles.white, breakLine: false, fit: 'shrink', margin: 0.02 });
  title.addText(lesson.overview, { x: 0.76, y: 3.05, w: 10.4, h: 1.1, fontFace: 'Aptos', fontSize: 19, color: 'DCE7FF', breakLine: false, fit: 'shrink', margin: 0.04 });
  title.addShape(pptx.ShapeType.rect, { x: 0.76, y: 4.55, w: 0.78, h: 0.08, rectRadius: 0, line: { color: styles.gold, transparency: 100 }, fill: { color: styles.gold } });
  title.addText('Grade-ready • editable • teacher-led', { x: 0.76, y: 4.82, w: 6, h: 0.3, fontFace: 'Aptos', fontSize: 12, color: 'C7D2FE', margin: 0 });
  for (const [index, item] of lesson.slides.entries()) {
    const slide = pptx.addSlide(); slide.background = { color: styles.white };
    slide.addText(`LESSON  /  ${String(index + 1).padStart(2, '0')}`, { x: 0.65, y: 0.38, w: 5, h: 0.24, fontSize: 9, bold: true, charSpacing: 1.4, color: styles.blue, margin: 0 });
    slide.addText(item.title, { x: 0.65, y: 0.8, w: 12, h: 0.64, fontFace: 'Aptos Display', fontSize: 25, bold: true, color: styles.navy, fit: 'shrink', margin: 0 });
    const bulletText = item.bullets.map(text => ({ text, options: { bullet: { indent: 16 }, hanging: 4, breakLine: true } }));
    slide.addText(bulletText, { x: 0.78, y: 1.74, w: 5.7, h: 3.75, fontFace: 'Aptos', fontSize: 17, color: styles.ink, paraSpaceAfterPt: 16, breakLine: false, fit: 'shrink', margin: 0.06, valign: 'top' });
    const svg = Buffer.from(diagramSvg(item.visual || item.title, item.bullets));
    slide.addImage({ data: `data:image/svg+xml;base64,${svg.toString('base64')}`, x: 6.78, y: 2.02, w: 5.65, h: 1.38 });
    slide.addText(item.speakerNotes || 'Discuss this idea with learners. Invite one example from everyday life.', { x: 6.88, y: 3.68, w: 5.4, h: 1.34, fontFace: 'Aptos', fontSize: 12, italic: true, color: styles.muted, margin: 0.12, breakLine: false, fit: 'shrink' });
    slide.addText(String(index + 1), { x: 12.28, y: 6.92, w: 0.4, h: 0.2, fontSize: 9, color: styles.muted, align: 'right', margin: 0 });
  }
  const concepts = pptx.addSlide(); concepts.background = { color: styles.pale };
  concepts.addText('Key concepts', { x: 0.72, y: 0.62, w: 11.8, h: 0.6, fontFace: 'Aptos Display', fontSize: 28, bold: true, color: styles.navy, margin: 0 });
  lesson.keyConcepts.slice(0, 8).forEach((concept, i) => {
    const x = 0.82 + (i % 2) * 6.0, y = 1.55 + Math.floor(i / 2) * 1.15;
    concepts.addText(concept.term, { x, y, w: 2.2, h: 0.32, fontSize: 15, bold: true, color: styles.navy, margin: 0 });
    concepts.addText(concept.explanation, { x: x + 2.1, y: y - 0.02, w: 3.35, h: 0.8, fontSize: 11, color: styles.ink, fit: 'shrink', margin: 0.04 });
  });
  const quiz = pptx.addSlide(); quiz.background = { color: styles.navy };
  quiz.addText('Check for understanding', { x: 0.72, y: 0.62, w: 11.8, h: 0.62, fontFace: 'Aptos Display', fontSize: 28, bold: true, color: styles.white, margin: 0 });
  lesson.quiz.slice(0, 4).forEach((question, i) => {
    quiz.addText(`${i + 1}. ${question.question}`, { x: 0.82, y: 1.55 + i * 1.25, w: 11.0, h: 0.34, fontSize: 15, bold: true, color: styles.white, margin: 0 });
    quiz.addText(question.choices.map((choice, j) => `${String.fromCharCode(65 + j)}. ${choice}`).join('   '), { x: 1.05, y: 1.97 + i * 1.25, w: 10.8, h: 0.48, fontSize: 11, color: 'DCE7FF', fit: 'shrink', margin: 0 });
  });
  const ending = pptx.addSlide(); ending.background = { color: styles.pale };
  ending.addText('Make knowledge come alive.', { x: 0.82, y: 1.85, w: 11, h: 0.8, fontFace: 'Aptos Display', fontSize: 32, bold: true, color: styles.navy, align: 'center', margin: 0 });
  ending.addText('StudyStein  •  Productivity Paradise', { x: 0.82, y: 2.8, w: 11, h: 0.35, fontSize: 14, color: styles.muted, align: 'center', margin: 0 });
  let buffer: Buffer = Buffer.from(await pptx.write({ outputType: 'nodebuffer' }) as ArrayBuffer);
  if (animated) buffer = await addNativeFadeAnimations(buffer);
  return buffer;
}

async function addNativeFadeAnimations(input: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(input);
  const slideNames = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  for (const name of slideNames) {
    const file = zip.file(name); if (!file) continue;
    let xml = await file.async('string');
    const ids = [...xml.matchAll(/<p:cNvPr\s+id="(\d+)"/g)].map(m => Number(m[1])).filter(id => id > 1);
    const shapeId = ids[0];
    const transition = '<p:transition spd="med" advClick="1"><p:fade/></p:transition>';
    const timing = shapeId ? `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="5" dur="500" fill="hold"/><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl><p:attrNameLst><p:attrName>style.opacity</p:attrName></p:attrNameLst></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>` : '';
    if (!xml.includes('<p:transition')) xml = xml.replace('</p:sld>', `${transition}${timing}</p:sld>`);
    zip.file(name, xml);
  }
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

export async function makePdf(lessonInput: Lesson): Promise<Buffer> {
  const lesson = LessonSchema.parse(lessonInput);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 54, info: { Title: lesson.title, Author: 'StudyStein' } }); const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.rect(0, 0, doc.page.width, 220).fill('#172554'); doc.fillColor('#60A5FA').fontSize(9).text('STUDYSTEIN  /  LEARNING STUDIO', 54, 42, { characterSpacing: 1.4 });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(26).text(lesson.title, 54, 86, { width: 480 }); doc.fillColor('#dce7ff').font('Helvetica').fontSize(13).text(lesson.overview, 54, 148, { width: 470 });
    doc.moveDown(5).fillColor('#172554').font('Helvetica-Bold').fontSize(18).text('Lesson slides');
    for (const [index, slide] of lesson.slides.entries()) {
      doc.moveDown(0.7).fillColor('#60A5FA').font('Helvetica-Bold').fontSize(9).text(`LESSON ${String(index + 1).padStart(2, '0')}`);
      doc.moveDown(0.2).fillColor('#172554').fontSize(16).text(slide.title);
      for (const bullet of slide.bullets) { doc.moveDown(0.25).fillColor('#1e293b').font('Helvetica').fontSize(11).text(`•  ${bullet}`, { indent: 12, width: 480 }); }
      if (slide.speakerNotes) { doc.moveDown(0.2).fillColor('#64748b').fontSize(9).text(slide.speakerNotes, { width: 480 }); }
    }
    doc.addPage().fillColor('#172554').font('Helvetica-Bold').fontSize(20).text('Key concepts');
    lesson.keyConcepts.forEach(item => { doc.moveDown(0.6).fillColor('#172554').font('Helvetica-Bold').fontSize(12).text(item.term); doc.moveDown(0.15).fillColor('#1e293b').font('Helvetica').fontSize(10).text(item.explanation, { width: 480 }); });
    doc.moveDown(1).fillColor('#172554').font('Helvetica-Bold').fontSize(18).text('Knowledge check');
    lesson.quiz.forEach((q, i) => { doc.moveDown(0.55).fillColor('#172554').font('Helvetica-Bold').fontSize(11).text(`${i + 1}. ${q.question}`); doc.moveDown(0.2).fillColor('#1e293b').font('Helvetica').fontSize(9).text(q.choices.map((c, n) => `${String.fromCharCode(65 + n)}. ${c}`).join('    '), { width: 480 }); });
    doc.end();
  });
}

function buildDocxFromParagraphs(paragraphsXml: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphsXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"/></w:sectPr></w:body></w:document>`);
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function makeDocx(lessonInput: Lesson): Promise<Buffer> {
  const lesson = LessonSchema.parse(lessonInput);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const p = (text: string, style = 'Normal') => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  const body = [p(lesson.title, 'Title'), p(lesson.overview), p('Lesson slides', 'Heading1'), ...lesson.slides.flatMap((s, i) => [p(`${i + 1}. ${s.title}`, 'Heading2'), ...s.bullets.map(x => p(x, 'ListParagraph'))]), p('Key concepts', 'Heading1'), ...lesson.keyConcepts.flatMap(c => [p(c.term, 'Heading2'), p(c.explanation)]), p('Knowledge check', 'Heading1'), ...lesson.quiz.map((q, i) => p(`${i + 1}. ${q.question}\n${q.choices.join('   •   ')}`))].join('');
  return buildDocxFromParagraphs(body);
}

export async function makeNotesPdf(notesInput: SmartNotes): Promise<Buffer> {
  const notes = SmartNotesSchema.parse(notesInput);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 54, info: { Title: notes.title, Author: 'StudyStein' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.rect(0, 0, doc.page.width, 165).fill('#172554');
    doc.fillColor('#60A5FA').fontSize(9).text(`STUDYSTEIN SMART NOTES  •  ${notes.studyMode === 'revision' ? 'EXAM REVISION' : 'FIRST-TIME STUDY'}`, 54, 38);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(22).text(notes.title, 54, 68, { width: 480 });
    doc.fillColor('#dce7ff').font('Helvetica').fontSize(11).text(notes.conciseSummary, 54, 112, { width: 480 });
    doc.moveDown(4).fillColor('#172554').font('Helvetica-Bold').fontSize(15).text('Key Definitions');
    for (const def of notes.definitions) {
      doc.moveDown(0.35).fillColor('#172554').font('Helvetica-Bold').fontSize(11).text(def.term);
      doc.fillColor('#1e293b').font('Helvetica').fontSize(10).text(def.definition, { width: 480 });
    }
    doc.moveDown(0.8).fillColor('#172554').font('Helvetica-Bold').fontSize(15).text('Sequential Series Notes');
    for (const part of notes.seriesParts) {
      doc.moveDown(0.45).fillColor('#2563eb').font('Helvetica-Bold').fontSize(11).text(`Part ${part.partNumber}: ${part.heading}`);
      doc.fillColor('#1e293b').font('Helvetica').fontSize(10).text(part.summary, { width: 480 });
      for (const kp of part.keyPoints) doc.text(`• ${kp}`, { indent: 12, width: 468 });
      doc.fillColor('#64748b').font('Helvetica-Oblique').fontSize(9).text(`Bridge: ${part.connectionToNext}`, { width: 480 });
    }
    doc.addPage().fillColor('#172554').font('Helvetica-Bold').fontSize(15).text('Detailed Study Notes & Examples');
    doc.moveDown(0.4).fillColor('#1e293b').font('Helvetica').fontSize(10).text(notes.detailedNotes, { width: 480 });
    for (const ex of notes.examples) {
      doc.moveDown(0.5).fillColor('#172554').font('Helvetica-Bold').fontSize(11).text(`Example: ${ex.title}`);
      doc.fillColor('#1e293b').font('Helvetica').fontSize(10).text(ex.explanation, { width: 480 });
    }
    doc.end();
  });
}

export async function makeNotesDocx(notesInput: SmartNotes): Promise<Buffer> {
  const notes = SmartNotesSchema.parse(notesInput);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const p = (text: string, style = 'Normal') => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  const body = [
    p(notes.title, 'Title'),
    p(notes.conciseSummary),
    p('Key Definitions', 'Heading1'),
    ...notes.definitions.flatMap(d => [p(d.term, 'Heading2'), p(d.definition)]),
    p('Sequential Series Notes', 'Heading1'),
    ...notes.seriesParts.flatMap(sp => [p(`Part ${sp.partNumber}: ${sp.heading}`, 'Heading2'), p(sp.summary), ...sp.keyPoints.map(k => p(k, 'ListParagraph')), p(`Next connection: ${sp.connectionToNext}`)]),
    p('Detailed Notes', 'Heading1'),
    p(notes.detailedNotes),
    p('Worked Examples', 'Heading1'),
    ...notes.examples.flatMap(ex => [p(ex.title, 'Heading2'), p(ex.explanation)]),
  ].join('');
  return buildDocxFromParagraphs(body);
}

export async function makeAssessmentPdf(assessmentInput: TeacherAssessment): Promise<Buffer> {
  const assessment = TeacherAssessmentSchema.parse(assessmentInput);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 54, info: { Title: assessment.title, Author: 'StudyStein' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.rect(0, 0, doc.page.width, 130).fill('#172554');
    doc.fillColor('#60A5FA').fontSize(9).text(`STUDYSTEIN ASSESSMENT  •  ${assessment.difficulty.toUpperCase()}  •  ${assessment.totalMarks} MARKS`, 54, 34);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(22).text(assessment.title, 54, 62, { width: 480 });
    doc.moveDown(3);
    assessment.questions.forEach((q, idx) => {
      doc.moveDown(0.55).fillColor('#172554').font('Helvetica-Bold').fontSize(11).text(`${idx + 1}. [${q.type.toUpperCase()} • ${q.marks}m] ${q.question}`, { width: 480 });
      if (q.choices?.length) {
        doc.moveDown(0.15).fillColor('#1e293b').font('Helvetica').fontSize(10).text(q.choices.map((c, j) => `${String.fromCharCode(65 + j)}. ${c}`).join('   '), { indent: 14, width: 466 });
      }
    });
    doc.addPage().fillColor('#172554').font('Helvetica-Bold').fontSize(18).text('Answer Key & Marking Explanations');
    assessment.questions.forEach((q, idx) => {
      doc.moveDown(0.45).fillColor('#172554').font('Helvetica-Bold').fontSize(10).text(`${idx + 1}. Answer: ${q.answerText}`);
      doc.fillColor('#475569').font('Helvetica').fontSize(9).text(q.explanation, { width: 480 });
    });
    doc.end();
  });
}

export async function makeAssessmentDocx(assessmentInput: TeacherAssessment): Promise<Buffer> {
  const assessment = TeacherAssessmentSchema.parse(assessmentInput);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const p = (text: string, style = 'Normal') => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  const body = [
    p(assessment.title, 'Title'),
    p(`Difficulty: ${assessment.difficulty} | Total Marks: ${assessment.totalMarks}`),
    p('Questions', 'Heading1'),
    ...assessment.questions.flatMap((q, i) => [
      p(`${i + 1}. [${q.type} | ${q.marks} marks] ${q.question}`, 'Heading2'),
      ...(q.choices?.map((c, j) => p(`${String.fromCharCode(65 + j)}. ${c}`, 'ListParagraph')) || []),
    ]),
    p('Answer Key & Explanations', 'Heading1'),
    ...assessment.questions.map((q, i) => p(`${i + 1}. ${q.answerText} — ${q.explanation}`)),
  ].join('');
  return buildDocxFromParagraphs(body);
}

function sceneSvg(scene: { title: string; narration: string; visual: string }, sceneIndex: number, frame: number, totalFrames: number) {
  const progress = frame / Math.max(totalFrames - 1, 1); const drift = Math.sin(progress * Math.PI * 2) * 22; const cx = 940 + drift;
  const title = escapeHtml(scene.title); const description = escapeHtml(scene.visual); const caption = escapeHtml(scene.narration.slice(0, 150));
  const orbits = [0, 1, 2].map(i => `<circle cx="${cx + i * 42}" cy="${285 + Math.sin(progress * 6 + i) * 24}" r="${48 - i * 9}" fill="none" stroke="${i === 1 ? '#A5B4FC' : '#60A5FA'}" stroke-width="2" opacity="${0.78 - i * 0.15}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#172554"/><stop offset="1" stop-color="#101b3c"/></linearGradient></defs><rect width="1280" height="720" fill="url(#bg)"/><circle cx="${cx}" cy="280" r="130" fill="#60A5FA" opacity=".08"/>${orbits}<circle cx="${cx}" cy="280" r="24" fill="#FBBF24"/><text x="84" y="87" fill="#93C5FD" font-family="Arial" font-size="18" font-weight="700" letter-spacing="3">STUDYSTEIN  /  SCENE ${sceneIndex + 1}</text><text x="84" y="208" fill="#FFFFFF" font-family="Arial" font-size="49" font-weight="700">${title.slice(0, 50)}</text><text x="84" y="285" fill="#C7D2FE" font-family="Arial" font-size="24">${description.slice(0, 85)}</text><rect x="84" y="440" width="1112" height="150" rx="20" fill="#FFFFFF" opacity=".08"/><text x="116" y="493" fill="#FBBF24" font-family="Arial" font-size="16" font-weight="700" letter-spacing="2">KEY IDEA</text><text x="116" y="540" fill="#FFFFFF" font-family="Arial" font-size="21">${caption.slice(0, 100)}</text><rect x="84" y="650" width="1112" height="4" rx="2" fill="#475569"/><rect x="84" y="650" width="${1112 * progress}" height="4" rx="2" fill="#FBBF24"/></svg>`;
}

export async function makeMp4(lessonInput: Lesson, outputPath: string) {
  const lesson = LessonSchema.parse(lessonInput);
  if (isVercel) {
    throw new Error('MP4 export is not available on Vercel serverless. Use browser WebM export or the Interactive HTML ZIP.');
  }
  const ffmpeg = require('ffmpeg-static') as string | null;
  if (!ffmpeg) throw new Error('The bundled FFmpeg executable is unavailable on this platform.');
  const jobDir = path.join(tmpDir, randomUUID()); await fs.mkdir(jobDir, { recursive: true });
  try {
    const scenes = lesson.scenes.slice(0, 5); const framesPerScene = 36; let frameNumber = 1;
    for (let s = 0; s < scenes.length; s++) {
      for (let f = 0; f < framesPerScene; f++) {
        const svg = Buffer.from(sceneSvg(scenes[s], s, f, framesPerScene));
        await sharp(svg).png().toFile(path.join(jobDir, `frame-${String(frameNumber++).padStart(5, '0')}.png`));
      }
    }
    await new Promise<void>((resolve, reject) => {
      const args = ['-y', '-hide_banner', '-loglevel', 'error', '-threads', '2', '-framerate', '12', '-start_number', '1', '-i', path.join(jobDir, 'frame-%05d.png'), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '12', outputPath];
      const child = spawn(ffmpeg, args, { windowsHide: true }); let stderr = ''; child.stderr.on('data', chunk => { stderr += String(chunk).slice(-1000); }); child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error(`FFmpeg export failed (${code}): ${stderr}`)));
    });
    const stat = await fs.stat(outputPath); if (stat.size < 2048) throw new Error('MP4 validation failed: output file is empty or incomplete.');
    await new Promise<void>((resolve, reject) => {
      const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-threads', '2', '-i', outputPath, '-f', 'null', '-'], { windowsHide: true }); let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString().slice(-1000); });
      child.on('error', reject);
      child.on('close', (code: number | null) => code === 0 ? resolve() : reject(new Error(`MP4 decode validation failed (${code}): ${stderr}`)));
    });
  } finally { await fs.rm(jobDir, { recursive: true, force: true }); }
}

export async function makeInteractiveZip(lessonInput: Lesson, outputPath: string) {
  const lesson = LessonSchema.parse(lessonInput); const zip = new JSZip();
  const data = JSON.stringify(lesson);
  const safeData = data
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(lesson.title)} — StudyStein</title><style>*{box-sizing:border-box}body{margin:0;background:#101b3c;color:#fff;font:16px/1.6 system-ui,Segoe UI,Arial}.shell{max-width:980px;margin:auto;padding:28px}.brand{color:#93c5fd;letter-spacing:.14em;font-size:.8rem;font-weight:700}.card{margin-top:30px;background:#1d2d56;border:1px solid #3b4d78;border-radius:20px;padding:clamp(24px,5vw,54px);min-height:330px}.tag{color:#fbbf24;font-weight:700;letter-spacing:.1em}.controls{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:22px}button{border:0;border-radius:10px;padding:12px 18px;background:#60a5fa;color:#172554;font-weight:700;cursor:pointer}button.secondary{background:#2c3b63;color:#fff}.bar{height:5px;background:#3b4d78;border-radius:8px;margin-top:28px;overflow:hidden}.bar i{display:block;height:100%;background:#fbbf24;width:0}.quiz{margin-top:25px}.quiet{color:#cbd5e1}</style><div class="shell"><div class="brand">STUDYSTEIN · INTERACTIVE LESSON</div><main id="app"></main></div><script type="application/json" id="lesson">${safeData}</script><script>${`const lesson=JSON.parse(document.getElementById('lesson').textContent);let n=0;function render(){const s=lesson.scenes[n];document.getElementById('app').innerHTML='<section class="card"><div class="tag">SCENE '+(n+1)+' / '+lesson.scenes.length+'</div><h1>'+esc(s.title)+'</h1><p class="quiet">'+esc(s.visual)+'</p><p>'+esc(s.narration)+'</p><div class="controls"><button onclick="step(-1)" class="secondary">Previous</button><button onclick="step(1)">Next scene</button><button onclick="speak()" class="secondary">Read aloud</button><button onclick="showQuiz()" class="secondary">Knowledge check</button></div><div class="bar"><i style="width:'+((n+1)/lesson.scenes.length*100)+'%"></i></div></section><h2>'+esc(lesson.title)+'</h2><p class="quiet">'+esc(lesson.overview)+'</p><div id="quiz"></div>'}function esc(x){return String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function step(d){n=(n+d+lesson.scenes.length)%lesson.scenes.length;render()}function speak(){if(!('speechSynthesis' in window)){alert('Speech synthesis is not available in this browser.');return}speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(lesson.scenes[n].narration))}function showQuiz(){const q=lesson.quiz&&lesson.quiz[0];if(!q){document.getElementById('quiz').innerHTML='<section class="card quiz"><div class="tag">KNOWLEDGE CHECK</div><p class="quiet">No quiz question is included in this lesson.</p></section>';return}document.getElementById('quiz').innerHTML='<section class="card quiz"><div class="tag">KNOWLEDGE CHECK</div><h2>'+esc(q.question)+'</h2>'+q.choices.map((c,i)=>'<p><button class="secondary" onclick="grade('+i+')">'+String.fromCharCode(65+i)+'. '+esc(c)+'</button></p>').join('')+'<p id="answer"></p></section>';window.grade=i=>document.getElementById('answer').textContent=i===q.answerIndex?q.explanation:'Try again: '+q.explanation}render();`}</script></body></html>`;
  zip.file('index.html', html); zip.file('lesson.json', data);
  zip.file('README.txt', `StudyStein interactive lesson\n\nOpen index.html in a modern browser. Scene navigation, quiz checks, and optional browser speech use only local files and built-in browser capabilities. No StudyStein account or network connection is required.\n\nLesson: ${lesson.title}\nScenes: ${lesson.scenes.length}\n`);
  await fs.writeFile(outputPath, Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })));
  const stat = await fs.stat(outputPath); if (stat.size < 1024) throw new Error('Interactive ZIP validation failed: package is incomplete.');
}

export function formatMeta(format: OutputFormat, lesson: Lesson) {
  const base = safeName(lesson.title);
  const names: Record<OutputFormat, string> = { pptx: `${base}.pptx`, 'animated-pptx': `${base}-animated.pptx`, pdf: `${base}.pdf`, docx: `${base}.docx`, mp4: `${base}-short-film.mp4`, 'interactive-zip': `${base}-interactive-film.zip` };
  return { fileName: names[format], extension: names[format].split('.').pop()! };
}

export async function writeExport(format: OutputFormat, lesson: Lesson, projectId: string): Promise<{ id: string; fileName: string; path: string; bytes: number }> {
  const id = randomUUID(); const { fileName } = formatMeta(format, lesson); const filePath = path.join(exportDir, `${id}-${fileName}`); const created = nowIso();
  db.prepare('INSERT INTO exports (id,project_id,format,file_name,file_path,status,created_at) VALUES (?,?,?,?,?,?,?)').run(id, projectId, format, fileName, filePath, 'processing', created);
  try {
    let buffer: Buffer | undefined;
    if (format === 'pptx') buffer = await makePptx(lesson, false);
    else if (format === 'animated-pptx') buffer = await makePptx(lesson, true);
    else if (format === 'pdf') buffer = await makePdf(lesson);
    else if (format === 'docx') buffer = await makeDocx(lesson);
    else if (format === 'mp4') await makeMp4(lesson, filePath);
    else if (format === 'interactive-zip') await makeInteractiveZip(lesson, filePath);
    if (buffer) await fs.writeFile(filePath, buffer);
    const stat = await fs.stat(filePath); if (stat.size < 100) throw new Error('Export validation failed: file is unexpectedly small.');
    db.prepare('UPDATE exports SET status=?,byte_size=?,completed_at=? WHERE id=?').run('complete', stat.size, nowIso(), id);
    return { id, fileName, path: filePath, bytes: stat.size };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Export failed';
    db.prepare('UPDATE exports SET status=?,error=?,completed_at=? WHERE id=?').run('failed', message.slice(0, 500), nowIso(), id);
    await fs.rm(filePath, { force: true }).catch(() => {});
    throw new Error(message);
  }
}
