/* Redação — adaptador Supabase.
   Traduz as chamadas da API do app (/api/...) para o Supabase (Auth + Postgres com RLS).
   Ativado quando public/config.js tem supabaseUrl e supabaseAnonKey. */
'use strict';

window.createSupabaseAdapter = function (sb) {
  const ROLES = ['admin', 'chefe', 'editor', 'produtor', 'reporter', 'apresentador', 'editor_imagem', 'diretor', 'estagiario'];
  const ROLE_LABEL = { admin: 'Administrador', chefe: 'Chefe de reportagem', editor: 'Editor', produtor: 'Produtor', reporter: 'Repórter', apresentador: 'Apresentador', editor_imagem: 'Editor de imagens', diretor: 'Diretor de Produção e Multimídia', estagiario: 'Estagiário' };
  const CAN = {
    manageUsers: ['admin'], managePrograms: ['admin', 'chefe', 'diretor'],
    editRundown: ROLES, approveRundown: ['admin', 'chefe', 'editor', 'diretor'], deletePauta: ['admin', 'chefe', 'produtor', 'diretor'],
  };
  const PAUTA_FIELDS = ['retranca', 'data', 'editoria', 'status', 'prioridade', 'programaId', 'formato', 'produtorId', 'produtorNome', 'reporterId', 'reporterNome', 'cinegrafista', 'motorista', 'editorTexto',
    'horario', 'local', 'endereco', 'proposta', 'historico', 'encaminhamento', 'perguntas', 'imagens', 'arte', 'observacoes', 'entrevistados', 'roteiro', 'tags', 'materia', 'materiaStatus', 'motivoQueda', 'edicaoStatus', 'edicaoEditor', 'edicaoObs'];
  const ITEM_FIELDS = ['retranca', 'tipo', 'apresentador', 'reporter', 'editor', 'cabeca', 'deixa', 'texto', 'gc', 'tempoVT', 'tempoCabManual', 'status', 'obs', 'pautaId', 'flagged', 'pagina'];
  const PROGRAM_FIELDS = ['name', 'sigla', 'inicio', 'duracao', 'wpm', 'apresentadores', 'ativo'];

  const snake = (k) => k.replace(/([a-z0-9])([A-Z]+)/g, '$1_$2').toLowerCase();
  const CAMEL_FIX = { tempoVt: 'tempoVT' };
  const camel = (k) => { const c = k.replace(/_([a-z])/g, (_, x) => x.toUpperCase()); return CAMEL_FIX[c] || c; };
  const fromDb = (row) => { if (!row) return row; const o = {}; for (const k in row) o[camel(k)] = row[k]; return o; };
  function toDb(obj, fields) {
    const o = {};
    for (const f of fields) {
      if (obj[f] === undefined) continue;
      let v = obj[f];
      if (/Id$/.test(f) && v === '') v = null;
      if (f === 'data' && v === '') continue;
      if (v === null && !/Id$/.test(f)) v = '';
      o[snake(f)] = v;
    }
    return o;
  }

  let me = null;   // perfil atual (camelCase)
  function fail(message, status = 400) { const e = new Error(message); e.status = status; throw e; }
  function check({ data, error }, notFoundMsg) {
    if (error) {
      const msg = error.message || 'Erro no banco de dados.';
      if (/JWT|not authenticated|Não autenticado/i.test(msg)) fail('Sessão expirada. Faça login novamente.', 401);
      if (error.code === '23505') fail('Registro duplicado.', 409);
      fail(msg.replace(/^.*?: /, '') || msg, /em edição/.test(msg) ? 423 : /permiss|Apenas|fechado/i.test(msg) ? 403 : 400);
    }
    if (notFoundMsg && (data == null || (Array.isArray(data) && !data.length))) fail(notFoundMsg, 404);
    return data;
  }
  const translateAuth = (m) => ({
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme seu e-mail (veja a caixa de entrada) antes de entrar.',
    'User already registered': 'Este e-mail já está cadastrado.',
  })[m] || m;

  const DOMINIO = String((window.REDACAO_CONFIG || {}).dominioEmail || '').toLowerCase();
  function exigirDominio(email) {
    if (DOMINIO && !String(email || '').trim().toLowerCase().endsWith('@' + DOMINIO)) fail(`Use seu e-mail corporativo @${DOMINIO}.`);
  }
  async function requireMe() {
    if (me) return me;
    const { data } = await sb.auth.getSession();
    if (!data.session) fail('Sessão expirada. Faça login novamente.', 401);
    let prof = check(await sb.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle());
    if (!prof) {
      // primeiro acesso: entra por convite ou cria a emissora com os dados do cadastro
      const meta = data.session.user.user_metadata || {};
      const boot = await sb.rpc('bootstrap', { p_org_name: meta.org_name || '', p_name: meta.name || meta.full_name || '' });
      if (boot.error) { await sb.auth.signOut(); fail(boot.error.message, 403); }
      prof = check(await sb.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle());
    }
    if (!prof || !prof.active) { await sb.auth.signOut(); fail('Cadastro recebido, mas o acesso ainda não está liberado. Peça a um administrador para ativá-lo em Equipe.', 403); }
    me = fromDb(prof);
    return me;
  }
  async function log(action, detail) {
    try { await sb.from('logs').insert({ org_id: me.orgId, user_id: me.id, user_name: me.name, action, detail }); } catch { /* não crítico */ }
  }
  async function lockMap() {
    const rows = check(await sb.from('locks').select('*').gt('until', new Date().toISOString()));
    const m = {}; rows.forEach(l => { m[l.key] = { userId: l.user_id, name: l.name, mine: l.user_id === me.id }; });
    return m;
  }
  // licenças: leitura (consulta/PDF) · edicao (pautas e matérias) · geral (tudo + espelho)
  const LICENCAS = ['leitura', 'edicao', 'geral'];
  const licencaDe = (p) => p.role === 'admin' ? 'geral' : (LICENCAS.includes(p.licenca) ? p.licenca : 'leitura');
  const permsDe = (u) => {
    const l = licencaDe(u);
    const perms = Object.fromEntries(Object.keys(CAN).map(k => [k, l !== 'leitura' && !(l === 'edicao' && ['editRundown', 'approveRundown', 'managePrograms'].includes(k)) && CAN[k].includes(u.role)]));
    return Object.assign(perms, { licenca: l, edit: l !== 'leitura', rundown: l === 'geral' });
  };
  const publicUser = (p) => ({ id: p.id, name: p.name, email: p.email, role: p.role, roleLabel: ROLE_LABEL[p.role], licenca: licencaDe(p), active: p.active, createdAt: p.createdAt });

  // ------------------------------------------------------------ rotas
  const R = [];
  const on = (method, pattern, fn, auth = true) => {
    const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    R.push({ method, re, keys, fn, auth });
  };

  on('POST', '/api/auth/login', async (b) => {
    const { error } = await sb.auth.signInWithPassword({ email: b.email, password: b.password });
    if (error) fail(translateAuth(error.message), 401);
    me = null; await requireMe();
    await log('login', '');
    return { ok: true };
  }, false);
  on('POST', '/api/auth/signup', async (b) => {
    if (!b.email || !b.password) fail('Preencha e-mail e senha.');
    exigirDominio(b.email);
    if (String(b.password).length < 8) fail('A senha deve ter pelo menos 8 caracteres.');
    const { data, error } = await sb.auth.signUp({ email: b.email, password: b.password,
      options: { data: { org_name: b.orgName || '', name: b.name || '' }, emailRedirectTo: location.origin + location.pathname } });
    if (error) fail(translateAuth(error.message));
    if (!data.session) return { ok: true, confirm: true };
    me = null; await requireMe();
    return { ok: true };
  }, false);
  on('POST', '/api/auth/google', async () => {
    const cfg = window.REDACAO_CONFIG;
    const st = await fetch(cfg.supabaseUrl + '/auth/v1/settings', { headers: { apikey: cfg.supabaseAnonKey } }).then(r => r.json()).catch(() => null);
    if (!st || !st.external || !st.external.google) fail('O acesso com Google ainda não foi ativado. Por enquanto, entre com e-mail e senha.');
    const queryParams = { prompt: 'select_account' }; if (DOMINIO) queryParams.hd = DOMINIO;
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams } });
    if (error) fail(translateAuth(error.message));
    return { ok: true };
  }, false);
  on('POST', '/api/auth/logout', async () => { await sb.auth.signOut(); me = null; return { ok: true }; }, false);
  on('POST', '/api/auth/forgot', async (b) => {
    const { error } = await sb.auth.resetPasswordForEmail(b.email, { redirectTo: location.origin + location.pathname });
    if (error) fail(translateAuth(error.message));
    return { ok: true };
  }, false);
  on('POST', '/api/auth/recover', async (b) => {
    if (String(b.password || '').length < 8) fail('A nova senha deve ter pelo menos 8 caracteres.');
    const { error } = await sb.auth.updateUser({ password: b.password }); if (error) fail(translateAuth(error.message));
    return { ok: true };
  }, false);

  on('GET', '/api/me', async () => {
    const u = await requireMe();
    const org = fromDb(check(await sb.from('orgs').select('*').eq('id', u.orgId).single()));
    return { user: publicUser(u), org, roles: ROLES.map(r => ({ id: r, label: ROLE_LABEL[r] })),
      perms: permsDe(u) };
  });
  on('PUT', '/api/org', async (b) => {
    if (me.role !== 'admin') fail('Só o administrador altera os dados da emissora.');
    const row = {};
    if (b.name !== undefined) { if (!String(b.name).trim()) fail('Informe o nome da emissora.'); row.name = String(b.name).trim().slice(0, 80); }
    if (b.logo !== undefined) { if (String(b.logo).length > 900000) fail('Logotipo muito grande (máx. ~650 KB).'); row.logo = b.logo || ''; }
    if (b.printColor !== undefined) row.print_color = b.printColor;
    if (b.printFooter !== undefined) row.print_footer = String(b.printFooter || '').slice(0, 200);
    const org = fromDb(check(await sb.from('orgs').update(row).eq('id', me.orgId).select().single()));
    await log('emissora', 'Atualizou os dados da emissora');
    return org;
  });
  on('PUT', '/api/org/equipe', async (b) => {
    check(await sb.rpc('set_funcionarios', { p_lista: b.funcionarios || [] }));
    return fromDb(check(await sb.from('orgs').select('*').eq('id', me.orgId).single()));
  });
  // capa da pauta: rascunho particular de cada login, um por data
  const capaDb = (res) => { if (res.error) fail(res.error.message); return res.data; };
  on('GET', '/api/me/capas/ultima', async () => {
    const r = capaDb(await sb.from('capas').select('data, salvo_em').eq('user_id', me.id).order('salvo_em', { ascending: false }).limit(1));
    return r.length ? { data: r[0].data, at: Number(r[0].salvo_em) } : null;
  });
  on('GET', '/api/me/capas/:data', async (b, p) => {
    const r = capaDb(await sb.from('capas').select('conteudo, salvo_em').eq('user_id', me.id).eq('data', p.data).maybeSingle());
    return r ? { at: Number(r.salvo_em), conteudo: r.conteudo } : null;
  });
  on('PUT', '/api/me/capas/:data', async (b, p) => {
    capaDb(await sb.from('capas').upsert({ user_id: me.id, data: p.data, conteudo: b.conteudo, salvo_em: b.at }, { onConflict: 'user_id,data' }));
    return { ok: true };
  });
  on('PUT', '/api/me/password', async (b) => {
    const { error: e1 } = await sb.auth.signInWithPassword({ email: me.email, password: b.current || '' });
    if (e1) fail('Senha atual incorreta.');
    if (String(b.password || '').length < 8) fail('A nova senha deve ter pelo menos 8 caracteres.');
    const { error } = await sb.auth.updateUser({ password: b.password }); if (error) fail(translateAuth(error.message));
    return { ok: true };
  });

  // equipe
  on('GET', '/api/users', async () => check(await sb.from('profiles').select('*').eq('org_id', me.orgId).order('name')).map(r => publicUser(fromDb(r))));
  on('POST', '/api/users', async (b) => {   // convite
    if (!b.email || !ROLES.includes(b.role)) fail('Informe e-mail e função.');
    exigirDominio(b.email);
    check(await sb.from('invites').insert({ org_id: me.orgId, email: String(b.email).toLowerCase().trim(), name: b.name || '', role: b.role, licenca: LICENCAS.includes(b.licenca) ? b.licenca : 'leitura', created_by: me.id }));
    await log('usuario', `Convidou ${b.email}`);
    return { ok: true };
  });
  on('PUT', '/api/users/:id', async (b, p) => {
    const patch = {};
    if (b.name) patch.name = b.name;
    if (b.role && ROLES.includes(b.role)) patch.role = b.role;
    if (b.licenca && LICENCAS.includes(b.licenca)) patch.licenca = b.licenca;
    if (typeof b.active === 'boolean') patch.active = b.active;
    return publicUser(fromDb(check(await sb.from('profiles').update(patch).eq('id', p.id).select().single())));
  });
  on('GET', '/api/invites', async () => check(await sb.from('invites').select('*').order('created_at', { ascending: false })).map(fromDb));
  on('DELETE', '/api/invites/:id', async (b, p) => { check(await sb.from('invites').delete().eq('id', p.id)); return { ok: true }; });

  // telejornais
  on('GET', '/api/programs', async () => check(await sb.from('programs').select('*').eq('org_id', me.orgId).order('inicio')).map(fromDb));
  on('POST', '/api/programs', async (b) => {
    if (!b.name) fail('Informe o nome do programa.');
    const row = toDb(Object.assign({ wpm: 170, apresentadores: '' }, b, { name: String(b.name).toUpperCase() }), PROGRAM_FIELDS);
    row.wpm = Number(row.wpm) || 170; row.org_id = me.orgId;
    return fromDb(check(await sb.from('programs').insert(row).select().single()));
  });
  on('PUT', '/api/programs/:id', async (b, p) => {
    const row = toDb(b, PROGRAM_FIELDS); if (row.wpm !== undefined) row.wpm = Number(row.wpm) || 170;
    return fromDb(check(await sb.from('programs').update(row).eq('id', p.id).select().single(), 'Programa não encontrado.'));
  });
  on('DELETE', '/api/programs/:id', async (b, p) => {
    // espelhos e itens saem em cascata; pautas ficam com programa_id nulo
    const gone = check(await sb.from('programs').delete().eq('id', p.id).select('id'));
    if (!gone.length) fail('Sem permissão ou telejornal não encontrado.');
    return { ok: true };
  });

  // técnica (cronograma do departamento)
  const TC_CAMPOS = ['data', 'inicio', 'fim', 'tipo', 'titulo', 'local', 'responsaveis', 'equipamentos', 'prioridade', 'status', 'obs'];
  const tcDb = (res) => {
    if (res.error && /tecnica_trabalhos/.test(res.error.message) && /does not exist|schema cache/i.test(res.error.message)) fail('A área Técnica ainda não foi criada no banco de dados (supabase/tecnica.sql).');
    if (res.error && res.error.code === '42501') fail('Sua licença não permite esta ação.', 403);
    return check(res);
  };
  const tcRow = (b) => Object.assign(Object.fromEntries(TC_CAMPOS.filter(k => b[k] !== undefined).map(k => [k, b[k]])), { updated_by: me.id, updated_at: new Date().toISOString() });
  on('GET', '/api/tecnica', async (b, p, q) => {
    let qb = sb.from('tecnica_trabalhos').select('*').eq('org_id', me.orgId);
    if (q.from) qb = qb.gte('data', q.from);
    if (q.to) qb = qb.lte('data', q.to);
    if (q.status) qb = qb.eq('status', q.status);
    return tcDb(await qb.order('data').order('inicio').limit(1000));
  });
  on('POST', '/api/tecnica', async (b) => {
    const row = tcDb(await sb.from('tecnica_trabalhos').insert(Object.assign(tcRow(b), { org_id: me.orgId })).select().single());
    await log('técnica', `Criou ${row.titulo}`);
    return row;
  });
  on('PUT', '/api/tecnica/:id', async (b, p) => {
    const rows = tcDb(await sb.from('tecnica_trabalhos').update(tcRow(b)).eq('id', p.id).select());
    if (!rows.length) fail('Trabalho não encontrado ou sem permissão.', 404);
    await log('técnica', `Atualizou ${rows[0].titulo}`);
    return rows[0];
  });
  on('DELETE', '/api/tecnica/:id', async (b, p, q) => {
    if (q.serie) {   // este dia e os próximos com o mesmo serviço, tipo e horário
      const t = tcDb(await sb.from('tecnica_trabalhos').select('*').eq('id', p.id).maybeSingle());
      if (!t) fail('Trabalho não encontrado.', 404);
      const apagados = tcDb(await sb.from('tecnica_trabalhos').delete().eq('org_id', me.orgId).eq('titulo', t.titulo).eq('tipo', t.tipo).eq('inicio', t.inicio).eq('fim', t.fim).gte('data', t.data).select('id'));
      if (!apagados.length) fail('Sem permissão para excluir.', 403);
      await log('técnica', `Excluiu ${t.titulo} de ${t.data} em diante (${apagados.length})`);
      return { ok: true, excluidos: apagados.length };
    }
    const rows = tcDb(await sb.from('tecnica_trabalhos').delete().eq('id', p.id).select());
    if (!rows.length) fail('Trabalho não encontrado ou sem permissão.', 404);
    await log('técnica', `Excluiu ${rows[0].titulo}`);
    return { ok: true };
  });

  // check lists de equipamentos (aba dentro de Técnica)
  const CL_COL = { titulo: 'titulo', local: 'local', data: 'data', dataVolta: 'data_volta', respIda: 'resp_ida', respVolta: 'resp_volta', obs: 'obs', itens: 'itens' };
  const clDb = (res) => {
    if (res.error && /tecnica_checklists/.test(res.error.message) && /does not exist|schema cache/i.test(res.error.message)) fail('Os check lists ainda não foram criados no banco de dados (supabase/checklists.sql).');
    if (res.error && /'local' column|column .*local.* does not exist/i.test(res.error.message)) fail('Falta atualizar o banco de dados (supabase/checklists.sql).');
    if (res.error && res.error.code === '42501') fail('Sua licença não permite esta ação.', 403);
    return check(res);
  };
  const clApp = (r) => Object.assign({ id: r.id }, Object.fromEntries(Object.entries(CL_COL).map(([k, c]) => [k, r[c] === null ? '' : r[c]])));
  const clRow = (b) => {
    const row = Object.fromEntries(Object.entries(CL_COL).filter(([k]) => b[k] !== undefined).map(([k, c]) => [c, b[k]]));
    if (row.data_volta === '') row.data_volta = null;
    return Object.assign(row, { updated_by: me.id, updated_at: new Date().toISOString() });
  };
  on('GET', '/api/checklists', async () => clDb(await sb.from('tecnica_checklists').select('*').eq('org_id', me.orgId).order('data', { ascending: false }).limit(500)).map(clApp));
  on('GET', '/api/checklists/:id', async (b, p) => {
    const r = clDb(await sb.from('tecnica_checklists').select('*').eq('id', p.id).maybeSingle());
    if (!r) fail('Check list não encontrado.', 404);
    return clApp(r);
  });
  on('POST', '/api/checklists', async (b) => {
    const r = clDb(await sb.from('tecnica_checklists').insert(Object.assign(clRow(b), { org_id: me.orgId })).select().single());
    await log('técnica', `Criou o check list ${r.titulo}`);
    return clApp(r);
  });
  on('PUT', '/api/checklists/:id', async (b, p) => {
    const rows = clDb(await sb.from('tecnica_checklists').update(clRow(b)).eq('id', p.id).select());
    if (!rows.length) fail('Check list não encontrado ou sem permissão.', 404);
    return clApp(rows[0]);
  });
  on('DELETE', '/api/checklists/:id', async (b, p) => {
    const rows = clDb(await sb.from('tecnica_checklists').delete().eq('id', p.id).select());
    if (!rows.length) fail('Check list não encontrado ou sem permissão.', 404);
    await log('técnica', `Excluiu o check list ${rows[0].titulo}`);
    return { ok: true };
  });

  // pautas
  on('GET', '/api/pautas', async (b, p, q) => {
    let qb = sb.from('pautas').select('*').eq('org_id', me.orgId).eq('deleted', false);
    if (q.from) qb = qb.gte('data', q.from);
    if (q.to) qb = qb.lte('data', q.to);
    if (q.status) qb = qb.eq('status', q.status);
    if (q.editoria) qb = qb.eq('editoria', q.editoria);
    if (q.programaId) qb = qb.eq('programa_id', q.programaId);
    if (q.mine) qb = qb.or(`reporter_id.eq.${me.id},produtor_id.eq.${me.id}`);
    if (q.reporterId) qb = qb.eq('reporter_id', q.reporterId);
    if (q.comMateria) qb = qb.neq('materia', '');
    if (q.q) {
      // cada palavra precisa aparecer em algum lugar da pauta ou da matéria
      String(q.q).replace(/[%,()*\\]/g, ' ').split(/\s+/).filter(Boolean).forEach(w => { qb = qb.ilike('busca', `%${w}%`); });
    }
    qb = qb.order('data', { ascending: false }).order('horario').order('retranca').limit(1000);
    const rows = check(await qb).map(fromDb);
    const locks = await lockMap();
    return rows.map(r => Object.assign(r, { lock: locks['p:' + r.id] || null }));
  });
  on('GET', '/api/pautas/:id', async (b, p) => {
    const row = fromDb(check(await sb.from('pautas').select('*').eq('id', p.id).eq('deleted', false).maybeSingle(), 'Pauta não encontrada.'));
    const usos = check(await sb.from('items').select('rundown_id, rundowns(data, programs(name))').eq('pauta_id', p.id).eq('deleted', false))
      .map(u => ({ rundownId: u.rundown_id, data: u.rundowns && u.rundowns.data, programa: u.rundowns && u.rundowns.programs && u.rundowns.programs.name }));
    const locks = await lockMap();
    return Object.assign(row, { usos, lock: locks['p:' + row.id] || null });
  });
  on('POST', '/api/pautas', async (b) => {
    if (!b.retranca) fail('Informe a retranca.');
    const row = toDb(b, PAUTA_FIELDS); row.org_id = me.orgId;
    const saved = fromDb(check(await sb.from('pautas').insert(row).select().single()));
    await log('pauta', `Criou ${saved.retranca}`);
    return saved;
  });
  on('PUT', '/api/pautas/:id', async (b, p) => {
    let qb = sb.from('pautas').update(toDb(b, PAUTA_FIELDS)).eq('id', p.id);
    if (b.updatedAt && !b.force) qb = qb.eq('updated_at', b.updatedAt);
    const rows = check(await qb.select());
    if (!rows.length) {
      const exists = check(await sb.from('pautas').select('id').eq('id', p.id).maybeSingle());
      if (!exists) fail('Pauta não encontrada.', 404);
      fail('A pauta foi alterada por outra pessoa. Recarregue antes de salvar.', 409);
    }
    const saved = fromDb(rows[0]);
    await log('pauta', `Editou ${saved.retranca}`);
    return saved;
  });
  on('DELETE', '/api/pautas/:id', async (b, p) => {
    const row = check(await sb.from('pautas').update({ deleted: true }).eq('id', p.id).select().single(), 'Pauta não encontrada.');
    await log('pauta', `Excluiu ${row.retranca}`);
    return { ok: true };
  });

  // travas
  on('POST', '/api/locks/:key', async (b, p) => check(await sb.rpc('acquire_lock', { p_key: decodeURIComponent(p.key) })));
  on('DELETE', '/api/locks/:key', async (b, p) => { await sb.rpc('release_lock', { p_key: decodeURIComponent(p.key) }); return { ok: true }; });

  // espelhos
  async function rundownOut(rd) {
    const [items, program, locks] = await Promise.all([
      sb.from('items').select('*').eq('rundown_id', rd.id).eq('deleted', false).order('ordem'),
      sb.from('programs').select('*').eq('id', rd.program_id || rd.programId).single(),
      lockMap(),
    ]);
    const out = fromDb(rd);
    out.program = fromDb(check(program));
    out.items = check(items).map(fromDb).map(i => Object.assign(i, { lock: locks['i:' + i.id] || null }));
    return out;
  }
  const BASE = [['ESCALADA', 'ESCALADA', ''], ['ABERTURA', 'VINHETA', '00:10'], ['INTERVALO 1', 'INTERVALO', '02:30'], ['INTERVALO 2', 'INTERVALO', '02:30'], ['ENCERRAMENTO', 'ENCERRAMENTO', '']];
  on('GET', '/api/rundowns', async (b, p, q) => {
    if (!q.programId || !q.data) fail('Informe programa e data.');
    const find = async () => check(await sb.from('rundowns').select('*').eq('program_id', q.programId).eq('data', q.data).maybeSingle());
    let rd = await find();
    if (!rd) {
      if (q.create !== '1') return null;
      const ins = await sb.from('rundowns').insert({ org_id: me.orgId, program_id: q.programId, data: q.data }).select().single();
      if (ins.error && ins.error.code === '23505') rd = await find();
      else {
        rd = check(ins);
        check(await sb.from('items').insert(BASE.map(([retranca, tipo, tempo], n) => ({ org_id: me.orgId, rundown_id: rd.id, ordem: n, retranca, tipo, tempo_vt: tempo }))));
        const prog = check(await sb.from('programs').select('name').eq('id', q.programId).single());
        await log('espelho', `Criou espelho ${prog.name} ${q.data}`);
        rd = await find();
      }
    }
    return rundownOut(rd);
  });
  on('GET', '/api/rundowns/:id', async (b, p) => rundownOut(check(await sb.from('rundowns').select('*').eq('id', p.id).maybeSingle(), 'Espelho não encontrado.')));
  on('PUT', '/api/rundowns/:id', async (b, p) => {
    const patch = {}; if (b.status) patch.status = b.status; if (b.notas !== undefined) patch.notas = b.notas;
    const rd = check(await sb.from('rundowns').update(patch).eq('id', p.id).select().single(), 'Espelho não encontrado.');
    if (b.status) await log('espelho', `Status → ${b.status}`);
    return rundownOut(rd);
  });
  on('POST', '/api/rundowns/:id/items', async (b, p) => {
    const ids = check(await sb.from('items').select('id, tipo').eq('rundown_id', p.id).eq('deleted', false).order('ordem'));
    let data = Object.assign({}, b);
    if (b.pautaId) {
      const pa = check(await sb.from('pautas').select('retranca, formato, reporter_id, reporter_nome, materia').eq('id', b.pautaId).maybeSingle());
      if (pa) {
        let rep = String(pa.reporter_nome || '').toUpperCase();
        if (pa.reporter_id) { const r = check(await sb.from('profiles').select('name').eq('id', pa.reporter_id).maybeSingle()); rep = r ? r.name.toUpperCase() : ''; }
        data = Object.assign({ retranca: pa.retranca, tipo: pa.formato || 'VT', reporter: rep, texto: pa.materia || '' }, b);
      }
    }
    const row = toDb(Object.assign({ retranca: 'NOVA RETRANCA', tipo: 'NOTA' }, data), ITEM_FIELDS);
    row.org_id = me.orgId; row.rundown_id = p.id; row.ordem = 100000;
    const item = fromDb(check(await sb.from('items').insert(row).select().single()));
    let idx = ids.length;
    if (b.afterId) { const k = ids.findIndex(i => i.id === b.afterId); if (k >= 0) idx = k + 1; }
    else { const k = ids.findIndex(i => i.tipo === 'ENCERRAMENTO'); if (k >= 0) idx = k; }
    const order = ids.map(i => i.id); order.splice(idx, 0, item.id);
    check(await sb.rpc('reorder_items', { p_rundown: p.id, p_ids: order }));
    await log('espelho', `Incluiu ${item.retranca}`);
    return item;
  });
  // modo NO AR
  on('POST', '/api/rundowns/:id/onair', async (b, p) => {
    check(await sb.rpc('on_air_rundown', { p_rundown: p.id, p_action: b.action }));
    return rundownOut(check(await sb.from('rundowns').select('*').eq('id', p.id).single()));
  });
  on('POST', '/api/items/:id/onair', async (b, p) => {
    const rid = check(await sb.rpc('on_air_item', { p_item: p.id, p_ok: !!b.ok }));
    return rundownOut(check(await sb.from('rundowns').select('*').eq('id', rid).single()));
  });
  on('POST', '/api/rundowns/:id/reorder', async (b, p) => {
    check(await sb.rpc('reorder_items', { p_rundown: p.id, p_ids: b.ids || [] }));
    return rundownOut(check(await sb.from('rundowns').select('*').eq('id', p.id).single()));
  });
  on('PUT', '/api/items/:id', async (b, p) => fromDb(check(await sb.from('items').update(toDb(b, ITEM_FIELDS)).eq('id', p.id).select().single(), 'Retranca não encontrada.')));
  on('DELETE', '/api/items/:id', async (b, p) => {
    const it = check(await sb.from('items').update({ deleted: true }).eq('id', p.id).select().single(), 'Retranca não encontrada.');
    await log('espelho', `Removeu ${it.retranca}`);
    return { ok: true };
  });

  // relatório: retrancas ligadas a pautas nos espelhos do período
  on('GET', '/api/relatorio/itens', async (b, p, q) => {
    let qb = sb.from('items').select('pauta_id, tipo, status, tempo_vt, tempo_cab_manual, cabeca, texto, ao_ar_at, rundowns!inner(data, programs(name, wpm))')
      .not('pauta_id', 'is', null).eq('deleted', false);
    if (q.from) qb = qb.gte('rundowns.data', q.from);
    if (q.to) qb = qb.lte('rundowns.data', q.to);
    return check(await qb).map(i => ({ pautaId: i.pauta_id, data: i.rundowns.data, programa: (i.rundowns.programs || {}).name || '', wpm: (i.rundowns.programs || {}).wpm || 170,
      tipo: i.tipo, status: i.status, tempoVT: i.tempo_vt, tempoCabManual: i.tempo_cab_manual, cabeca: i.cabeca, texto: i.texto, aoArAt: i.ao_ar_at }));
  });
  on('GET', '/api/logs', async () => check(await sb.from('logs').select('*').order('at', { ascending: false }).limit(200)).map(fromDb));

  // ------------------------------------------------------------ despacho
  async function request(method, url, body) {
    const u = new URL(url, location.origin);
    for (const r of R) {
      if (r.method !== method) continue;
      const m = u.pathname.match(r.re); if (!m) continue;
      const params = {}; r.keys.forEach((k, i) => { params[k] = m[i + 1]; });
      if (r.auth) await requireMe();
      return r.fn(body || {}, params, Object.fromEntries(u.searchParams));
    }
    fail('Rota não encontrada.', 404);
  }
  return { request, client: sb };
};
