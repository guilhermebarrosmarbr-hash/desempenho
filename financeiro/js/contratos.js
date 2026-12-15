/**
 * financeiro/js/contratos.js
 * Módulo 12 — Lista de Contratos (dashboard principal)
 */

const API = '/api/contracts';
const LS_LISTA = 'bpo_auvo_contracts_list_cache_v1';
const LS_LISTA_SYNC = 'bpo_auvo_contracts_list_last_sync_v1';
let statusFiltro = 'ativo';
let buscaTexto = '';
let syncTimer = null;
let sincronizandoLista = false;
let ultimaListaCache = null;

// ── Inicialização ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.filter-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      statusFiltro = btn.dataset.status;
      carregarContratos();
    });
  });

  document.getElementById('filtroBusca').addEventListener('input', e => {
    buscaTexto = e.target.value;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(carregarContratos, 350);
  });

  document.getElementById('btnSync').addEventListener('click', sincronizar);
  carregarDaCacheLocal();
  carregarContratos();

  // Modal
  document.getElementById('btnFecharModal').addEventListener('click', fecharModal);
  document.getElementById('btnCancelarModal').addEventListener('click', fecharModal);
  document.getElementById('formContrato').addEventListener('submit', salvarContrato);
});

// ── Cache local (exibição imediata, como no Módulo 11) ────────────────────────
function salvarListaCache(data) {
  try {
    localStorage.setItem(LS_LISTA, JSON.stringify({
      contratos: data.contratos || [],
      kpis: data.kpis || {},
      lastSync: data.lastSync || null,
      cacheOrigin: data.cacheOrigin || null,
      persisted: !!data.persisted,
      salvoEm: new Date().toISOString()
    }));
    if (data.lastSync) localStorage.setItem(LS_LISTA_SYNC, JSON.stringify(data.lastSync));
  } catch (e) { console.warn('Cache local da lista indisponível:', e); }
}

function carregarDaCacheLocal() {
  try {
    const raw = localStorage.getItem(LS_LISTA);
    if (!raw) return false;
    const cache = JSON.parse(raw);
    if (!Array.isArray(cache.contratos) || !cache.contratos.length) return false;
    ultimaListaCache = cache;
    atualizarKPIs(cache.kpis || {});
    atualizarBannerSync(cache.lastSync, cache.cacheOrigin);
    renderizarTabela(filtrarLocal(cache.contratos));
    return true;
  } catch (e) { console.warn('Falha ao ler cache local da lista:', e); return false; }
}

function filtrarLocal(contratos) {
  return (contratos || []).filter(c => {
    const matchStatus = statusFiltro === 'todos' || c.situacao === statusFiltro;
    const q = buscaTexto.toLowerCase();
    const matchQ = !q || c.nome.toLowerCase().includes(q)
      || (c.referencia && c.referencia.toLowerCase().includes(q))
      || (c.tipoContrato && c.tipoContrato.toLowerCase().includes(q));
    return matchStatus && matchQ;
  });
}

// ── Carregar lista ────────────────────────────────────────────────────────────
async function carregarContratos() {
  if (sincronizandoLista) return;
  sincronizandoLista = true;
  const temCache = !!ultimaListaCache || (() => {
    try { return !!localStorage.getItem(LS_LISTA); } catch { return false; }
  })();
  if (!temCache) { mostrar('loadingState'); esconder('tabelaWrapper'); esconder('emptyState'); }

  try {
    const params = new URLSearchParams({ status: statusFiltro, q: buscaTexto });
    const r = await fetch(`${API}?${params}`);
    const data = await r.json();
    if (!data.success) throw new Error(data.error || 'Erro desconhecido');

    salvarListaCache(data);
    atualizarKPIs(data.kpis || {});
    atualizarBannerSync(data.lastSync, data.cacheOrigin);
    renderizarTabela(data.contratos || []);
    if (data.cacheOrigin === 'supabase') agendarAtualizacaoEmSegundoPlano();
  } catch (err) {
    if (!temCache) {
      mostrar('emptyState');
      document.querySelector('#emptyState p').textContent = 'Erro ao carregar: ' + err.message;
      esconder('loadingState');
    }
  } finally {
    sincronizandoLista = false;
  }
}

// ── Atualização em segundo plano quando a resposta veio do cache persistido ──
let pollTimer = null;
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
        clearInterval(pollTimer); pollTimer = null;
        await carregarContratos();
        return;
      }
    } catch { /* tenta de novo */ }
    if (++tentativas >= 24) { clearInterval(pollTimer); pollTimer = null; }
  };
  if (!pollTimer) pollTimer = setInterval(verificar, 5000);
  verificar();
}

