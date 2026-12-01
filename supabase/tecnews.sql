-- AGENDA DA TÉCNICA: TECNEWS de segunda a sexta, 11:30–12:00, de 01/12/2026 a 31/12/2028
-- Não duplica dias já agendados. Atenção: rodar de novo recria os dias que alguém tiver excluído.
insert into public.tecnica_trabalhos (org_id, data, inicio, fim, tipo, titulo, status)
select o.id, d::date, '11:30', '12:00', 'Programa', 'TECNEWS', 'agendado'
from (select id from public.orgs order by created_at limit 1) o
cross join generate_series(timestamp '2026-12-01', timestamp '2028-12-31', interval '1 day') d
where extract(isodow from d) <= 5
  and not exists (select 1 from public.tecnica_trabalhos t where t.org_id = o.id and t.data = d::date and t.titulo = 'TECNEWS' and t.inicio = '11:30');
