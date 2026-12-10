-- Official invoices attached to transactions (owner, 2026-12-10): NUST semester fee, hostel rent and mess bill
-- PDFs, stored privately, linked to the transaction they paid, downloadable from the receipt (web + phone).
--
-- Security model (user-sensitive documents: they print name, ID, phone, address):
--   * Private bucket `invoices`, PDF only, 2 MB per file. Objects live under `{user_id}/{document_id}.pdf` —
--     no personal data in any path or name.
--   * Clients can only READ their own objects (to make a 60-second signed download link). They cannot upload,
--     overwrite or delete: every write goes through the `invoices` Edge Function, which re-reads the PDF on the
--     server, takes every field from the document itself (never from the client), and calls the service-role-only
--     functions below. So a stored invoice always matches the record about it.
--   * The table is readable by its owner only (RLS, InitPlan form) and writable by the service role only.
--   * One official invoice per transaction; the same invoice (number or file) cannot be stored twice.
--   * Deleting a transaction keeps its invoice (unlinked) — an official document is never lost by accident.
--   * Per-user cap: 1,000 documents / 100 MB (free-plan storage stays lean).

-- ─── Storage ─────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('invoices', 'invoices', false, 2097152, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "invoices_read_own" on storage.objects;
create policy "invoices_read_own" on storage.objects for select to authenticated
  using (bucket_id = 'invoices' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Deliberately no insert / update / delete policy for clients on this bucket.

-- ─── Table ───────────────────────────────────────────────────────────────────
create table if not exists public.transaction_documents (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  transaction_id   uuid references public.income_expense_transactions(id) on delete set null,
  issuer           text not null default 'nust' check (issuer in ('nust')),
  kind             text not null check (kind in ('nust_fee', 'hostel_rent', 'mess_bill')),
  invoice_no       text not null check (invoice_no ~ '^[0-9]{3,12}$'),
  invoice_key      text generated always as (coalesce(nullif(ltrim(invoice_no, '0'), ''), '0')) stored,
  one_bill         text check (one_bill is null or one_bill ~ '^[0-9]{10,20}$'),
  term             text check (term is null or term ~ '^(Spring|Summer|Fall) [0-9]{4}$'),
  bill_month       date check (bill_month is null or extract(day from bill_month) = 1),
  issued_on        date,
  due_on           date,
  amount           numeric(14,2) not null check (amount > 0),
  instalment_no    smallint check (instalment_no is null or instalment_no between 1 and 12),
  instalment_count smallint check (instalment_count is null or instalment_count between 2 and 12),
  title            text not null check (char_length(title) between 3 and 120),
  storage_path     text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'),
  bytes            integer not null check (bytes > 0 and bytes <= 2097152),
  sha256           text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  source           text not null default 'upload' check (source in ('upload', 'backfill')),
  created_at       timestamptz not null default now(),
  constraint transaction_documents_fields check (
    (kind = 'mess_bill' and bill_month is not null)
    or (kind in ('nust_fee', 'hostel_rent') and term is not null)
  ),
  constraint transaction_documents_instalment check (instalment_no is null or (instalment_count is not null and instalment_no <= instalment_count)),
  constraint transaction_documents_path_owner check (split_part(storage_path, '/', 1) = user_id::text)
);

comment on table public.transaction_documents is
  'Official invoices (PDF in the private invoices bucket) linked to the transaction they paid. Written only by the invoices Edge Function (service role).';

create unique index if not exists transaction_documents_invoice_uq on public.transaction_documents (user_id, kind, invoice_key);
create unique index if not exists transaction_documents_sha_uq on public.transaction_documents (user_id, sha256);
create unique index if not exists transaction_documents_txn_uq on public.transaction_documents (transaction_id) where transaction_id is not null;
create index if not exists transaction_documents_user_due_idx on public.transaction_documents (user_id, due_on desc);

-- A document may only point at a transaction of the same user (defence in depth behind the functions' checks).
create or replace function public.transaction_documents_owner_check()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.transaction_id is not null and not exists (
    select 1 from public.income_expense_transactions t where t.id = new.transaction_id and t.user_id = new.user_id
  ) then
    raise exception 'transaction_not_found' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists transaction_documents_owner on public.transaction_documents;
create trigger transaction_documents_owner before insert or update of transaction_id, user_id on public.transaction_documents
  for each row execute function public.transaction_documents_owner_check();

alter table public.transaction_documents enable row level security;
drop policy if exists "transaction_documents_select_own" on public.transaction_documents;
create policy "transaction_documents_select_own" on public.transaction_documents for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.transaction_documents from public, anon, authenticated;
grant select on public.transaction_documents to authenticated;
grant all on public.transaction_documents to service_role;

-- The functions below are SECURITY DEFINER (owner: postgres) with an empty search_path and EXECUTE for the service
-- role only: the Edge Function passes the verified user id; no client can call them.

-- ─── Matching an uploaded invoice to the user's transactions ────────────────
-- Category names an invoice kind files under (first one the user has wins; created as the first name if none).
create or replace function public.invoice_category_names(p_kind text)
returns text[] language sql immutable set search_path to '' as $$
  select case p_kind
    when 'nust_fee' then array['nust', 'semester fee', 'semester fees', 'university fee', 'university fees', 'tuition fee', 'tuition', 'university', 'education']
    when 'hostel_rent' then array['hostel rent', 'hostel']
    when 'mess_bill' then array['mess bill', 'mess bills', 'mess']
  end
$$;

/**
 * What the invoice already matches, for the confirmation screen:
 *   duplicate  — this invoice (same number for the same kind, or the very same file) is already stored
 *   candidates — up to 5 of the user's expenses it could belong to: first those whose note names this invoice /
 *                challan number, then same category with the same amount (± Rs 2) dated between issue − 15 days
 *                and due + 60 days. Each says whether it already has an invoice.
 *   category   — the category a new transaction would go to (null = it will be created)
 */
create or replace function public.invoice_match(p_user uuid, p_kind text, p_invoice_no text, p_amount numeric, p_issued date, p_due date, p_sha text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  v_names text[] := public.invoice_category_names(p_kind);
  v_key   text;
  v_re    text;
  v_dup   jsonb;
  v_cands jsonb;
  v_cat   jsonb;
begin
  if p_user is null or v_names is null or coalesce(p_invoice_no, '') !~ '^[0-9]{3,12}$' or p_amount is null or p_amount <= 0 then
    raise exception 'bad_invoice' using errcode = '22023';
  end if;
  v_key := coalesce(nullif(ltrim(p_invoice_no, '0'), ''), '0');
  v_re  := '(invoice|challan)\s*(no\.?|#)?\s*0*' || v_key || '([^0-9]|$)';   -- v_key is digits only (checked above)

  select jsonb_build_object('document_id', d.id, 'transaction_id', d.transaction_id, 'title', d.title, 'same_file', d.sha256 = p_sha)
    into v_dup
    from public.transaction_documents d
   where d.user_id = p_user and ((d.kind = p_kind and d.invoice_key = v_key) or d.sha256 = p_sha)
   order by (d.sha256 = p_sha) desc
   limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'date', x.date, 'amount', x.amount, 'notes', x.notes, 'category', x.category,
           'has_document', x.has_document, 'reason', x.reason) order by x.rank, x.gap), '[]'::jsonb)
    into v_cands
    from (
      select t.id, t.date, t.amount, t.notes, c.name as category,
             exists (select 1 from public.transaction_documents d where d.transaction_id = t.id) as has_document,
             case when coalesce(t.notes, '') ~* v_re then 'invoice_no' else 'amount_date' end as reason,
             case when coalesce(t.notes, '') ~* v_re and lower(c.name) = any (v_names) then 0
                  when coalesce(t.notes, '') ~* v_re then 1 else 2 end as rank,
             abs(t.date - coalesce(p_due, t.date)) as gap
        from public.income_expense_transactions t
        left join public.categories c on c.id = t.category_id
       where t.user_id = p_user and t.type = 'debit'
         and (coalesce(t.notes, '') ~* v_re
              or (lower(c.name) = any (v_names) and abs(t.amount - p_amount) <= 2
                  and t.date between coalesce(p_issued, p_due) - 15 and coalesce(p_due, p_issued) + 60))
       order by rank, gap
       limit 5
    ) x;

  select jsonb_build_object('id', c.id, 'name', c.name)
    into v_cat
    from public.categories c
    join unnest(v_names) with ordinality n(name, ord) on lower(c.name) = n.name
   where c.user_id = p_user and c.type = 'expense'
   order by n.ord
   limit 1;

  return jsonb_build_object('duplicate', v_dup, 'candidates', v_cands, 'category', v_cat);
end $$;

/**
 * Store an invoice (already uploaded by the Edge Function to `storage_path`) and link it, in one transaction:
 * either to an existing expense of the user (`p_transaction_id`) or to a new expense created here from the invoice
 * (amount from the invoice, date = `p_paid_on`, formal `p_note`, category found or created).
 * Errors (stable codes the function turns into messages): quota, transaction_not_found, paid_on_required,
 * category_conflict, duplicate_invoice, duplicate_file, transaction_has_invoice.
 */
create or replace function public.invoice_attach(p_user uuid, p_doc jsonb, p_transaction_id uuid, p_paid_on date, p_note text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_kind    text := p_doc->>'kind';
  v_names   text[] := public.invoice_category_names(p_doc->>'kind');
  v_txn     uuid := p_transaction_id;
  v_created boolean := false;
  v_cat     uuid;
  v_name    text;
  v_id      uuid;
  v_count   integer;
  v_bytes   bigint;
  v_cons    text;
begin
  if p_user is null or v_names is null then raise exception 'bad_invoice' using errcode = '22023'; end if;

  -- Serialise this user's attaches so the cap and duplicate checks cannot race.
  perform pg_advisory_xact_lock(hashtextextended('transaction_documents:' || p_user::text, 0));
  select count(*), coalesce(sum(bytes), 0) into v_count, v_bytes from public.transaction_documents where user_id = p_user;
  if v_count >= 1000 or v_bytes + coalesce((p_doc->>'bytes')::bigint, 0) > 104857600 then
    raise exception 'quota' using errcode = 'P0001';
  end if;

  if v_txn is null then
    if p_paid_on is null then raise exception 'paid_on_required' using errcode = 'P0001'; end if;
    select c.id into v_cat
      from public.categories c join unnest(v_names) with ordinality n(name, ord) on lower(c.name) = n.name
     where c.user_id = p_user and c.type = 'expense'
     order by n.ord limit 1;
    if v_cat is null then
      v_name := case v_kind when 'nust_fee' then 'NUST' when 'hostel_rent' then 'Hostel Rent' else 'Mess Bill' end;
      if exists (select 1 from public.categories where user_id = p_user and lower(name) = lower(v_name)) then
        raise exception 'category_conflict' using errcode = 'P0001';   -- the name is taken by an income category
      end if;
      insert into public.categories (user_id, name, type, icon, kind)
      values (p_user, v_name, 'expense', case v_kind when 'nust_fee' then 'School' when 'hostel_rent' then 'Home' else 'Restaurant' end, 'spend')
      returning id into v_cat;
    end if;
    insert into public.income_expense_transactions (user_id, amount, type, category_id, date, notes)
    values (p_user, (p_doc->>'amount')::numeric, 'debit', v_cat, p_paid_on, nullif(left(p_note, 500), ''))
    returning id into v_txn;
    v_created := true;
  else
    perform 1 from public.income_expense_transactions where id = v_txn and user_id = p_user and type = 'debit' for update;
    if not found then raise exception 'transaction_not_found' using errcode = 'P0001'; end if;
  end if;

  begin
    insert into public.transaction_documents (
      user_id, transaction_id, issuer, kind, invoice_no, one_bill, term, bill_month, issued_on, due_on, amount,
      instalment_no, instalment_count, title, storage_path, bytes, sha256, source)
    values (
      p_user, v_txn, 'nust', v_kind, p_doc->>'invoice_no', nullif(p_doc->>'one_bill', ''), nullif(p_doc->>'term', ''),
      (nullif(p_doc->>'bill_month', ''))::date, (nullif(p_doc->>'issued_on', ''))::date, (nullif(p_doc->>'due_on', ''))::date,
      (p_doc->>'amount')::numeric, (nullif(p_doc->>'instalment_no', ''))::smallint, (nullif(p_doc->>'instalment_count', ''))::smallint,
      p_doc->>'title', p_doc->>'storage_path', (p_doc->>'bytes')::integer, p_doc->>'sha256', coalesce(nullif(p_doc->>'source', ''), 'upload'))
    returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_cons = constraint_name;
    raise exception '%', case v_cons
      when 'transaction_documents_invoice_uq' then 'duplicate_invoice'
      when 'transaction_documents_sha_uq' then 'duplicate_file'
      when 'transaction_documents_txn_uq' then 'transaction_has_invoice'
      else 'duplicate_invoice' end using errcode = 'P0001';
  end;

  return jsonb_build_object('document_id', v_id, 'transaction_id', v_txn, 'created', v_created);
end $$;

/** Remove one of the user's invoices; returns its storage path so the Edge Function deletes the file too. */
create or replace function public.invoice_delete(p_user uuid, p_id uuid)
returns text language plpgsql security definer set search_path to '' as $$
declare v_path text;
begin
  delete from public.transaction_documents where id = p_id and user_id = p_user returning storage_path into v_path;
  if v_path is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  return v_path;
end $$;

revoke all on function public.invoice_category_names(text) from public, anon, authenticated;
revoke all on function public.invoice_match(uuid, text, text, numeric, date, date, text) from public, anon, authenticated;
revoke all on function public.invoice_attach(uuid, jsonb, uuid, date, text) from public, anon, authenticated;
revoke all on function public.invoice_delete(uuid, uuid) from public, anon, authenticated;
revoke all on function public.transaction_documents_owner_check() from public, anon, authenticated;
grant execute on function public.invoice_category_names(text) to service_role;
grant execute on function public.invoice_match(uuid, text, text, numeric, date, date, text) to service_role;
grant execute on function public.invoice_attach(uuid, jsonb, uuid, date, text) to service_role;
grant execute on function public.invoice_delete(uuid, uuid) to service_role;
