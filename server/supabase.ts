import 'dotenv/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type express from 'express';
import { readSessionCookie } from './session.js';

export interface AuthContext {
  userId: string;
  email: string;
  role: 'student' | 'teacher' | 'admin';
}

let adminClient: SupabaseClient | null | undefined;
let anonClient: SupabaseClient | null | undefined;

export function supabaseStatus() {
  const url = Boolean(process.env.SUPABASE_URL);
  const anon = Boolean(process.env.SUPABASE_ANON_KEY);
  const serviceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return {
    configured: url && serviceRole,
    authEnabled: url && anon,
    storageEnabled: url && serviceRole,
  };
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (adminClient !== undefined) return adminClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    adminClient = null;
    return null;
  }
  adminClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminClient;
}

export function getSupabaseAnon(): SupabaseClient | null {
  if (anonClient !== undefined) return anonClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    anonClient = null;
    return null;
  }
  anonClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return anonClient;
}

// Fresh client per auth operation: a shared supabase-js client retains auth state
// in memory, which must never leak between requests or users on a server.
export function createAnonAuthClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getUserRole(userId: string): Promise<'student' | 'teacher' | 'admin'> {
  const admin = getSupabaseAdmin();
  if (!admin) return 'student';
  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle();
  if (profile?.role === 'teacher' || profile?.role === 'admin' || profile?.role === 'student') {
    return profile.role;
  }
  return 'student';
}

export async function resolveAuthContext(req: express.Request): Promise<AuthContext | null> {
  const authHeader = req.headers.authorization;
  let token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    token = readSessionCookie(req)?.accessToken || '';
  }
  if (!token) return null;

  const client = getSupabaseAdmin() || getSupabaseAnon();
  if (!client) return null;

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;

  return {
    userId: data.user.id,
    email: data.user.email || '',
    role: await getUserRole(data.user.id),
  };
}

export async function uploadToSupabaseStorage(
  bucket: string,
  objectPath: string,
  bytes: Buffer,
  contentType: string,
): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { error } = await admin.storage.from(bucket).upload(objectPath, bytes, {
    contentType,
    upsert: true,
  });
  if (error) throw new Error(`Supabase Storage upload failed: ${error.message}`);
  return `${bucket}/${objectPath}`;
}

export async function createSupabaseDownloadUrl(bucket: string, objectPath: string, expiresInSec = 300): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin.storage.from(bucket).createSignedUrl(objectPath, expiresInSec);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function supabaseCreateProject(input: {
  id: string;
  ownerId: string;
  workspaceType: 'student' | 'teacher';
  title: string;
  subject?: string;
  grade?: string;
  curriculum?: string;
  prompt?: string;
}) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const now = new Date().toISOString();
  const { error } = await admin.from('projects').insert({
    id: input.id,
    owner_id: input.ownerId,
    workspace_type: input.workspaceType,
    title: input.title,
    subject: input.subject || '',
    grade: input.grade || '',
    curriculum: input.curriculum || '',
    prompt: input.prompt || '',
    status: 'draft',
    created_at: now,
    updated_at: now,
  });
  if (error) throw new Error(`Could not create the durable project: ${error.message}`);
  return true;
}

export async function supabaseUpdateProject(
  projectId: string,
  ownerId: string,
  update: Record<string, unknown>,
) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { error } = await admin
    .from('projects')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', projectId)
    .eq('owner_id', ownerId);
  if (error) throw new Error(`Could not update the durable project: ${error.message}`);
  return true;
}

export async function supabaseGetProject(projectId: string, ownerId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin
    .from('projects')
    .select('*')
    .eq('id', projectId)
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the durable project: ${error.message}`);
  return data;
}

export async function supabaseListProjects(ownerId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return [];
  const { data, error } = await admin
    .from('projects')
    .select('id,title,subject,grade,curriculum,workspace_type,status,created_at,updated_at')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not list durable projects: ${error.message}`);
  return data || [];
}

