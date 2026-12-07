// =============================================================== CHECK LISTS (equipamentos que saem e voltam)
// Aba dentro de Técnica. Cada alteração é salva sozinha; sem conexão, fica no aparelho até conseguir enviar.
'use strict';
// itens predefinidos da emissora: [quantidade, nome]; quantidade vazia é preenchida em cada check list
const CL_PADRAO = [['2', 'Câmera P2'], ['', 'Câmera JVC'], ['', 'Câmera PTZ'], ['2', 'Baterias'], ['4', 'Cartão P2'], ['2', 'Tripé de Câmera'], ['3', 'Fonte Câmera'],
  ['1', 'Mesa de Vídeo'], ['1', 'Mesa de Áudio'], ['1', 'Fone de ouvido'], ['1', 'Monitor de Vídeo'], ['1', 'Notebook'], ['1', 'Monitor Vídeo Referência'],
  ['2', 'Conversor Bi Direcional'], ['', 'Intercom'], ['', 'Transmissor de Vídeo Hollyland'], ['', 'Cabos de áudio'], ['', 'Cabos de vídeos'], ['', 'Extensões A/C'], ['', 'Passa cabo'],
  ['', 'Estabilizador'], ['', 'Multímetro'], ['', 'Caixa de Ferramentas'], ['', 'Cabo HDMI'], ['2', 'Cabos USB'], ['', 'Roteador'], ['5', 'Fita adesiva']];
const CL_LADOS = [['ida', 'Ida'], ['volta', 'Volta']];
const clItem = (qtd = '', nome = '') => ({ qtd, nome, ida: false, volta: false });
const clNome = (n) => String(n || '').trim().toLocaleLowerCase('pt-BR');
// itens padrão que ainda não estão no check list
const clAusentes = (c) => CL_PADRAO.filter(([, n]) => !c.itens.some(i => clNome(i.nome) === clNome(n)));
// nomes do primeiro modelo, atualizados para os atuais
const CL_ANTIGOS = { 'cam p2': 'Câmera P2', 'cartões': 'Cartão P2', 'tripés cam': 'Tripé de Câmera', 'tripés câmera': 'Tripé de Câmera', 'fontes cam': 'Fonte Câmera', 'mesa corte': 'Mesa de Vídeo', 'mesa áudio': 'Mesa de Áudio',
  'fone monitoramento áudio': 'Fone de ouvido', 'monitor lcd swt': 'Monitor de Vídeo', 'monitor vídeo ref': 'Monitor Vídeo Referência', 'conversor bidirecional': 'Conversor Bi Direcional', 'cabos de vídeo': 'Cabos de vídeos' };
// A lista já vem com todos os itens predefinidos. Em check list ainda sem marcações, completa o que faltar;
// nos que já estão em conferência, só atualiza os nomes antigos. Itens digitados à mão ficam no fim.
function clCompletar(c) {
  const antes = JSON.stringify(c.itens || []);
  let itens = (c.itens || []).filter(i => String(i.nome || '').trim() || String(i.qtd || '').trim()).map(i => ({ ...i, nome: CL_ANTIGOS[clNome(i.nome)] || i.nome }));
  if (!itens.some(i => i.ida || i.volta)) {
    const usados = new Set();
    const padrao = CL_PADRAO.map(([q, n]) => { const i = itens.find(x => !usados.has(x) && clNome(x.nome) === clNome(n)); if (!i) return clItem(q, n); usados.add(i); return { ...i, nome: n }; });
    itens = [...padrao, ...itens.filter(i => !usados.has(i))];
  }
  c.itens = itens;
  return JSON.stringify(itens) !== antes;
}
const clTexto = (i) => [i.qtd, i.nome].map(v => String(v || '').trim()).filter(Boolean).join(' ');
const clValidos = (c) => (c.itens || []).filter(i => String(i.nome || '').trim());
const clConta = (c, lado) => clValidos(c).filter(i => i[lado]).length;
// saiu e ainda não voltou (só faz sentido depois que a volta começou a ser conferida)
const clFaltando = (c) => clConta(c, 'volta') ? clValidos(c).filter(i => i.ida && !i.volta) : [];

