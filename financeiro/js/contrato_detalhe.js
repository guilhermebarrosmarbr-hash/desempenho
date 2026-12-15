/**
 * financeiro/js/contrato_detalhe.js
 * Módulo 12 — Página de Detalhe do Contrato
 */

const API = '/api/contracts';
const LS_DETALHE_PREFIX = 'bpo_auvo_contract_detail_cache_v1_';
let contratoId = null;
let contratoAtual = null;
let buscaTimer = null;
let statusEquipFiltro = 'ativo';
let recarregandoSegundoPlano = false;

// ── Inicialização ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  contratoId = params.get('id');
  if (!contratoId) { window.location.href = 'contratos.html'; return; }

  document.getElementById('btnEditarContrato').addEventListener('click', () => abrirModal());
  document.getElementById('btnFecharModal').addEventListener('click', fecharModal);
  document.getElementById('btnCancelarModal').addEventListener('click', fecharModal);
  document.getElementById('formContrato').addEventListener('submit', salvarContrato);
  document.getElementById('filtroBusca').addEventListener('input', e => {
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => filtrarUnidades(e.target.value), 300);
  });
  document.getElementById('filtroStatusEquip').addEventListener('change', e => {
    statusEquipFiltro = e.target.value;
    if (contratoAtual) {
      renderizarUnidades(contratoAtual.unidades, document.getElementById('filtroBusca').value);
    }
  });

  carregarDaCacheLocal();
  carregarContrato();
});

// ── Cache local do detalhe ───────────────────────────────────────────────────
function salvarNoCacheLocal(data) {
  try {
    localStorage.setItem(LS_DETALHE_PREFIX + contratoId, JSON.stringify({
      contrato: data.contrato,
      snapMesAnterior: data.snapMesAnterior || null,
      lastSync: data.lastSync || null,
      cacheOrigin: data.cacheOrigin || null,
      salvoEm: new Date().toISOString()
    }));
  } catch (e) { console.warn('Cache local do detalhe indisponível:', e); }
}

function carregarDaCacheLocal() {
  try {
    const raw = localStorage.getItem(LS_DETALHE_PREFIX + contratoId);
    if (!raw) return false;
    const cache = JSON.parse(raw);
    if (!cache.contrato) return false;
    contratoAtual = cache.contrato;
    renderizarContrato(cache.contrato, cache.snapMesAnterior);
    return true;
  } catch (e) { console.warn('Falha ao ler cache local do detalhe:', e); return false; }
}

// ── Carregar Contrato ─────────────────────────────────────────────────────────
async function carregarContrato({ silencioso = false } = {}) {
  const temContratoNaTela = !!contratoAtual;
  if (!temContratoNaTela) {
    document.getElementById('loadingState').style.display = '';
    document.getElementById('conteudo').style.display = 'none';
  }
  if (silencioso && recarregandoSegundoPlano) return;
  if (silencioso) recarregandoSegundoPlano = true;

  try {
    const r = await fetch(`${API}?action=contrato&id=${contratoId}`);
    const data = await r.json();
    if (!data.success) throw new Error(data.error || 'Erro desconhecido');

    contratoAtual = data.contrato;
    salvarNoCacheLocal(data);
    renderizarContrato(data.contrato, data.snapMesAnterior);
    if (data.cacheOrigin === 'supabase' && !silencioso) agendarAtualizacaoEmSegundoPlano();
  } catch (err) {
    if (!temContratoNaTela) {
      document.getElementById('loadingState').innerHTML =
        `<div style="font-size:1.5rem;margin-bottom:12px;">❌</div>
         <p style="color:#f87171;">Erro: ${err.message}</p>
         <a href="contratos.html" class="btn btn-secondary" style="margin-top:16px;">← Voltar</a>`;
    }
  } finally {
    if (silencioso) recarregandoSegundoPlano = false;
  }
}

let pollTimerDetalhe = null;
async function iniciarSyncEmSegundoPlano() {
  try {
    await fetch(`${API}?action=sync_background`, { method: 'POST' });
  } catch { /* polling decide */ }
}