export async function supabaseCreateMaterial(input: {
  id: string;
  projectId: string;
  ownerId: string;
  originalName: string;
  storedName: string;
  storagePath: string;
  mimeType: string;
  byteSize: number;
  extractedText: string;
  extractionMethod: string;
  pageCount: number;
}) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { error } = await admin.from('materials').insert({
    id: input.id,
    project_id: input.projectId,
    owner_id: input.ownerId,
    original_name: input.originalName,
    stored_name: input.storedName,
    storage_path: input.storagePath,
    mime_type: input.mimeType,
    byte_size: input.byteSize,
    extracted_text: input.extractedText,
    extraction_method: input.extractionMethod,
    page_count: input.pageCount,
  });
  if (error) throw new Error(`Could not save durable material metadata: ${error.message}`);
  return true;
}

export async function supabaseListMaterials(projectId: string, ownerId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return [];
  const { data, error } = await admin
    .from('materials')
    .select('id,project_id,original_name,stored_name,storage_path,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at')
    .eq('project_id', projectId)
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Could not read durable materials: ${error.message}`);
  return data || [];
}

export async function supabaseGetMaterials(materialIds: string[], ownerId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return [];
  const { data, error } = await admin
    .from('materials')
    .select('id,project_id,original_name,stored_name,storage_path,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at')
    .eq('owner_id', ownerId)
    .in('id', materialIds);
  if (error) throw new Error(`Could not read durable materials: ${error.message}`);
  return data || [];
}

export async function supabaseDeleteMaterial(materialId: string, ownerId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { data, error } = await admin
    .from('materials')
    .select('storage_path')
    .eq('id', materialId)
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) throw new Error(`Could not verify durable material: ${error.message}`);
  if (!data) return false;
  if (data.storage_path) {
    const [bucket, ...rest] = String(data.storage_path).split('/');
    if (bucket && rest.length) {
      const { error: storageError } = await admin.storage.from(bucket).remove([rest.join('/')]);
      if (storageError) throw new Error(`Could not delete durable material storage: ${storageError.message}`);
    }
  }
  const { error: deleteError } = await admin
    .from('materials')
    .delete()
    .eq('id', materialId)
    .eq('owner_id', ownerId);
  if (deleteError) throw new Error(`Could not delete durable material: ${deleteError.message}`);
  return true;
}

export async function supabaseUpdateMaterialStorage(materialId: string, ownerId: string, storagePath: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { error } = await admin
    .from('materials')
    .update({ storage_path: storagePath })
    .eq('id', materialId)
    .eq('owner_id', ownerId);
  if (error) throw new Error(`Could not update durable material storage: ${error.message}`);
  return true;
}

export async function supabaseCreateExport(input: {
  id: string;
  projectId: string;
  ownerId: string;
  format: string;
  fileName: string;
  filePath: string;
  storagePath: string;
}) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const now = new Date().toISOString();
  const { error } = await admin.from('exports').insert({
    id: input.id,
    project_id: input.projectId,
    owner_id: input.ownerId,
    format: input.format,
    file_name: input.fileName,
    file_path: input.filePath,
    storage_path: input.storagePath,
    status: 'processing',
    byte_size: 0,
    error: '',
    created_at: now,
  });
  if (error) throw new Error(`Could not create durable export metadata: ${error.message}`);
  return true;
}

export async function supabaseUpdateExport(
  exportId: string,
  ownerId: string,
  update: { status: 'complete' | 'failed'; byteSize?: number; error?: string; storagePath?: string },
) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const values: Record<string, unknown> = {
    status: update.status,
    completed_at: new Date().toISOString(),
  };
  if (update.byteSize !== undefined) values.byte_size = update.byteSize;
  if (update.error !== undefined) values.error = update.error;
  if (update.storagePath !== undefined) values.storage_path = update.storagePath;
  const { error } = await admin
    .from('exports')
    .update(values)
    .eq('id', exportId)
    .eq('owner_id', ownerId);
  if (error) throw new Error(`Could not update durable export metadata: ${error.message}`);
  return true;
}

export async function supabaseGetExport(exportId: string, ownerId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin
    .from('exports')
    .select('*')
    .eq('id', exportId)
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) throw new Error(`Could not read durable export: ${error.message}`);
  return data;
}

export async function supabaseListExports(ownerId: string, projectId?: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return [];
  let query = admin
    .from('exports')
    .select('id,project_id,format,file_name,file_path,storage_path,status,byte_size,error,created_at,completed_at')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (projectId) query = query.eq('project_id', projectId);
  const { data, error } = await query;
  if (error) throw new Error(`Could not list durable exports: ${error.message}`);
  return data || [];
}