// ---------- salvamento automático
const clEspera = {}, clMem = {};
let clFila = Promise.resolve();
const clChave = (id) => `redacao:checklist:${S.me.id}:${id}`;
function clPendente(id) { if (clMem[id]) return clMem[id]; try { return JSON.parse(localStorage.getItem(clChave(id))); } catch { return null; } }
function clGuardar(id, v) {
  delete clMem[id];
  try { v ? localStorage.setItem(clChave(id), JSON.stringify(v)) : localStorage.removeItem(clChave(id)); } catch { if (v) clMem[id] = v; }
}
function clAviso(txt, erro) { const el = $('#cl-aviso'); if (el) { el.textContent = txt; el.classList.toggle('erro', !!erro); } }
function clSalvar(c) {
  clGuardar(c.id, { at: Date.now(), c });
  clAviso('Salvando…');
  clearTimeout(clEspera[c.id]);
  clEspera[c.id] = setTimeout(() => clEnviarJa(c.id), 700);
}
function clEnviarJa(id) {
  clearTimeout(clEspera[id]);
  const dono = S.me.id;
  clFila = clFila.then(async () => {
    if (!S.me || S.me.id !== dono) return;
    const p = clPendente(id); if (!p) return;
    try {
      await api('PUT', `/api/checklists/${id}`, p.c);
      const atual = clPendente(id);
      if (atual && atual.at === p.at) { clGuardar(id, null); clAviso(`Salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`); }
    } catch (e) { clAviso(`Ainda não salvo no sistema: ${e.message} A cópia está neste aparelho.`, true); }
  });
  return clFila;
}

// ---------- telas
const clTopo = (extra = '') => `<div class="tc-head"><div><h1>Departamento Técnica</h1><p class="hint">Check lists de equipamentos: conferência na ida e na volta</p></div><div class="tc-grow"></div>
  <div class="tc-abas"><button data-tcaba="cal">Calendário</button><button data-tcaba="cro">Cronograma</button><button data-tcaba="chk" class="on">Check lists</button></div>${extra}</div>`;
