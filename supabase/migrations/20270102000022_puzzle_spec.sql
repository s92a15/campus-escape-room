alter table public.stage_blueprints
  add column if not exists puzzle_spec jsonb check (jsonb_typeof(puzzle_spec) = 'object');
