import 'dotenv/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type express from 'express';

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
    const { data: profile } = await admin
      .from('profiles')
      .select('role')
      .eq('id', data.user.id)
      .maybeSingle();
    if (profile?.role === 'teacher' || profile?.role === 'admin' || profile?.role === 'student') {
      role = profile.role;
    }
  }

  return {
    userId: data.user.id,
    email: data.user.email || '',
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

export async function deleteSupabaseUpload(storagePath: string): Promise<void> {
  const admin = getSupabaseAdmin();
  const prefix = 'studystein-uploads/';
  if (!admin) throw new Error('Supabase Storage deletion requires server credentials.');
  if (!storagePath.startsWith(prefix) || storagePath.length === prefix.length) {
    throw new Error('The saved upload path is invalid.');
  }
  const { error } = await admin.storage.from('studystein-uploads').remove([storagePath.slice(prefix.length)]);
  if (error) throw new Error('Supabase Storage could not delete the uploaded material.');
}

export async function createSupabaseDownloadUrl(bucket: string, objectPath: string, expiresInSec = 300): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin.storage.from(bucket).createSignedUrl(objectPath, expiresInSec);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