const clAtivo = (meu) => meu === S.tc.seq && S.view === 'tecnica' && S.tc.aba === 'chk';
function clTrocarAba(e) {
  const b = e.target.closest('[data-tcaba]'); if (!b) return false;
  S.tc.aba = b.dataset.tcaba; S.tc.cl = null; tcIr(S.tc.dia); viewTecnica(); return true;
}
async function viewChecklists() {
  if (S.tc.cl) return clAbrir(S.tc.cl);
  const meu = S.tc.seq = (S.tc.seq || 0) + 1;
  if (!$('.tcpage')) $('#main').innerHTML = '<div class="page"><p class="hint">Carregando…</p></div>';
  await clFila;
  let lista;
  try { lista = await api('GET', '/api/checklists'); }
  catch (e) {
    if (!clAtivo(meu)) return;
    $('#main').innerHTML = `<div class="page tcpage">${clTopo()}<div class="card" style="margin-top:14px"><div class="pad">${esc(e.message)}<br><button class="btn" data-cl-denovo>Tentar de novo</button></div></div></div>`;
    $('#main').onclick = (ev) => { if (!clTrocarAba(ev) && ev.target.closest('[data-cl-denovo]')) viewChecklists(); }; return;
  }
  if (!clAtivo(meu)) return;
  lista = lista.map(c => (clPendente(c.id) || { c }).c).sort((a, b) => b.data.localeCompare(a.data) || a.titulo.localeCompare(b.titulo, 'pt-BR'));
  const cartao = (c) => {
    const total = clValidos(c).length, falta = clFaltando(c).length;
    return `<button class="cl-card" data-cl="${c.id}"><span class="cl-quando">${fmtDate(c.data)}${c.dataVolta && c.dataVolta !== c.data ? ' → ' + fmtDate(c.dataVolta) : ''}</span><b>${esc(c.titulo)}</b>${c.local ? `<span class="cl-nota">Local: ${esc(c.local)}</span>` : ''}
      ${CL_LADOS.map(([k, r]) => { const n = clConta(c, k); return `<span class="cl-barra ${total && n === total ? 'ok' : ''}"><span>${r}</span><i><u style="width:${total ? n / total * 100 : 0}%"></u></i><span class="mono">${n}/${total}</span></span>`; }).join('')}
      <span class="cl-nota ${falta ? 'falta' : ''}">${falta ? `⚠ ${falta} item(ns) sem retorno` : esc([c.respIda, c.respVolta].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ') || 'Sem responsável')}</span></button>`;
  };
  $('#main').innerHTML = `<div class="page tcpage">${clTopo(S.perms.edit ? '<button class="btn primary" data-cl-novo>+ Novo check list</button>' : '')}
    ${lista.length ? `<div class="cl-grade">${lista.map(cartao).join('')}</div>` : `<div class="tc-vazio" style="margin-top:16px">Nenhum check list ainda.${S.perms.edit ? ' Clique em <b>+ Novo check list</b>: os itens padrão já vêm preenchidos.' : ''}</div>`}</div>`;
  $('#main').onchange = null;
  $('#main').onclick = (e) => {
    if (clTrocarAba(e)) return;
    if (e.target.closest('[data-cl-novo]')) return clNovo(lista);
    const c = e.target.closest('[data-cl]'); if (c) { S.tc.cl = c.dataset.cl; clAbrir(c.dataset.cl); }
  };
}
function clNovo(lista) {
  const md = modal('Novo check list', `<form id="cl-novo" autocomplete="off">
      <div class="field"><label>Nome do evento<input type="text" name="titulo" required maxlength="160" placeholder="Ex.: Transmissão CIJUN"></label></div>
      <div class="field"><label>Local<input type="text" name="local" maxlength="160" placeholder="Ex.: Paço Municipal"></label></div>
      <div class="row2"><div class="field"><label>Data da ida<input type="date" name="data" required value="${today()}"></label></div>
        <div class="field"><label>Data da volta (opcional)<input type="date" name="dataVolta"></label></div></div>
      <div class="err" id="cl-erro"></div></form>`,
    { footer: '<button class="btn" data-close>Cancelar</button><button class="btn primary" form="cl-novo" id="cl-criar">Criar check list</button>' });
  $('#cl-novo', md.el).onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    if (v.dataVolta && v.dataVolta < v.data) { $('#cl-erro', md.el).textContent = 'A volta está antes da ida.'; return; }
    const itens = CL_PADRAO.map(([q, n]) => clItem(q, n));   // sempre começa limpo, com os itens padrão
    $('#cl-criar', md.el).disabled = true;
    try {
      const novo = await api('POST', '/api/checklists', { titulo: v.titulo.trim(), local: v.local.trim(), data: v.data, dataVolta: v.dataVolta || '', respIda: '', respVolta: '', obs: '', itens });
      md.close(); S.tc.cl = String(novo.id); clAbrir(novo.id);
    } catch (er) { $('#cl-erro', md.el).textContent = er.message; $('#cl-criar', md.el).disabled = false; }
  };
}
async function clAbrir(id) {
  const meu = S.tc.seq = (S.tc.seq || 0) + 1;
  let c, pendente = clPendente(id);
  try { c = await api('GET', `/api/checklists/${id}`); }
  catch (e) {
    if (e.status === 404 || !pendente) { if (!clAtivo(meu)) return; S.tc.cl = null; toast(e.message, true); return viewChecklists(); }
  }
  if (!clAtivo(meu)) return;
  if (pendente) { c = pendente.c; }
  const completou = S.perms.edit && clCompletar(c);
  clEditor(c);
  if (completou) clSalvar(c);
  else if (pendente && S.perms.edit) clEnviarJa(c.id);
}
function clEditor(c) {
  const pode = !!S.perms.edit, ro = pode ? '' : 'disabled';
  const nomes = [...new Set([...tcEquipe(), ...funcionarios().map(f => f.nome).sort((a, b) => a.localeCompare(b, 'pt-BR'))])];
  const campo = (rot, k, tipo = 'text', extra = '') => `<label>${rot}<input type="${tipo}" data-c="${k}" value="${esc(c[k])}" ${extra} ${ro}></label>`;
  $('#main').innerHTML = `<div class="page tcpage">${clTopo()}
    <div class="cl-acoes"><button class="btn" data-cl-voltar>‹ Todos os check lists</button><span id="cl-aviso" class="hint">${pode ? 'As alterações são salvas automaticamente.' : 'Somente consulta (licença de leitura).'}</span><div class="tc-grow"></div>
      ${pode ? '<button class="btn primary" data-cl-salvar>Salvar</button>' : ''}<button class="btn" data-cl-imp>Imprimir</button><button class="btn" data-cl-pdf>Baixar PDF</button>${pode ? '<button class="btn danger" data-cl-excluir>Excluir</button>' : ''}</div>
    <datalist id="cl-equip">${CL_PADRAO.map(([, n]) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    <datalist id="cl-nomes">${nomes.map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    <div class="card"><div class="pad cl-dados">${campo('Nome do evento', 'titulo', 'text', 'maxlength="160"')}${campo('Local', 'local', 'text', 'maxlength="160" placeholder="Onde será"')}${campo('Data da ida', 'data', 'date')}${campo('Data da volta', 'dataVolta', 'date')}
      ${campo('Responsável pela ida', 'respIda', 'text', 'list="cl-nomes" maxlength="80" placeholder="Escolha ou digite"')}${campo('Responsável pela volta', 'respVolta', 'text', 'list="cl-nomes" maxlength="80" placeholder="Escolha ou digite"')}</div></div>
    <div class="card"><table class="cl-tab"><thead><tr><th class="cl-q">Qtd.</th><th>Equipamento</th>${CL_LADOS.map(([k, r]) => `<th class="cl-m">${r}<small id="cl-n-${k}"></small>${pode ? `<button type="button" class="btn sm" data-cl-todos="${k}">Todos</button>` : ''}</th>`).join('')}${pode ? '<th class="cl-x"></th>' : ''}</tr></thead><tbody id="cl-itens"></tbody></table>
      <div class="pad">${pode ? '<button class="btn" data-cl-add>+ Adicionar item</button> <button class="btn" data-cl-padrao>Incluir itens padrão</button> <button class="btn primary" data-cl-salvar>Salvar</button> ' : ''}<span id="cl-falta" class="cl-nota falta"></span></div></div>
    <div class="card"><div class="pad cl-dados"><label class="cl-largo">Observações<textarea data-c="obs" rows="3" maxlength="4000" placeholder="Avarias, itens extras, pendências…" ${ro}>${esc(c.obs)}</textarea></label></div></div></div>`;
  const resumo = () => {
    const total = clValidos(c).length, falta = clFaltando(c);
    CL_LADOS.forEach(([k]) => { $(`#cl-n-${k}`).textContent = `${clConta(c, k)}/${total}`; });
    $('#cl-falta').textContent = falta.length ? `⚠ Sem retorno: ${falta.map(clTexto).join(', ')}` : '';
    $$('#cl-itens tr').forEach(tr => { const i = c.itens[+tr.dataset.i]; tr.classList.toggle('falta', falta.includes(i)); });
  };
  const linhas = () => {
    $('#cl-itens').innerHTML = c.itens.map((i, n) => `<tr data-i="${n}"><td class="cl-q"><input type="text" data-k="qtd" value="${esc(i.qtd)}" maxlength="10" inputmode="numeric" aria-label="Quantidade" ${ro}></td>
      <td><input type="text" data-k="nome" value="${esc(i.nome)}" maxlength="120" list="cl-equip" placeholder="Escolha na lista ou digite o equipamento" aria-label="Equipamento" ${ro}></td>
      ${CL_LADOS.map(([k, r]) => `<td class="cl-m"><label><input type="checkbox" data-k="${k}" ${i[k] ? 'checked' : ''} aria-label="${r}: ${esc(clTexto(i) || 'item')}" ${ro}></label></td>`).join('')}
      ${pode ? '<td class="cl-x"><button type="button" class="btn sm danger" data-cl-del aria-label="Remover item">×</button></td>' : ''}</tr>`).join('') || '<tr><td colspan="5" class="empty">Sem itens.</td></tr>';
    resumo();
  };
  linhas();
  const pagina = $('.tcpage');
  pagina.oninput = (e) => {
    if (!pode) return;
    const t = e.target;
    if (t.dataset.c) { if ((t.dataset.c === 'data' || t.dataset.c === 'titulo') && !t.value.trim()) return; c[t.dataset.c] = t.value; }
    else if (t.dataset.k) c.itens[+t.closest('tr').dataset.i][t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
    else return;
    // escolheu um equipamento da lista: traz a quantidade padrão, se estiver vazia
    if (t.dataset.k === 'nome') {
      const tr = t.closest('tr'), i = c.itens[+tr.dataset.i], padrao = CL_PADRAO.find(([, n]) => clNome(n) === clNome(t.value));
      if (padrao && padrao[0] && !i.qtd) { i.qtd = padrao[0]; tr.querySelector('[data-k="qtd"]').value = padrao[0]; }
    }
    resumo(); clSalvar(c);
  };
  $('#main').onchange = null;
  $('#main').onclick = async (e) => {
    if (clTrocarAba(e)) return;
    const q = (s) => e.target.closest(s);
    if (q('[data-cl-voltar]')) { S.tc.cl = null; if (clPendente(c.id)) clEnviarJa(c.id); return viewChecklists(); }
    if (q('[data-cl-imp]')) return clImprimir(c);
    if (q('[data-cl-pdf]')) return clPdf(c);
    if (!pode) return;
    if (q('[data-cl-salvar]')) {   // grava na hora e confirma (além do salvamento automático)
      const b = q('[data-cl-salvar]'); b.disabled = true;
      clSalvar(c); await clEnviarJa(c.id); b.disabled = false;
      return clPendente(c.id) ? toast('Não foi possível salvar no sistema. A cópia está neste aparelho.', true) : toast('Check list salvo.');
    }
    if (q('[data-cl-add]')) { c.itens.push(clItem()); linhas(); clSalvar(c); const ult = $$('#cl-itens [data-k="nome"]').at(-1); ult.focus(); }
    else if (q('[data-cl-padrao]')) {
      const novos = clAusentes(c);
      if (!novos.length) return toast('Todos os itens padrão já estão neste check list.');
      c.itens = [...c.itens.filter(i => i.nome.trim() || i.qtd), ...novos.map(([qt, n]) => clItem(qt, n))];
      linhas(); clSalvar(c); toast(`${novos.length} item(ns) incluído(s).`);
    }
    else if (q('[data-cl-del]')) {
      const n = +q('tr').dataset.i, i = c.itens[n];
      if (i.nome.trim() && !confirm(`Remover "${clTexto(i)}" deste check list?`)) return;
      c.itens.splice(n, 1); linhas(); clSalvar(c);
    } else if (q('[data-cl-todos]')) {
      const k = q('[data-cl-todos]').dataset.clTodos, marcar = clConta(c, k) < clValidos(c).length;
      if (!marcar && !confirm('Desmarcar todos os itens desta coluna?')) return;
      clValidos(c).forEach(i => { i[k] = marcar; }); linhas(); clSalvar(c);
    } else if (q('[data-cl-excluir]')) {
      if (!confirm(`Excluir o check list "${c.titulo}" de ${fmtDate(c.data)}? Essa ação não pode ser desfeita.`)) return;
      clearTimeout(clEspera[c.id]); await clFila;
      try { await api('DELETE', `/api/checklists/${c.id}`); clGuardar(c.id, null); S.tc.cl = null; toast('Check list excluído.'); viewChecklists(); }
      catch (er) { toast(er.message, true); }
    }
  };
}

// ---------- impressão e PDF no modelo da emissora: uma folha para a IDA e outra para a VOLTA
const clFolha = (c, lado) => ({ data: fmtDate(lado === 'ida' ? c.data : c.dataVolta), resp: lado === 'ida' ? c.respIda : c.respVolta });
function clImprimir(c) {
  doPrint(CL_LADOS.map(([k, r], n) => { const f = clFolha(c, k); return `<div class="cl-folha" ${n ? 'style="break-before:page"' : ''}>
    <img class="list-logo" src="${esc(orgLogo())}" alt=""><h1 style="text-align:center">CHECK LIST — ${r.toUpperCase()}</h1><p style="text-align:center"><b>Evento:</b> ${esc(c.titulo)}${c.local ? `<br><b>Local:</b> ${esc(c.local)}` : ''}${f.data ? `<br><b>Data:</b> ${f.data}` : ''}</p>
    <ul>${clValidos(c).map(i => `<li>${i[k] ? '☒' : '☐'} ${esc(clTexto(i))}</li>`).join('')}</ul>
    ${c.obs.trim() ? `<p style="white-space:pre-wrap"><b>Observações:</b> ${esc(c.obs.trim())}</p>` : ''}<p style="margin-top:14mm"><b>Responsável:</b> ${esc(f.resp) || '______________________________'}</p></div>`; }).join(''));
}
async function clPdf(c) {
  toast('Gerando PDF…');
  try { if (!window.jspdf) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'); }
  catch { return toast('Não foi possível carregar o gerador de PDF. Verifique a internet ou use Imprimir → Salvar como PDF.', true); }
  try {
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    doc.setProperties({ title: `Check list ${c.titulo}`, author: (S.org || {}).name || '', creator: 'Redação' });
    clDesenhar(doc, c, await pdfLogo(orgLogo()));
    doc.save(`CHECKLIST ${c.titulo.replace(/[\\/:*?"<>|]+/g, ' ').trim()} - ${fmtDate(c.data).replace(/\//g, '-')}.pdf`);
    toast('PDF baixado.');
  } catch (e) { console.error(e); toast('Erro ao gerar o PDF: ' + e.message, true); }
}
function clDesenhar(doc, c, logo) {
  const cor = /^#[0-9a-fA-F]{6}$/.test((S.org || {}).printColor || '') ? S.org.printColor : '#0b3566';
  const B = [1, 3, 5].map(i => parseInt(cor.slice(i, i + 2), 16)), M = 20, W = 210, FIM = 280;
  const escreve = (t, x, y, tam, estilo = 'normal', corT = [20, 22, 26], opc) => { doc.setFont('helvetica', estilo); doc.setFontSize(tam); doc.setTextColor(...corT); doc.text(t, x, y, opc); };
  const quebra = (t, larg, tam) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(tam); return doc.splitTextToSize(pdfSafe(t), larg); };
  CL_LADOS.forEach(([k, r], n) => {
    if (n) doc.addPage();
    const f = clFolha(c, k);
    if (logo) { const s = Math.min(42 / logo.w, 22 / logo.h); doc.addImage(logo.data, logo.fmt, M, 14, logo.w * s, logo.h * s, undefined, 'FAST'); }
    escreve('CHECK LIST', W / 2, 40, 16, 'bold', B, { align: 'center' });
    escreve(`${r.toUpperCase()}:${f.data ? ' ' + f.data : ''}`, W / 2, 48, 12, 'bold', [20, 22, 26], { align: 'center' });
    let y = 57;
    [`Evento: ${c.titulo}`, c.local ? `Local: ${c.local}` : ''].filter(Boolean).forEach(t => quebra(t, W - 2 * M, 11).forEach(l => { escreve(l, M, y, 11); y += 5.2; }));
    doc.setDrawColor(...B); doc.setLineWidth(0.6); doc.line(M, y - 1, W - M, y - 1); y += 6;
    const itens = clValidos(c);
    itens.forEach(i => {
      const linhas = quebra(clTexto(i), W - 2 * M - 16, 11);
      if (y + linhas.length * 5.2 > FIM) { doc.addPage(); y = 20; }
      doc.setDrawColor(80); doc.setLineWidth(0.35); doc.rect(M + 6, y - 3.6, 4.2, 4.2);
      if (i[k]) { doc.setDrawColor(...B); doc.setLineWidth(0.8); doc.line(M + 6.8, y - 1.6, M + 7.9, y - 0.4); doc.line(M + 7.9, y - 0.4, M + 9.6, y - 3); }
      linhas.forEach(l => { escreve(l, M + 14, y, 11); y += 5.2; });
      y += 1.4;
    });
    if (c.obs.trim()) {
      const obs = quebra(`Observações: ${c.obs.trim()}`, W - 2 * M, 10);
      y += 3; obs.forEach(l => { if (y > FIM) { doc.addPage(); y = 20; } escreve(l, M, y, 10); y += 4.8; });
    }
    if (y + 16 > FIM) { doc.addPage(); y = 20; }
    y += 12;
    escreve('Responsável:', M, y, 11, 'bold');
    if (f.resp) escreve(pdfSafe(f.resp), M + 28, y, 11); else { doc.setDrawColor(80); doc.setLineWidth(0.3); doc.line(M + 28, y + 0.5, M + 110, y + 0.5); }
  });
}
