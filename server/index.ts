import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { db, uploadDir, exportDir, createDraftProject, nowIso } from './db.js';
import { generateLesson, answerQuestion, providerStatus } from './ai.js';
import { extractMaterial } from './extract.js';
import { writeExport } from './exports.js';
import { LessonSchema, outputFormats, type OutputFormat } from './types.js';

const app = express();
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '127.0.0.1';
const appOrigin = process.env.APP_ORIGIN || (process.env.NODE_ENV === 'production' ? false : 'http://127.0.0.1:5173');
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy:'same-site' }, contentSecurityPolicy: { directives: { defaultSrc:["'self'"], scriptSrc:["'self'"], styleSrc:["'self'","'unsafe-inline'"], imgSrc:["'self'",'data:','https://i.ytimg.com'], connectSrc:["'self'"], fontSrc:["'self'",'data:'], objectSrc:["'none'"], frameAncestors:["'none'"] } } }));
app.use(cors({ origin: appOrigin, methods:['GET','POST','PUT','DELETE'], credentials:false, maxAge:600 }));
const accessPassword = process.env.APP_ACCESS_PASSWORD;
const accessUser = process.env.APP_ACCESS_USER || 'teacher';
if (process.env.NODE_ENV === 'production' && (!accessPassword || accessPassword.length < 16)) {
  throw new Error('APP_ACCESS_PASSWORD must be set to at least 16 characters in production.');
}
app.use((req,res,next)=>{
  if(!accessPassword||req.path==='/api/health')return next();
  const authorization=req.header('authorization')||'';
  const [scheme,encoded]=authorization.split(' ',2);
  const credentials=scheme==='Basic'&&encoded?Buffer.from(encoded,'base64').toString('utf8'):'';
  const separator=credentials.indexOf(':');
  const username=separator>=0?credentials.slice(0,separator):'';
  const password=separator>=0?credentials.slice(separator+1):'';
  const expectedHash=createHash('sha256').update(accessPassword).digest();
  const suppliedHash=createHash('sha256').update(password).digest();
  if(username!==accessUser||!timingSafeEqual(suppliedHash,expectedHash)){
    res.setHeader('WWW-Authenticate','Basic realm="StudyStein", charset="UTF-8"');
    return res.status(401).json({error:'Authentication required.'});
  }
  next();
});
app.use(express.json({ limit:'300kb' }));
app.use('/api', rateLimit({ windowMs:60_000, limit:100, standardHeaders:'draft-7', legacyHeaders:false }));
const generateLimiter=rateLimit({windowMs:15*60_000,limit:12,standardHeaders:'draft-7',legacyHeaders:false,message:{error:'Generation limit reached. Wait a few minutes and try again.'}});
const allowedExts=new Set(['.pdf','.docx','.pptx','.jpg','.jpeg','.png']);
const storage=multer.diskStorage({
  destination:(_req,_file,cb)=>cb(null,uploadDir),
  filename:(_req,file,cb)=>cb(null,`${randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
});
const upload=multer({storage,limits:{fileSize:(Number(process.env.MAX_UPLOAD_MB)||20)*1024*1024,files:10},fileFilter:(_req,file,cb)=>{
  if(!allowedExts.has(path.extname(file.originalname).toLowerCase())) return cb(new Error('Unsupported file type. Upload PDF, DOCX, PPTX, JPG, or PNG.'));
  cb(null,true);
}});
const createSchema=z.object({projectId:z.string().uuid().optional(),topic:z.string().max(160).optional(),subject:z.string().max(100).optional(),grade:z.string().max(40).optional(),curriculum:z.string().max(100).optional(),prompt:z.string().trim().min(3).max(2400),materialIds:z.array(z.string().uuid()).max(10).default([]),pastedText:z.string().max(30000).optional(),outputs:z.array(z.enum(outputFormats)).min(1).max(6)});
const cache=new Map<string,{expires:number;value:unknown}>();
const formatMime:Record<string,string>={'pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','animated-pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','pdf':'application/pdf','docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','mp4':'video/mp4','interactive-zip':'application/zip'};
const formatExt:Record<string,string>={'pptx':'pptx','animated-pptx':'pptx','pdf':'pdf','docx':'docx','mp4':'mp4','interactive-zip':'zip'};
function errorMessage(error:unknown){return error instanceof Error?error.message:'Request failed';}
function isProviderConfigurationError(error:unknown){const message=errorMessage(error).toLowerCase();return message.includes('not configured')||message.includes('no ai provider is configured')||message.includes('no provider is configured');}
function rowProject(id:string){return db.prepare('SELECT id,title,subject,grade,curriculum,prompt,lesson_json,status,created_at,updated_at FROM projects WHERE id=?').get(id) as Record<string,unknown>|undefined;}
function rowsExports(id?:string){return (id?db.prepare('SELECT id,project_id,format,file_name,status,byte_size,error,created_at,completed_at FROM exports WHERE project_id=? ORDER BY created_at DESC').all(id):db.prepare('SELECT id,project_id,format,file_name,status,byte_size,error,created_at,completed_at FROM exports ORDER BY created_at DESC LIMIT 100').all()) as Record<string,unknown>[];}
async function createExports(projectId:string,lesson:ReturnType<typeof LessonSchema.parse>,formats:OutputFormat[]){
  const rows=[];
  for(const format of formats){
    try { const file=await writeExport(format,lesson,projectId); rows.push({id:file.id,fileName:file.fileName,format,status:'complete',bytes:file.bytes,downloadUrl:`/api/exports/${file.id}/download`}); }
    catch(error){ rows.push({format,status:'failed',error:errorMessage(error).slice(0,220)}); }
  }
  return rows;
}

app.get('/api/health',(_req,res)=>res.json({ok:true,service:'StudyStein API',time:nowIso()}));
app.get('/api/status',(_req,res)=>res.json({providers:providerStatus(),limits:{uploadMb:Number(process.env.MAX_UPLOAD_MB)||20},local:{database:true,ocr:true,mp4:true,localOnly:process.env.NODE_ENV!=='production'}}));

app.post('/api/materials/upload',upload.array('files',10),async(req,res,next)=>{
  const files=(req.files||[]) as Express.Multer.File[];
  if(!files.length) return res.status(400).json({error:'Choose at least one supported file.'});
  let projectId=typeof req.body.projectId==='string'&&z.string().uuid().safeParse(req.body.projectId).success?req.body.projectId:undefined;
  if(projectId&&!rowProject(projectId)){for(const file of files)fs.rmSync(file.path,{force:true});return res.status(404).json({error:'Project not found.'});}
  const extractedRows:Array<{id:string;file:Express.Multer.File;extracted:Awaited<ReturnType<typeof extractMaterial>>}>=[];
  let createdDraft='';
  try {
    for(const file of files){
      const ext=path.extname(file.originalname).toLowerCase(); const bytes=fs.readFileSync(file.path);
      const signatureOk=ext==='.pdf'?bytes.subarray(0,5).toString()==='%PDF-':ext==='.png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):ext==='.jpg'||ext==='.jpeg'?bytes[0]===0xff&&bytes[1]===0xd8:['.docx','.pptx'].includes(ext)?bytes.subarray(0,2).toString()==='PK':false;
      if(!signatureOk)throw new Error(`${file.originalname}: the file content does not match its extension.`);
      const extracted=await extractMaterial(bytes,file.mimetype,file.originalname);
      extractedRows.push({id:randomUUID(),file,extracted});
    }
    if(!projectId){projectId=createDraftProject(typeof req.body.topic==='string'?req.body.topic:'Untitled lesson');createdDraft=projectId;}
    const boundProject=projectId;
    db.transaction(()=>{for(const row of extractedRows){db.prepare('INSERT INTO materials (id,project_id,original_name,stored_name,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(row.id,boundProject,row.file.originalname.slice(0,255),path.basename(row.file.filename),row.file.mimetype,row.file.size,row.extracted.text.slice(0,250000),row.extracted.method,row.extracted.pageCount,nowIso());}})();
  } catch(error){
    for(const file of files) fs.rmSync(file.path,{force:true});
    if(createdDraft)db.prepare('DELETE FROM projects WHERE id=?').run(createdDraft);
    return res.status(422).json({error:errorMessage(error)});
  }
  res.status(201).json({projectId,materials:extractedRows.map(row=>({id:row.id,name:row.file.originalname,bytes:row.file.size,text:row.extracted.text.slice(0,12000),characters:row.extracted.text.length,pages:row.extracted.pageCount,method:row.extracted.method}))});
});

app.delete('/api/materials/:id',(req,res)=>{
  const material=db.prepare('SELECT id,stored_name FROM materials WHERE id=?').get(req.params.id) as {id:string;stored_name:string}|undefined;
  if(!material)return res.status(404).json({error:'Material not found.'});
  const storedPath=path.resolve(uploadDir,path.basename(material.stored_name));
  if(!storedPath.startsWith(path.resolve(uploadDir)+path.sep))return res.status(403).json({error:'Material path is not permitted.'});
  db.prepare('DELETE FROM materials WHERE id=?').run(material.id);fs.rmSync(storedPath,{force:true});
  res.json({ok:true});
});

app.post('/api/generate',generateLimiter,async(req,res)=>{
  const parsed=createSchema.safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:'Check the lesson details and choose at least one output.',details:parsed.error.flatten()});
  const input=parsed.data;
  if(!input.topic?.trim()&&!input.materialIds.length&&!input.pastedText?.trim()) return res.status(400).json({error:'Enter a topic, upload material, or paste source text.'});
  if(input.projectId&&!rowProject(input.projectId)) return res.status(404).json({error:'Project not found.'});
  const materialRows=input.materialIds.length?db.prepare(`SELECT id,project_id,original_name,extracted_text,page_count FROM materials WHERE id IN (${input.materialIds.map(()=>'?').join(',')})`).all(...input.materialIds) as Array<{id:string;project_id:string;original_name:string;extracted_text:string;page_count:number}>:[];
  if(materialRows.length!==input.materialIds.length) return res.status(400).json({error:'One or more selected materials are unavailable.'});
  if(input.projectId&&materialRows.some(item=>item.project_id!==input.projectId)) return res.status(403).json({error:'A material belongs to a different project.'});
  const sourceText=[input.pastedText?`[Teacher-provided text]\n${input.pastedText}`:'',...materialRows.map(item=>`[Source: ${item.original_name}]\n${item.extracted_text}`)].filter(Boolean).join('\n\n').slice(0,42000);
  try {
    const generated=await generateLesson({topic:input.topic,subject:input.subject,grade:input.grade,curriculum:input.curriculum,prompt:input.prompt,sourceText});
    const id=input.projectId||createDraftProject(generated.lesson.title); const now=nowIso();
    db.prepare('UPDATE projects SET title=?,subject=?,grade=?,curriculum=?,prompt=?,lesson_json=?,status=?,updated_at=? WHERE id=?').run(generated.lesson.title,input.subject||'',input.grade||'',input.curriculum||'',input.prompt,JSON.stringify(generated.lesson),'ready',now,id);
    const files=await createExports(id,generated.lesson,input.outputs);
    const materialSummary=input.materialIds.length?db.prepare(`SELECT id,original_name,extraction_method,page_count FROM materials WHERE id IN (${input.materialIds.map(()=>'?').join(',')})`).all(...input.materialIds):[];
    res.status(201).json({project:{id,title:generated.lesson.title,grade:input.grade||'',subject:input.subject||'',status:'ready',updatedAt:now},lesson:generated.lesson,provider:generated.provider,materials:materialSummary,exports:files});
  } catch(error){
    const message=errorMessage(error);
    res.status(isProviderConfigurationError(error)?503:502).json({error:message});
  }
});

app.get('/api/projects',(_req,res)=>{
  const projects=db.prepare('SELECT id,title,subject,grade,curriculum,status,created_at,updated_at FROM projects ORDER BY updated_at DESC LIMIT 100').all();
  res.json({projects});
});
app.get('/api/projects/:id',(req,res)=>{
  const project=rowProject(req.params.id); if(!project)return res.status(404).json({error:'Project not found.'});
  const materialList=db.prepare('SELECT id,original_name,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at FROM materials WHERE project_id=? ORDER BY created_at').all(req.params.id);
  res.json({project:{...project,lesson:project.lesson_json?JSON.parse(String(project.lesson_json)):null,lesson_json:undefined},materials:materialList,exports:rowsExports(req.params.id)});
});
app.put('/api/projects/:id/lesson',(req,res)=>{
  const project=rowProject(req.params.id); if(!project)return res.status(404).json({error:'Project not found.'});
  const parsed=LessonSchema.safeParse(req.body.lesson); if(!parsed.success)return res.status(400).json({error:'Lesson structure is invalid.',details:parsed.error.flatten()});
  db.prepare('UPDATE projects SET title=?,lesson_json=?,updated_at=? WHERE id=?').run(parsed.data.title,JSON.stringify(parsed.data),nowIso(),req.params.id);
  res.json({ok:true,lesson:parsed.data});
});
app.post('/api/projects/:id/exports',async(req,res)=>{
  const project=rowProject(req.params.id); if(!project)return res.status(404).json({error:'Project not found.'});
  if(!project.lesson_json)return res.status(409).json({error:'Generate lesson content before exporting.'});
  const formats=z.array(z.enum(outputFormats)).min(1).max(6).safeParse(req.body.formats);
  if(!formats.success)return res.status(400).json({error:'Select one or more supported export formats.'});
  try {const files=await createExports(req.params.id,LessonSchema.parse(JSON.parse(String(project.lesson_json))),formats.data);res.json({exports:files});}
  catch(error){res.status(422).json({error:errorMessage(error)});}
});
app.get('/api/exports',(_req,res)=>res.json({exports:rowsExports()}));
app.get('/api/exports/:id/download',async(req,res)=>{
  const item=db.prepare('SELECT file_name,file_path,status,format FROM exports WHERE id=?').get(req.params.id) as {file_name:string;file_path:string;status:string;format:string}|undefined;
  if(!item||item.status!=='complete')return res.status(404).json({error:'Completed export not found.'});
  const resolved=path.resolve(item.file_path); if(!resolved.startsWith(path.resolve(exportDir)+path.sep))return res.status(403).json({error:'Export path is not permitted.'});
  try {await fs.promises.access(resolved,fs.constants.R_OK);}catch{return res.status(404).json({error:'Export file is no longer available.'});}
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.type(formatMime[item.format]||'application/octet-stream');res.download(resolved,item.file_name);
});

app.post('/api/tutor',async(req,res)=>{
  const body=z.object({projectId:z.string().uuid(),question:z.string().trim().min(3).max(1000)}).safeParse(req.body);
  if(!body.success)return res.status(400).json({error:'Enter a question about the lesson.'});
  const project=rowProject(body.data.projectId);if(!project)return res.status(404).json({error:'Project not found.'});
  const sources=db.prepare('SELECT original_name,extracted_text FROM materials WHERE project_id=?').all(body.data.projectId) as Array<{original_name:string;extracted_text:string}>;
  const lesson=project.lesson_json?JSON.parse(String(project.lesson_json)) as {overview?:string;keyConcepts?:Array<{term:string;explanation:string}>}:{};
  const sourceText=[lesson.overview||'',...(lesson.keyConcepts||[]).map(x=>`${x.term}: ${x.explanation}`),...sources.map(x=>`[Source: ${x.original_name}] ${x.extracted_text}`)].join('\n\n');
  try {const answer=await answerQuestion({question:body.data.question,topic:String(project.title),grade:String(project.grade||''),sourceText});res.json({...answer,groundedOn:sources.map(x=>x.original_name),mode:sources.length?'lesson and uploaded material':'generated lesson; general context may be used'});}
  catch(error){const message=errorMessage(error);res.status(isProviderConfigurationError(error)?503:502).json({error:message});}
});

app.get('/api/youtube',async(req,res)=>{
  const query=String(req.query.q||'').trim().slice(0,180);
  if(query.length<2)return res.status(400).json({error:'Enter a topic to search for educational videos.'});
  const key=process.env.YOUTUBE_API_KEY;if(!key)return res.status(503).json({error:'YouTube discovery is not configured. Add YOUTUBE_API_KEY to the local .env file.'});
  const cacheKey=query.toLowerCase();const cached=cache.get(cacheKey);if(cached&&cached.expires>Date.now())return res.json(cached.value);
  try {
    const url=new URL('https://www.googleapis.com/youtube/v3/search');url.searchParams.set('part','snippet');url.searchParams.set('type','video');url.searchParams.set('maxResults','8');url.searchParams.set('q',query);url.searchParams.set('safeSearch','strict');url.searchParams.set('key',key);
    const response=await fetch(url,{signal:AbortSignal.timeout(12000)});if(!response.ok)throw new Error(`YouTube API returned HTTP ${response.status}`);
    const data=await response.json() as {items?:Array<{id:{videoId:string};snippet:{title:string;channelTitle:string;description:string;publishedAt:string;thumbnails:Record<string,{url:string}>}}>};
    const videos=(data.items||[]).map(x=>({id:x.id.videoId,title:x.snippet.title,channel:x.snippet.channelTitle,description:x.snippet.description,thumbnail:x.snippet.thumbnails.high?.url||x.snippet.thumbnails.default?.url,url:`https://www.youtube.com/watch?v=${encodeURIComponent(x.id.videoId)}`,publishedAt:x.snippet.publishedAt}));
    const result={videos,source:'YouTube Data API v3'};cache.set(cacheKey,{value:result,expires:Date.now()+5*60_000});res.json(result);
  } catch(error){res.status(502).json({error:errorMessage(error)});}
});

const thisFile=fileURLToPath(import.meta.url);const thisDir=path.dirname(thisFile);const clientDist=path.resolve(thisDir,'../client');
if(fs.existsSync(clientDist)){
  app.use(express.static(clientDist,{index:'index.html',setHeaders:(res,file)=>{if(file.endsWith('index.html'))res.setHeader('Cache-Control','no-cache');}}));
  app.get('*',(req,res,next)=>{if(req.path.startsWith('/api/'))return next();res.sendFile(path.join(clientDist,'index.html'));});
}
app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  const message=errorMessage(error);const status=message.toLowerCase().includes('file too large')?413:400;
  res.status(status).json({error:message.slice(0,500)});
});
app.listen(port,host,()=>console.log(`StudyStein API listening on http://${host}:${port}`));
