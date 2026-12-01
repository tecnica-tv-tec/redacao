-- CHECK LISTS de equipamentos (aba dentro de Técnica)
-- todos da redação consultam; licença Edição ou Geral cria, preenche e exclui
create table if not exists public.tecnica_checklists (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null default public.my_org() references public.orgs(id) on delete cascade,
  titulo      text not null check (trim(titulo) <> '' and length(titulo) <= 200),
  data        date not null,
  data_volta  date,
  resp_ida    text not null default '',
  resp_volta  text not null default '',
  itens       jsonb not null default '[]'::jsonb check (octet_length(itens::text) <= 100000),
  obs         text not null default '' check (length(obs) <= 4000),
  updated_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table public.tecnica_checklists add column if not exists local text not null default '';
create index if not exists checklists_org_data_idx on public.tecnica_checklists(org_id, data);
alter table public.tecnica_checklists enable row level security;
revoke all on public.tecnica_checklists from anon;
grant select, insert, update, delete on public.tecnica_checklists to authenticated;
drop policy if exists checklists_sel on public.tecnica_checklists;
create policy checklists_sel on public.tecnica_checklists for select using (org_id = public.my_org());
drop policy if exists checklists_ins on public.tecnica_checklists;
create policy checklists_ins on public.tecnica_checklists for insert with check (org_id = public.my_org() and public.can_edit());
drop policy if exists checklists_upd on public.tecnica_checklists;
create policy checklists_upd on public.tecnica_checklists for update using (org_id = public.my_org() and public.can_edit()) with check (org_id = public.my_org());
drop policy if exists checklists_del on public.tecnica_checklists;
create policy checklists_del on public.tecnica_checklists for delete using (org_id = public.my_org() and public.can_edit());
