// ==============================================================================
// inadimplencia.js — Lógica do Módulo 09 (Controle de Inadimplência)
// BPO Financeiro Mar Brasil
// ==============================================================================

// Utilitários de metadados fiscais (compatibilidade com schemas sem coluna tax_details dedicada)
window.BpoFiscalUtils = window.BpoFiscalUtils || {
    extrairTaxDetails: function(doc) {
        if (!doc) return null;
        if (doc.tax_details && typeof doc.tax_details === 'object') {
            return doc.tax_details;
        }
        if (doc.description && typeof doc.description === 'string') {
            const match = doc.description.match(/<!--bpo_tax_details:(.*?)-->/);
            if (match) {
                try {
                    return JSON.parse(match[1]);
                } catch (e) {}
            }
        }
        return null;
    },
    limparDescricao: function(rawDesc) {
        if (!rawDesc) return '';
        return rawDesc.replace(/\s*<!--bpo_tax_details:.*?-->/g, '').trim();
    },
    anexarTaxDetailsNaDescricao: function(descricaoLimpa, taxDetails) {
        const limpa = window.BpoFiscalUtils.limparDescricao(descricaoLimpa);
        if (!taxDetails) return limpa;
        const serialized = JSON.stringify(taxDetails);
        return limpa ? `${limpa}\n<!--bpo_tax_details:${serialized}-->` : `<!--bpo_tax_details:${serialized}-->`;
    },
    serializarTaxDetails: function(rawDesc, taxDetails) {
        const limpa = window.BpoFiscalUtils.limparDescricao(rawDesc);
        if (!taxDetails) return limpa;
        const serialized = JSON.stringify(taxDetails);
        return limpa ? `${limpa}\n<!--bpo_tax_details:${serialized}-->` : `<!--bpo_tax_details:${serialized}-->`;
    },
    calcularFaturamentoTotalDoc: function(doc, taxDetails) {
        const bCents = window.BpoMoney.toCents(doc.gross_amount);
        const td = taxDetails || doc.tax_details || window.BpoFiscalUtils.extrairTaxDetails(doc);
        const dCents = (td && td.desconto)
            ? window.BpoMoney.toCents(td.desconto)
            : (doc.discounts ? window.BpoMoney.toCents(doc.discounts) : 0n);
        const eCents = (td && td.extras)
            ? window.BpoMoney.toCents(td.extras)
            : 0n;
        const iptuCents = (td && td.iptu_valor)
            ? window.BpoMoney.toCents(td.iptu_valor)
            : 0n;
        const totalBruto = bCents + eCents + iptuCents;
        return totalBruto > dCents ? (totalBruto - dCents) : 0n;
    }
};