function agendarAtualizacaoEmSegundoPlano() {
  iniciarSyncEmSegundoPlano();
  let tentativas = 0;
  const verificar = async () => {
    try {
      const r = await fetch(`${API}?action=status`);
      const s = await r.json();
      if (!s.isSyncing && tentativas > 0) {
        clearInterval(pollTimerDetalhe); pollTimerDetalhe = null;
        await carregarContrato({ silencioso: true });
        return;
      }
    } catch { /* tenta de novo */ }
    if (++tentativas >= 24) { clearInterval(pollTimerDetalhe); pollTimerDetalhe = null; }
  };
  if (!pollTimerDetalhe) pollTimerDetalhe = setInterval(verificar, 5000);
  verificar();
}

// ── Renderizar ────────────────────────────────────────────────────────────────
function renderizarContrato(c, snap) {
  document.getElementById('tituloContrato').textContent = c.nome;
  document.getElementById('subtituloContrato').textContent =
    (c.referencia ? `${c.referencia} · ` : '') + 'Módulo 12 — Contratos';

  // Alerta situação inferida
  if (c.situacaoInferida) {
    document.getElementById('alertaSituacao').style.display = '';
  }

  // Resumo
  const equipTotalGeral = c.unidades.reduce((s, u) => s + u.equipamentos.length, 0);
  const equipTotal = c.unidades.reduce((s, u) => s + u.equipamentos.filter(eq => eq.ativo).length, 0);
  const varMaquinas = snap
    ? equipTotal - (snap.total_equipamentos || 0)
    : null;
  const varLabel = varMaquinas === null ? 'Sem histórico'
    : varMaquinas === 0 ? '= igual ao mês anterior'
    : varMaquinas > 0 ? `+${varMaquinas} vs. mês anterior`
    : `${varMaquinas} vs. mês anterior`;
  const varColor = varMaquinas === null || varMaquinas === 0 ? '#94a3b8'
    : varMaquinas > 0 ? '#34d399' : '#f87171';

  document.getElementById('resumoGrid').innerHTML = `
    <div class="resumo-item">
      <div class="resumo-label">Situação</div>
      <div class="resumo-valor">${badgeSituacao(c.situacao)}${c.situacaoInferida ? ' <span style="font-size:0.7rem;color:#94a3b8;">(auto)</span>' : ''}</div>
    </div>
    <div class="resumo-item">
      <div class="resumo-label">Unidades / Locais</div>
      <div class="resumo-valor">${c.totalUnidades} <span style="font-size:0.8rem;color:#94a3b8;">(${c.unidadesAtivas} ativas)</span></div>
    </div>
    <div class="resumo-item">
      <div class="resumo-label">Equipamentos Ativos</div>
      <div class="resumo-valor">${equipTotal} <span style="font-size:0.78rem;color:var(--text-muted);">(${equipTotalGeral} total)</span> <span style="font-size:0.78rem;color:${varColor};">${varLabel}</span></div>
    </div>
    ${c.maquinasContratadas ? `
    <div class="resumo-item" style="border-left:4px solid ${equipTotal === c.maquinasContratadas ? '#34d399' : '#f59e0b'}">
      <div class="resumo-label">Contratado vs. Encontrado</div>
      <div class="resumo-valor">${c.maquinasContratadas} prev. / ${equipTotal} atual</div>
    </div>` : ''}
    ${c.responsavel ? `
    <div class="resumo-item">
      <div class="resumo-label">Responsável</div>
      <div class="resumo-valor" style="font-size:0.9rem;">${esc(c.responsavel)}</div>
    </div>` : ''}
    ${c.referencia ? `
    <div class="resumo-item">
      <div class="resumo-label">Referência</div>
      <div class="resumo-valor" style="font-size:0.9rem;">${esc(c.referencia)}</div>
    </div>` : ''}
    ${c.dataInicio || c.dataFim ? `
    <div class="resumo-item">
      <div class="resumo-label">Vigência</div>
      <div class="resumo-valor" style="font-size:0.85rem;">${c.dataInicio || '?'} → ${c.dataFim || 'em aberto'}</div>
    </div>` : ''}
    ${c.tipoContrato ? `
    <div class="resumo-item">
      <div class="resumo-label">Tipo de Contrato</div>
      <div class="resumo-valor" style="font-size:0.95rem;"><span class="${c.tipoContrato === 'B2G' ? 'badge-b2g' : 'badge-b2b'}">${c.tipoContrato}</span></div>
    </div>` : ''}
    ${c.valorPorEquipamento !== null && c.valorPorEquipamento !== undefined ? `
    <div class="resumo-item">
      <div class="resumo-label">Valor por Equipamento (padrão)</div>
      <div class="resumo-valor" style="font-size:0.95rem;">R$ ${fmt(c.valorPorEquipamento)}</div>
    </div>` : ''}
    ${(() => {
      // Soma do "Valor Total" de todas as unidades/localidades
      const somaUnidades = c.unidades.reduce((s, u) => s + (u.valorTotalLocalidade ?? u.subtotal ?? 0), 0);
      const incompleto = c.unidades.some(u => u.subtotalIncompleto);
      return `
    <div class="resumo-item" style="border-left:4px solid #34d399;">
      <div class="resumo-label">Valor Total das Unidades</div>
      <div class="resumo-valor" style="font-size:1rem;color:#34d399;">R$ ${fmt(somaUnidades)}${incompleto ? ' <span style="font-size:0.72rem;color:#f59e0b;">+ pendentes</span>' : ''}</div>
      <div style="font-size:0.72rem;color:var(--text-muted);margin-top:2px;">Soma do valor total de todas as unidades</div>
    </div>`;
    })()}
    ${c.observacoes ? `
    <div class="resumo-item" style="grid-column: 1 / -1;">
      <div class="resumo-label">Observações</div>
      <div style="font-size:0.85rem;color:var(--text-secondary);margin-top:4px;">${esc(c.observacoes)}</div>
    </div>` : ''}
  `;

  document.getElementById('lblUnidades').textContent = `${c.totalUnidades} Unidade${c.totalUnidades !== 1 ? 's' : ''}`;

  // Renderiza unidades
  renderizarUnidades(c.unidades);

  // Total do contrato
  renderizarTotalContrato(c);

  document.getElementById('loadingState').style.display = 'none';
  document.getElementById('conteudo').style.display = '';
}

