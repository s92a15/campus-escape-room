import type { BackendAdapter } from '../types/domain';
import { localAdapter } from './localAdapter';
import { createSupabaseAdapter } from './supabaseAdapter';
import { supabaseUrl, supabaseAnonKey } from './backendConfig';

export { isDemoMode } from './backendConfig';

export const backend: BackendAdapter =
  supabaseUrl && supabaseAnonKey ? createSupabaseAdapter(supabaseUrl, supabaseAnonKey) : localAdapter;