(function() {
    let empresas = [];
    let empresaAtivaId = 'all'; // Padrão: "Todas as empresas"
    let companiesMap = new Map();
    let contratosMap = new Map();
    let billingDocs = [];
    let manualDelinquencies = [];
    let receiptsByDocMap = new Map();

    // Elementos DOM principais
    const selectEmpresa = document.getElementById('selectEmpresa');
    const containerTabelasEmpresas = document.getElementById('containerTabelasEmpresas');
    const estadoVazioGeral = document.getElementById('estadoVazioGeral');
    const loadingIndicator = document.getElementById('loadingIndicator');

    // Cards de Métricas
    const valInadimplenciaTotal = document.getElementById('valInadimplenciaTotal');
    const cardEmpresa1 = document.getElementById('cardEmpresa1');
    const lblCardEmpresa1 = document.getElementById('lblCardEmpresa1');
    const valCardEmpresa1 = document.getElementById('valCardEmpresa1');
    const cardEmpresa2 = document.getElementById('cardEmpresa2');
    const lblCardEmpresa2 = document.getElementById('lblCardEmpresa2');
    const valCardEmpresa2 = document.getElementById('valCardEmpresa2');
    const cardEmpresa3 = document.getElementById('cardEmpresa3');
    const lblCardEmpresa3 = document.getElementById('lblCardEmpresa3');
    const valCardEmpresa3 = document.getElementById('valCardEmpresa3');

    // Modais e formulários
    const btnNovaPendenciaManual = document.getElementById('btnNovaPendenciaManual');
    const modalPendenciaManual = document.getElementById('modalPendenciaManual');
    const formPendenciaManual = document.getElementById('formPendenciaManual');
    const modalEditarInadimplencia = document.getElementById('modalEditarInadimplencia');
    const formEditarInadimplencia = document.getElementById('formEditarInadimplencia');

    const STORAGE_KEY_MANUAL_DELINQUENCIES = 'bpo_manual_delinquencies';

    // =========================================================================
    // UTILITÁRIOS DE DATA E DIAS DE ATRASO
    // =========================================================================

    function parseIsoDate(dateStr) {
        if (!dateStr) return null;
        const parts = String(dateStr).slice(0, 10).split('-');
        if (parts.length !== 3) return null;
        return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    }

    function formatarDataBR(dateStr) {
        if (!dateStr) return '-';
        const parts = String(dateStr).slice(0, 10).split('-');
        if (parts.length !== 3) return dateStr;
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }

    /**
     * Calcula a diferença em dias corridos entre a data atual e a data de vencimento.
     * Vencimento hoje => diff = 0 (não é atraso).
     * Vencimento ontem => diff = 1.
     */
    function calcularDiasAtraso(dueDateStr) {
        const due = parseIsoDate(dueDateStr);
        if (!due) return 0;
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const diffMs = today.getTime() - due.getTime();
        return Math.floor(diffMs / (1000 * 60 * 60 * 24));
    }

    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // =========================================================================
    // PERSISTÊNCIA LOCAL COM SUPABASE FALLBACK PARA PENDÊNCIAS MANUAIS
    // =========================================================================

    function getStorageManualDelinquencies() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY_MANUAL_DELINQUENCIES);
            if (!raw) return [];
            return JSON.parse(raw);
        } catch (e) {
            console.warn('Erro ao ler pendências manuais locais:', e);
            return [];
        }
    }

    function setStorageManualDelinquencies(items) {
        try {
            localStorage.setItem(STORAGE_KEY_MANUAL_DELINQUENCIES, JSON.stringify(items));
        } catch (e) {
            console.warn('Erro ao salvar pendências manuais locais:', e);
        }
    }

    async function carregarPendenciasManuais() {
        try {
            // Tenta consultar no Supabase
            const res = await window.BpoSupabase.request('manual_delinquencies?order=due_date.asc', { method: 'GET' });
            if (Array.isArray(res)) {
                manualDelinquencies = res;
                setStorageManualDelinquencies(res);
                return;
            }
        } catch (e) {
            // Se tabela não existir no Supabase, usa armazenamento isolado local
            console.info('Usando armazenamento local para pendências manuais (tabela remota opcional):', e.message || e);
        }
        manualDelinquencies = getStorageManualDelinquencies();
    }

    async function salvarPendenciaManualNoBanco(item) {
        let salvoNoBanco = false;
        try {
            if (item.id && !item.id.startsWith('local_')) {
                await window.BpoSupabase.request(`manual_delinquencies?id=eq.${item.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(item)
                });
                salvoNoBanco = true;
            } else {
                const res = await window.BpoSupabase.request('manual_delinquencies', {
                    method: 'POST',
                    body: JSON.stringify(item)
                });
                if (res && res[0]) {
                    item.id = res[0].id;
                }
                salvoNoBanco = true;
            }
        } catch (e) {
            console.warn('Não foi possível persistir no Supabase, persistindo localmente:', e.message || e);
        }

        // Atualiza cache local
        let locais = getStorageManualDelinquencies();
        const idx = locais.findIndex(m => m.id === item.id);
        if (idx >= 0) {
            locais[idx] = item;
        } else {
            locais.push(item);
        }
        setStorageManualDelinquencies(locais);
        manualDelinquencies = locais;
        return item;
    }

    async function excluirPendenciaManualNoBanco(id) {
        try {
            if (!id.startsWith('local_')) {
                await window.BpoSupabase.request(`manual_delinquencies?id=eq.${id}`, { method: 'DELETE' });
            }
        } catch (e) {
            console.warn('Aviso ao excluir pendência manual no Supabase:', e);
        }
        let locais = getStorageManualDelinquencies().filter(m => m.id !== id);
        setStorageManualDelinquencies(locais);
        manualDelinquencies = locais;
    }

    // =========================================================================
    // APURAÇÃO FISCAL E TRIBUTOS DO MÓDULO DE IMPOSTOS
    // Espelha exatamente a mesma busca e cálculo oficial do módulo de impostos
    // por empresa e por competência, utilizando o RBT12 e alíquotas reais.
    // =========================================================================

    // Cache por competência e empresa: { rbt12, apuracaoLP }
    const fiscalContextCache = new Map();

    function obterMesesRbt12(comp) {
        if (!comp) return [];
        const [anoStr, mesStr] = comp.split('-');
        let ano = parseInt(anoStr, 10);
        let mes = parseInt(mesStr, 10);
        const meses = [];
        for (let i = 0; i < 12; i++) {
            mes -= 1;
            if (mes === 0) {
                mes = 12;
                ano -= 1;
            }
            meses.push(`${ano}-${String(mes).padStart(2, '0')}`);
        }
        return meses;
    }

    function calcularFaturamentoTotalDoc(doc, taxDetails) {
        const td = taxDetails || (doc.tax_details && typeof doc.tax_details === 'object' ? doc.tax_details : (window.BpoFiscalUtils ? window.BpoFiscalUtils.extrairTaxDetails(doc) : {}));
        const b = window.BpoMoney.toCents(doc.gross_amount);
        const d = (td && td.desconto != null)
            ? window.BpoMoney.toCents(td.desconto)
            : (doc.discounts ? window.BpoMoney.toCents(doc.discounts) : 0n);
        const e = (td && td.extras != null)
            ? window.BpoMoney.toCents(td.extras)
            : 0n;
        return (b + e) > d ? (b + e - d) : 0n;
    }

    async function obterContextoFiscalCompetencia(companyId, comp) {
        if (!companyId || !comp) return null;
        const chave = `${companyId}_${comp}`;
        if (fiscalContextCache.has(chave)) {
            return fiscalContextCache.get(chave);
        }

        const emp = companiesMap.get(companyId);
        if (!emp) return null;

        const isLP = emp.tax_regime === 'lucro_presumido';
        const ctx = {
            rbt12: 0,
            aliqIrpjServPlanilha: 0.048,
            aliqCsllServPlanilha: 0.0288,
            aliqIrpjProdPlanilha: 0.012,
            aliqCsllProdPlanilha: 0.0108
        };

        try {
            if (isLP) {
                // Para Lucro Presumido, busca os documentos daquela competência para apurar as alíquotas reais de IRPJ/CSLL
                const docsComp = await window.BpoSupabase.request(
                    `billing_documents?company_id=eq.${companyId}&competence_month=eq.${comp}&status=neq.cancelled`,
                    { method: 'GET' }
                ) || [];

                let fatTotalCents = 0n;
                let servicosCents = 0n;
                let produtosCents = 0n;

                docsComp.forEach(d => {
                    const td = d.tax_details || (window.BpoFiscalUtils ? window.BpoFiscalUtils.extrairTaxDetails(d) : {});
                    const fat = calcularFaturamentoTotalDoc(d, td);
                    fatTotalCents += fat;
                    const itemType = (td && td.item_type) || 'servico';
                    if (itemType === 'produto') produtosCents += fat;
                    else servicosCents += fat;
                });

                const fatTotalMesNum = Number(fatTotalCents) / 100;
                const L_m = 1250000 / 3;
                const baseServMes = Math.max(0, ((fatTotalMesNum - L_m) * 0.352) + (400000 / 3));
                const irpjTotServMes = (baseServMes * 0.15) + Math.max(0, (baseServMes - 20000) * 0.10);
                const csllTotServMes = baseServMes * 0.09;

                const baseProdMes = Math.max(0, ((fatTotalMesNum - L_m) * 0.088) + (100000 / 3));
                const irpjTotProdMes = (baseProdMes * 0.15) + Math.max(0, (baseProdMes - 20000) * 0.10);
                const csllTotProdMes = Math.max(0, ((fatTotalMesNum - L_m) * 0.132) + (150000 / 3)) * 0.09;

                ctx.aliqIrpjServPlanilha = fatTotalMesNum > 0 ? (irpjTotServMes / fatTotalMesNum) : 0.048;
                ctx.aliqCsllServPlanilha = fatTotalMesNum > 0 ? (csllTotServMes / fatTotalMesNum) : 0.0288;
                ctx.aliqIrpjProdPlanilha = fatTotalMesNum > 0 ? (irpjTotProdMes / fatTotalMesNum) : 0.012;
                ctx.aliqCsllProdPlanilha = fatTotalMesNum > 0 ? (csllTotProdMes / fatTotalMesNum) : 0.0108;
            } else {
                // Simples Nacional: calcula RBT12 real somando faturamento das 12 competências anteriores
                const meses12 = obterMesesRbt12(comp);
                if (meses12.length > 0) {
                    const inQuery = meses12.join(',');
                    const docs12 = await window.BpoSupabase.request(
                        `billing_documents?company_id=eq.${companyId}&competence_month=in.(${inQuery})&status=neq.cancelled`,
                        { method: 'GET' }
                    ) || [];
                    let totalRbt12Cents = 0n;
                    docs12.forEach(d => {
                        const td = d.tax_details || (window.BpoFiscalUtils ? window.BpoFiscalUtils.extrairTaxDetails(d) : {});
                        totalRbt12Cents += calcularFaturamentoTotalDoc(d, td);
                    });
                    ctx.rbt12 = Number(totalRbt12Cents) / 100;
                }
            }
        } catch (e) {
            console.warn(`Erro ao carregar contexto fiscal da competência ${comp} empresa ${companyId}:`, e);
        }

        fiscalContextCache.set(chave, ctx);
        return ctx;
    }

    function calcularTributosELiquidoImpostosDocComContexto(doc, empresa, fiscalCtx) {
        if (!doc) return { tributosCents: 0n, liquidoCents: null };
        try {
            const taxDetails = doc.tax_details || (window.BpoFiscalUtils && window.BpoFiscalUtils.extrairTaxDetails(doc));
            const itemType = (taxDetails && taxDetails.item_type) || 'servico';
            const isLocacao = (doc.document_type === 'locacao') || !!(taxDetails && taxDetails.is_locacao);
            const isLP = empresa && empresa.tax_regime === 'lucro_presumido';

            // Faturamento Total = Bruto + Extras - Desconto
            const fatTotalCents = calcularFaturamentoTotalDoc(doc, taxDetails);
            const fatTotalNum = Number(fatTotalCents) / 100;
            const retCents = window.BpoMoney.toCents(doc.retentions);

            if (isLP) {
                const aliqIss = (taxDetails && taxDetails.iss_aliq != null) ? Number(taxDetails.iss_aliq) : 3.0;
                const issRetido = !!(taxDetails && taxDetails.iss_retained);

                const pisCents = (taxDetails && taxDetails.pis_valor != null)
                    ? window.BpoMoney.toCents(taxDetails.pis_valor)
                    : BigInt(Math.round(fatTotalNum * 0.0065 * 100));

                const cofinsCents = (taxDetails && taxDetails.cofins_valor != null)
                    ? window.BpoMoney.toCents(taxDetails.cofins_valor)
                    : BigInt(Math.round(fatTotalNum * 0.03 * 100));

                let issCents = 0n;
                if (itemType === 'produto') {
                    issCents = (taxDetails && taxDetails.iss_valor != null)
                        ? window.BpoMoney.toCents(taxDetails.iss_valor)
                        : BigInt(Math.round(fatTotalNum * (aliqIss / 100) * 100));
                } else if (itemType === 'servico' && !isLocacao) {
                    issCents = BigInt(Math.round(fatTotalNum * (aliqIss / 100) * 100));
                }

                const aliqIrpj = fiscalCtx 
                    ? (itemType === 'produto' ? fiscalCtx.aliqIrpjProdPlanilha : fiscalCtx.aliqIrpjServPlanilha)
                    : (itemType === 'produto' ? 0.012 : 0.048);
                const aliqCsll = fiscalCtx
                    ? (itemType === 'produto' ? fiscalCtx.aliqCsllProdPlanilha : fiscalCtx.aliqCsllServPlanilha)
                    : (itemType === 'produto' ? 0.0108 : 0.0288);

                let irpjBrutoCents;
                if (taxDetails && taxDetails.irpj_valor !== undefined && taxDetails.irpj_valor !== null && String(taxDetails.irpj_valor).trim() !== '') {
                    irpjBrutoCents = window.BpoMoney.toCents(taxDetails.irpj_valor);
                } else {
                    irpjBrutoCents = BigInt(Math.round(fatTotalNum * aliqIrpj * 100));
                }

                let csllCents;
                if (taxDetails && taxDetails.csll_valor !== undefined && taxDetails.csll_valor !== null && String(taxDetails.csll_valor).trim() !== '') {
                    csllCents = window.BpoMoney.toCents(taxDetails.csll_valor);
                } else {
                    csllCents = BigInt(Math.round(fatTotalNum * aliqCsll * 100));
                }

                let irrfDocCents = 0n;
                if (taxDetails && taxDetails.has_irrf) {
                    const aliqIrrf = (taxDetails.irrf_aliq != null) ? Number(taxDetails.irrf_aliq) : (itemType === 'produto' ? 1.2 : 4.8);
                    irrfDocCents = BigInt(Math.round(fatTotalNum * (aliqIrrf / 100) * 100));
                } else if (retCents > 0n && !issRetido) {
                    irrfDocCents = retCents;
                } else if (retCents > 0n && issRetido) {
                    irrfDocCents = retCents > issCents ? (retCents - issCents) : 0n;
                }

                const irpjLiqCents = irpjBrutoCents > irrfDocCents ? (irpjBrutoCents - irrfDocCents) : 0n;
                const retencaoExibicaoCents = irrfDocCents;

                // Total Tributos exatamente como no módulo de impostos (linha 733 do impostos.js):
                // tributosCents = pis + cofins + iss + irpjLiq + csll + retencaoExibicao
                const tributosCents = pisCents + cofinsCents + issCents + irpjLiqCents + csllCents + retencaoExibicaoCents;

                // No Lucro Presumido, o Valor Líquido no módulo de impostos é:
                // deducoesTotais = tributosCents; liquido = fatTotal - deducoesTotais
                const deducoesTotais = tributosCents;
                const liquidoCents = fatTotalCents > deducoesTotais ? (fatTotalCents - deducoesTotais) : 0n;

                return { tributosCents, liquidoCents };

            } else {
                // Simples Nacional: DAS estimado com RBT12 real da competência
                const anexoKey = (taxDetails && taxDetails.das_anexo) ? taxDetails.das_anexo : 'anexo_iii';
                const issIsento = isLocacao || !!(taxDetails && taxDetails.iss_isento_simples);
                
                const rbt12Real = fiscalCtx && fiscalCtx.rbt12 ? fiscalCtx.rbt12 : 0;
                const rbt12Num = rbt12Real > 0 
                    ? rbt12Real 
                    : ((taxDetails && taxDetails.das_rbt12) 
                        ? Number(window.BpoMoney.toCents(taxDetails.das_rbt12)) / 100 
                        : 180000);

                let aliqDasEfetiva = 0.06;
                if (window.BpoTaxEngine && window.BpoTaxEngine.apurarSimplesNacional) {
                    const previaSN = window.BpoTaxEngine.apurarSimplesNacional(rbt12Num, fatTotalNum, anexoKey, { issIsento });
                    aliqDasEfetiva = previaSN.aliquotaEfetivaNumero || 0.06;
                }

                const tributosCents = BigInt(Math.round(fatTotalNum * aliqDasEfetiva * 100));
                const retencaoExibicaoCents = retCents;

                // No Simples Nacional, no módulo de impostos:
                // deducoesTotais = tributosCents + retencaoExibicaoCents
                const deducoesTotais = tributosCents + retencaoExibicaoCents;
                const liquidoCents = fatTotalCents > deducoesTotais ? (fatTotalCents - deducoesTotais) : 0n;

                return { tributosCents, liquidoCents };
            }
        } catch (e) {
            console.warn('Erro ao calcular tributos e valor líquido de impostos:', e);
            return { tributosCents: 0n, liquidoCents: null };
        }
    }

    function calcularTributosELiquidoImpostosDoc(doc, empresa) {
        if (!doc) return { tributosCents: 0n, liquidoCents: null };

        // 1. Prioridade absoluta: Lê diretamente os valores gravados no banco de dados (SELECT direto)
        const td = doc.tax_details || (window.BpoFiscalUtils && window.BpoFiscalUtils.extrairTaxDetails(doc));
        if (td && td.imposto_apurado !== undefined && td.liquido_apurado !== undefined) {
            return {
                tributosCents: window.BpoMoney.toCents(td.imposto_apurado),
                liquidoCents: window.BpoMoney.toCents(td.liquido_apurado)
            };
        }

        // 2. Fallback dinâmico: se a nota ainda não tiver sido gravada pelo Faturamento ou Impostos
        const chave = doc && doc.company_id && doc.competence_month ? `${doc.company_id}_${doc.competence_month}` : '';
        const ctx = chave ? fiscalContextCache.get(chave) : null;
        if (window.BpoFiscalUtils && window.BpoFiscalUtils.calcularTributosELiquidoOficial) {
            const res = window.BpoFiscalUtils.calcularTributosELiquidoOficial(doc, empresa, ctx);
            return {
                tributosCents: res.tributosCents,
                liquidoCents: res.liquidoCents
            };
        }
        return calcularTributosELiquidoImpostosDocComContexto(doc, empresa, ctx);
    }

    function calcularValorLiquidoImpostosDoc(doc, empresa) {
        return calcularTributosELiquidoImpostosDoc(doc, empresa).liquidoCents;
    }

    // =========================================================================
    // CARREGAMENTO DOS DADOS DO SISTEMA
    // =========================================================================

    async function carregarDadosInadimplencia() {
        if (loadingIndicator) loadingIndicator.style.display = 'block';
        if (containerTabelasEmpresas) containerTabelasEmpresas.style.display = 'none';
        if (estadoVazioGeral) estadoVazioGeral.style.display = 'none';

        try {
            // Carregamento paralelo de todas as fontes de dados independentes
            const [
                empresasRes,
                contratosRes,
                billingDocsRes,
                receiptsRes
            ] = await Promise.all([
                window.BpoSupabase.request('companies?order=name.asc', { method: 'GET' }).catch(err => {
                    console.warn('Erro ao carregar empresas:', err);
                    return [];
                }),
                window.BpoSupabase.request('contracts?order=name.asc', { method: 'GET' }).catch(err => {
                    console.warn('Erro ao carregar contratos:', err);
                    return [];
                }),
                window.BpoSupabase.request('billing_documents?status=neq.cancelled&order=due_date.asc', { method: 'GET' }).catch(err => {
                    console.warn('Erro ao carregar billing_documents:', err);
                    return [];
                }),
                window.BpoSupabase.request('receipts?order=receipt_date.asc', { method: 'GET' }).catch(err => {
                    console.warn('Erro ao carregar receipts:', err);
                    return [];
                }),
                carregarPendenciasManuais()
            ]);

            // 1. Processa Empresas
            empresas = empresasRes || [];
            companiesMap.clear();
            empresas.forEach(emp => companiesMap.set(emp.id, emp));

            const valorAtual = selectEmpresa.value || 'all';
            selectEmpresa.innerHTML = '<option value="all">Todas as empresas</option>';
            empresas.forEach(emp => {
                const opt = document.createElement('option');
                opt.value = emp.id;
                opt.textContent = emp.name;
                selectEmpresa.appendChild(opt);
            });
            selectEmpresa.value = valorAtual;

            // 2. Processa Contratos
            contratosMap.clear();
            (contratosRes || []).forEach(c => contratosMap.set(c.id, c));

            // 3. Processa Lançamentos de Faturamento
            billingDocs = billingDocsRes || [];

            // 4. Processa Recebimentos
            receiptsByDocMap.clear();
            (receiptsRes || []).forEach(r => {
                let docRelacionadoId = r.external_id || null;
                if (!docRelacionadoId && r.notes) {
                    const m = r.notes.match(/\[doc_id:\s*([a-f0-9\-]+)\]/i);
                    if (m) docRelacionadoId = m[1];
                }
                if (docRelacionadoId) {
                    if (!receiptsByDocMap.has(docRelacionadoId)) {
                        receiptsByDocMap.set(docRelacionadoId, []);
                    }
                    receiptsByDocMap.get(docRelacionadoId).push(r);
                }
            });

            // 5. Prepara contexto fiscal apenas se houver notas sem tax_details gravados no banco
            const paresSemTaxDetails = new Set();
            billingDocs.forEach(d => {
                if (d.company_id && d.competence_month) {
                    const td = d.tax_details || (window.BpoFiscalUtils && window.BpoFiscalUtils.extrairTaxDetails(d));
                    if (!td || td.imposto_apurado === undefined || td.liquido_apurado === undefined) {
                        paresSemTaxDetails.add(`${d.company_id}::${d.competence_month}`);
                    }
                }
            });

            // Se houver notas sem gravação prévia, resolve em paralelo sem travar em série
            if (paresSemTaxDetails.size > 0) {
                const promisesContexto = Array.from(paresSemTaxDetails).map(par => {
                    const [cid, comp] = par.split('::');
                    return obterContextoFiscalCompetencia(cid, comp);
                });
                await Promise.all(promisesContexto);
            }

            // 6. Processa e Renderiza Tabelas e Métricas
            processarERenderizar();

        } catch (err) {
            console.error('Erro ao carregar dados de inadimplência:', err);
            alert('Erro ao carregar dados de inadimplência: ' + (err.message || err));
        } finally {
            if (loadingIndicator) loadingIndicator.style.display = 'none';
        }
    }

    // =========================================================================
    // FILTRAGEM, PROCESSAMENTO E REGRA DE INADIMPLÊNCIA
    // =========================================================================

    function extrairPendenciasInadimplentes() {
        const pendencias = [];

        // 1. Origem: Faturamento (billing_documents)
        billingDocs.forEach(d => {
            // Ignora cancelados
            if (d.status === 'cancelled') return;

            // Precisa de data de vencimento válida
            if (!d.due_date) return;

            // Dias de atraso (dias corridos)
            const diasAtraso = calcularDiasAtraso(d.due_date);
            // Vencimento hoje (diasAtraso <= 0) ainda NÃO está atrasado
            if (diasAtraso <= 0) return;

            // Verifica pagamentos totais / parciais já realizados
            const docRecs = receiptsByDocMap.get(d.id) || [];
            const totalRecebidoCents = docRecs.reduce((acc, r) => acc + window.BpoMoney.toCents(r.gross_amount), 0n);
            const liqEsperadoCents = window.BpoMoney.toCents(d.net_amount);

            // Verifica se está pago ou sem saldo
            let statusEfetivo = d.status;
            const taxDetails = window.BpoFiscalUtils.extrairTaxDetails(d);
            const ultDataRec = (docRecs.length > 0)
                ? docRecs[docRecs.length - 1].receipt_date
                : (taxDetails && taxDetails.payment_date ? taxDetails.payment_date : d.payment_date);

            if (totalRecebidoCents >= liqEsperadoCents && liqEsperadoCents > 0n) {
                statusEfetivo = 'paid';
            } else if (ultDataRec && d.status === 'paid') {
                statusEfetivo = 'paid';
            }

            // Se quitado, não aparece na inadimplência
            if (statusEfetivo === 'paid') return;

            // Saldo devedor: se houve pagamento parcial, deduz o que já foi recebido
            const brutoTotalCents = window.BpoFiscalUtils.calcularFaturamentoTotalDoc(d, taxDetails);
            let valorTotalBrutoDevidoCents = brutoTotalCents;
            if (totalRecebidoCents > 0n) {
                valorTotalBrutoDevidoCents = brutoTotalCents > totalRecebidoCents ? (brutoTotalCents - totalRecebidoCents) : 0n;
            }

            // Se por qualquer arredondamento não houver saldo devedor, não entra
            if (valorTotalBrutoDevidoCents <= 0n) return;

            // Identificação do Contrato vinculado e Número do Documento (NFS-e)
            const ctr = contratosMap.get(d.contract_id);
            let nomeContrato = ctr ? (ctr.code ? `${ctr.code} — ${ctr.name}` : ctr.name) : 'Avulso';
            const numDocumento = d.document_number || '-';

            // Valor Líquido e Impostos registrados/apurados no módulo de impostos
            const emp = companiesMap.get(d.company_id);
            const { tributosCents, liquidoCents } = calcularTributosELiquidoImpostosDoc(d, emp);
            let liquidoDevidoCents = null;
            if (liquidoCents !== null) {
                if (totalRecebidoCents > 0n) {
                    liquidoDevidoCents = liquidoCents > totalRecebidoCents ? (liquidoCents - totalRecebidoCents) : 0n;
                } else {
                    liquidoDevidoCents = liquidoCents;
                }
            }

            pendencias.push({
                origem: 'faturamento',
                id: d.id,
                company_id: d.company_id,
                contrato_nome: nomeContrato,
                numero_documento: numDocumento,
                contract_id: d.contract_id,
                issue_date: d.issue_date,
                due_date: d.due_date,
                dias_atraso: diasAtraso,
                valor_total_cents: valorTotalBrutoDevidoCents,
                imposto_cents: tributosCents,
                valor_liquido_cents: liquidoDevidoCents,
                observacoes: (taxDetails && taxDetails.inadimplencia_obs) ? taxDetails.inadimplencia_obs : '',
                raw_doc: d
            });
        });

        // 2. Origem: Pendências Manuais (persistidas exclusivamente na inadimplência)
        manualDelinquencies.forEach(m => {
            if (!m.due_date) return;
            const diasAtraso = calcularDiasAtraso(m.due_date);
            if (diasAtraso <= 0) return; // apenas vencidos

            const brutoCents = window.BpoMoney.toCents(m.gross_amount);
            if (brutoCents <= 0n) return;

            let liqCents = null;
            if (m.net_amount !== null && m.net_amount !== undefined && String(m.net_amount).trim() !== '') {
                liqCents = window.BpoMoney.toCents(m.net_amount);
            }

            pendencias.push({
                origem: 'manual',
                id: m.id,
                company_id: m.company_id,
                contrato_nome: m.contract_name || 'Pendência Manual',
                numero_documento: m.document_number || '-',
                contract_id: null,
                issue_date: m.issue_date,
                due_date: m.due_date,
                dias_atraso: diasAtraso,
                valor_total_cents: brutoCents,
                imposto_cents: 0n,
                valor_liquido_cents: liqCents,
                observacoes: m.notes || '',
                raw_manual: m
            });
        });

        // Ordenação estável: Vencimento crescente (mais antigas primeiro) + ID
        pendencias.sort((a, b) => {
            const cmp = (a.due_date || '').localeCompare(b.due_date || '');
            if (cmp !== 0) return cmp;
            return String(a.id).localeCompare(String(b.id));
        });

        return pendencias;
    }

    // =========================================================================
    // RENDERIZAÇÃO DE MÉTRICAS E TABELAS
    // =========================================================================

    function processarERenderizar() {
        const todasPendencias = extrairPendenciasInadimplentes();

        // 1. ATUALIZAÇÃO DOS CARDS NO TOPO (VISÃO GERAL INDEPENDENTE DO FILTRO)
        atualizarCardsSuperiores(todasPendencias);

        // 2. FILTRAGEM POR EMPRESA
        let pendenciasFiltradas = todasPendencias;
        if (empresaAtivaId !== 'all') {
            pendenciasFiltradas = todasPendencias.filter(p => p.company_id === empresaAtivaId);
        }

        // 3. RENDERIZAÇÃO DAS TABELAS INDEPENDENTES
        renderizarTabelasPorEmpresa(pendenciasFiltradas);
    }

    function atualizarCardsSuperiores(todasPendencias) {
        // Card 1: Inadimplência Total (todas as empresas)
        let somaTotalGeralCents = 0n;
        const totalPorEmpresaMap = new Map();

        todasPendencias.forEach(p => {
            somaTotalGeralCents += p.valor_total_cents;
            const atual = totalPorEmpresaMap.get(p.company_id) || 0n;
            totalPorEmpresaMap.set(p.company_id, atual + p.valor_total_cents);
        });

        if (valInadimplenciaTotal) {
            valInadimplenciaTotal.textContent = window.BpoMoney.formatBRL(somaTotalGeralCents);
        }

        // Cards 2, 3 e 4: Identifica as 3 empresas principais (Mar Brasil, DZM, Ybox ou as 3 primeiras)
        // Preferência por ordem conhecida: Mar Brasil, D.Z.M, YBOX
        let emp1 = empresas.find(e => e.name.toLowerCase().includes('mar brasil')) || empresas[0];
        let emp2 = empresas.find(e => e.name.toLowerCase().includes('d.z.m') || e.name.toLowerCase().includes('dzm')) || empresas[1];
        let emp3 = empresas.find(e => e.name.toLowerCase().includes('ybox')) || empresas[2];

        // Se houver repetição ou empresas genéricas
        const empIdsUsados = new Set();
        const top3 = [];
        [emp1, emp2, emp3].forEach(e => {
            if (e && !empIdsUsados.has(e.id)) {
                empIdsUsados.add(e.id);
                top3.push(e);
            }
        });
        empresas.forEach(e => {
            if (top3.length < 3 && !empIdsUsados.has(e.id)) {
                empIdsUsados.add(e.id);
                top3.push(e);
            }
        });

        // Configura Card Empresa 1
        if (top3[0]) {
            if (cardEmpresa1) cardEmpresa1.style.display = 'block';
            if (lblCardEmpresa1) lblCardEmpresa1.textContent = top3[0].name;
            if (valCardEmpresa1) {
                const totalEmp = totalPorEmpresaMap.get(top3[0].id) || 0n;
                valCardEmpresa1.textContent = window.BpoMoney.formatBRL(totalEmp);
            }
        } else if (cardEmpresa1) {
            cardEmpresa1.style.display = 'none';
        }

        // Configura Card Empresa 2
        if (top3[1]) {
            if (cardEmpresa2) cardEmpresa2.style.display = 'block';
            if (lblCardEmpresa2) lblCardEmpresa2.textContent = top3[1].name;
            if (valCardEmpresa2) {
                const totalEmp = totalPorEmpresaMap.get(top3[1].id) || 0n;
                valCardEmpresa2.textContent = window.BpoMoney.formatBRL(totalEmp);
            }
        } else if (cardEmpresa2) {
            cardEmpresa2.style.display = 'none';
        }

        // Configura Card Empresa 3
        if (top3[2]) {
            if (cardEmpresa3) cardEmpresa3.style.display = 'block';
            if (lblCardEmpresa3) lblCardEmpresa3.textContent = top3[2].name;
            if (valCardEmpresa3) {
                const totalEmp = totalPorEmpresaMap.get(top3[2].id) || 0n;
                valCardEmpresa3.textContent = window.BpoMoney.formatBRL(totalEmp);
            }
        } else if (cardEmpresa3) {
            cardEmpresa3.style.display = 'none';
        }
    }

    function renderizarTabelasPorEmpresa(pendencias) {
        if (!containerTabelasEmpresas) return;
        containerTabelasEmpresas.innerHTML = '';

        // Determina a lista de empresas a exibir
        let empresasParaExibir = [];
        if (empresaAtivaId === 'all') {
            // "Empresas sem pendências não precisam ter tabelas vazias na visão geral."
            const empresasComPendenciasIds = new Set(pendencias.map(p => p.company_id));
            empresasParaExibir = empresas.filter(e => empresasComPendenciasIds.has(e.id));
        } else {
            const empSel = companiesMap.get(empresaAtivaId);
            if (empSel) empresasParaExibir = [empSel];
        }

        // Se não houver pendências para exibir
        if (empresasParaExibir.length === 0 || pendencias.length === 0) {
            if (estadoVazioGeral) {
                estadoVazioGeral.style.display = 'block';
                if (empresaAtivaId !== 'all') {
                    const emp = companiesMap.get(empresaAtivaId);
                    const nome = emp ? emp.name : 'empresa selecionada';
                    estadoVazioGeral.innerHTML = `
                        <div style="font-size: 2.5rem; margin-bottom: 12px;">🎉</div>
                        <h3 style="color: #fff; margin-bottom: 6px;">Nenhuma inadimplência encontrada</h3>
                        <p style="color: var(--text-secondary);">A empresa <strong>${escapeHtml(nome)}</strong> está em dia com todos os recebimentos e vencimentos.</p>
                    `;
                } else {
                    estadoVazioGeral.innerHTML = `
                        <div style="font-size: 2.5rem; margin-bottom: 12px;">🎉</div>
                        <h3 style="color: #fff; margin-bottom: 6px;">Excelente! Nenhuma inadimplência registrada</h3>
                        <p style="color: var(--text-secondary);">Não há faturamentos vencidos nem pendências manuais pendentes de pagamento no sistema.</p>
                    `;
                }
            }
            containerTabelasEmpresas.style.display = 'none';
            return;
        }

        if (estadoVazioGeral) estadoVazioGeral.style.display = 'none';
        containerTabelasEmpresas.style.display = 'block';

        // Renderiza uma tabela independente para cada empresa
        empresasParaExibir.forEach(emp => {
            const itensEmpresa = pendencias.filter(p => p.company_id === emp.id);

            // Se estiver em modo empresa selecionada e não houver pendências
            if (itensEmpresa.length === 0) {
                const emptyCard = document.createElement('div');
                emptyCard.className = 'finance-card';
                emptyCard.innerHTML = `
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">🏢 ${escapeHtml(emp.name)}</h2>
                            <p class="card-subtitle">Controle de pendências e faturamentos vencidos</p>
                        </div>
                    </div>
                    <div style="text-align: center; padding: 40px 20px; color: var(--text-secondary);">
                        <p>Nenhuma pendência financeira vencida para esta empresa.</p>
                    </div>
                `;
                containerTabelasEmpresas.appendChild(emptyCard);
                return;
            }

            // Totais da empresa
            let totalBrutoCents = 0n;
            let totalImpostosCents = 0n;
            let totalLiquidoCents = 0n;
            let temLiquidoIncompleto = false;

            const linhasHtml = itensEmpresa.map((p, _idx, arr) => {
                totalBrutoCents += p.valor_total_cents;
                totalImpostosCents += (p.imposto_cents || 0n);
                if (p.valor_liquido_cents !== null && p.valor_liquido_cents !== undefined) {
                    totalLiquidoCents += p.valor_liquido_cents;
                } else {
                    temLiquidoIncompleto = true;
                }

                // Tag Manual discreta
                const tagManual = p.origem === 'manual'
                    ? `<span style="font-size: 0.65rem; padding: 2px 6px; border-radius: 4px; background: rgba(147, 51, 234, 0.2); color: #c084fc; border: 1px solid rgba(147, 51, 234, 0.4); margin-left: 6px;">Manual</span>`
                    : '';

                // Coluna Imposto
                const impostoTxt = (p.imposto_cents !== null && p.imposto_cents !== undefined && p.imposto_cents > 0n)
                    ? `<span style="color: #f59e0b; font-weight: 600;">${window.BpoMoney.formatBRL(p.imposto_cents)}</span>`
                    : `<span style="color: var(--text-muted); font-size: 0.82rem;">R$ 0,00</span>`;

                // Coluna Valor Líquido
                const liqTxt = (p.valor_liquido_cents !== null && p.valor_liquido_cents !== undefined)
                    ? `<span style="color: #38bdf8; font-weight: 600;">${window.BpoMoney.formatBRL(p.valor_liquido_cents)}</span>`
                    : `<span style="color: var(--text-muted); font-style: italic;" title="Valor líquido ainda não calculado no módulo de Impostos">Não disponível</span>`;

                // Badge de dias de atraso
                let badgeAtraso = `<span style="color: #ef4444; font-weight: 700; background: rgba(239,68,68,0.15); padding: 3px 8px; border-radius: 6px;">${p.dias_atraso} dia${p.dias_atraso > 1 ? 's' : ''}</span>`;
                if (p.dias_atraso > 60) {
                    badgeAtraso = `<span style="color: #dc2626; font-weight: 800; background: rgba(220,38,38,0.25); border: 1px solid rgba(220,38,38,0.4); padding: 3px 8px; border-radius: 6px;">⚠️ ${p.dias_atraso} dias</span>`;
                }

                const obsIcon = p.observacoes
                    ? `<span title="${escapeHtml(p.observacoes)}" style="cursor: help; margin-left: 6px;">💬</span>`
                    : '';

                return `
                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); transition: background 0.15s ease;">
                        <td style="text-align: center; font-weight: 700; color: #38bdf8;">
                            ${escapeHtml(p.numero_documento)}
                        </td>
                        <td style="font-weight: 600; color: #fff;">
                            ${escapeHtml(p.contrato_nome)} ${tagManual} ${obsIcon}
                        </td>
                        <td style="text-align: center; color: var(--text-secondary);">${formatarDataBR(p.issue_date)}</td>
                        <td style="text-align: center; color: #fbbf24; font-weight: 600;">${formatarDataBR(p.due_date)}</td>
                        <td style="text-align: center;">${badgeAtraso}</td>
                        <td style="text-align: right; font-weight: 700; color: #f8fafc;">${window.BpoMoney.formatBRL(p.valor_total_cents)}</td>
                        <td style="text-align: right;">${impostoTxt}</td>
                        <td style="text-align: right;">${liqTxt}</td>
                        <td style="text-align: center; white-space: nowrap;">
                            <button class="btn btn-secondary btn-sm" onclick="window.abrirModalEditarInadimplencia('${p.origem}', '${p.id}')" style="padding: 4px 8px; font-size: 0.78rem;">
                                ✏️ Editar
                            </button>
                            <button class="btn btn-primary btn-sm" onclick="window.abrirModalCobrar('${p.origem}', '${p.id}')" style="padding: 4px 10px; font-size: 0.78rem; margin-left: 4px;" title="Gerar e-mail de cobrança">
                                📩 Cobrar
                            </button>
                            ${(() => {
                                const chaveCli = String(p.contract_id || p.contrato_nome || '').trim();
                                const qtdCli = arr.filter(x => String(x.contract_id || x.contrato_nome || '').trim() === chaveCli).length;
                                if (qtdCli > 1) {
                                    const chaveEsc = chaveCli.replace(/'/g, "\\'");
                                    return `<button class="btn btn-warning btn-sm" onclick="window.abrirModalCobrarTodas('${p.company_id}', '${chaveEsc}')" style="padding: 4px 8px; font-size: 0.75rem; margin-left: 4px; background: #d97706; border-color: #d97706; color: #fff;" title="Cobrar todas as ${qtdCli} pendências em aberto deste cliente">
                                        📩 Todas (${qtdCli})
                                    </button>`;
                                }
                                return '';
                            })()}
                        </td>
                    </tr>
                `;
            }).join('');

            // Rodapé de Totalização
            let footerLiquidoTxt = window.BpoMoney.formatBRL(totalLiquidoCents);
            if (temLiquidoIncompleto) {
                footerLiquidoTxt += ` <span style="font-size: 0.68rem; color: #f59e0b; display: block;" title="Alguns lançamentos estão sem valor líquido disponível">*Incompleto</span>`;
            }

            const secaoCard = document.createElement('section');
            secaoCard.className = 'finance-card';
            secaoCard.style.marginBottom = '32px';

            secaoCard.innerHTML = `
                <div class="card-header">
                    <div>
                        <h2 class="card-title" style="display: flex; align-items: center; gap: 8px;">
                            <span>🏢 ${escapeHtml(emp.name)}</span>
                            <span style="font-size: 0.78rem; font-weight: normal; color: var(--text-muted); background: rgba(255,255,255,0.06); padding: 2px 8px; border-radius: 12px;">
                                ${itensEmpresa.length} pendência${itensEmpresa.length > 1 ? 's' : ''}
                            </span>
                        </h2>
                        <p class="card-subtitle">Listagem de faturamentos vencidos e pendências da empresa</p>
                    </div>
                </div>

                <div class="table-responsive" style="overflow-x: auto; width: 100%;">
                    <table class="table-custom tabela-inadimplencia-empresa" style="width: 100%; border-collapse: collapse; font-size: 0.85rem;">
                        <thead>
                            <tr style="background: #111827; color: #9ca3af; text-transform: uppercase; font-size: 0.72rem; letter-spacing: 0.05em;">
                                <th style="padding: 10px; text-align: center; border-bottom: 2px solid rgba(255,255,255,0.1);">NFS-e / Doc</th>
                                <th style="padding: 10px; text-align: left; border-bottom: 2px solid rgba(255,255,255,0.1);">Contrato</th>
                                <th style="padding: 10px; text-align: center; border-bottom: 2px solid rgba(255,255,255,0.1);">Data de Emissão</th>
                                <th style="padding: 10px; text-align: center; border-bottom: 2px solid rgba(255,255,255,0.1);">Vencimento</th>
                                <th style="padding: 10px; text-align: center; border-bottom: 2px solid rgba(255,255,255,0.1);">Dias de Atraso</th>
                                <th style="padding: 10px; text-align: right; border-bottom: 2px solid rgba(255,255,255,0.1);">Valor Total</th>
                                <th style="padding: 10px; text-align: right; border-bottom: 2px solid rgba(255,255,255,0.1); color: #f59e0b;">Total de Impostos</th>
                                <th style="padding: 10px; text-align: right; border-bottom: 2px solid rgba(255,255,255,0.1);">Valor Líquido</th>
                                <th style="padding: 10px; text-align: center; border-bottom: 2px solid rgba(255,255,255,0.1);">Ações</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${linhasHtml}
                        </tbody>
                        <tfoot>
                            <tr style="background: rgba(15, 23, 42, 0.95); font-weight: 700; border-top: 2px solid rgba(255,255,255,0.15);">
                                <td colspan="5" style="padding: 12px 10px; text-align: right; text-transform: uppercase; font-size: 0.78rem; color: #94a3b8; letter-spacing: 0.05em;">
                                    Total:
                                </td>
                                <td style="padding: 12px 10px; text-align: right; color: #f8fafc; font-size: 0.95rem;">
                                    ${window.BpoMoney.formatBRL(totalBrutoCents)}
                                </td>
                                <td style="padding: 12px 10px; text-align: right; color: #f59e0b; font-size: 0.95rem;">
                                    ${window.BpoMoney.formatBRL(totalImpostosCents)}
                                </td>
                                <td style="padding: 12px 10px; text-align: right; color: #38bdf8; font-size: 0.95rem;">
                                    ${footerLiquidoTxt}
                                </td>
                                <td style="padding: 12px 10px;"></td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            `;

            containerTabelasEmpresas.appendChild(secaoCard);
            const tabelaEl = secaoCard.querySelector('.tabela-inadimplencia-empresa');
            if (tabelaEl && window.BpoUtils && window.BpoUtils.makeTableSortable) {
                window.BpoUtils.makeTableSortable(tabelaEl);
            }
        });
    }

    // =========================================================================
    // MODAL: ADICIONAR PENDÊNCIA MANUAL (REQUISITO 7)
    // =========================================================================

    function abrirModalNovaPendenciaManual() {
        if (!formPendenciaManual) return;
        formPendenciaManual.reset();

        // Popula select de empresa
        const sel = document.getElementById('manualEmpresa');
        if (sel) {
            sel.innerHTML = '<option value="">Selecione uma empresa...</option>';
            empresas.forEach(emp => {
                const opt = document.createElement('option');
                opt.value = emp.id;
                opt.textContent = emp.name;
                sel.appendChild(opt);
            });
            if (empresaAtivaId !== 'all') {
                sel.value = empresaAtivaId;
            }
        }

        // Sugere data de emissão hoje
        const todayIso = new Date().toISOString().slice(0, 10);
        document.getElementById('manualDataEmissao').value = todayIso;

        if (modalPendenciaManual) modalPendenciaManual.style.display = 'flex';
    }

    async function salvarPendenciaManualSubmit(e) {
        e.preventDefault();
        const companyId = document.getElementById('manualEmpresa').value;
        const contratoNome = document.getElementById('manualContrato').value.trim();
        const dataEmissao = document.getElementById('manualDataEmissao').value;
        const dataVencimento = document.getElementById('manualDataVencimento').value;
        const valorTotalStr = document.getElementById('manualValorTotal').value.trim();
        const valorLiquidoStr = document.getElementById('manualValorLiquido').value.trim();
        const observacoes = document.getElementById('manualObservacoes').value.trim();

        if (!companyId) {
            alert('Selecione a empresa da pendência.');
            return;
        }
        if (!contratoNome) {
            alert('Informe o contrato ou identificação da pendência.');
            return;
        }
        if (!dataVencimento) {
            alert('Informe a data de vencimento.');
            return;
        }

        // "Para aparecer como inadimplente, a pendência precisa ter vencimento anterior à data atual."
        const dias = calcularDiasAtraso(dataVencimento);
        if (dias <= 0) {
            alert('Atenção: A data de vencimento deve ser anterior à data de hoje para constar como inadimplência.');
            return;
        }

        const brutoCents = window.BpoMoney.toCents(valorTotalStr);
        if (brutoCents <= 0n) {
            alert('Informe um valor total válido e maior que zero.');
            return;
        }

        let liquidoDecimal = null;
        if (valorLiquidoStr) {
            const liqCents = window.BpoMoney.toCents(valorLiquidoStr);
            liquidoDecimal = window.BpoMoney.toDecimalString(liqCents);
        }

        const novoItem = {
            id: 'local_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            company_id: companyId,
            contract_name: contratoNome,
            issue_date: dataEmissao || dataVencimento,
            due_date: dataVencimento,
            gross_amount: window.BpoMoney.toDecimalString(brutoCents),
            net_amount: liquidoDecimal,
            notes: observacoes,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };

        try {
            await salvarPendenciaManualNoBanco(novoItem);
            if (modalPendenciaManual) modalPendenciaManual.style.display = 'none';
            processarERenderizar();
            alert('Pendência manual adicionada com sucesso!');
        } catch (err) {
            alert('Erro ao salvar pendência manual: ' + err.message);
        }
    }

    // =========================================================================
    // MODAL: EDITAR INADIMPLÊNCIA (REQUISITO 6)
    // =========================================================================

    window.abrirModalEditarInadimplencia = function(origem, id) {
        if (!modalEditarInadimplencia) return;

        document.getElementById('editInadimplenciaOrigem').value = origem;
        document.getElementById('editInadimplenciaId').value = id;

        const boxManual = document.getElementById('boxCamposEdicaoManual');
        const boxFaturamento = document.getElementById('boxCamposEdicaoFaturamento');
        const btnExcluir = document.getElementById('btnExcluirPendenciaManual');

        if (origem === 'manual') {
            const item = manualDelinquencies.find(m => m.id === id);
            if (!item) return;

            if (boxManual) boxManual.style.display = 'block';
            if (boxFaturamento) boxFaturamento.style.display = 'none';
            if (btnExcluir) btnExcluir.style.display = 'inline-block';

            // Popula empresa
            const selEmp = document.getElementById('editManualEmpresa');
            selEmp.innerHTML = '';
            empresas.forEach(emp => {
                const opt = document.createElement('option');
                opt.value = emp.id;
                opt.textContent = emp.name;
                selEmp.appendChild(opt);
            });
            selEmp.value = item.company_id;

            document.getElementById('editManualContrato').value = item.contract_name || '';
            document.getElementById('editManualDataEmissao').value = item.issue_date || '';
            document.getElementById('editManualDataVencimento').value = item.due_date || '';
            document.getElementById('editManualValorTotal').value = window.BpoMoney.formatBRL(item.gross_amount);
            document.getElementById('editManualValorLiquido').value = (item.net_amount != null) ? window.BpoMoney.formatBRL(item.net_amount) : '';
            document.getElementById('editManualObservacoes').value = item.notes || '';

        } else {
            // Faturamento: campos de origem são somente para leitura
            const doc = billingDocs.find(d => d.id === id);
            if (!doc) return;

            if (boxManual) boxManual.style.display = 'none';
            if (boxFaturamento) boxFaturamento.style.display = 'block';
            if (btnExcluir) btnExcluir.style.display = 'none';

            const emp = companiesMap.get(doc.company_id);
            const ctr = contratosMap.get(doc.contract_id);
            const taxDetails = window.BpoFiscalUtils.extrairTaxDetails(doc);
            const fatTotal = window.BpoFiscalUtils.calcularFaturamentoTotalDoc(doc, taxDetails);

            document.getElementById('readEmpresaNome').value = emp ? emp.name : '-';
            document.getElementById('readContratoNome').value = ctr ? (ctr.code ? `${ctr.code} — ${ctr.name}` : ctr.name) : 'Avulso';
            document.getElementById('readDataEmissao').value = formatarDataBR(doc.issue_date);
            document.getElementById('readDataVencimento').value = formatarDataBR(doc.due_date);
            document.getElementById('readValorTotal').value = window.BpoMoney.formatBRL(fatTotal);
            document.getElementById('editFaturamentoObservacoes').value = (taxDetails && taxDetails.inadimplencia_obs) ? taxDetails.inadimplencia_obs : '';
        }

        modalEditarInadimplencia.style.display = 'flex';
    };

    async function salvarEdicaoInadimplenciaSubmit(e) {
        e.preventDefault();
        const origem = document.getElementById('editInadimplenciaOrigem').value;
        const id = document.getElementById('editInadimplenciaId').value;

        try {
            if (origem === 'manual') {
                const companyId = document.getElementById('editManualEmpresa').value;
                const contratoNome = document.getElementById('editManualContrato').value.trim();
                const dataEmissao = document.getElementById('editManualDataEmissao').value;
                const dataVencimento = document.getElementById('editManualDataVencimento').value;
                const valorTotalStr = document.getElementById('editManualValorTotal').value.trim();
                const valorLiquidoStr = document.getElementById('editManualValorLiquido').value.trim();
                const observacoes = document.getElementById('editManualObservacoes').value.trim();

                const brutoCents = window.BpoMoney.toCents(valorTotalStr);
                let liquidoDecimal = null;
                if (valorLiquidoStr) {
                    const liqCents = window.BpoMoney.toCents(valorLiquidoStr);
                    liquidoDecimal = window.BpoMoney.toDecimalString(liqCents);
                }

                const itemAtualizado = {
                    id,
                    company_id: companyId,
                    contract_name: contratoNome,
                    issue_date: dataEmissao,
                    due_date: dataVencimento,
                    gross_amount: window.BpoMoney.toDecimalString(brutoCents),
                    net_amount: liquidoDecimal,
                    notes: observacoes,
                    updated_at: new Date().toISOString()
                };

                await salvarPendenciaManualNoBanco(itemAtualizado);

            } else {
                // Origem Faturamento: atualiza apenas observações de cobrança/inadimplência dentro de description
                const doc = billingDocs.find(d => d.id === id);
                if (!doc) return;

                const observacoes = document.getElementById('editFaturamentoObservacoes').value.trim();
                const taxDetails = window.BpoFiscalUtils.extrairTaxDetails(doc) || {};
                taxDetails.inadimplencia_obs = observacoes;

                const novaDescricao = window.BpoFiscalUtils.serializarTaxDetails(doc.description, taxDetails);
                await window.BpoSupabase.request(`billing_documents?id=eq.${id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ description: novaDescricao })
                });

                doc.description = novaDescricao;
                doc.tax_details = taxDetails;
            }

            if (modalEditarInadimplencia) modalEditarInadimplencia.style.display = 'none';
            processarERenderizar();
            alert('Alterações salvas com sucesso!');

        } catch (err) {
            alert('Erro ao salvar alterações: ' + (err.message || err));
        }
    }

    async function excluirPendenciaManualClick() {
        const id = document.getElementById('editInadimplenciaId').value;
        if (!confirm('Tem certeza de que deseja excluir esta pendência manual?')) return;

        try {
            await excluirPendenciaManualNoBanco(id);
            if (modalEditarInadimplencia) modalEditarInadimplencia.style.display = 'none';
            processarERenderizar();
            alert('Pendência manual excluída com sucesso!');
        } catch (err) {
            alert('Erro ao excluir pendência manual: ' + err.message);
        }
    }

    // =========================================================================
    // INICIALIZAÇÃO E EVENTOS
    // =========================================================================

    function configurarEventos() {
        // Seletor de Empresa
        if (selectEmpresa) {
            selectEmpresa.addEventListener('change', (e) => {
                empresaAtivaId = e.target.value;
                processarERenderizar();
            });
        }

        // Botão Nova Pendência Manual
        if (btnNovaPendenciaManual) {
            btnNovaPendenciaManual.addEventListener('click', abrirModalNovaPendenciaManual);
        }

        // Submissão do Formulário Manual
        if (formPendenciaManual) {
            formPendenciaManual.addEventListener('submit', salvarPendenciaManualSubmit);
        }

        // Submissão do Formulário de Edição
        if (formEditarInadimplencia) {
            formEditarInadimplencia.addEventListener('submit', salvarEdicaoInadimplenciaSubmit);
        }

        // Excluir Pendência Manual
        const btnExcluir = document.getElementById('btnExcluirPendenciaManual');
        if (btnExcluir) {
            btnExcluir.addEventListener('click', excluirPendenciaManualClick);
        }

        // Botão Parametrização de Cobrança
        const btnParametrosCobranca = document.getElementById('btnParametrosCobranca');
        if (btnParametrosCobranca) {
            btnParametrosCobranca.addEventListener('click', abrirModalParametrosCobranca);
        }
        const btnNovaRegra = document.getElementById('btnNovaRegraCobranca');
        if (btnNovaRegra) {
            btnNovaRegra.addEventListener('click', () => adicionarRegraCobrancaUI());
        }
        const btnSalvarParam = document.getElementById('btnSalvarParametrosCobranca');
        if (btnSalvarParam) {
            btnSalvarParam.addEventListener('click', salvarParametrosCobranca);
        }
        const btnCopiarHtml = document.getElementById('btnCopiarHtmlCobranca');
        if (btnCopiarHtml) {
            btnCopiarHtml.addEventListener('click', copiarHtmlCobranca);
        }

        // Fechamento de Modais
        document.querySelectorAll('.modal-close, .btn-cancelar-modal').forEach(btn => {
            btn.addEventListener('click', () => {
                if (modalPendenciaManual) modalPendenciaManual.style.display = 'none';
                if (modalEditarInadimplencia) modalEditarInadimplencia.style.display = 'none';
                const mp = document.getElementById('modalParametrosCobranca');
                const mc = document.getElementById('modalCobrarEmail');
                if (mp) mp.style.display = 'none';
                if (mc) mc.style.display = 'none';
            });
        });

        // Fechar ao clicar no backdrop
        window.addEventListener('click', (e) => {
            if (e.target === modalPendenciaManual) modalPendenciaManual.style.display = 'none';
            if (e.target === modalEditarInadimplencia) modalEditarInadimplencia.style.display = 'none';
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        configurarEventos();
        carregarDadosInadimplencia();
    });

    // Exposição global para testes
    window.BpoInadimplencia = {
        calcularDiasAtraso,
        extrairPendenciasInadimplentes,
        calcularValorLiquidoImpostosDoc
    };

// ============================================================================
// MÓDULO DE COBRANÇA: PARAMETRIZAÇÃO E GERAÇÃO DE E-MAIL HTML
// ============================================================================
let regrasCobrancaCache = [];
let htmlCobrancaAtual = '';

async function carregarRegrasCobranca() {
    try {
        const res = await window.BpoSupabase.request('collection_email_rules?order=days_overdue.asc', { method: 'GET' });
        regrasCobrancaCache = Array.isArray(res) ? res : [];
    } catch (e) {
        console.warn('Regras de cobrança ainda não disponíveis:', e.message);
        regrasCobrancaCache = [];
    }
    return regrasCobrancaCache;
}

function corPadraoEmpresa(nome) {
    const n = (nome || '').toLowerCase();
    if (n.includes('mar')) return '#f58220';
    if (n.includes('dzm') || n.includes('d.z.m')) return '#7c3aed';
    if (n.includes('ybox')) return '#eab308';
    return '#f58220';
}

async function abrirModalParametrosCobranca() {
    const modal = document.getElementById('modalParametrosCobranca');
    if (!modal) return;

    // 1. Empresas (Cor e Logo)
    const listaEmp = document.getElementById('listaParamEmpresas');
    listaEmp.innerHTML = empresas.map(emp => {
        const cor = emp.collection_color || corPadraoEmpresa(emp.name);
        const logo = emp.logo_url || '';
        return `
            <div class="param-empresa-item" data-id="${emp.id}" style="display: grid; grid-template-columns: 1.4fr auto 1.6fr auto; gap: 10px; align-items: center; background: rgba(255,255,255,0.03); padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08);">
                <div style="font-weight: 600; color: #fff; font-size: 0.88rem;">${emp.name}</div>
                <div style="display: flex; align-items: center; gap: 6px;">
                    <label style="font-size: 0.75rem; color: var(--text-muted);">Cor:</label>
                    <input type="color" class="param-emp-cor" value="${cor}" style="width: 36px; height: 28px; border: none; background: none; cursor: pointer;">
                </div>
                <input type="text" class="form-input param-emp-logo" value="${logo.replace(/"/g, '&quot;')}" placeholder="URL da logo ou anexe ao lado" style="font-size: 0.78rem; padding: 6px 8px;">
                <label class="btn btn-secondary btn-sm" style="cursor: pointer; margin: 0; font-size: 0.75rem;">
                    📎 Anexar
                    <input type="file" accept="image/*" style="display: none;" onchange="window.lerLogoArquivo(this)">
                </label>
            </div>
        `;
    }).join('');

    // 2. Regras por dias de atraso
    await carregarRegrasCobranca();
    const listaRegras = document.getElementById('listaRegrasCobranca');
    listaRegras.innerHTML = '';
    if (regrasCobrancaCache.length === 0) {
        adicionarRegraCobrancaUI({ days_overdue: 1, subject_template: 'Lembrete de Vencimento – {{contrato}} (NF {{nf}})', body_template: 'Prezados,\n\nIdentificamos que a fatura abaixo encontra-se vencida há {{dias_atraso}} dia(s).\n\nGentileza acusar o recebimento.' });
    } else {
        regrasCobrancaCache.forEach(r => adicionarRegraCobrancaUI(r));
    }

    modal.style.display = 'flex';
}

window.lerLogoArquivo = function(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        const row = input.closest('.param-empresa-item');
        const inpLogo = row ? row.querySelector('.param-emp-logo') : null;
        if (inpLogo) inpLogo.value = e.target.result;
    };
    reader.readAsDataURL(file);
};

function adicionarRegraCobrancaUI(regra = {}) {
    const lista = document.getElementById('listaRegrasCobranca');
    const div = document.createElement('div');
    div.className = 'regra-cobranca-item';
    div.style.cssText = 'background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 12px;';
    div.innerHTML = `
        <div style="display: grid; grid-template-columns: 140px 1fr auto; gap: 10px; align-items: center; margin-bottom: 8px;">
            <div>
                <label class="form-label" style="margin-bottom: 3px;">Dias de atraso</label>
                <input type="number" min="1" class="form-input regra-dias" value="${regra.days_overdue || ''}" placeholder="Ex: 5">
            </div>
            <div>
                <label class="form-label" style="margin-bottom: 3px;">Assunto do E-mail</label>
                <input type="text" class="form-input regra-assunto" value="${(regra.subject_template || '').replace(/"/g, '&quot;')}" placeholder="Ex: Cobrança – {{contrato}} (NF {{nf}})">
            </div>
            <button type="button" class="btn btn-danger btn-sm" onclick="this.closest('.regra-cobranca-item').remove()" style="margin-top: 18px;">🗑️</button>
        </div>
        <div>
            <label class="form-label" style="margin-bottom: 3px;">Texto do E-mail</label>
            <textarea class="form-input regra-corpo" rows="4" placeholder="Digite o texto para essa quantidade de dias em atraso...">${regra.body_template || ''}</textarea>
        </div>
    `;
    lista.appendChild(div);
}

async function salvarParametrosCobranca() {
    const btn = document.getElementById('btnSalvarParametrosCobranca');
    btn.disabled = true;
    btn.textContent = 'Salvando...';

    try {
        // 1. Atualiza cor e logo de cada empresa
        const empRows = document.querySelectorAll('.param-empresa-item');
        for (const row of empRows) {
            const id = row.dataset.id;
            const cor = row.querySelector('.param-emp-cor').value;
            const logo = row.querySelector('.param-emp-logo').value.trim() || null;
            await window.BpoSupabase.request(`companies?id=eq.${id}`, {
                method: 'PATCH',
                body: JSON.stringify({ collection_color: cor, logo_url: logo })
            });
            const empObj = empresas.find(e => String(e.id) === String(id));
            if (empObj) {
                empObj.collection_color = cor;
                empObj.logo_url = logo;
            }
        }

        // 2. Recria regras de cobrança
        const regrasRows = document.querySelectorAll('.regra-cobranca-item');
        const novasRegras = [];
        for (const row of regrasRows) {
            const dias = parseInt(row.querySelector('.regra-dias').value, 10);
            const assunto = row.querySelector('.regra-assunto').value.trim();
            const corpo = row.querySelector('.regra-corpo').value.trim();
            if (!isNaN(dias) && dias >= 1 && corpo) {
                novasRegras.push({ days_overdue: dias, subject_template: assunto || null, body_template: corpo });
            }
        }

        // Limpa e insere (upsert por days_overdue)
        await window.BpoSupabase.request('collection_email_rules?days_overdue=gte.0', { method: 'DELETE' });
        if (novasRegras.length > 0) {
            await window.BpoSupabase.request('collection_email_rules', {
                method: 'POST',
                headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
                body: JSON.stringify(novasRegras)
            });
        }

        regrasCobrancaCache = novasRegras.sort((a, b) => a.days_overdue - b.days_overdue);
        document.getElementById('modalParametrosCobranca').style.display = 'none';
        alert('Parametrização salva com sucesso!');
    } catch (err) {
        alert('Erro ao salvar parametrização: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Salvar Parametrização';
    }
}

function aplicarPlaceholders(texto, dados) {
    return (texto || '')
        .replace(/\{\{contrato\}\}/gi, dados.contrato)
        .replace(/\{\{nf\}\}/gi, dados.nf)
        .replace(/\{\{vencimento\}\}/gi, dados.vencimento)
        .replace(/\{\{valor\}\}/gi, dados.valor)
        .replace(/\{\{dias_atraso\}\}/gi, String(dados.diasAtraso))
        .replace(/\{\{empresa\}\}/gi, dados.empresa);
}

function gerarHtmlEmailCobranca({ cor, logoUrl, empresaNome, titulo, corpoTexto, contratoNome, labelDocumento, nfNumero, valorFormatado, itens = null, totalFormatado = null }) {
    const corpoHtml = corpoTexto
        .split('\n')
        .map(l => l.trim() ? `<p style="margin: 0 0 10px 0; color: #e5e7eb; font-size: 14px; line-height: 1.55;">${l.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>` : '<br>')
        .join('');

    const logoHtml = logoUrl
        ? `<img src="${logoUrl}" alt="${empresaNome}" style="max-height: 44px; max-width: 180px; display: block;">`
        : `<span style="color: #ffffff; font-weight: 800; font-size: 18px; letter-spacing: 0.5px;">${empresaNome}</span>`;

    const listaItens = Array.isArray(itens) && itens.length > 0
        ? itens
        : [{ contrato: contratoNome, nf: nfNumero, vencimento: null, valor: valorFormatado }];

    const temVencimento = listaItens.some(i => i.vencimento);
    const linhasHtml = listaItens.map(i => `
        <tr style="background-color: #3f3f3f; color: #f3f4f6; border-bottom: 1px solid #4b5563;">
          <td style="padding: 12px 14px; font-size: 13px;">${i.contrato}</td>
          <td style="padding: 12px 14px; font-size: 13px;">${i.nf}</td>
          ${temVencimento ? `<td style="padding: 12px 14px; font-size: 13px;">${i.vencimento || '-'}</td>` : ''}
          <td style="padding: 12px 14px; font-size: 13px; font-weight: 700;">${i.valor}</td>
        </tr>
    `).join('');

    const totalRowHtml = (listaItens.length > 1 && totalFormatado) ? `
        <tr style="background-color: #262626; color: ${cor};">
          <td colspan="${temVencimento ? 3 : 2}" style="padding: 12px 14px; font-size: 13px; font-weight: 700; text-align: right;">Total em Aberto:</td>
          <td style="padding: 12px 14px; font-size: 14px; font-weight: 800;">${totalFormatado}</td>
        </tr>
    ` : '';

    return `
<div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 660px; margin: 0 auto; border: 2px solid ${cor}; border-radius: 10px; overflow: hidden; background-color: #333333;">
  <div style="background-color: ${cor}; padding: 18px 28px;">
    ${logoHtml}
  </div>
  <div style="padding: 28px; background-color: #333333; color: #e5e7eb;">
    <h2 style="margin: 0 0 18px 0; color: ${cor}; font-size: 20px; font-weight: 700;">${titulo}</h2>
    ${corpoHtml}
    <table style="width: 100%; border-collapse: collapse; margin: 22px 0; border-radius: 8px; overflow: hidden;">
      <thead>
        <tr style="background-color: ${cor}; color: #111827;">
          <th style="padding: 12px 14px; text-align: left; font-size: 13px; font-weight: 700;">Contrato de Prestação de Serviços</th>
          <th style="padding: 12px 14px; text-align: left; font-size: 13px; font-weight: 700;">${labelDocumento || 'NFS-e'}</th>
          ${temVencimento ? '<th style="padding: 12px 14px; text-align: left; font-size: 13px; font-weight: 700;">Vencimento</th>' : ''}
          <th style="padding: 12px 14px; text-align: left; font-size: 13px; font-weight: 700;">R$</th>
        </tr>
      </thead>
      <tbody>
        ${linhasHtml}
        ${totalRowHtml}
      </tbody>
    </table>
    <p style="margin: 16px 0 0 0; color: #e5e7eb; font-size: 14px;">Gentileza acusar o recebimento.</p>
  </div>
</div>`.trim();
}

window.abrirModalCobrarTodas = async function(companyId, chaveContrato) {
    const itens = extrairPendenciasInadimplentes().filter(
        p => String(p.company_id) === String(companyId) &&
             String(p.contract_id || p.contrato_nome || '').trim() === String(chaveContrato).trim()
    );
    if (itens.length === 0) return;

    await carregarRegrasCobranca();

    // Ordena pelo maior atraso para pegar a regra mais severa/aproximada
    const ordenados = [...itens].sort((a, b) => (b.dias_atraso || 0) - (a.dias_atraso || 0));
    const maisAtrasado = ordenados[0];

    const emp = empresas.find(e => String(e.id) === String(companyId)) || {};
    const cor = emp.collection_color || corPadraoEmpresa(emp.name);
    const logoUrl = emp.logo_url || '';

    let emailContrato = '';
    let ctr = null;
    if (maisAtrasado.contract_id && contratosMap.has(String(maisAtrasado.contract_id))) {
        ctr = contratosMap.get(String(maisAtrasado.contract_id));
        if (ctr && ctr.billing_email) emailContrato = ctr.billing_email;
    }

    const maxDiasAtraso = maisAtrasado.dias_atraso || 1;
    let regra = regrasCobrancaCache.find(r => r.days_overdue === maxDiasAtraso);
    if (!regra && regrasCobrancaCache.length > 0) {
        const elegiveis = regrasCobrancaCache.filter(r => r.days_overdue <= maxDiasAtraso);
        regra = elegiveis.length > 0 ? elegiveis[elegiveis.length - 1] : regrasCobrancaCache[0];
    }

    const isLocacao = maisAtrasado.origem === 'locacao' ||
        (ctr && (ctr.contract_type === 'rental' || (ctr.name || '').toLowerCase().includes('loca'))) ||
        (maisAtrasado.contrato_nome || '').toLowerCase().includes('loca') ||
        (maisAtrasado.doc_type || '').toLowerCase() === 'fatura';
    const labelDocumento = isLocacao ? 'Fatura' : 'NFS-e';

    let totalCents = 0n;
    const listaNfs = [];
    const itensTabela = itens.map(it => {
        totalCents += (it.valor_total_cents || 0n);
        const nfNum = it.numero_documento || it.document_number || '-';
        if (nfNum !== '-') listaNfs.push(nfNum);
        return {
            contrato: it.contrato_nome || '-',
            nf: nfNum,
            vencimento: formatarDataBR(it.due_date),
            valor: window.BpoMoney.formatBRL(it.valor_total_cents)
        };
    });

    const totalFormatado = window.BpoMoney.formatBRL(totalCents);
    const nfsResumo = listaNfs.length > 0 ? listaNfs.join(', ') : '-';

    const dadosTpl = {
        contrato: maisAtrasado.contrato_nome || '-',
        nf: nfsResumo,
        vencimento: formatarDataBR(maisAtrasado.due_date),
        valor: totalFormatado,
        diasAtraso: maxDiasAtraso,
        empresa: emp.name || ''
    };

    let assunto = regra && regra.subject_template
        ? aplicarPlaceholders(regra.subject_template, dadosTpl)
        : `Cobrança Consolidada – ${dadosTpl.contrato} (${itens.length} ${labelDocumento}s)`;
    if (isLocacao) {
        assunto = assunto.replace(/\bNFS-e\b/gi, 'Fatura').replace(/\bNF\b/g, 'Fatura');
    }

    const corpoTexto = regra && regra.body_template
        ? aplicarPlaceholders(regra.body_template, dadosTpl)
        : `Prezados,\n\nIdentificamos ${itens.length} faturas em aberto, sendo a mais antiga vencida há ${maxDiasAtraso} dia(s) (${dadosTpl.vencimento}).`;

    htmlCobrancaAtual = gerarHtmlEmailCobranca({
        cor,
        logoUrl,
        empresaNome: emp.name || 'Empresa',
        titulo: `Faturamento – ${dadosTpl.contrato}`,
        corpoTexto,
        contratoNome: dadosTpl.contrato,
        labelDocumento,
        itens: itensTabela,
        totalFormatado
    });

    document.getElementById('cobrarPara').value = emailContrato;
    document.getElementById('cobrarAssunto').value = assunto;
    document.getElementById('cobrarRegraInfo').textContent = regra
        ? `Regra aplicada (maior atraso: ${maxDiasAtraso}d): ${regra.days_overdue} dia(s)`
        : `Modelo padrão (maior atraso: ${maxDiasAtraso}d)`;
    document.getElementById('cobrarPreviewHtml').innerHTML = htmlCobrancaAtual;

    const atualizarMailto = () => {
        const para = document.getElementById('cobrarPara').value.trim();
        const subj = document.getElementById('cobrarAssunto').value.trim();
        const linhasPlain = itensTabela.map(i => `- ${i.contrato} | ${labelDocumento}: ${i.nf} | Vencimento: ${i.vencimento} | Valor: ${i.valor}`).join('\n');
        const bodyPlain = `${corpoTexto}\n\n${linhasPlain}\nTotal em Aberto: ${totalFormatado}\n\nGentileza acusar o recebimento.`;
        document.getElementById('btnAbrirMailtoCobranca').href =
            `mailto:${encodeURIComponent(para)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(bodyPlain)}`;
    };
    atualizarMailto();
    document.getElementById('cobrarPara').oninput = atualizarMailto;
    document.getElementById('cobrarAssunto').oninput = atualizarMailto;

    document.getElementById('modalCobrarEmail').style.display = 'flex';
};

window.abrirModalCobrar = async function(origem, id) {
    const item = extrairPendenciasInadimplentes().find(
        p => p.origem === origem && String(p.id) === String(id)
    );
    if (!item) return;

    await carregarRegrasCobranca();

    const emp = empresas.find(e => String(e.id) === String(item.company_id)) || {};
    const cor = emp.collection_color || corPadraoEmpresa(emp.name);
    const logoUrl = emp.logo_url || '';

    // Busca e-mail do contrato se houver contract_id
    let emailContrato = '';
    let ctr = null;
    if (item.contract_id && contratosMap.has(String(item.contract_id))) {
        ctr = contratosMap.get(String(item.contract_id));
        if (ctr && ctr.billing_email) emailContrato = ctr.billing_email;
    }

    const diasAtraso = item.dias_atraso || 1;
    // Seleciona regra exata para os dias de atraso ou a maior regra <= diasAtraso
    let regra = regrasCobrancaCache.find(r => r.days_overdue === diasAtraso);
    if (!regra && regrasCobrancaCache.length > 0) {
        const elegiveis = regrasCobrancaCache.filter(r => r.days_overdue <= diasAtraso);
        regra = elegiveis.length > 0 ? elegiveis[elegiveis.length - 1] : regrasCobrancaCache[0];
    }

    const isLocacao = item.origem === 'locacao' ||
        (ctr && (ctr.contract_type === 'rental' || (ctr.name || '').toLowerCase().includes('loca'))) ||
        (item.contrato_nome || '').toLowerCase().includes('loca') ||
        (item.doc_type || '').toLowerCase() === 'fatura';
    const labelDocumento = isLocacao ? 'Fatura' : 'NFS-e';

    const dadosTpl = {
        contrato: item.contrato_nome || '-',
        nf: item.numero_documento || item.document_number || '-',
        vencimento: formatarDataBR(item.due_date),
        valor: window.BpoMoney.formatBRL(item.valor_total_cents),
        diasAtraso,
        empresa: emp.name || ''
    };

    let assunto = regra && regra.subject_template
        ? aplicarPlaceholders(regra.subject_template, dadosTpl)
        : `Cobrança – ${dadosTpl.contrato} (${labelDocumento} ${dadosTpl.nf})`;
    if (isLocacao) {
        assunto = assunto.replace(/\bNFS-e\b/gi, 'Fatura').replace(/\bNF\b/g, 'Fatura');
    }

    const corpoTexto = regra && regra.body_template
        ? aplicarPlaceholders(regra.body_template, dadosTpl)
        : `Prezados,\n\nIdentificamos que a fatura abaixo encontra-se vencida há ${diasAtraso} dia(s) (vencimento em ${dadosTpl.vencimento}).`;

    htmlCobrancaAtual = gerarHtmlEmailCobranca({
        cor,
        logoUrl,
        empresaNome: emp.name || 'Empresa',
        titulo: `Faturamento – ${dadosTpl.contrato}`,
        corpoTexto,
        contratoNome: dadosTpl.contrato,
        labelDocumento,
        nfNumero: dadosTpl.nf,
        valorFormatado: dadosTpl.valor
    });

    document.getElementById('cobrarPara').value = emailContrato;
    document.getElementById('cobrarAssunto').value = assunto;
    document.getElementById('cobrarRegraInfo').textContent = regra
        ? `Regra aplicada: ${regra.days_overdue} dia(s) de atraso`
        : 'Modelo padrão (sem regra cadastrada)';
    document.getElementById('cobrarPreviewHtml').innerHTML = htmlCobrancaAtual;

    const atualizarMailto = () => {
        const para = document.getElementById('cobrarPara').value.trim();
        const subj = document.getElementById('cobrarAssunto').value.trim();
        const bodyPlain = `${corpoTexto}\n\nContrato: ${dadosTpl.contrato} | NF: ${dadosTpl.nf} | Vencimento: ${dadosTpl.vencimento} | Valor: ${dadosTpl.valor}\n\nGentileza acusar o recebimento.`;
        document.getElementById('btnAbrirMailtoCobranca').href =
            `mailto:${encodeURIComponent(para)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(bodyPlain)}`;
    };
    atualizarMailto();
    document.getElementById('cobrarPara').oninput = atualizarMailto;
    document.getElementById('cobrarAssunto').oninput = atualizarMailto;

    document.getElementById('modalCobrarEmail').style.display = 'flex';
};

async function copiarHtmlCobranca() {
    const btn = document.getElementById('btnCopiarHtmlCobranca');
    const orig = btn.textContent;
    try {
        if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
            const htmlBlob = new Blob([htmlCobrancaAtual], { type: 'text/html' });
            const textBlob = new Blob([document.getElementById('cobrarPreviewHtml')?.innerText || ''], { type: 'text/plain' });
            await navigator.clipboard.write([
                new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob })
            ]);
        } else {
            await navigator.clipboard.writeText(htmlCobrancaAtual);
        }
        btn.textContent = '✅ Visual Copiado! Cole no Outlook (Ctrl+V)';
        setTimeout(() => { btn.textContent = orig; }, 3000);
    } catch {
        try {
            await navigator.clipboard.writeText(htmlCobrancaAtual);
            btn.textContent = '✅ HTML Copiado!';
            setTimeout(() => { btn.textContent = orig; }, 2000);
        } catch {
            alert('Não foi possível copiar automaticamente.');
        }
    }
}

})();
