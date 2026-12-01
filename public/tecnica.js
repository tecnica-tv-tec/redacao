// =============================================================== TÉCNICA (cronograma e calendário do departamento técnico)
// Todos consultam; quem tem licença Edição ou Geral cadastra, altera e exclui.
'use strict';
const TC_TIPOS = ['Manutenção', 'Transmissão ao vivo', 'Gravação','Montagem de estúdio', 'Instalação', 'Apoio a pauta', 'TI e redes', 'Programa'];
const TC_STATUS = [['agendado', 'Agendado'], ['andamento', 'Em andamento'], ['concluido', 'Concluído'], ['pendente', 'Pendente'], ['cancelado', 'Cancelado']];
const TC_FUNCOES = ['Técnico', 'Coordenador Técnico'];

const tcSemana = (d) => addDays(d, -new Date(d + 'T12:00:00').getDay());   // domingo da semana
const tcOrdem = (a, b) => `${a.data} ${a.inicio || '99'} ${a.titulo}`.localeCompare(`${b.data} ${b.inicio || '99'} ${b.titulo}`, 'pt-BR');
const tcData = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', o);
const tcMaius = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const tcEquipe = () => [...new Set(funcionarios().filter(f => temFuncao(f, TC_FUNCOES)).map(f => f.nome))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
const tcResp = (t) => (t.responsaveis || []).join(', ');
// compromisso que se repete: mesmo serviço, tipo e horário
const tcMesmaSerie = (a, b) => a.titulo === b.titulo && a.tipo === b.tipo && a.inicio === b.inicio && a.fim === b.fim;
// período mostrado: o mês do calendário ou a semana do cronograma
function tcPeriodo() {
  const s = S.tc;
  if (s.aba === 'cal') { const [de, ate] = monthRange(s.mes); return { de, ate, titulo: `${MESES[+s.mes.slice(5) - 1]} de ${s.mes.slice(0, 4)}` }; }
  const ate = addDays(s.semana, 6), curta = { day: '2-digit', month: '2-digit' };
  return { de: s.semana, ate, titulo: `${tcData(s.semana, curta)} a ${tcData(ate, curta)}` };
}
function tcIr(dia) { Object.assign(S.tc, { dia, mes: dia.slice(0, 7), semana: tcSemana(dia) }); }

async function viewTecnica() {
  if (!S.tc) { S.tc = { aba: 'cal', tipo: '', resp: '', lista: [], hoje: [], pendentes: 0 }; tcIr(today()); }
  if (S.tc.aba === 'chk') return viewChecklists();
  const s = S.tc, p = tcPeriodo(), meu = s.seq = (s.seq || 0) + 1;
  const [de, ate] = s.aba === 'cal' ? [addDays(p.de, -7), addDays(p.ate, 14)] : [p.de, p.ate];
  const semHoje = tcSemana(today());
  if (!$('.tcpage')) $('#main').innerHTML = '<div class="page"><p class="hint">Carregando…</p></div>';
  let dados;
  try {
    dados = await Promise.all([
      api('GET', `/api/tecnica?from=${de}&to=${ate}`),
      api('GET', `/api/tecnica?from=${semHoje}&to=${addDays(semHoje, 6)}`),
      api('GET', '/api/tecnica?status=pendente'),
    ]);
  } catch (e) {
    if (meu !== s.seq || S.view !== 'tecnica') return;
    $('#main').innerHTML = `<div class="page"><h1>Departamento Técnica</h1><div class="card"><div class="pad">${esc(e.message)}<br><button class="btn" id="tc-de-novo">Tentar de novo</button></div></div></div>`;
    $('#tc-de-novo').onclick = viewTecnica; return;
  }
  if (meu !== s.seq || S.view !== 'tecnica') return;
  s.lista = dados[0].sort(tcOrdem); s.hoje = dados[1]; s.pendentes = dados[2].length;
  tcDesenhar();
}
const tcFiltrados = () => S.tc.lista.filter(t => (!S.tc.tipo || t.tipo === S.tc.tipo) && (!S.tc.resp || (t.responsaveis || []).includes(S.tc.resp)));

function tcCartao(t) {
  return `<button class="tc-job tc-s-${t.status}" data-tc="${t.id}">
    <span class="tc-hora"><b>${esc(t.inicio || '—')}</b><small>${t.fim ? 'até ' + esc(t.fim) : ''}</small></span>
    <span class="tc-info"><span class="tc-tipo">${esc(t.tipo)}${t.prioridade === 'Alta' ? '<em>● Prioridade alta</em>' : ''}</span><b class="tc-titulo">${esc(t.titulo)}</b>
      <span class="tc-meta"><span>Local <b>${esc(t.local || '—')}</b></span><span>Responsável <b>${esc(tcResp(t) || '—')}</b></span>${t.equipamentos ? `<span>Equipamentos <b>${esc(t.equipamentos)}</b></span>` : ''}</span></span>
    <span class="pill tc-s-${t.status}">${esc(label(TC_STATUS, t.status))}</span></button>`;
}
function tcBlocoDia(d, lista) {
  const novo = S.perms.edit ? `<button class="btn sm" data-tcnovo="${d}">+ Trabalho</button>` : '';
  return `<section class="tc-dia ${d === today() ? 'hoje' : ''}"><div class="tc-dia-h"><h3>${d === today() ? 'Hoje · ' : ''}${tcMaius(tcData(d, { weekday: 'long', day: '2-digit', month: 'long' }))}</h3>${novo}</div>
    ${lista.map(tcCartao).join('') || '<div class="tc-vazio">Nenhum trabalho neste dia.</div>'}</section>`;
}
function tcDesenhar() {
  const s = S.tc, p = tcPeriodo(), lista = tcFiltrados(), valem = s.hoje.filter(t => t.status !== 'cancelado');
  const nomes = [...new Set([...tcEquipe(), ...s.lista.flatMap(t => t.responsaveis || []), ...(s.resp ? [s.resp] : [])])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const stats = [
    [valem.filter(t => t.data === today()).length, 'compromissos hoje', 'agendado-h'],
    [valem.length, 'nesta semana', 'agendado'],
    [s.pendentes, 'pendências', 'pendente'],
    [s.lista.filter(t => t.status === 'concluido' && t.data >= p.de && t.data <= p.ate).length, s.aba === 'cal' ? 'concluídos no mês' : 'concluídos na semana', 'concluido'],
  ];
  let corpo;
  if (s.aba === 'cal') {
    corpo = monthGrid(s.mes, (iso, noMes) => {
      const l = lista.filter(t => t.data === iso);
      return `<div class="cal-cell tc-cell ${noMes ? '' : 'out'} ${iso === today() ? 'today' : ''} ${iso === s.dia ? 'sel' : ''}" data-tcdia="${iso}">
        <div class="cal-top"><button class="cal-num" aria-label="Ver ${fmtDate(iso)}">${+iso.slice(8)}</button>${S.perms.edit ? `<button class="cal-add" data-tcnovo="${iso}" title="Novo trabalho neste dia" aria-label="Novo trabalho em ${fmtDate(iso)}">+</button>` : ''}</div>
        ${l.slice(0, 4).map(t => `<button class="cal-ev tc-s-${t.status}" data-tc="${t.id}" title="${esc(t.titulo)} — ${esc(label(TC_STATUS, t.status))}">${t.inicio ? `<span class="mono">${esc(t.inicio)}</span> ` : ''}${esc(t.titulo)}</button>`).join('')}
        ${l.length > 4 ? `<span class="cal-more">+${l.length - 4} trabalho(s)</span>` : ''}</div>`;
    }, 'big') + tcBlocoDia(s.dia, lista.filter(t => t.data === s.dia));
  } else {
    const dias = Array.from({ length: 7 }, (_, i) => addDays(s.semana, i)).map(d => [d, lista.filter(t => t.data === d)]).filter(([, l]) => l.length);
    corpo = dias.map(([d, l]) => tcBlocoDia(d, l)).join('') || '<div class="tc-vazio">Nenhum trabalho nesta semana.</div>';
  }
  $('#main').innerHTML = `<div class="page tcpage">
    <div class="tc-head"><div><h1>Departamento Técnica</h1><p class="hint">Cronograma de trabalhos técnicos e compromissos diários</p></div><div class="tc-grow"></div>
      <div class="tc-abas"><button data-tcaba="cal" class="${s.aba === 'cal' ? 'on' : ''}">Calendário</button><button data-tcaba="cro" class="${s.aba === 'cro' ? 'on' : ''}">Cronograma</button><button data-tcaba="chk">Check lists</button></div>
      <button class="btn" data-tcimp>Imprimir</button><button class="btn" data-tcpdf>Baixar PDF</button>${S.perms.edit ? '<button class="btn primary" data-tcnovo="">+ Novo trabalho</button>' : ''}</div>
    <div class="tc-stats">${stats.map(([v, r, c]) => `<div class="tc-stat tc-s-${c}"><b>${v}</b><span>${r}</span></div>`).join('')}</div>
    <div class="tc-bar"><h2>${p.titulo}</h2><button class="btn" data-tcmover="-1" aria-label="Anterior">‹</button><button class="btn" data-tcmover="1" aria-label="Próximo">›</button><button class="btn" data-tcmover="0">Hoje</button>
      <select data-tcfiltro="tipo" aria-label="Tipo de trabalho"><option value="">Todos os tipos</option>${opts([...TC_TIPOS, ...new Set(s.lista.map(t => t.tipo).filter(t => t && !TC_TIPOS.includes(t)))], s.tipo)}</select>
      <select data-tcfiltro="resp" aria-label="Responsável"><option value="">Toda a equipe</option>${opts(nomes, s.resp)}</select><div class="tc-grow"></div>
      <span class="legend">${TC_STATUS.map(([k, l]) => `<span class="pill tc-s-${k}">${l}</span>`).join(' ')}</span></div>
    ${corpo}</div>`;
  const main = $('#main');
  main.onchange = (e) => { const k = e.target.dataset.tcfiltro; if (k) { s[k] = e.target.value; tcDesenhar(); } };
  main.onclick = (e) => {
    const q = (sel) => e.target.closest(sel);
    if (q('[data-tcaba]')) { s.aba = q('[data-tcaba]').dataset.tcaba; tcIr(s.dia); return viewTecnica(); }
    if (q('[data-tcmover]')) {
      const m = +q('[data-tcmover]').dataset.tcmover;
      tcIr(!m ? today() : s.aba === 'cal' ? `${shiftMonth(s.mes, m)}-01` : addDays(s.semana, 7 * m));
      return viewTecnica();
    }
    if (q('[data-tcimp]')) return tcImprimir();
    if (q('[data-tcpdf]')) return tcPdf();
    if (q('[data-tcnovo]')) return tcFormulario(null, q('[data-tcnovo]').dataset.tcnovo);
    const job = q('[data-tc]');
    // no celular, o toque no calendário (barrinhas) seleciona o dia
    if (job && !(job.classList.contains('cal-ev') && window.innerWidth <= 760)) return tcFormulario(s.lista.find(t => String(t.id) === job.dataset.tc));
    const d = q('[data-tcdia]');
    if (d) { s.dia = d.dataset.tcdia; if (s.dia.slice(0, 7) !== s.mes) { tcIr(s.dia); return viewTecnica(); } s.semana = tcSemana(s.dia); tcDesenhar(); }
  };
}

function tcFormulario(trab, quando) {
  const pode = !!S.perms.edit, ro = pode ? '' : 'disabled';
  const t = trab || { data: quando || S.tc.dia, inicio: '', fim: '', tipo: TC_TIPOS[0], titulo: '', local: '', responsaveis: [], equipamentos: '', prioridade: 'Normal', status: 'agendado', obs: '' };
  const equipe = tcEquipe(), marcados = t.responsaveis || [], outros = marcados.filter(n => !equipe.includes(n));
  const campo = (rot, nome, tipo = 'text', cls = '', extra = '') => `<label class="${cls}">${rot}<input type="${tipo}" name="${nome}" value="${esc(t[nome])}" ${extra} ${ro}></label>`;
  const md = modal(trab ? 'Trabalho técnico' : 'Novo trabalho técnico', `<form id="tc-form" class="tc-form" autocomplete="off">
      ${campo('Serviço', 'titulo', 'text', 'c6', 'required maxlength="160" placeholder="O que será feito"')}
      <label>Tipo<select name="tipo" ${ro}>${opts(TC_TIPOS.includes(t.tipo) ? TC_TIPOS : [...TC_TIPOS, t.tipo], t.tipo)}${pode ? '<option value="__outro">+ Inserir outro tipo…</option>' : ''}</select><input type="text" name="tipoManual" maxlength="60" placeholder="Digite o tipo de trabalho" aria-label="Outro tipo" hidden></label>
      <label>Situação<select name="status" ${ro}>${opts(TC_STATUS, t.status)}</select></label>
      ${campo('Data', 'data', 'date', 'c2', 'required')}${campo('Início', 'inicio', 'time', 'c2')}${campo('Término', 'fim', 'time', 'c2')}
      ${campo('Local', 'local', 'text', '', 'maxlength="160"')}
      <label>Prioridade<select name="prioridade" ${ro}>${opts(['Normal', 'Alta'], t.prioridade)}</select></label>
      <fieldset class="c6"><legend>Responsáveis</legend>
        ${equipe.map(n => `<label class="tc-check"><input type="checkbox" name="resp" value="${esc(n)}" ${marcados.includes(n) ? 'checked' : ''} ${ro}> ${esc(n)}</label>`).join('') || '<p class="hint">Para listar nomes aqui, cadastre a função <b>Técnico</b> ou <b>Coordenador Técnico</b> em Equipe → Funcionários.</p>'}
        <input type="text" name="outros" value="${esc(outros.join(', '))}" placeholder="Outros nomes (separe por vírgula)" aria-label="Outros responsáveis" ${ro}></fieldset>
      ${campo('Equipamentos', 'equipamentos', 'text', 'c6', 'maxlength="400"')}
      <label class="c6">Observações<textarea name="obs" rows="3" maxlength="4000" ${ro}>${esc(t.obs)}</textarea></label>
      <div class="err c6" id="tc-erro"></div></form>`,
    { footer: `${trab && pode ? '<span class="tc-excluir"><button class="btn danger" id="tc-excluir">Excluir</button><button class="btn danger" id="tc-excluir-serie" hidden></button></span>' : ''}<button class="btn" data-close>${pode ? 'Cancelar' : 'Fechar'}</button>${pode ? '<button class="btn primary" form="tc-form" id="tc-salvar">Salvar</button>' : ''}` });
  const form = $('#tc-form', md.el), erro = (m) => { $('#tc-erro', md.el).textContent = m; };
  form.tipo.onchange = () => { const novo = form.tipo.value === '__outro'; form.tipoManual.hidden = !novo; if (novo) form.tipoManual.focus(); };
  form.onsubmit = async (e) => {
    e.preventDefault(); if (!pode) return;
    const f = new FormData(form), corpo = Object.fromEntries(['titulo', 'tipo', 'status', 'data', 'inicio', 'fim', 'local', 'prioridade', 'equipamentos', 'obs'].map(k => [k, String(f.get(k) || '').trim()]));
    if (corpo.tipo === '__outro') { corpo.tipo = String(f.get('tipoManual') || '').trim(); if (!corpo.tipo) return erro('Digite o tipo de trabalho.'); }
    corpo.responsaveis = [...new Set([...f.getAll('resp'), ...String(f.get('outros') || '').split(',')].map(n => n.trim()).filter(Boolean))];
    if (!corpo.titulo) return erro('Informe o serviço.');
    if (corpo.inicio && corpo.fim && corpo.fim < corpo.inicio) return erro('O término está antes do início.');
    const botao = $('#tc-salvar', md.el); botao.disabled = true;
    try {
      await api(trab ? 'PUT' : 'POST', trab ? `/api/tecnica/${trab.id}` : '/api/tecnica', corpo);
      md.close(); toast('Trabalho salvo.'); tcIr(corpo.data); viewTecnica();
    } catch (er) { erro(er.message); botao.disabled = false; }
  };
  // repetido nos próximos dias (ex.: programa diário): permite remover a sequência a partir desta data
  const serie = $('#tc-excluir-serie', md.el);
  if (serie) api('GET', `/api/tecnica?from=${trab.data}`).then(l => {
    const n = l.filter(x => tcMesmaSerie(x, trab)).length;
    if (n < 2 || !md.el.isConnected) return;
    $('#tc-excluir', md.el).textContent = 'Excluir só este dia';
    serie.textContent = 'Excluir este e os próximos'; serie.hidden = false;
    serie.onclick = async () => {
      if (!confirm(`Excluir "${trab.titulo}" de ${fmtDate(trab.data)} em diante? São ${n} dias, e essa ação não pode ser desfeita.`)) return;
      serie.disabled = true;
      try { const r = await api('DELETE', `/api/tecnica/${trab.id}?serie=1`); md.close(); toast(`${r.excluidos} compromisso(s) excluído(s).`); viewTecnica(); }
      catch (er) { erro(er.message); serie.disabled = false; }
    };
  }).catch(() => { /* sem a contagem, fica só a exclusão do dia */ });
  const excluir = $('#tc-excluir', md.el);
  if (excluir) excluir.onclick = async () => {
    if (!confirm(`Excluir o trabalho "${t.titulo}"? Essa ação não pode ser desfeita.`)) return;
    try { await api('DELETE', `/api/tecnica/${trab.id}`); md.close(); toast('Trabalho excluído.'); viewTecnica(); }
    catch (er) { erro(er.message); }
  };
}

// ---------- impressão e PDF do período mostrado (com os filtros aplicados)
const TC_COLUNAS = ['Data', 'Horário', 'Tipo', 'Serviço', 'Local', 'Responsáveis', 'Equipamentos', 'Situação'];
function tcRelatorio() {
  const p = tcPeriodo(), s = S.tc;
  const linhas = tcFiltrados().filter(t => t.data >= p.de && t.data <= p.ate).map(t => [
    `${tcData(t.data, { day: '2-digit', month: '2-digit' })} (${tcData(t.data, { weekday: 'short' }).replace('.', '')})`,
    [t.inicio, t.fim].filter(Boolean).join(' – '), t.tipo, t.titulo + (t.prioridade === 'Alta' ? ' (prioridade alta)' : '') + (t.obs ? `\nObs.: ${t.obs}` : ''),
    t.local || '', tcResp(t), t.equipamentos || '', label(TC_STATUS, t.status)]);
  const filtros = [s.tipo, s.resp].filter(Boolean).join(' · ');
  return { linhas, titulo: `Cronograma técnico — ${p.titulo}`, sub: [(S.org && S.org.name) || '', filtros].filter(Boolean).join(' · '), arquivo: `CRONOGRAMA TECNICO - ${fmtDate(p.de).replace(/\//g, '-')} a ${fmtDate(p.ate).replace(/\//g, '-')}` };
}
function tcImprimir() {
  const r = tcRelatorio(); if (!r.linhas.length) return toast('Não há trabalhos no período para imprimir.');
  doPrint(`<img class="list-logo" src="${esc(orgLogo())}" alt=""><h1>${esc(r.titulo)}</h1><div style="font-size:9pt">${esc(r.sub)}</div><br>
    <table><tr>${TC_COLUNAS.map(c => `<th>${c}</th>`).join('')}</tr>${r.linhas.map(l => `<tr>${l.map(v => `<td style="white-space:pre-wrap">${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`);
}
async function tcPdf() {
  const r = tcRelatorio(); if (!r.linhas.length) return toast('Não há trabalhos no período para o PDF.');
  toast('Gerando PDF…');
  try {
    if (!window.jspdf) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    if (!window.jspdf.jsPDF.API.autoTable) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
  } catch { return toast('Não foi possível carregar o gerador de PDF. Verifique a internet ou use Imprimir → Salvar como PDF.', true); }
  try {
    const cor = /^#[0-9a-fA-F]{6}$/.test((S.org || {}).printColor || '') ? S.org.printColor : '#0b3566';
    const B = [1, 3, 5].map(i => parseInt(cor.slice(i, i + 2), 16));
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
    doc.setProperties({ title: r.titulo, author: (S.org || {}).name || '', creator: 'Redação' });
    const M = 12, W = 297;
    const logo = await pdfLogo(orgLogo());
    if (logo) { const k = Math.min(40 / logo.w, 16 / logo.h); doc.addImage(logo.data, logo.fmt, M, 10, logo.w * k, logo.h * k, undefined, 'FAST'); }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...B); doc.text(pdfSafe(r.titulo), W - M, 17, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90, 96, 105); doc.text(pdfSafe(r.sub), W - M, 23, { align: 'right' });
    doc.autoTable({ startY: 31, margin: { left: M, right: M, top: 12, bottom: 14 }, head: [TC_COLUNAS], body: r.linhas.map(l => l.map(pdfSafe)), theme: 'grid', rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 8.6, textColor: [20, 22, 26], lineColor: [204, 210, 217], lineWidth: 0.2, cellPadding: 1.8, valign: 'top' },
      headStyles: { fillColor: B, textColor: 255, fontStyle: 'bold', fontSize: 7.8 },
      columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 24 }, 2: { cellWidth: 28 }, 3: { cellWidth: 70 }, 4: { cellWidth: 34 }, 5: { cellWidth: 34 }, 7: { cellWidth: 22 } } });
    const total = doc.getNumberOfPages();
    for (let n = 1; n <= total; n++) { doc.setPage(n); doc.setFontSize(7.5); doc.setTextColor(120); doc.text(`Página ${n} de ${total}`, W - M, 204, { align: 'right' }); }
    doc.save(`${r.arquivo}.pdf`); toast('PDF baixado.');
  } catch (e) { console.error(e); toast('Erro ao gerar o PDF: ' + e.message, true); }
}
