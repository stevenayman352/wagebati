-- Soft-delete support for conversation messages.
alter table public.messages
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id);

alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (
  (deleted_at is not null) or
  (kind = 'text' and body <> '' and storage_path is null) or
  (kind in ('voice', 'image', 'video') and storage_path is not null)
);

drop policy if exists "messages sender delete" on public.messages;
create policy "messages sender delete" on public.messages
for update using (sender_id = auth.uid())
with check (sender_id = auth.uid());