// ── Renderizar Unidades ───────────────────────────────────────────────────────
function renderizarUnidades(unidades, filtro = '') {
  const container = document.getElementById('listaUnidades');
  container.innerHTML = '';

  const q = filtro.toLowerCase();
  let visiveis = 0;

  unidades.forEach((u, idx) => {
    const equipsFiltrados = u.equipamentos.filter(eq => {
      if (statusEquipFiltro === 'ativo') return eq.ativo;
      if (statusEquipFiltro === 'inativo') return !eq.ativo;
      return true;
    });

    // Filtro busca: unidade ou algum equipamento
    if (q) {
      const matchUnidade = u.nome.toLowerCase().includes(q) || (u.endereco || '').toLowerCase().includes(q);
      const matchEquip = equipsFiltrados.some(eq =>
        eq.nome.toLowerCase().includes(q) || (eq.identificacao || '').toLowerCase().includes(q)
      );
      if (!matchUnidade && !matchEquip) return;
    }
    visiveis++;

    const totalEquipsAtivos = u.equipamentos.filter(eq => eq.ativo).length;
    const totalEquipsUnidade = equipsFiltrados.length;
    const labelEquips = statusEquipFiltro === 'ativo'
      ? `${totalEquipsAtivos} ativos (${u.equipamentos.length} total)`
      : `${totalEquipsUnidade} equip.`;

    // Coluna "Valor total" da localidade: qtd. de equipamentos ativos incluídos ×
    // valor por equipamento (individual prevalece; senão, o valor do contrato).
    const qtdValor = u.equipAtivosIncluidos ?? totalEquipsAtivos;
    const valorContrato = contratoAtual?.valorPorEquipamento;
    const temValorContrato = valorContrato !== null && valorContrato !== undefined;
    const totalLocalidade = u.valorTotalLocalidade ?? u.subtotal ?? 0;
    let valorTotalHTML;
    if (u.subtotalIncompleto) {
      valorTotalHTML = temValorContrato && totalLocalidade > 0
        ? `<div class="unidade-col-valor" style="color:#f59e0b;">R$ ${fmt(totalLocalidade)} <span style="font-size:0.72rem;font-weight:600;">+ pendentes</span></div>
           <div class="unidade-col-sub">${u.equipSemValor || 0} sem valor</div>`
        : `<div class="unidade-col-valor" style="color:#f59e0b;">Incompleto</div>
           <div class="unidade-col-sub">sem valor por equipamento no contrato</div>`;
    } else if (qtdValor === 0) {
      valorTotalHTML = `<div class="unidade-col-valor">R$ 0,00</div>
           <div class="unidade-col-sub">nenhum equipamento ativo incluído</div>`;
    } else if ((u.equipComValorPadrao || 0) > 0 && (u.equipComValorIndividual || 0) === 0 && temValorContrato) {
      // Todos pelo valor do contrato → mostra a fórmula (qtd × valor/equip.)
      valorTotalHTML = `<div class="unidade-col-valor" style="color:#34d399;">R$ ${fmt(totalLocalidade)}</div>
           <div class="unidade-col-sub">${qtdValor} × R$ ${fmt(valorContrato)}</div>`;
    } else if ((u.equipComValorIndividual || 0) > 0) {
      valorTotalHTML = `<div class="unidade-col-valor" style="color:#34d399;">R$ ${fmt(totalLocalidade)}</div>
           <div class="unidade-col-sub">${u.equipComValorIndividual} c/ valor individual${(u.equipComValorPadrao || 0) > 0 ? ` · ${u.equipComValorPadrao} pelo contrato` : ''}</div>`;
    } else {
      valorTotalHTML = `<div class="unidade-col-valor" style="color:#34d399;">R$ ${fmt(totalLocalidade)}</div>`;
    }

    const div = document.createElement('div');
    div.className = 'unidade-row';
    div.dataset.idx = idx;

    div.innerHTML = `
      <div class="unidade-header" data-idx="${idx}">
        <button class="btn-expand" id="btnExp-${idx}" title="Expandir equipamentos">▶</button>
        <div style="flex: 1; min-width: 0;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span class="unidade-nome">${esc(u.nome)}</span>
            ${u.ativo ? '' : '<span class="badge-inativo">Inativa</span>'}
          </div>
          ${u.endereco ? `<div class="unidade-end">📍 ${esc(u.endereco)}</div>` : ''}
        </div>
        <div class="unidade-colunas">
          <div class="unidade-col">
            <div class="unidade-col-label">Equipamentos</div>
            <div class="unidade-col-valor" style="font-size:0.85rem;">${labelEquips}</div>
          </div>
          <div class="unidade-col">
            <div class="unidade-col-label">Valor Total</div>
            ${valorTotalHTML}
          </div>
          <a href="${u.auvoUrl}" target="_blank" rel="noopener" class="link-auvo" title="Abrir cadastro na Auvo" onclick="event.stopPropagation()">
            🔗 Auvo
          </a>
        </div>
      </div>
      <div id="equips-${idx}" style="display:none;">
        ${renderizarEquipamentos(equipsFiltrados, idx)}
      </div>
    `;

    // Expandir via botão seta (somente botão, não o link)
    div.querySelector('.unidade-header').addEventListener('click', (e) => {
      if (e.target.closest('a')) return; // não abre se clicou no link Auvo
      toggleEquips(idx);
    });

    container.appendChild(div);
  });

  if (visiveis === 0) {
    container.innerHTML = `<div class="empty-state"><p>Nenhuma unidade encontrada para "${esc(filtro)}".</p></div>`;
  }
}

