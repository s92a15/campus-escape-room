alter table public.host_ai_settings
  add column if not exists question_draft_prompt text,
  add column if not exists prop_design_prompt text;