// ── KPIs ──────────────────────────────────────────────────────────────────────
function atualizarKPIs(kpis) {
  setText('kpiAtivos', kpis.contratosAtivos ?? '—');
  setText('kpiUnidades', kpis.unidadesAtivas ?? '—');
  setText('kpiMaquinas', kpis.maquinasAtendimento ?? '—');
  setText('kpiTotal', kpis.totalContratos ?? '—');
}

// ── Banner Sync ───────────────────────────────────────────────────────────────
function atualizarBannerSync(lastSync, cacheOrigin) {
  const el = document.getElementById('infoUltimaSync');
  if (!lastSync?.timestamp) { el.textContent = 'Nunca sincronizado'; return; }
  const dt = new Date(lastSync.timestamp);
  const dur = lastSync.duracaoMs ? ` · ${(lastSync.duracaoMs / 1000).toFixed(1)}s` : '';
  const origem = cacheOrigin === 'supabase' ? ' · dados salvos (atualizando em segundo plano)' : '';
  el.textContent = `Última: ${dt.toLocaleString('pt-BR')} · ${lastSync.grupos ?? '?'} grupos · ${lastSync.equipamentos ?? '?'} equipamentos${dur}${origem}`;
}

// ── Renderizar Tabela ─────────────────────────────────────────────────────────
function renderizarTabela(contratos) {
  esconder('loadingState');
  if (!contratos.length) { mostrar('emptyState'); return; }

  const tbody = document.getElementById('tbodyContratos');
  tbody.innerHTML = '';

  contratos.forEach(c => {
    const tr = document.createElement('tr');
    if (!c.hasLocalData) tr.classList.add('sem-dados');

    const badgeSit = badgeSituacao(c.situacao);
    const inferido = c.situacaoInferida ? ' <span style="font-size:0.68rem;color:#94a3b8;">(auto)</span>' : '';
    const pendencia = !c.hasLocalData ? '<span class="pendencia-dot"></span>Sem dados locais' : '';
    const refText = c.referencia || '<span style="color:var(--text-muted);">—</span>';
    const tipoBadge = c.tipoContrato
      ? `<span class="${c.tipoContrato === 'B2G' ? 'badge-b2g' : 'badge-b2b'}">${c.tipoContrato}</span>`
      : '<span style="color:var(--text-muted);">—</span>';
    const valorEquip = c.valorPorEquipamento !== null && c.valorPorEquipamento !== undefined
      ? `R$ ${Number(c.valorPorEquipamento).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : '<span style="color:var(--text-muted);">—</span>';
    const valorTotalFmt = Number(c.valorTotal || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const valorTotal = c.temValor
      ? `<strong style="color:#34d399;">R$ ${valorTotalFmt}</strong>${c.valorTotalIncompleto ? ' <span style="color:#f59e0b;font-size:0.72rem;font-weight:600;">+ pendentes</span>' : ''}`
      : '<span style="color:#f59e0b;font-size:0.8rem;">Incompleto</span>';
    const diff = c.maquinasContratadas
      ? ` <span style="color:${c.totalEquipamentos === c.maquinasContratadas ? '#34d399' : '#f59e0b'};font-size:0.75rem;">(prev. ${c.maquinasContratadas})</span>`
      : '';
    const totalGeralInfo = (c.totalEquipamentosGeral !== undefined && c.totalEquipamentosGeral !== c.totalEquipamentos)
      ? ` <span style="color:var(--text-muted);font-size:0.75rem;">(${c.totalEquipamentosGeral} total)</span>`
      : '';

    tr.innerHTML = `
      <td>
        <div style="font-weight:700;color:#fff;">${esc(c.nome)}</div>
        <div style="font-size:0.75rem;color:var(--text-muted);">ID Auvo: ${c.auvoId}</div>
      </td>
      <td>${refText}</td>
      <td>${tipoBadge}</td>
      <td>${badgeSit}${inferido}</td>
      <td style="text-align:center;">${c.totalUnidades} <span style="color:var(--text-muted);font-size:0.78rem;">(${c.unidadesAtivas} ativas)</span></td>
      <td style="text-align:center;"><strong>${c.totalEquipamentos}</strong> ativos${totalGeralInfo}${diff}</td>
      <td style="text-align:center;">${c.maquinasContratadas ?? '<span style="color:var(--text-muted);">—</span>'}</td>
      <td style="text-align:center;">${valorEquip}</td>
      <td style="text-align:center;">${valorTotal}</td>
      <td>${pendencia} <button type="button" class="btn btn-secondary btn-sm btn-editar" data-id="${c.auvoId}" title="Editar dados do contrato" style="margin-left:6px;padding:3px 9px;font-size:0.75rem;">✏️ Editar</button></td>
    `;

    // Clique na linha: vai para a página de detalhe
    tr.addEventListener('click', (e) => {
      // Permite clicar no botão editar sem abrir detalhe
      if (e.target.closest('.btn-editar')) return;
      window.location.href = `contrato_detalhe.html?id=${c.auvoId}`;
    });

    tbody.appendChild(tr);
  });

  // Botões de editar (dentro da linha) → abre o modal sem navegar ao detalhe
  tbody.querySelectorAll('.btn-editar').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const contrato = contratos.find(x => String(x.auvoId) === btn.dataset.id);
      if (contrato) abrirModal(contrato);
    });
  });

  mostrar('tabelaWrapper');
}

// ── Sincronizar ───────────────────────────────────────────────────────────────
async function sincronizar() {
  const btn = document.getElementById('btnSync');
  btn.classList.add('spinning');
  document.getElementById('syncText').textContent = 'Sincronizando...';
  btn.disabled = true;

  try {
    const r = await fetch(API + '?action=sync', { method: 'POST' });
    const data = await r.json();
    if (!data.success) throw new Error(data.error);
    salvarListaCache(data);
    atualizarBannerSync(data, data.cacheOrigin);
    if (Array.isArray(data.contratos)) {
      atualizarKPIs(data.kpis || {});
      const filtrados = data.contratos.filter(c => {
        const matchStatus = statusFiltro === 'todos' || c.situacao === statusFiltro;
        const q = buscaTexto.toLowerCase();
        const matchQ = !q || c.nome.toLowerCase().includes(q) || (c.referencia && c.referencia.toLowerCase().includes(q))
          || (c.tipoContrato && c.tipoContrato.toLowerCase().includes(q));
        return matchStatus && matchQ;
      });
      renderizarTabela(filtrados);
    } else {
      await carregarContratos();
    }
  } catch (err) {
    alert('Erro na sincronização: ' + err.message);
  } finally {
    btn.classList.remove('spinning');
    document.getElementById('syncText').textContent = 'Atualizar agora';
    btn.disabled = false;
  }
}

// ── Modal Editar ──────────────────────────────────────────────────────────────
function abrirModal(contrato) {
  document.getElementById('contratoAuvoId').value = contrato.auvoId;
  document.getElementById('cNome').value = contrato.nome || '';
  document.getElementById('cReferencia').value = contrato.referencia || '';
  document.getElementById('cResponsavel').value = contrato.responsavel || '';
  document.getElementById('cDataInicio').value = contrato.dataInicio || '';
  document.getElementById('cDataFim').value = contrato.dataFim || '';
  document.getElementById('cSituacao').value = contrato.situacaoManual || '';
  document.getElementById('cMaquinas').value = contrato.maquinasContratadas || '';
  document.getElementById('cTipoContrato').value = contrato.tipoContrato || '';
  document.getElementById('cValorEquip').value =
    contrato.valorPorEquipamento !== null && contrato.valorPorEquipamento !== undefined ? contrato.valorPorEquipamento : '';
  document.getElementById('cObs').value = contrato.observacoes || '';
  document.getElementById('modalContrato').style.display = 'flex';
}

function fecharModal() {
  document.getElementById('modalContrato').style.display = 'none';
}

async function salvarContrato(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSalvarContrato');
  btn.disabled = true;
  btn.textContent = 'Salvando...';
  try {
    const r = await fetch(API + '?action=save_contract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    await carregarContratos();
  } catch (err) {
    alert('Erro: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar';
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function badgeSituacao(sit) {
  const map = { ativo: 'badge-ativo', inativo: 'badge-inativo', a_revisar: 'badge-revisar' };
  const label = { ativo: 'Ativo', inativo: 'Inativo', a_revisar: 'A revisar' };
  return `<span class="${map[sit] || 'badge-inativo'}">${label[sit] || sit}</span>`;
}
function esc(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function mostrar(id) { const el = document.getElementById(id); if (el) el.style.display = ''; }
function esconder(id) { const el = document.getElementById(id); if (el) el.style.display = 'none'; }
function setText(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }
