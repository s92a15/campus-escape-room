import type { BackendAdapter } from '../types/domain';
import { localAdapter } from './localAdapter';
import { createSupabaseAdapter } from './supabaseAdapter';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export const backend: BackendAdapter =
  supabaseUrl && supabaseAnonKey ? createSupabaseAdapter(supabaseUrl, supabaseAnonKey) : localAdapter;

export const isDemoMode = backend.mode === 'local';
