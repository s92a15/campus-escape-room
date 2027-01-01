select clock_timestamp() as sampled_at,
       case when usename = 'authenticator' or application_name ilike '%postgrest%' then 'api' else 'other' end as source,
       case when state <> 'active' then '-'
            when query ilike '%rpc_join_room%' then 'join'
            when query ilike '%rpc_get_player_state%' then 'state'
            when query ilike '%rpc_peek_room_info%' then 'peek'
            when query ilike '%rpc_offline_kit%' then 'kit'
            when query ilike '%bench_player_rpc%' then 'probe'
            else 'other' end as operation,
       state, wait_event_type, wait_event, count(*) as connections,
       count(*) filter (where state = 'active' and cardinality(pg_blocking_pids(pid)) > 0) as blocked,
       max(clock_timestamp() - query_start) filter (where state = 'active') as oldest_active
from pg_stat_activity
where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'
group by 2, 3, 4, 5, 6 order by 2, 3, 4;

select clock_timestamp() as sampled_at, operation, sum(calls) as calls,
       round(sum(total_exec_time)::numeric, 3) as total_exec_ms,
       sum(shared_blks_read) as blocks_read, sum(temp_blks_written) as temp_blocks_written
from (
  select case when query ilike '%rpc_join_room%' then 'join'
              when query ilike '%rpc_get_player_state%' then 'state'
              when query ilike '%rpc_peek_room_info%' then 'peek'
              when query ilike '%rpc_offline_kit%' then 'kit'
              when query ilike '%bench_player_rpc%' then 'probe' end as operation,
         calls, total_exec_time, shared_blks_read, temp_blks_written
  from pg_stat_statements
  where dbid = (select oid from pg_database where datname = current_database()) and toplevel
    and query not ilike '%pg_stat_statements%' and query not ilike '%pg_stat_activity%'
    and query ~* '^\s*(with|select)\s'
) statements where operation is not null group by operation order by operation;
