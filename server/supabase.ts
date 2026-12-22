import 'dotenv/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type express from 'express';

export interface AuthContext {
  userId: string;
  email: string;
  role: 'student' | 'teacher' | 'admin';
}

let adminClient: { url: string; key: string; client: SupabaseClient } | null = null;
let anonClient: { url: string; key: string; client: SupabaseClient } | null = null;

function getEnvTrimmed(name: string): string {
  const raw = process.env[name];
  if (!raw) return '';
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

function makeAuthHttpError(message: string, statusCode: number, code: string): Error & { statusCode: number; code: string } {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function isAnonOrPublishableKey(key: string | undefined): boolean {
  if (!key) return false;
  if (key.startsWith('sb_publishable_')) return true;
  if (!key.includes('.')) return false;
  try {
    const parts = key.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: string };
    return payload.role === 'anon';
  } catch {
    return false;
  }
}

export function formatProfileDbError(
  error: { code?: string; message?: string; details?: string } | null | undefined,
  context: 'signup' | 'signin' | 'session' = 'signup',
): { status: number; code: string; error: string } {
  const code = String(error?.code || '');
  const rawMessage = String(error?.message || '').trim();
  const safeDetail = rawMessage
    .replace(/(AIza[0-9A-Za-z_-]{20,}|sb_secret_[0-9A-Za-z_-]+|eyJ[0-9A-Za-z_.-]{20,})/g, '[REDACTED]')
    .slice(0, 160);
  const serviceKey = getEnvTrimmed('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = getEnvTrimmed('SUPABASE_ANON_KEY');

  if (isAnonOrPublishableKey(serviceKey) || (Boolean(serviceKey) && serviceKey === anonKey)) {
    return {
      status: 503,
      code: 'misconfigured_service_key',
      error: 'SUPABASE_SERVICE_ROLE_KEY is set to an anon/publishable key instead of the service_role/secret key. Update SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.',
    };
  }
  if (code === '42501' && /permission denied/i.test(rawMessage)) {
    return {
      status: 503,
      code: 'profile_permission_denied',
      error: `Supabase denied database access (${safeDetail || 'permission denied'}). Grant service_role access to the public tables by running supabase/migrations/007_service_role_grants.sql in Supabase Dashboard > SQL Editor.`,
    };
  }
  if (code === '42501' || /row-level security/i.test(rawMessage)) {
    return {
      status: 503,
      code: 'profile_rls_blocked',
      error: `Supabase blocked saving the profile due to Row Level Security${safeDetail ? ` (${safeDetail})` : ''}. Verify SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets is the real service_role/secret key and run supabase/migrations/007_service_role_grants.sql.`,
    };
  }
  if (/permission denied/i.test(rawMessage)) {
    return {
      status: 503,
      code: 'profile_permission_denied',
      error: `Supabase denied database access (${safeDetail}). Run supabase/migrations/007_service_role_grants.sql in Supabase Dashboard > SQL Editor.`,
    };
  }
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /relation .*profiles.* does not exist|could not find the table .*profiles/i.test(rawMessage)
  ) {
    return {
      status: 503,
      code: 'missing_profiles_table',
      error: 'The public.profiles table does not exist in Supabase (or PostgREST schema cache is stale). Run the SQL migrations in Supabase Dashboard > SQL Editor, then run: notify pgrst, \'reload schema\';',
    };
  }
  if (code === '42703' || code === 'PGRST204' || /column .* does not exist|schema cache/i.test(rawMessage)) {
    return {
      status: 503,
      code: 'profiles_schema_mismatch',
      error: `The public.profiles table is missing an expected column (${safeDetail || code}). Re-run supabase/migrations/001_initial_schema.sql in the Supabase SQL Editor.`,
    };
  }
  if (code === '23503' || /foreign key/i.test(rawMessage)) {
    return {
      status: 409,
      code: 'duplicate_or_unconfirmed',
      error: 'This email may already be registered in Supabase Auth (possibly unconfirmed). Try signing in or resending the verification email.',
    };
  }
  if (code === '23505' || /duplicate key|unique constraint/i.test(rawMessage)) {
    return {
      status: 409,
      code: 'duplicate_email',
      error: 'An account profile with this email already exists. Please sign in instead.',
    };
  }
  if (/invalid api key|jwt|unauthorized|401/i.test(rawMessage)) {
    return {
      status: 503,
      code: 'invalid_service_key',
      error: 'SUPABASE_SERVICE_ROLE_KEY was rejected by Supabase. Copy the current service_role/secret key from Supabase Project Settings > API into Settings > Secrets.',
    };
  }
  const action = context === 'signup' ? 'saved' : 'verified';
  const suffix = [code, safeDetail].filter(Boolean).join(': ');
  return {
    status: 502,
    code: 'profile_error',
    error: suffix
      ? `Account profile could not be ${action} (${suffix}).`
      : `Account profile could not be ${action}.`,
  };
}

export async function diagnoseSupabaseProfiles(): Promise<{
  serviceKeyConfigured: boolean;
  serviceKeyLooksLikeAnonKey: boolean;
  status: 'ok' | 'missing_service_key' | 'misconfigured_service_key' | 'missing_table' | 'permission_denied' | 'rls_blocked' | 'invalid_key' | 'error';
  code?: string;
  hint?: string;
}> {
  const url = getEnvTrimmed('SUPABASE_URL');
  const serviceKey = getEnvTrimmed('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = getEnvTrimmed('SUPABASE_ANON_KEY');
  if (!url || !serviceKey) {
    return { serviceKeyConfigured: false, serviceKeyLooksLikeAnonKey: false, status: 'missing_service_key', hint: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.' };
  }
  const looksAnon = isAnonOrPublishableKey(serviceKey) || serviceKey === anonKey;
  if (looksAnon) {
    return {
      serviceKeyConfigured: true,
      serviceKeyLooksLikeAnonKey: true,
      status: 'misconfigured_service_key',
      hint: 'SUPABASE_SERVICE_ROLE_KEY is an anon/publishable key. Replace it with the service_role/secret key from Supabase Project Settings > API.',
    };
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { serviceKeyConfigured: false, serviceKeyLooksLikeAnonKey: false, status: 'missing_service_key' };
  }
  const { error } = await admin
    .from('profiles')
    .select('id,email,display_name,role')
    .limit(0);
  if (!error) {
    return { serviceKeyConfigured: true, serviceKeyLooksLikeAnonKey: false, status: 'ok' };
  }
  const formatted = formatProfileDbError(error, 'signin');
  const statusMap: Record<string, 'missing_table' | 'permission_denied' | 'rls_blocked' | 'invalid_key' | 'error'> = {
    missing_profiles_table: 'missing_table',
    profile_permission_denied: 'permission_denied',
    profile_rls_blocked: 'rls_blocked',
    invalid_service_key: 'invalid_key',
  };
  return {
    serviceKeyConfigured: true,
    serviceKeyLooksLikeAnonKey: false,
    status: statusMap[formatted.code] || 'error',
    code: error.code || formatted.code,
    hint: formatted.error,
  };
}

export function supabaseStatus() {
  const url = Boolean(getEnvTrimmed('SUPABASE_URL'));
  const anon = Boolean(getEnvTrimmed('SUPABASE_ANON_KEY'));
  const serviceRole = Boolean(getEnvTrimmed('SUPABASE_SERVICE_ROLE_KEY'));
  return {
    configured: url && serviceRole,
    authEnabled: url && anon,
    storageEnabled: url && serviceRole,
  };
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = getEnvTrimmed('SUPABASE_URL');
  const key = getEnvTrimmed('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) {
    adminClient = null;
    return null;
  }
  if (adminClient && adminClient.url === url && adminClient.key === key) {
    return adminClient.client;
  }
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  adminClient = { url, key, client };
  return client;
}

/**
 * Creates an isolated per-request Supabase anon client for stateful auth operations
 * (signUp, signInWithPassword, refreshSession, resend) so concurrent multi-user requests
 * on warm serverless instances never share mutable auth state.
 */
export function createSupabaseAnonClient(): SupabaseClient | null {
  const url = getEnvTrimmed('SUPABASE_URL');
  const key = getEnvTrimmed('SUPABASE_ANON_KEY');
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function getSupabaseAnon(): SupabaseClient | null {
  const url = getEnvTrimmed('SUPABASE_URL');
  const key = getEnvTrimmed('SUPABASE_ANON_KEY');
  if (!url || !key) {
    anonClient = null;
    return null;
  }
  if (anonClient && anonClient.url === url && anonClient.key === key) {
    return anonClient.client;
  }
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  anonClient = { url, key, client };
  return client;
}

export async function resolveAuthContext(req: express.Request): Promise<AuthContext | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const client = getSupabaseAdmin() || getSupabaseAnon();
  if (!client) return null;

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;

  let role: 'student' | 'teacher' | 'admin' = 'student';
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('role')
      .eq('id', data.user.id)
      .maybeSingle();
    if (profileError) {
      const formatted = formatProfileDbError(profileError, 'session');
      throw makeAuthHttpError(formatted.error, formatted.status, formatted.code);
    }
    if (!profile) {
      let { error: createError } = await admin.from('profiles').upsert({
        id: data.user.id,
        email: (data.user.email || '').trim().toLowerCase(),
        display_name: '',
        role: 'student',
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (createError && (createError.code === '42703' || createError.code === 'PGRST204') && /display_name/i.test(String(createError.message || ''))) {
        const retry = await admin.from('profiles').upsert({
          id: data.user.id,
          email: (data.user.email || '').trim().toLowerCase(),
          role: 'student',
        }, { onConflict: 'id', ignoreDuplicates: true });
        createError = retry.error;
      }
      if (createError) {
        const formatted = formatProfileDbError(createError, 'session');
        throw makeAuthHttpError(formatted.error, formatted.status, formatted.code);
      }
      const { data: createdProfile, error: rereadError } = await admin
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();
      if (rereadError) {
        const formatted = formatProfileDbError(rereadError, 'session');
        throw makeAuthHttpError(formatted.error, formatted.status, formatted.code);
      }
      if (createdProfile?.role === 'teacher' || createdProfile?.role === 'admin' || createdProfile?.role === 'student') {
        role = createdProfile.role;
      }
    } else if (profile.role === 'teacher' || profile.role === 'admin' || profile.role === 'student') {
      role = profile.role;
    }
  }

  return {
    userId: data.user.id,
    email: (data.user.email || '').trim().toLowerCase(),
    role,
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

export async function downloadFromSupabaseStorage(bucket: string, objectPath: string): Promise<Buffer | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin.storage.from(bucket).download(objectPath);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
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

export async function supabaseDeleteProject(projectId: string, ownerId: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { error } = await admin
    .from('projects')
    .delete()
    .eq('id', projectId)
    .eq('owner_id', ownerId);
  if (error) throw new Error(`Could not delete the durable project: ${error.message}`);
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
