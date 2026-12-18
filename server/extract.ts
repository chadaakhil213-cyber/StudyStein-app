import 'dotenv/config';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';
import { createCanvas } from '@napi-rs/canvas';

export interface ExtractedMaterial {
  text: string;
  pageCount: number;
  method: string;
  headings: string[];
}

const MAX_OCR_PAGES = 12;
let workerPromise: Promise<Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>> | undefined;

async function ocrImage(bytes: Buffer): Promise<string> {
  workerPromise ??= import('tesseract.js').then(({ createWorker }) => createWorker(process.env.OCR_LANG || 'eng'));
  const worker = await workerPromise;
  const result = await worker.recognize(bytes);
  return result.data.text.trim();
}

function decodeXml(text: string) {
  return text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

export function extractHeadings(text: string): string[] {
  const headings = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.length < 4 || line.length > 90) continue;
    const markerMatch = line.match(/^\[(Page|Slide)\s+\d+\]\s+(.{4,80})/i);
    if (markerMatch) {
      const candidate = markerMatch[2].split(/[.?!]/)[0].trim();
      if (candidate.length >= 4 && candidate.length <= 75) headings.add(candidate);
      continue;
    }
    if (
      /^#{1,4}\s+/.test(line) ||
      /^(Chapter|Unit|Section|Module|Lesson|Part)\s+\d+/i.test(line) ||
      (/^\d+(?:\.\d+)*\.?\s+[A-Z]/.test(line) && !line.endsWith('.')) ||
      (/^[A-Z][A-Za-z0-9\s,&-]{3,65}$/.test(line) && !line.endsWith('.'))
    ) {
      headings.add(line.replace(/^#{1,4}\s+/, '').trim());
    }
    if (headings.size >= 16) break;
  }
  return Array.from(headings);
}

export async function extractMaterial(buffer: Buffer, mime: string, originalName: string): Promise<ExtractedMaterial> {
  const ext = originalName.toLowerCase().split('.').pop() || '';
  if (mime === 'application/pdf' || ext === 'pdf') {
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const document = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: true }).promise;
      const chunks: string[] = [];
      const limit = Math.min(document.numPages, MAX_OCR_PAGES);
      for (let pageNo = 1; pageNo <= limit; pageNo++) {
        const page = await document.getPage(pageNo);
        const textContent = await page.getTextContent();
        const words = textContent.items.flatMap(item => ('str' in item && item.str ? [item.str] : []));
        const pageText = words.join(' ').trim();
        if (pageText.length > 45) {
          chunks.push(`[Page ${pageNo}] ${pageText}`);
          continue;
        }
        const worker = await (workerPromise ??= import('tesseract.js').then(({ createWorker }) => createWorker(process.env.OCR_LANG || 'eng')));
        const viewport = page.getViewport({ scale: 1.45 });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        await page.render({ canvasContext: context as never, viewport }).promise;
        const result = await worker.recognize(canvas.toBuffer('image/png'));
        if (result.data.text.trim()) chunks.push(`[Page ${pageNo}] ${result.data.text.trim()}`);
      }
      const text = chunks.join('\n\n');
      if (!text.trim()) throw new Error('No readable text was found.');
      const note = document.numPages > limit ? `\n[OCR limited to first ${limit} pages of ${document.numPages}.]` : '';
      const usedOcr = chunks.some(chunk => /\[Page \d+\] [\s\S]{0,45}$/.test(chunk));
      const fullText = `${text}${note}`;
      return {
        text: fullText,
        pageCount: document.numPages,
        method: usedOcr ? 'PDF text extraction and OCR (Tesseract.js)' : 'PDF text extraction',
        headings: extractHeadings(fullText),
      };
    } catch (error) {
      try {
        const pdf = await pdfParse(buffer, { max: 0 });
        if (pdf.text.trim()) {
          const text = pdf.text.trim();
          return { text, pageCount: pdf.numpages || 0, method: 'PDF text extraction (page references unavailable)', headings: extractHeadings(text) };
        }
      } catch {
        // Report the more actionable PDF.js/OCR error below.
      }
      throw new Error(`This PDF could not be extracted or OCRed: ${error instanceof Error ? error.message : 'invalid PDF'}`);
    }
  }
  if (ext === 'docx' || mime.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer });
    const text = result.value.trim();
    if (!text) throw new Error('No readable text was found in this DOCX.');
    return { text, pageCount: 0, method: 'DOCX text extraction (page references unavailable)', headings: extractHeadings(text) };
  }
  if (ext === 'pptx' || mime.includes('presentationml')) {
    const archive = await JSZip.loadAsync(buffer);
    const slideNames = Object.keys(archive.files)
      .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => Number(a.match(/slide(\d+)/)?.[1]) - Number(b.match(/slide(\d+)/)?.[1]));
    const pages: string[] = [];
    for (const name of slideNames) {
      const xml = await archive.file(name)!.async('string');
      const pieces = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(match => decodeXml(match[1]));
      if (pieces.length) pages.push(`[Slide ${name.match(/slide(\d+)/)?.[1]}] ${pieces.join(' ')}`);
    }
    const text = pages.join('\n\n');
    if (!text.trim()) throw new Error('No readable slide text was found in this PPTX.');
    return { text, pageCount: slideNames.length, method: 'PPTX slide text extraction', headings: extractHeadings(text) };
  }
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg'].includes(ext)) {
    const text = await ocrImage(buffer);
    if (!text) throw new Error('OCR could not read text in this image. Try a sharper scan or better lighting.');
    return { text, pageCount: 1, method: 'Image OCR (Tesseract.js)', headings: extractHeadings(text) };
  }
  throw new Error('Unsupported material. Upload PDF, DOCX, PPTX, JPG, or PNG.');
}
