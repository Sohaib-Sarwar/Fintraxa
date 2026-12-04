-- AI price reads get a daily allowance too (owner 2026-12-04: "show how many requests it can do daily, show the limit
-- in the app"). refresh-prices takes one 'prices' unit before each AI pass for a signed-in user (the AI fallback /
-- live read), through the same ai_usage_take(); the phone's refresh window shows "AI reads today N / limit".
alter table public.ai_usage drop constraint if exists ai_usage_action_check;
alter table public.ai_usage add constraint ai_usage_action_check
  check (action in ('chat', 'insights', 'news', 'scan', 'prices'));
