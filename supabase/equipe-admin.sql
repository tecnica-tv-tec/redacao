-- EQUIPE: somente o administrador altera o cadastro de funcionários
create or replace function public.set_funcionarios(p_lista jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'Somente o administrador altera a equipe.'; end if;
  update public.orgs set funcionarios = coalesce((
    select jsonb_agg(jsonb_build_object('nome', left(trim(x->>'nome'), 80), 'funcao', left(trim(x->>'funcao'), 80)))
    from jsonb_array_elements(p_lista) x
    where trim(coalesce(x->>'nome', '')) <> '' and trim(coalesce(x->>'funcao', '')) <> ''), '[]'::jsonb),
    cinegrafistas = '{}', motoristas = '{}'
  where id = public.my_org();
end $$;
revoke all on function public.set_funcionarios(jsonb) from public, anon;
grant execute on function public.set_funcionarios(jsonb) to authenticated;
-- função antiga, que o aplicativo não usa mais
revoke execute on function public.set_equipe_tecnica(text[], text[]) from public, anon, authenticated;