function toggleEquips(idx) {
  const painel = document.getElementById(`equips-${idx}`);
  const btn = document.getElementById(`btnExp-${idx}`);
  const aberto = painel.style.display !== 'none';
  painel.style.display = aberto ? 'none' : '';
  btn.textContent = aberto ? '▶' : '▼';
  btn.classList.toggle('open', !aberto);
}

// ── Renderizar Equipamentos ───────────────────────────────────────────────────
function renderizarEquipamentos(equips, unidadeIdx) {
  if (!equips.length) {
    return `<div style="padding:20px 24px;color:var(--text-muted);font-size:0.85rem;">Nenhum equipamento cadastrado nesta unidade.</div>`;
  }

  const linhas = equips.map((eq, eqIdx) => {
    const valorAtual = eq.valor !== undefined && eq.valor !== null
      ? eq.valor.toFixed(2)
      : '';
    const tagStatus = eq.valorPendente
      ? `<span class="tag-pendente">⚠ Valor pendente</span>`
      : (eq.incluidoContrato === false ? `<span class="tag-nao-incluido">Não incluído</span>`
        : (eq.valorPadrao ? `<span class="tag-padrao">Valor padrão do contrato</span>` : ''));

    return `
      <tr>
        <td>
          <div style="font-weight:600;color:#fff;">${esc(eq.nome)}</div>
          ${eq.identificacao ? `<div style="font-size:0.76rem;color:var(--text-muted);">S/N: ${esc(eq.identificacao)}</div>` : ''}
        </td>
        <td>${eq.ativo ? '<span class="badge-ativo">Ativo</span>' : '<span class="badge-inativo">Inativo</span>'}</td>
        <td>
          <div class="valor-cell">
            <input type="number" class="input-valor" id="val-${unidadeIdx}-${eqIdx}"
              value="${valorAtual}" placeholder="Não informado" min="0" step="0.01"
              data-grupo="${contratoId}" data-equip="${eq.auvoId}">
            <button class="btn-save-valor" onclick="salvarValorEquip('${unidadeIdx}','${eqIdx}','${eq.auvoId}')">✓</button>
          </div>
          ${tagStatus}
        </td>
        <td>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:0.82rem;">
            <input type="checkbox" id="chk-${unidadeIdx}-${eqIdx}" ${eq.incluidoContrato !== false ? 'checked' : ''}
              onchange="salvarInclusaoEquip('${unidadeIdx}','${eqIdx}','${eq.auvoId}',this.checked)">
            Incluído
          </label>
        </td>
      </tr>`;
  }).join('');

  const subtotalTexto = (() => {
    const unidade = contratoAtual?.unidades?.[unidadeIdx];
    if (!unidade) return 'Calculando...';
    if (unidade.subtotalIncompleto) return '<span style="color:#f59e0b;">Total incompleto — valores pendentes</span>';
    return `Subtotal: <strong>R$ ${fmt(unidade.subtotal)}</strong>`;
  })();

  return `
    <table class="table-equips">
      <thead><tr>
        <th>Equipamento</th>
        <th>Status</th>
        <th>Valor no Contrato (R$)</th>
        <th>Inclusão</th>
      </tr></thead>
      <tbody>${linhas}</tbody>
      <tfoot><tr>
        <td colspan="2"></td>
        <td colspan="2" style="text-align:right;">${subtotalTexto}</td>
      </tr></tfoot>
    </table>`;
}

// ── Salvar Valor de Equipamento ───────────────────────────────────────────────
async function salvarValorEquip(uIdx, eIdx, auvoEquipId) {
  const input = document.getElementById(`val-${uIdx}-${eIdx}`);
  const valor = input.value.trim();
  const btn = input.nextElementSibling;
  btn.disabled = true;
  btn.textContent = '...';
  try {
    const r = await fetch(`${API}?action=save_equip_value`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auvoGroupId: contratoId,
        auvoEquipId,
        valor: valor === '' ? null : parseFloat(valor),
        incluidoContrato: document.getElementById(`chk-${uIdx}-${eIdx}`)?.checked !== false
      })
    });
    const data = await r.json();
    if (!data.success) throw new Error(data.error);
    btn.textContent = '✓';
    btn.style.background = '#059669';
    setTimeout(() => { btn.style.background = ''; btn.textContent = '✓'; }, 1500);
    // Atualiza subtotal local
    if (contratoAtual?.unidades?.[uIdx]) {
      await carregarContrato(); // recarrega para recalcular totais
    }
  } catch (err) {
    alert('Erro ao salvar: ' + err.message);
    btn.textContent = '✓';
  } finally {
    btn.disabled = false;
  }
}

async function salvarInclusaoEquip(uIdx, eIdx, auvoEquipId, incluido) {
  const input = document.getElementById(`val-${uIdx}-${eIdx}`);
  try {
    await fetch(`${API}?action=save_equip_value`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auvoGroupId: contratoId,
        auvoEquipId,
        valor: input?.value ? parseFloat(input.value) : null,
        incluidoContrato: incluido
      })
    });
  } catch { /* silencioso */ }
}

