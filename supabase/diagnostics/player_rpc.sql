\set ON_ERROR_STOP on
select current_setting('max_connections') as max_connections, current_setting('statement_timeout') as statement_timeout,
       current_setting('jit') as jit, current_setting('jit_above_cost') as jit_above_cost;
select backend_type, state, wait_event_type, wait_event, count(*) as connections,
       count(*) filter (where cardinality(pg_blocking_pids(pid)) > 0) as blocked,
       max(clock_timestamp() - query_start) filter (where state = 'active') as oldest_query
from pg_stat_activity where datname = current_database() group by 1, 2, 3, 4 order by 5 desc;
select relation::regclass, mode, granted, count(*) from pg_locks
where not granted or relation in ('public.players'::regclass, 'public.room_sessions'::regclass, 'public.stage_progress'::regclass)
group by 1, 2, 3;
select routine.oid::regprocedure, routine.prosecdef, owner.rolname, owner.rolbypassrls,
       bool_and(rel.relowner = owner.oid and not rel.relforcerowsecurity) as owns_unforced_tables
from pg_proc routine join pg_roles owner on owner.oid = routine.proowner
cross join pg_class rel where routine.pronamespace = 'public'::regnamespace
  and routine.proname in ('rpc_get_player_state', 'rpc_join_room')
  and rel.relnamespace = 'public'::regnamespace and rel.relname in
    ('room_sessions','players','teams','stage_progress','stage_first_clears','broadcasts','event_logs')
group by routine.oid, routine.prosecdef, owner.rolname, owner.rolbypassrls;
select tablename, indexdef from pg_indexes where schemaname = 'public' and tablename in
  ('room_sessions','players','teams','stage_progress','stage_first_clears','broadcasts','event_logs') order by 1, 2;
select count(*) as conflicting_active_names from (
  select 1 from public.players where not is_kicked group by room_id, lower(display_name) having count(*) > 1
) conflicts;

begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';
select gen_random_uuid() as fixture, 'bench_' || gen_random_uuid() as room,
  to_regprocedure('public.rpc_get_player_state(text,text,text)') is not null as conditional \gset
insert into auth.users (id, email) values (:'fixture', :'fixture' || '@example.invalid');
insert into public.room_sessions (id, room_code, host_id, play_mode, status, started_at, blueprint_snapshot)
select :'room', :'room', :'fixture', 'SOLO', 'PLAYING', now(),
  jsonb_build_object('orderMode', 'SEQUENTIAL', 'stages', jsonb_agg(jsonb_build_object(
    'id', 'stage_' || num, 'orderIndex', num, 'isFinalStage', num = 10,
    'title', 'Stage ' || num, 'acceptedAnswers', jsonb_build_array('demo'),
    'routeHints', '[{"id":"route","content":"demo"}]'::jsonb,
    'puzzleHints', '[{"id":"hint","content":"demo"}]'::jsonb
  ))) from generate_series(1, 10) num;
insert into public.players (id, room_id, display_name, session_token)
select :'room' || num, :'room', 'Player ' || num, :'room' || num from generate_series(1, 49) num;
insert into public.stage_progress (id, room_id, participant_id, stage_id, status, earned_score)
select :'room' || num || '_' || stage, :'room', :'room' || num, 'stage_' || stage,
  case when stage < 5 then 'CLEARED' else 'SOLVING' end, case when stage < 5 then 100 else 0 end
from generate_series(1, 49) num cross join generate_series(1, 5) stage;

\if :{?nested}
load 'auto_explain';
set local auto_explain.log_min_duration = 0;
set local auto_explain.log_analyze = on;
set local auto_explain.log_buffers = on;
set local auto_explain.log_timing = off;
set local auto_explain.log_nested_statements = on;
set local auto_explain.log_level = 'notice';
\endif
set local role anon;
explain (analyze, buffers, wal, settings)
select public.rpc_join_room(:'room', 'Player 50');
explain (analyze, buffers, wal, settings)
select public.rpc_get_player_state(:'room', :'room' || '1');
with response as materialized (select public.rpc_get_player_state(:'room', :'room' || '1') as body)
select octet_length(body::text) as full_bytes, jsonb_array_length(body->'leaderboard') as players,
       jsonb_array_length(body->'stages') as stages from response;
\if :conditional
select public.rpc_get_player_state(:'room', :'room' || '1')->>'revision' as revision \gset
explain (analyze, buffers, wal, settings)
select public.rpc_get_player_state(:'room', :'room' || '1', :'revision');
select octet_length(public.rpc_get_player_state(:'room', :'room' || '1', :'revision')::text) as unchanged_bytes;
\endif
rollback;
