-- DEPARTAMENTO TÉCNICA: cronograma de trabalhos
-- todos da redação consultam; licença Edição ou Geral cria, altera e exclui
create table if not exists public.tecnica_trabalhos (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null default public.my_org() references public.orgs(id) on delete cascade,
  data          date not null,
  inicio        text not null default '',
  fim           text not null default '',
  tipo          text not null default 'Manutenção',
  titulo        text not null check (trim(titulo) <> '' and length(titulo) <= 200),
  local         text not null default '',
  responsaveis  jsonb not null default '[]'::jsonb,
  equipamentos  text not null default '',
  prioridade    text not null default 'Normal' check (prioridade in ('Normal','Alta')),
  status        text not null default 'agendado' check (status in ('agendado','andamento','concluido','pendente','cancelado')),
  obs           text not null default '' check (length(obs) <= 4000),
  updated_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at    timestamptz not null default now()
);
create index if not exists tecnica_org_data_idx on public.tecnica_trabalhos(org_id, data);
alter table public.tecnica_trabalhos enable row level security;
revoke all on public.tecnica_trabalhos from anon;
grant select, insert, update, delete on public.tecnica_trabalhos to authenticated;
drop policy if exists tecnica_sel on public.tecnica_trabalhos;
create policy tecnica_sel on public.tecnica_trabalhos for select using (org_id = public.my_org());
drop policy if exists tecnica_ins on public.tecnica_trabalhos;
create policy tecnica_ins on public.tecnica_trabalhos for insert with check (org_id = public.my_org() and public.can_edit());
drop policy if exists tecnica_upd on public.tecnica_trabalhos;
create policy tecnica_upd on public.tecnica_trabalhos for update using (org_id = public.my_org() and public.can_edit()) with check (org_id = public.my_org());
drop policy if exists tecnica_del on public.tecnica_trabalhos;
create policy tecnica_del on public.tecnica_trabalhos for delete using (org_id = public.my_org() and public.can_edit());