// ── Total do Contrato ─────────────────────────────────────────────────────────
function renderizarTotalContrato(c) {
  let total = 0;
  let incompleto = false;
  c.unidades.forEach(u => {
    if (u.subtotalIncompleto) incompleto = true;
    else total += u.subtotal || 0;
  });

  const el = document.getElementById('totalContratoValor');
  if (incompleto) {
    el.innerHTML = `<span style="color:#f59e0b;">R$ ${fmt(total)} + valores pendentes</span>`;
  } else {
    el.textContent = `R$ ${fmt(total)}`;
  }
}

// ── Filtro Busca ──────────────────────────────────────────────────────────────
function filtrarUnidades(q) {
  if (!contratoAtual) return;
  renderizarUnidades(contratoAtual.unidades, q);
}

// ── Modal Editar Contrato ─────────────────────────────────────────────────────
function abrirModal() {
  if (!contratoAtual) return;
  const c = contratoAtual;
  document.getElementById('contratoAuvoId').value = c.auvoId;
  document.getElementById('cNome').value = c.nome || '';
  document.getElementById('cReferencia').value = c.referencia || '';
  document.getElementById('cResponsavel').value = c.responsavel || '';
  document.getElementById('cDataInicio').value = c.dataInicio || '';
  document.getElementById('cDataFim').value = c.dataFim || '';
  document.getElementById('cSituacao').value = c.situacaoManual || '';
  document.getElementById('cMaquinas').value = c.maquinasContratadas || '';
  document.getElementById('cTipoContrato').value = c.tipoContrato || '';
  document.getElementById('cValorEquip').value =
    c.valorPorEquipamento !== null && c.valorPorEquipamento !== undefined ? c.valorPorEquipamento : '';
  document.getElementById('cObs').value = c.observacoes || '';
  document.getElementById('modalContrato').style.display = 'flex';
}

function fecharModal() {
  document.getElementById('modalContrato').style.display = 'none';
}

async function salvarContrato(e) {
  e.preventDefault();
  const btn = e.submitter;
  if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }
  try {
    const r = await fetch(`${API}?action=save_contract`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auvoId: document.getElementById('contratoAuvoId').value,
        nomeExibicao: document.getElementById('cNome').value,
        referencia: document.getElementById('cReferencia').value,
        responsavel: document.getElementById('cResponsavel').value,
        dataInicio: document.getElementById('cDataInicio').value || null,
        dataFim: document.getElementById('cDataFim').value || null,
        situacaoManual: document.getElementById('cSituacao').value || null,
        maquinasContratadas: document.getElementById('cMaquinas').value || null,
        tipoContrato: document.getElementById('cTipoContrato').value || null,
        valorPorEquipamento: document.getElementById('cValorEquip').value || null,
        observacoes: document.getElementById('cObs').value
      })
    });
    const data = await r.json();
    if (!data.success) throw new Error(data.error || 'Falha ao salvar.');
    fecharModal();
    await carregarContrato();
  } catch (err) {
    alert('Erro: ' + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Salvar'; }
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function badgeSituacao(sit) {
  const map = { ativo: 'badge-ativo', inativo: 'badge-inativo', a_revisar: 'badge-revisar' };
  const label = { ativo: 'Ativo', inativo: 'Inativo', a_revisar: 'A revisar' };
  return `<span class="${map[sit] || 'badge-inativo'}">${label[sit] || sit}</span>`;
}
function fmt(n) { return Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function esc(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
