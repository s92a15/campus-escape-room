-- 謎境校園（Campus Escape Room）— 核心資料表、索引、Storage 與嚴格 RLS
create extension if not exists pgcrypto;

-- 1. 主持人白名單與權限
create table if not exists public.host_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null default '',
  is_approved boolean not null default false,
  is_admin boolean not null default false,
  daily_ai_quota integer not null default 120,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. 主持人 AI 設定（支援 BYOK：Gemini / OpenAI 相容）
create table if not exists public.host_ai_settings (
  host_id uuid primary key references public.host_profiles(id) on delete cascade,
  use_byok boolean not null default false,
  provider text not null default 'gemini' check (provider in ('gemini', 'openai_compatible')),
  api_base_url text not null default '',
  model text not null default 'gemini-2.5-flash',
  review_model text not null default 'gemini-2.5-pro',
  api_key_encrypted text not null default '',
  enable_direct_image_api boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 3. 劇本庫（設計期與場次分離）
create table if not exists public.game_blueprints (
  id text primary key,
  owner_id uuid not null references public.host_profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  target_audience text not null default '國小高年級',
  theme_id text not null default 'campus' check (theme_id in ('campus', 'manor', 'cyber', 'archive')),
  style_anchor text not null default '',
  cover_image_url text,
  intro_title text not null default '',
  intro_content text not null default '',
  outro_success_content text not null default '',
  outro_timeout_content text not null default '',
  order_mode text not null default 'FREE' check (order_mode in ('FREE', 'SEQUENTIAL')),
  has_final_stage boolean not null default true,
  time_limit_sec integer not null default 3600,
  scoring_config jsonb not null default '{}'::jsonb,
  anti_cheat_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. 關卡藍圖（含防作弊敏感欄位：arrival_token, arrival_code, accepted_answers）
create table if not exists public.stage_blueprints (
  id text primary key,
  blueprint_id text not null references public.game_blueprints(id) on delete cascade,
  order_index integer not null default 0,
  is_final_stage boolean not null default false,
  title text not null,
  location_note text not null default '',
  badge_config jsonb not null default '{}'::jsonb,
  route_riddle text not null default '',
  route_riddle_image_url text,
  route_hints jsonb not null default '[]'::jsonb,
  arrival_mode text not null default 'QR_CODE' check (arrival_mode in ('QR_CODE', 'LOCATION_CODE', 'SELF_CONFIRM')),
  arrival_token text not null default '',
  arrival_code text not null default '',
  arrival_input_mode text not null default 'BOXED' check (arrival_input_mode in ('BOXED', 'TEXT')),
  question_content text not null default '',
  media_attachments jsonb not null default '[]'::jsonb,
  question_type text not null default 'PASSWORD' check (question_type in ('PASSWORD', 'SINGLE_CHOICE', 'MULTI_CHOICE')),
  choices jsonb not null default '[]'::jsonb,
  accepted_answers jsonb not null default '[]'::jsonb,
  match_options jsonb not null default '{}'::jsonb,
  answer_input_mode text not null default 'BOXED' check (answer_input_mode in ('BOXED', 'TEXT')),
  answer_slot_count_override integer,
  puzzle_hints jsonb not null default '[]'::jsonb,
  base_score integer not null default 100,
  first_blood_bonus integer not null default 20,
  explanation text not null default '',
  story_fragment text not null default ''
);

-- 5. 實體道具與 AI 生圖提示詞資產
create table if not exists public.prop_assets (
  id text primary key,
  blueprint_id text not null references public.game_blueprints(id) on delete cascade,
  stage_id text not null,
  usage_type text not null default 'PRINTABLE_POSTER' check (usage_type in ('PRINTABLE_POSTER', 'DIGITAL_CLUE', 'BADGE')),
  title text not null,
  clue_spec jsonb not null default '[]'::jsonb,
  aspect_ratio text not null default '3:4' check (aspect_ratio in ('3:4', '4:3', '1:1', '16:9')),
  text_overlay_mode text not null default 'BLANK_ZONE_OVERLAY' check (text_overlay_mode in ('NO_TEXT', 'BLANK_ZONE_OVERLAY')),
  overlay_title text,
  overlay_text text,
  prompt_en text not null default '',
  prompt_zh text not null default '',
  negative_prompt text not null default '',
  status text not null default 'PROMPT_ONLY' check (status in ('PROMPT_ONLY', 'UPLOADED', 'GENERATED')),
  file_url text,
  print_note text not null default ''
);

-- 6. 房間場次（建房時凍結 blueprint_snapshot）
create table if not exists public.room_sessions (
  id text primary key,
  room_code text not null unique,
  blueprint_id text,
  blueprint_snapshot jsonb not null,
  host_id uuid not null references public.host_profiles(id) on delete cascade,
  play_mode text not null default 'TEAM' check (play_mode in ('SOLO', 'TEAM')),
  team_rule text not null default 'PRESET_SELECT' check (team_rule in ('PRESET_SELECT', 'PLAYER_CREATE', 'HOST_RANDOM')),
  allow_split_team boolean not null default true,
  allow_late_join boolean not null default true,
  require_class_seat boolean not null default false,
  status text not null default 'WAITING' check (status in ('WAITING', 'INTRO', 'PLAYING', 'PAUSED', 'ENDED', 'ARCHIVED')),
  time_limit_sec integer not null default 3600,
  started_at timestamptz,
  paused_at timestamptz,
  total_paused_ms bigint not null default 0,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7. 小隊
create table if not exists public.teams (
  id text primary key,
  room_id text not null references public.room_sessions(id) on delete cascade,
  name text not null,
  recommended_start_stage_id text,
  score_adjustment integer not null default 0,
  created_at timestamptz not null default now(),
  unique (room_id, name)
);

-- 8. 玩家（免登入，以 session_token 與一次性 recovery_code 識別）
create table if not exists public.players (
  id text primary key,
  room_id text not null references public.room_sessions(id) on delete cascade,
  team_id text references public.teams(id) on delete set null,
  display_name text not null,
  student_meta text not null default '',
  session_token text not null unique,
  recovery_code text,
  recovery_expires_at timestamptz,
  last_seen_at timestamptz not null default now(),
  is_kicked boolean not null default false,
  unique (room_id, display_name)
);

-- 9. 單關卡進度（participant_id 為 player_id 或 team_id）
create table if not exists public.stage_progress (
  id text primary key,
  room_id text not null references public.room_sessions(id) on delete cascade,
  participant_id text not null,
  stage_id text not null,
  status text not null default 'AVAILABLE' check (status in ('LOCKED', 'AVAILABLE', 'NAVIGATING', 'SOLVING', 'CLEARED')),
  started_navigating_at timestamptz,
  arrived_at timestamptz,
  cleared_at timestamptz,
  wrong_attempts integer not null default 0,
  consecutive_wrong integer not null default 0,
  cooldown_until timestamptz,
  unlocked_hint_ids jsonb not null default '[]'::jsonb,
  unlocked_route_hint_ids jsonb not null default '[]'::jsonb,
  earned_score integer not null default 0,
  is_first_blood boolean not null default false,
  cleared_by_player_id text,
  host_override_note text,
  unique (room_id, participant_id, stage_id)
);

-- 10. 廣播公告
create table if not exists public.broadcasts (
  id text primary key,
  room_id text not null references public.room_sessions(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now()
);

-- 11. 事件稽核紀錄
create table if not exists public.event_logs (
  id text primary key,
  room_id text not null references public.room_sessions(id) on delete cascade,
  actor_type text not null check (actor_type in ('PLAYER', 'HOST', 'SYSTEM')),
  actor_id text not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 12. AI 配額與使用紀錄
create table if not exists public.ai_usage_logs (
  id bigserial primary key,
  host_id uuid not null references public.host_profiles(id) on delete cascade,
  source text not null check (source in ('platform', 'byok')),
  provider text not null,
  action_type text not null,
  token_estimate integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_stage_bp_blueprint on public.stage_blueprints(blueprint_id, order_index);
create index if not exists idx_prop_bp_blueprint on public.prop_assets(blueprint_id, stage_id);
create index if not exists idx_room_code on public.room_sessions(room_code);
create index if not exists idx_progress_room_participant on public.stage_progress(room_id, participant_id);
create index if not exists idx_broadcasts_room on public.broadcasts(room_id, created_at desc);
create index if not exists idx_ai_usage_host_day on public.ai_usage_logs(host_id, created_at desc);

-- Realtime 訂閱（僅推送非敏感即時通知；玩家實際狀態一律透過 rpc_get_player_state 讀取）
alter publication supabase_realtime add table public.room_sessions;
alter publication supabase_realtime add table public.teams;
alter publication supabase_realtime add table public.players;
alter publication supabase_realtime add table public.stage_progress;
alter publication supabase_realtime add table public.broadcasts;

-- 啟用 RLS：預設全面封鎖匿名直接讀表，防止學生透過 API / DevTools 偷看答案與未解鎖題目
alter table public.host_profiles enable row level security;
alter table public.host_ai_settings enable row level security;
alter table public.game_blueprints enable row level security;
alter table public.stage_blueprints enable row level security;
alter table public.prop_assets enable row level security;
alter table public.room_sessions enable row level security;
alter table public.teams enable row level security;
alter table public.players enable row level security;
alter table public.stage_progress enable row level security;
alter table public.broadcasts enable row level security;
alter table public.event_logs enable row level security;
alter table public.ai_usage_logs enable row level security;

create or replace function public.is_approved_host()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.host_profiles
    where id = auth.uid() and is_approved = true
  );
$$;

-- Host profiles
create policy "hosts_read_own_profile" on public.host_profiles
  for select using (id = auth.uid());

-- Host AI settings
create policy "hosts_manage_own_ai_settings" on public.host_ai_settings
  for all using (host_id = auth.uid() and public.is_approved_host())
  with check (host_id = auth.uid() and public.is_approved_host());

-- Blueprints / Stages / Props（僅已核准主持人可讀寫自己的劇本）
create policy "hosts_manage_own_blueprints" on public.game_blueprints
  for all using (owner_id = auth.uid() and public.is_approved_host())
  with check (owner_id = auth.uid() and public.is_approved_host());

create policy "hosts_manage_own_stages" on public.stage_blueprints
  for all using (
    exists (
      select 1 from public.game_blueprints b
      where b.id = stage_blueprints.blueprint_id and b.owner_id = auth.uid()
    ) and public.is_approved_host()
  );

create policy "hosts_manage_own_props" on public.prop_assets
  for all using (
    exists (
      select 1 from public.game_blueprints b
      where b.id = prop_assets.blueprint_id and b.owner_id = auth.uid()
    ) and public.is_approved_host()
  );

-- Room / Teams / Players / Progress / Broadcasts / Logs（僅該房主持人可直接讀寫，玩家必須透過 RPC）
create policy "hosts_manage_own_rooms" on public.room_sessions
  for all using (host_id = auth.uid() and public.is_approved_host())
  with check (host_id = auth.uid() and public.is_approved_host());

create policy "hosts_manage_room_teams" on public.teams
  for all using (exists (select 1 from public.room_sessions r where r.id = teams.room_id and r.host_id = auth.uid()));

create policy "hosts_manage_room_players" on public.players
  for all using (exists (select 1 from public.room_sessions r where r.id = players.room_id and r.host_id = auth.uid()));

create policy "hosts_manage_room_progress" on public.stage_progress
  for all using (exists (select 1 from public.room_sessions r where r.id = stage_progress.room_id and r.host_id = auth.uid()));

create policy "hosts_manage_room_broadcasts" on public.broadcasts
  for all using (exists (select 1 from public.room_sessions r where r.id = broadcasts.room_id and r.host_id = auth.uid()));

create policy "hosts_read_room_logs" on public.event_logs
  for select using (exists (select 1 from public.room_sessions r where r.id = event_logs.room_id and r.host_id = auth.uid()));

create policy "hosts_read_own_ai_usage" on public.ai_usage_logs
  for select using (host_id = auth.uid());

-- Storage Bucket: escape-media（圖片 / 音檔 / PDF 附件）
insert into storage.buckets (id, name, public)
values ('escape-media', 'escape-media', true)
on conflict (id) do nothing;

create policy "approved_hosts_upload_media" on storage.objects
  for insert with check (bucket_id = 'escape-media' and public.is_approved_host());

create policy "public_read_media" on storage.objects
  for select using (bucket_id = 'escape-media');
