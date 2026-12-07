/**
 * m03_app.js - Lógica Principal do Redesign do Módulo 03
 * - Seleção de Competência na barra superior
 * - Resumo por Técnico na área central (cards no modelo da imagem)
 * - Lateral direita com lista de status (Pendente / OK) e Exportação PDF do técnico
 * - Alimentação de faturamento por planilha vinculada ao técnico selecionado
 * - Modais completos de cadastro de Técnicos, Contratos, Setores e Tarefas/Pesos
 */
(function(window) {
  'use strict';

  const M03 = {
    competencia: '2026-10',
    selectedTecnicoId: null,
    tecnicoSelecionadoParaPlanilha: null,

    async init() {
      this.initCompetenciaSelector();
      this.bindEvents();
      this.renderTecnicosStatusList();
      this.renderCentralCards();
      this.initModals();
      this.initPainelProdutividade();

      // 1. Sincroniza Cadastros Globais (Técnicos, Contratos, Setores, Tarefas) do Supabase
      if (window.M03Cadastros && window.M03Cadastros.carregarCadastrosDoSupabase) {
        const atualizou = await window.M03Cadastros.carregarCadastrosDoSupabase();
        if (atualizou) {
          this.renderTecnicosStatusList();
          this.renderCentralCards();
        }
      }

      // 2. Hidratação dos faturamentos apurados da competência
      if (window.M03Cadastros && window.M03Cadastros.sincronizarDoSupabase) {
        await window.M03Cadastros.sincronizarDoSupabase(this.competencia);
        this.renderTecnicosStatusList();
        this.renderCentralCards();
      }
    },

    // -------------------------------------------------------------
    // Formatadores Seguros
    // -------------------------------------------------------------
    formatMoeda(val) {
      if (val === null || val === undefined || isNaN(Number(val))) return '0,00';
      return Number(val).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },

    formatPct(val) {
      if (val === null || val === undefined || isNaN(Number(val))) return '0%';
      return `${Math.round(Number(val) * 100)}%`;
    },
    // -------------------------------------------------------------
    // Competência e Roteamento de URL
    // -------------------------------------------------------------
    mesesMap: {
      'janeiro': '01', 'fevereiro': '02', 'marco': '03', 'abril': '04',
      'maio': '05', 'junho': '06', 'julho': '07', 'agosto': '08',
      'setembro': '09', 'outubro': '10', 'novembro': '11', 'dezembro': '12'
    },
    mesesReverso: {
      '01': 'janeiro', '02': 'fevereiro', '03': 'marco', '04': 'abril',
      '05': 'maio', '06': 'junho', '07': 'julho', '08': 'agosto',
      '09': 'setembro', '10': 'outubro', '11': 'novembro', '12': 'dezembro'
    },

    detectCompetenciaFromUrl() {
      // 1. Verifica query param ?comp=...
      const urlParams = new URLSearchParams(window.location.search);
      const paramComp = urlParams.get('comp') || urlParams.get('competencia') || urlParams.get('periodo');
      if (paramComp) {
        const clean = paramComp.toLowerCase().trim();
        if (this.mesesMap[clean]) {
          return `2026-${this.mesesMap[clean]}`;
        }
        if (/^\d{4}-\d{2}$/.test(clean)) {
          return clean;
        }
      }

      // 2. Verifica pathname: ex: /medicao_mensal/outubro ou /medicao_mensal/2026-10
      const pathParts = window.location.pathname.split('/').filter(Boolean);
      const lastPart = pathParts[pathParts.length - 1];
      if (lastPart && lastPart !== 'medicao_mensal.html' && lastPart !== 'medicao_mensal') {
        const clean = lastPart.toLowerCase().trim();
        if (this.mesesMap[clean]) {
          return `2026-${this.mesesMap[clean]}`;
        }
        if (/^\d{4}-\d{2}$/.test(clean)) {
          return clean;
        }
      }

      return '2026-10';
    },

    updateUrlForCompetencia(comp) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('comp', comp);
        window.history.replaceState({ comp }, '', url.toString());
      } catch (e) {
        // Fallback em ambientes com restrição de pushState
      }
    },

    initCompetenciaSelector() {
      this.competencia = this.detectCompetenciaFromUrl();

      const inputComp = document.getElementById('inputCompetenciaNav');
      const selectOld = document.getElementById('selectCompetenciaNav');

      if (inputComp) {
        inputComp.value = this.competencia;

        inputComp.addEventListener('change', async (e) => {
          if (!e.target.value) return;
          this.competencia = e.target.value;
          this.updateUrlForCompetencia(this.competencia);
          this.renderTecnicosStatusList();
          this.renderCentralCards();

          if (window.M03Cadastros && window.M03Cadastros.sincronizarDoSupabase) {
            await window.M03Cadastros.sincronizarDoSupabase(this.competencia);
            this.renderTecnicosStatusList();
            this.renderCentralCards();
          }
        });
      } else if (selectOld) {
        // Fallback caso algum contexto legado ainda utilize select
        selectOld.value = this.competencia;
        selectOld.addEventListener('change', async (e) => {
          this.competencia = e.target.value;
          this.updateUrlForCompetencia(this.competencia);
          this.renderTecnicosStatusList();
          this.renderCentralCards();

          if (window.M03Cadastros && window.M03Cadastros.sincronizarDoSupabase) {
            await window.M03Cadastros.sincronizarDoSupabase(this.competencia);
            this.renderTecnicosStatusList();
            this.renderCentralCards();
          }
        });
      }

      // Suporte para botão voltar/avançar do navegador
      window.addEventListener('popstate', async () => {
        this.competencia = this.detectCompetenciaFromUrl();
        if (inputComp) inputComp.value = this.competencia;
        if (selectOld) selectOld.value = this.competencia;
        this.renderTecnicosStatusList();
        this.renderCentralCards();

        if (window.M03Cadastros && window.M03Cadastros.sincronizarDoSupabase) {
          await window.M03Cadastros.sincronizarDoSupabase(this.competencia);
          this.renderTecnicosStatusList();
          this.renderCentralCards();
        }
      });
    },

    // -------------------------------------------------------------
    // Bind Events Gerais
    // -------------------------------------------------------------
    bindEvents() {
      // Toggle Lateral Esquerda (Tópicos 2+3 unificados)
      const btnToggle = document.getElementById('btnToggleParametros');
      const boxParams = document.getElementById('boxParametrosUnificados');
      if (btnToggle && boxParams) {
        btnToggle.addEventListener('click', () => {
          const isHidden = boxParams.style.display === 'none';
          boxParams.style.display = isHidden ? 'block' : 'none';
          btnToggle.innerHTML = isHidden ? '👁️ Ocultar Parâmetros' : '⚙️ Exibir Parâmetros';
        });
      }

      // Botão Cadastros na barra / lateral
      const btnOpenCadastros = document.getElementById('btnOpenCadastros');
      if (btnOpenCadastros) {
        btnOpenCadastros.addEventListener('click', () => {
          this.openModalCadastros();
        });
      }

      // Drag and Drop e Input de Planilha
      const dropzone = document.getElementById('excelDropzone');
      const fileInput = document.getElementById('excelFileInput');

      if (dropzone && fileInput) {
        dropzone.addEventListener('click', () => fileInput.click());
        dropzone.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('drag-active');
        });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-active'));
        dropzone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('drag-active');
          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            this.handleExcelFile(e.dataTransfer.files[0]);
          }
        });
        fileInput.addEventListener('change', (e) => {
          if (e.target.files && e.target.files[0]) {
            this.handleExcelFile(e.target.files[0]);
          }
        });
      }

      // Botão Limpar Tudo
      const btnClear = document.getElementById('btnClearData');
      if (btnClear) {
        btnClear.addEventListener('click', () => {
          if (confirm('Deseja limpar todos os faturamentos desta competência?')) {
            const tecnicos = window.M03Cadastros.getTecnicos();
            tecnicos.forEach(t => window.M03Cadastros.removerFaturamento(this.competencia, t.id));
            this.renderTecnicosStatusList();
            this.renderCentralCards();
            alert('Dados da competência resetados.');
          }
        });
      }

      // Botão Carregar Amostra
      const btnSample = document.getElementById('btnResetSample');
      if (btnSample) {
        btnSample.addEventListener('click', () => {
          this.carregarAmostraDemo();
        });
      }
    },

    // -------------------------------------------------------------
    // Planilha Excel e Atribuição de Faturamento
    // -------------------------------------------------------------
    handleExcelFile(file) {
      if (!file) return;

      if (typeof XLSX === 'undefined') {
        alert('A biblioteca de leitura de planilhas (XLSX) não pôde ser carregada. Por favor, recarregue a página.');
        return;
      }

      if (!window.MensalExcelParser || typeof window.MensalExcelParser.parseWorkbook !== 'function') {
        alert('O motor de leitura do Módulo 03 não está disponível. Por favor, recarregue a página.');
        return;
      }

      const tecnicos = window.M03Cadastros.getTecnicos();
      if (tecnicos.length === 0) {
        alert('Nenhum técnico cadastrado! Cadastre técnicos primeiro.');
        return;
      }

      // Se houver técnico selecionado na lista direita, sugere ele, senão pergunta
      let targetTec = null;
      if (this.selectedTecnicoId) {
        targetTec = tecnicos.find(t => t.id === this.selectedTecnicoId);
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const parsed = window.MensalExcelParser.parseWorkbook(workbook);

          // Converte o arquivo original para Base64 para permitir download posterior
          let binary = '';
          const len = data.byteLength;
          // Chunking para evitar stack overflow em arquivos maiores
          const chunkSize = 8192;
          for (let i = 0; i < len; i += chunkSize) {
            const chunk = data.subarray(i, Math.min(i + chunkSize, len));
            binary += String.fromCharCode.apply(null, chunk);
          }
          const fileBase64 = window.btoa(binary);

          // 1. Prioridade: Se o usuário selecionou ou clicou em "Importar Planilha" de um técnico/credenciado específico,
          // a importação DEVE ser atribuída exatamente a esse credenciado selecionado!
          let tecEscolhido = targetTec;

          // 2. Se nenhum técnico estava previamente selecionado, tenta auto-identificar pelo prestador ou oficiais da planilha
          if (!tecEscolhido) {
            let matchTec = null;
            // Verifica prestador / credenciado da planilha (ex: "GB CLIMATIZAÇÃO (GABRIEL)")
            if (parsed.metadata && parsed.metadata.prestador) {
              const prestNorm = parsed.metadata.prestador.toUpperCase();
              matchTec = tecnicos.find(t => prestNorm.includes(t.nome.toUpperCase()) || t.nome.toUpperCase().includes(prestNorm));
            }
            // Verifica oficiais da planilha (ex: "FLÁVIO", "VICTOR HUGO")
            if (!matchTec && parsed.metadata && parsed.metadata.oficiais && parsed.metadata.oficiais.length > 0) {
              for (const ofc of parsed.metadata.oficiais) {
                const ofcNorm = ofc.toUpperCase();
                matchTec = tecnicos.find(t => ofcNorm.includes(t.nome.toUpperCase()) || t.nome.toUpperCase().includes(ofcNorm));
                if (matchTec) break;
              }
            }
            tecEscolhido = matchTec;
          }

          if (!tecEscolhido) {
            const opcoes = tecnicos.map((t, i) => `${i + 1} - ${t.nome}`).join('\n');
            const resp = prompt(`Selecione o número do técnico/credenciado para esta planilha:\n${opcoes}`, '1');
            const idx = parseInt(resp, 10) - 1;
            if (tecnicos[idx]) {
              tecEscolhido = tecnicos[idx];
            } else {
              tecEscolhido = tecnicos[0];
            }
          }

          // Verifica a competência detectada na planilha (ex: "01/2026")
          let competenciaAlvo = this.competencia;
          if (parsed.metadata && parsed.metadata.competencia) {
            const compParts = parsed.metadata.competencia.split('/');
            if (compParts.length === 2) {
              const compPlanilha = `${compParts[1]}-${compParts[0].padStart(2, '0')}`;
              
              // Se a competência da planilha for diferente da competência selecionada na tela:
              if (compPlanilha !== this.competencia) {
                const mesNomePlanilha = parsed.metadata.competencia; // ex: "01/2026"
                const [anoAtivo, mesAtivo] = this.competencia.split('-');
                const compAtivaFormatada = `${mesAtivo}/${anoAtivo}`;

                const desejaImportar = confirm(
                  `⚠️ Atenção: Divergência de Competência detectada!\n\n` +
                  `• Competência selecionada na tela: ${compAtivaFormatada}\n` +
                  `• Competência detectada na planilha: ${mesNomePlanilha}\n\n` +
                  `Deseja prosseguir com a importação na competência selecionada (${compAtivaFormatada})?`
                );

                if (!desejaImportar) {
                  const fileInput = document.getElementById('excelFileInput');
                  if (fileInput) fileInput.value = '';
                  return;
                }

                // Usuário confirmou que deseja importar na competência selecionada
                competenciaAlvo = this.competencia;
              }
            }
          }

          // Salvar faturamento do técnico com o arquivo em base64 na competência selecionada
          this.competencia = competenciaAlvo;
          this.processarFaturamentoTecnico(tecEscolhido, parsed, file.name, fileBase64);

          // Limpa o valor do input file para permitir selecionar o mesmo arquivo novamente se desejar
          const fileInput = document.getElementById('excelFileInput');
          if (fileInput) fileInput.value = '';

          const notice = document.getElementById('fileInfoNotice');
          const fileNameEl = document.getElementById('activeFileName');
          const fileBadge = document.getElementById('fileBadge');
          if (notice && fileNameEl && fileBadge) {
            notice.style.display = 'block';
            fileNameEl.textContent = `${file.name} ➔ ${tecEscolhido.nome}`;
            fileBadge.style.display = 'inline';
          }

          alert(`Faturamento de ${tecEscolhido.nome} importado e apurado com sucesso para ${this.competencia}!`);
          this.renderTecnicosStatusList();
          this.renderCentralCards();
        } catch (err) {
          console.error('Erro ao processar planilha no M03:', err);
          alert('Erro ao processar planilha: ' + (err.message || err));
        }
      };

      reader.onerror = (err) => {
        console.error('Erro no FileReader:', err);
        alert('Não foi possível ler o arquivo selecionado.');
      };

      reader.readAsArrayBuffer(file);
    },

    processarFaturamentoTecnico(tecnico, parsed, fileName = '', fileBase64 = null) {
      const q = parsed.quantitativos || {};
      const tarefas = window.M03Cadastros.getTarefas();
      
      // Mapeamento de quantidades planejadas, executadas e percentuais
      const quantMap = {
        'MENSAL': {
          planejado: q.preventivaMensal?.planejado !== undefined && q.preventivaMensal?.planejado !== null ? q.preventivaMensal.planejado : (q.equipamentosAtivos?.planejado || 0),
          executado: q.preventivaMensal?.executado !== undefined && q.preventivaMensal?.executado !== null ? q.preventivaMensal.executado : (q.preventivaMensal?.planejado || 0)
        },
        'PREVENTIVA MENSAL': {
          planejado: q.preventivaMensal?.planejado !== undefined && q.preventivaMensal?.planejado !== null ? q.preventivaMensal.planejado : (q.equipamentosAtivos?.planejado || 0),
          executado: q.preventivaMensal?.executado !== undefined && q.preventivaMensal?.executado !== null ? q.preventivaMensal.executado : (q.preventivaMensal?.planejado || 0)
        },
        'PMOC MENSAL': {
          planejado: q.preventivaMensal?.planejado !== undefined && q.preventivaMensal?.planejado !== null ? q.preventivaMensal.planejado : (q.equipamentosAtivos?.planejado || 0),
          executado: q.preventivaMensal?.executado !== undefined && q.preventivaMensal?.executado !== null ? q.preventivaMensal.executado : (q.preventivaMensal?.planejado || 0)
        },
        'SEMESTRAL': {
          planejado: q.preventivaSemestral?.planejado !== undefined && q.preventivaSemestral?.planejado !== null ? q.preventivaSemestral.planejado : '—',
          executado: q.preventivaSemestral?.executado !== undefined && q.preventivaSemestral?.executado !== null ? q.preventivaSemestral.executado : '—'
        },
        'PREVENTIVA SEMESTRAL': {
          planejado: q.preventivaSemestral?.planejado !== undefined && q.preventivaSemestral?.planejado !== null ? q.preventivaSemestral.planejado : '—',
          executado: q.preventivaSemestral?.executado !== undefined && q.preventivaSemestral?.executado !== null ? q.preventivaSemestral.executado : '—'
        },
        'PMOC SEMESTRAL': {
          planejado: q.preventivaSemestral?.planejado !== undefined && q.preventivaSemestral?.planejado !== null ? q.preventivaSemestral.planejado : '—',
          executado: q.preventivaSemestral?.executado !== undefined && q.preventivaSemestral?.executado !== null ? q.preventivaSemestral.executado : '—'
        },
        'CORRETIVA': {
          planejado: q.corretiva?.planejado !== undefined && q.corretiva?.planejado !== null ? q.corretiva.planejado : 0,
          executado: q.corretiva?.executado !== undefined && q.corretiva?.executado !== null ? q.corretiva.executado : 0
        },
        'MANUTENCAO CORRETIVA': {
          planejado: q.corretiva?.planejado !== undefined && q.corretiva?.planejado !== null ? q.corretiva.planejado : 0,
          executado: q.corretiva?.executado !== undefined && q.corretiva?.executado !== null ? q.corretiva.executado : 0
        },
        'EPI': {
          planejado: q.epi?.planejado !== undefined && q.epi?.planejado !== null ? q.epi.planejado : 0,
          executado: q.epi?.executado !== undefined && q.epi?.executado !== null ? q.epi.executado : 0
        }
      };

      const valorContrato = Number(tecnico.valorContrato) || window.M03Cadastros.getValorPadraoNivel(tecnico.nivel);

      // Calcular itens
      const itensCalculados = tarefas.map(tar => {
        const nomeNorm = tar.nome.toUpperCase();
        let planQtd = '—';
        let execQtd = '—';
        let execPct = 1.0;

        if (quantMap[nomeNorm]) {
          const itemQ = quantMap[nomeNorm];
          planQtd = itemQ.planejado;
          execQtd = itemQ.executado;
          if (planQtd && !isNaN(Number(planQtd)) && Number(planQtd) > 0) {
            execPct = (Number(execQtd) || 0) / Number(planQtd);
          } else {
            execPct = 1.0;
          }
        }
        execPct = Math.min(1.0, Math.max(0.0, execPct));

        const pesoPct = Number(tar.peso) / 100;
        const valorItem = valorContrato * pesoPct;
        const totalItem = valorItem * execPct;

        return {
          descricao: tar.nome,
          planejado: planQtd,
          executadoQtd: execQtd,
          executado: execPct,
          peso: pesoPct,
          valor: valorItem,
          total: totalItem
        };
      });

      // Excedente: quantidade de máquinas que excederem 500 na soma de Mensais e Semestrais
      const mensalExecNum = Number(q.preventivaMensal?.executado) || 0;
      const semestralExecNum = (q.preventivaSemestral?.executado !== '-' && q.preventivaSemestral?.executado !== '—') ? (Number(q.preventivaSemestral?.executado) || 0) : 0;
      const somaMensalSemestral = mensalExecNum + semestralExecNum;
      const excedenteDiff = Math.max(0, somaMensalSemestral - 500);
      const tarifaExcedente = 10.75;
      const unitExcedente = 3.50;
      const totalExcedente = excedenteDiff > 0 ? (excedenteDiff * (tarifaExcedente + unitExcedente)) : 0;

      const subtotal = itensCalculados.reduce((acc, it) => acc + it.total, 0) + totalExcedente;

      // Incentivo Veicular:
      // O cálculo da porcentagem do incentivo veicular é feito através da média entre todas as outras tarefas anteriores (mensal, semestral, corretiva e epi).
      // Se o resultado for 100%, o incentivo será de R$ 1.000,00.
      // Se o resultado for de 90% a 99%, o incentivo será de R$ 750,00.
      // Se o resultado for menos de 90%, o incentivo será de R$ 0,00.
      const hasIncentivo = !!tecnico.hasIncentivoVeicular;
      let mediaTarefasPct = 1.0;
      if (itensCalculados.length > 0) {
        const somaPcts = itensCalculados.reduce((acc, it) => acc + (Number(it.executado) || 0), 0);
        mediaTarefasPct = somaPcts / itensCalculados.length;
      }

      // Arredonda percentual para número inteiro (ex: 95.4% -> 95) para avaliação segura das faixas
      const pctInt = Math.round(mediaTarefasPct * 100);

      let valorIncentivo = 0.0;
      if (hasIncentivo) {
        if (pctInt >= 100) {
          valorIncentivo = 1000.0;
        } else if (pctInt >= 90) {
          valorIncentivo = 750.0;
        } else {
          valorIncentivo = 0.0;
        }
      }

      const totalFinal = subtotal + valorIncentivo;

      const faturamentoData = {
        apurado: true,
        fileName: fileName,
        fileBase64: fileBase64 || null,
        valorContrato: valorContrato,
        itens: itensCalculados,
        excedente: {
          qtd: excedenteDiff,
          tarifa: tarifaExcedente,
          unitario: unitExcedente,
          total: totalExcedente
        },
        subtotal: subtotal,
        incentivoVeicular: {
          ativo: hasIncentivo,
          executado: mediaTarefasPct,
          valor: 1000.0,
          total: valorIncentivo
        },
        totalGeral: totalFinal,
        parsedFull: parsed
      };

      window.M03Cadastros.setFaturamento(this.competencia, tecnico.id, faturamentoData);
    },

    carregarAmostraDemo() {
      const tecnicos = window.M03Cadastros.getTecnicos();
      if (tecnicos.length === 0) {
        window.M03Cadastros.init();
      }
      const tecs = window.M03Cadastros.getTecnicos();
      
      // Amostra exata da imagem para o primeiro técnico
      tecs.forEach((tec, idx) => {
        const valorBase = Number(tec.valorContrato) || 6000;
        const mockParsed = {
          metadata: {
            contrato: 'STS36693/22',
            setor: 'Setor 01',
            competencia: this.competencia,
            oficiais: [tec.nome]
          },
          quantitativos: {
            preventivaMensal: { planejado: 415, executado: 415 },
            preventivaSemestral: { planejado: 80, executado: 80 },
            corretiva: { planejado: 16, executado: idx === 0 ? 16 : 15 },
            epi: { planejado: 21, executado: 21 }
          }
        };
        this.processarFaturamentoTecnico(tec, mockParsed, `Amostra_Ciclo_${this.competencia}_${tec.nome}.xlsx`);
      });

      alert(`Dados de demonstração carregados com sucesso para ${this.competencia}!`);
      this.renderTecnicosStatusList();
      this.renderCentralCards();
    },

    // -------------------------------------------------------------
    // Render: Lista Lateral Direita (Status de Faturamento)
    // -------------------------------------------------------------
    renderTecnicosStatusList() {
      const container = document.getElementById('tecnicosStatusList');
      if (!container) return;

      const tecnicos = window.M03Cadastros.getTecnicos();
      const faturamentos = window.M03Cadastros.listarFaturamentos(this.competencia);

      if (tecnicos.length === 0) {
        container.innerHTML = `
          <div style="padding: 16px; text-align: center; color: #94a3b8; font-size: 13px;">
            Nenhum técnico cadastrado.<br>
            <button class="btn btn-primary btn-sm" style="margin-top: 8px;" onclick="window.M03.openModalCadastros('tecnicos')">
              + Cadastrar Técnico
            </button>
          </div>
        `;
        return;
      }

      const contratos = window.M03Cadastros.getContratos();
      const setores = window.M03Cadastros.getSetores();

      let totalApurados = 0;

      const itemsHtml = tecnicos.map(tec => {
        const fat = faturamentos[tec.id];
        const isOk = !!fat && fat.apurado;
        if (isOk) totalApurados++;

        const isSelected = this.selectedTecnicoId === tec.id;
        const contrato = contratos.find(c => c.id === tec.contratoId) || { codigo: 'STS36693/22', nome: 'SEDUC' };
        const setor = setores.find(s => s.id === tec.setorId) || { nome: 'Setor 01' };

        return `
          <div class="tec-status-item ${isSelected ? 'selected' : ''}" 
               onclick="window.M03.selectTecnico('${tec.id}')"
               style="padding: 10px 12px; margin-bottom: 8px; border-radius: 8px; border: 1px solid ${isSelected ? '#3b82f6' : '#e2e8f0'}; background: ${isSelected ? '#eff6ff' : '#ffffff'}; cursor: pointer; transition: all 0.2s;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <strong style="font-size: 13px; color: #1e293b;">${tec.nome}</strong>
              ${isOk ? `
                <span class="badge badge-success" style="background: #dcfce7; color: #166534; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 12px;">
                  ✓ OK
                </span>
              ` : `
                <span class="badge badge-warning" style="background: #fef3c7; color: #92400e; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 12px;">
                  ⏳ Pendente
                </span>
              `}
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 11px; color: #64748b;">
              <span>${setor.nome} &bull; ${contrato.codigo}</span>
              <span>${isOk ? `R$ ${this.formatMoeda(fat.totalGeral)}` : 'R$ 0,00'}</span>
            </div>
          </div>
        `;
      }).join('');

      container.innerHTML = `
        <div style="margin-bottom: 12px; font-size: 12px; color: #475569; display: flex; justify-content: space-between; font-weight: 600;">
          <span>Status do Ciclo:</span>
          <span style="color: ${totalApurados === tecnicos.length ? '#16a34a' : '#d97706'};">
            ${totalApurados}/${tecnicos.length} Apurados
          </span>
        </div>
        ${itemsHtml}
      `;

      // Atualiza botão de exportar
      this.updateExportButton();
    },

    selectTecnico(id) {
      this.selectedTecnicoId = id;
      this.renderTecnicosStatusList();
      
      // Rola a visualização para o card do técnico na tela central
      const cardEl = document.getElementById(`card-tecnico-${id}`);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        cardEl.style.boxShadow = '0 0 0 3px #3b82f6';
        setTimeout(() => { cardEl.style.boxShadow = ''; }, 1500);
      }
    },

    updateExportButton() {
      const btnExport = document.getElementById('btnExportarTecnico');
      if (!btnExport) return;

      const tecnicos = window.M03Cadastros.getTecnicos();
      const tec = tecnicos.find(t => t.id === this.selectedTecnicoId);

      if (tec) {
        btnExport.disabled = false;
        btnExport.innerHTML = `📄 Exportar Relatório (${tec.nome.split(' ')[0]})`;
      } else {
        btnExport.disabled = true;
        btnExport.innerHTML = `📄 Selecione um Técnico para Exportar`;
      }
    },

    // -------------------------------------------------------------
    // Render: Cards Resumo por Técnico (Tela Central - Formato da Imagem)
    // -------------------------------------------------------------
    renderCentralCards() {
      const container = document.getElementById('centralCardsContainer');
      if (!container) return;

      const tecnicos = window.M03Cadastros.getTecnicos();
      const contratos = window.M03Cadastros.getContratos();
      const setores = window.M03Cadastros.getSetores();
      const faturamentos = window.M03Cadastros.listarFaturamentos(this.competencia);

      if (tecnicos.length === 0) {
        container.innerHTML = `
          <div style="text-align: center; padding: 48px 24px; background: #ffffff; border-radius: 12px; border: 2px dashed #cbd5e1;">
            <div style="font-size: 40px; margin-bottom: 12px;">👷</div>
            <h3 style="font-size: 18px; color: #1e293b; margin-bottom: 8px;">Nenhum técnico cadastrado</h3>
            <p style="color: #64748b; font-size: 14px; max-width: 480px; margin: 0 auto 20px;">
              Para começar a apuração mensal do ciclo, cadastre os técnicos de campo, contratos e tarefas clicando no botão abaixo.
            </p>
            <button class="btn btn-primary" onclick="window.M03.openModalCadastros('tecnicos')">
              + Cadastrar Técnicos &amp; Parâmetros
            </button>
          </div>
        `;
        return;
      }

      const cardsHtml = tecnicos.map(tec => {
        const contrato = contratos.find(c => c.id === tec.contratoId) || { codigo: 'STS36693/22', nome: 'SEDUC' };
        const setor = setores.find(s => s.id === tec.setorId) || { nome: 'Setor 01' };
        const fat = faturamentos[tec.id];

        const valorContrato = Number(tec.valorContrato) || window.M03Cadastros.getValorPadraoNivel(tec.nivel);

        if (!fat || !fat.apurado) {
          // Card de Técnico Pendente de Planilha
          return `
            <div id="card-tecnico-${tec.id}" class="m03-tec-card pendente" style="background: #ffffff; border-radius: 10px; border: 1px solid #e2e8f0; margin-bottom: 24px; box-shadow: 0 2px 4px rgba(0,0,0,0.04); overflow: hidden;">
              <div style="background: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 12px 18px; display: flex; justify-content: space-between; align-items: center;">
                <div>
                  <h3 style="font-size: 16px; font-weight: 700; color: #1e293b; margin: 0;">${tec.nome}</h3>
                  <div style="font-size: 12px; color: #64748b; margin-top: 2px;">
                    Nível 0${tec.nivel || 1} &bull; Contrato: ${contrato.codigo} (${setor.nome}) &bull; ${tec.hasIncentivoVeicular ? '🚗 Incentivo Veicular Habilitado' : 'Sem Incentivo Veicular'}
                  </div>
                </div>
                <div style="text-align: right;">
                  <span class="badge" style="background: #fef3c7; color: #92400e; font-weight: 700; padding: 4px 10px; border-radius: 20px; font-size: 11px;">
                    ⏳ Faturamento Pendente
                  </span>
                  <div style="font-size: 12px; font-weight: 700; color: #475569; margin-top: 4px;">
                    Base Contrato: R$ ${this.formatMoeda(valorContrato)}
                  </div>
                </div>
              </div>
              <div style="padding: 24px; text-align: center; color: #64748b; font-size: 13px;">
                <p style="margin-bottom: 12px;">Planilha mensal ainda não inserida para este técnico no ciclo de <strong>${this.competencia}</strong>.</p>
                <button class="btn btn-outline btn-sm" onclick="window.M03.vincularPlanilhaTecnico('${tec.id}')" style="font-size: 12px;">
                  📥 Importar Planilha de ${tec.nome.split(' ')[0]}
                </button>
              </div>
            </div>
          `;
        }

        // Card com Tabela Fiel à Imagem Anexada
        const formatMoeda = (val) => this.formatMoeda(val);
        const formatPct = (val) => this.formatPct(val);

        const itens = Array.isArray(fat.itens) ? fat.itens : [];
        const rowsHtml = itens.map(it => `
          <tr style="border-bottom: 1px solid #cbd5e1;">
            <td style="padding: 6px 12px; font-weight: 700; text-align: left; color: #000000; font-size: 13px;">${it.descricao || ''}</td>
            <td style="padding: 6px 10px; text-align: center; color: #000000; font-size: 13px;">${it.planejado !== undefined ? it.planejado : '—'}</td>
            <td style="padding: 6px 10px; text-align: center; color: #000000; font-size: 13px;">${it.executadoQtd !== undefined ? it.executadoQtd : '—'}</td>
            <td style="padding: 6px 10px; text-align: center; color: #000000; font-size: 13px;">${formatPct(it.executado)}</td>
            <td style="padding: 6px 10px; text-align: right; color: #000000; font-size: 13px;">${formatPct(it.peso)}</td>
            <td style="padding: 6px 10px; text-align: right; color: #000000; font-size: 13px;">R$ ${formatMoeda(it.valor)}</td>
            <td style="padding: 6px 10px; text-align: right; color: #000000; font-size: 13px; font-weight: 600;">R$ ${formatMoeda(it.total)}</td>
          </tr>
        `).join('');

        const exc = fat.excedente || { qtd: 0, tarifa: 10.75, unitario: 3.50, total: 0 };
        const inc = fat.incentivoVeicular || { ativo: false, valor: 1000, total: 0 };

        return `
          <div id="card-tecnico-${tec.id}" class="m03-tec-card" style="background: #ffffff; border-radius: 8px; border: 1px solid #94a3b8; margin-bottom: 24px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); overflow: hidden;">
            
            <!-- Cabeçalho do Card -->
            <div style="background: #f1f5f9; border-bottom: 1px solid #cbd5e1; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center;">
              <div>
                <span style="font-size: 15px; font-weight: 800; color: #0f172a;">${tec.nome}</span>
                <span style="font-size: 12px; color: #475569; margin-left: 8px;">(Nível 0${tec.nivel || 1} &bull; ${contrato.codigo} &bull; ${setor.nome})</span>
              </div>
              <div style="display: flex; gap: 8px; align-items: center;">
                <span class="badge" style="background: #dcfce7; color: #166534; font-weight: 700; padding: 3px 8px; border-radius: 12px; font-size: 11px;">
                  ✓ Apurado
                </span>
                <button class="btn btn-outline btn-sm" onclick="window.M03.exportarRelatorioTecnico('${tec.id}')" title="Exportar PDF A4 deste técnico" style="padding: 4px 8px; font-size: 11px;">
                  🖨️ PDF
                </button>
                <button class="btn btn-outline btn-sm" onclick="window.M03.baixarPlanilhaTecnico('${tec.id}')" title="Baixar planilha importada deste técnico" style="padding: 4px 8px; font-size: 11px; background: #f0fdf4; border: 1px solid #86efac; color: #166534; border-radius: 4px; cursor: pointer;">
                  📥 Baixar Planilha
                </button>
                <button class="btn btn-danger btn-sm" onclick="window.M03.limparFaturamentoTecnico('${tec.id}')" title="Limpar faturamento deste técnico" style="padding: 4px 8px; font-size: 11px; background: #fee2e2; border: 1px solid #f87171; color: #991b1b; border-radius: 4px; cursor: pointer;">
                  🗑️ Limpar
                </button>
              </div>
            </div>

            <!-- Tabela Estilo Imagem Modelo com Planejado e Executado -->
            <div style="padding: 12px; overflow-x: auto;">
              <table style="width: 100%; border-collapse: collapse; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px;">
                <thead>
                  <tr style="background: #d1d5db; color: #000000; font-weight: 800; border-bottom: 2px solid #9ca3af;">
                    <th colspan="6" style="padding: 6px 12px; text-align: center; font-size: 14px; letter-spacing: 0.5px;">VALORES</th>
                    <th style="padding: 6px 12px; text-align: right; font-size: 14px; font-weight: 800;">R$ ${formatMoeda(valorContrato)}</th>
                  </tr>
                  <tr style="background: #e5e7eb; color: #000000; font-weight: 700; border-bottom: 1px solid #cbd5e1; font-size: 12px;">
                    <th style="padding: 6px 12px; text-align: left;">DESCRIÇÃO</th>
                    <th style="padding: 6px 10px; text-align: center;">PLANEJADO</th>
                    <th style="padding: 6px 10px; text-align: center;">EXECUTADO</th>
                    <th style="padding: 6px 10px; text-align: center;">% EXEC.</th>
                    <th style="padding: 6px 10px; text-align: right;">PESO</th>
                    <th style="padding: 6px 10px; text-align: right;">VALOR</th>
                    <th style="padding: 6px 10px; text-align: right;">TOTAL</th>
                  </tr>
                </thead>
                <tbody>
                  ${rowsHtml}
                  
                  <!-- Linha Excedente -->
                  <tr style="border-bottom: 1px solid #cbd5e1;">
                    <td style="padding: 6px 12px; font-weight: 700; text-align: left; color: #000000;">EXCEDENTE</td>
                    <td style="padding: 6px 10px; text-align: center; color: #000000;">${(exc.qtd || 0) > 0 ? 500 : '—'}</td>
                    <td style="padding: 6px 10px; text-align: center; color: #000000;">${(exc.qtd || 0) > 0 ? (500 + Number(exc.qtd)) : '—'}</td>
                    <td style="padding: 6px 10px; text-align: center; color: #000000;">${(exc.qtd || 0) > 0 ? `${exc.qtd} un.` : '—'}</td>
                    <td style="padding: 6px 10px; text-align: right; color: #000000;">${(exc.qtd || 0) > 0 ? `R$ ${formatMoeda(exc.tarifa)}` : '—'}</td>
                    <td style="padding: 6px 10px; text-align: right; color: #000000;">${(exc.qtd || 0) > 0 ? `R$ ${formatMoeda(exc.unitario)}` : '—'}</td>
                    <td style="padding: 6px 10px; text-align: right; color: #000000; font-weight: 600;">${(exc.total || 0) > 0 ? `R$ ${formatMoeda(exc.total)}` : 'R$ -'}</td>
                  </tr>

                  <!-- Linha Subtotal -->
                  <tr style="background: #e5e7eb; border-bottom: 1px solid #cbd5e1; font-weight: 700;">
                    <td colspan="6" style="padding: 6px 12px; text-align: left; font-weight: 800; color: #000000;">SUBTOTAL</td>
                    <td style="padding: 6px 10px; text-align: right; font-weight: 800; color: #000000;">R$ ${formatMoeda(fat.subtotal)}</td>
                  </tr>

                  <!-- Linha Incentivo Veicular (se ativo) -->
                  ${inc.ativo ? `
                    <tr style="border-bottom: 1px solid #cbd5e1;">
                      <td style="padding: 6px 12px; font-weight: 700; text-align: left; color: #000000;">INCENTIVO VEICULAR</td>
                      <td style="padding: 6px 10px; text-align: center; color: #000000;">1</td>
                      <td style="padding: 6px 10px; text-align: center; color: #000000;">1</td>
                      <td style="padding: 6px 10px; text-align: center; color: #000000;">${formatPct(inc.executado)}</td>
                      <td style="padding: 6px 10px; text-align: right; color: #000000;">—</td>
                      <td style="padding: 6px 10px; text-align: right; color: #000000;">R$ ${formatMoeda(inc.valor)}</td>
                      <td style="padding: 6px 10px; text-align: right; color: #000000; font-weight: 600;">${(inc.total || 0) > 0 ? `R$ ${formatMoeda(inc.total)}` : 'R$ -'}</td>
                    </tr>
                  ` : ''}

                  <!-- Linha TOTAL -->
                  <tr style="background: #d1d5db; border-top: 2px solid #9ca3af; font-weight: 800;">
                    <td colspan="6" style="padding: 8px 12px; text-align: left; font-size: 14px; color: #000000;">TOTAL</td>
                    <td style="padding: 8px 10px; text-align: right; font-size: 14px; color: #000000;">R$ ${formatMoeda(fat.totalGeral)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        `;
      }).join('');

      container.innerHTML = cardsHtml;
    },

    baixarPlanilhaTecnico(tecnicoId) {
      const targetId = tecnicoId || this.selectedTecnicoId;
      if (!targetId) return;

      const tecnicos = window.M03Cadastros.getTecnicos();
      const tec = tecnicos.find(t => t.id === targetId);
      const fat = window.M03Cadastros.getFaturamento(this.competencia, targetId);

      if (!tec || !fat) {
        alert('Nenhum faturamento apurado para este técnico.');
        return;
      }

      const fileName = fat.fileName || `Medicao_${tec.nome}_${this.competencia}.xlsx`;

      // 1. Se possuir o arquivo original em base64, baixa fielmente
      if (fat.fileBase64) {
        try {
          const byteCharacters = atob(fat.fileBase64);
          const byteNumbers = new Array(byteCharacters.length);
          for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
          }
          const byteArray = new Uint8Array(byteNumbers);
          const blob = new Blob([byteArray], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          return;
        } catch (e) {
          console.warn('Erro ao decodificar base64 original:', e);
        }
      }

      // 2. Fallback: exporta os dados de apuração gerando uma nova planilha XLSX
      if (window.XLSX) {
        const rows = [
          ['DESCRIÇÃO', 'PLANEJADO', 'EXECUTADO', '% EXEC.', 'PESO', 'VALOR', 'TOTAL'],
          ...(fat.itens || []).map(it => [
            it.descricao,
            it.planejado,
            it.executadoQtd,
            `${Math.round(it.executado * 100)}%`,
            `${Math.round(it.peso * 100)}%`,
            it.valor,
            it.total
          ]),
          ['SUBTOTAL', '', '', '', '', '', fat.subtotal || 0],
          ['INCENTIVO VEICULAR', '1', '1', `${Math.round((fat.incentivoVeicular?.executado || 0) * 100)}%`, '', fat.incentivoVeicular?.valor || 0, fat.incentivoVeicular?.total || 0],
          ['TOTAL GERAL', '', '', '', '', '', fat.totalGeral || 0]
        ];
        const ws = window.XLSX.utils.aoa_to_sheet(rows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'APURAÇÃO');
        window.XLSX.writeFile(wb, fileName);
      }
    },

    limparFaturamentoTecnico(tecnicoId) {
      const tecnicos = window.M03Cadastros.getTecnicos();
      const tec = tecnicos.find(t => t.id === tecnicoId);
      const nomeTec = tec ? tec.nome : 'este técnico';

      if (confirm(`Deseja realmente limpar o faturamento de ${nomeTec} para a competência ${this.competencia}?`)) {
        window.M03Cadastros.removerFaturamento(this.competencia, tecnicoId);
        this.renderTecnicosStatusList();
        this.renderCentralCards();
      }
    },

    vincularPlanilhaTecnico(tecnicoId) {
      this.selectedTecnicoId = tecnicoId;
      const fileInput = document.getElementById('excelFileInput');
      if (fileInput) fileInput.click();
    },

    // -------------------------------------------------------------
    // Exportação em PDF do Relatório Completo do Técnico
    // -------------------------------------------------------------
    exportarRelatorioTecnico(tecnicoId = null) {
      const targetId = tecnicoId || this.selectedTecnicoId;
      if (!targetId) {
        alert('Selecione um técnico para exportar o relatório.');
        return;
      }

      const tecnicos = window.M03Cadastros.getTecnicos();
      const contratos = window.M03Cadastros.getContratos();
      const setores = window.M03Cadastros.getSetores();
      const tec = tecnicos.find(t => t.id === targetId);
      const fat = window.M03Cadastros.getFaturamento(this.competencia, targetId);

      if (!tec || !fat) {
        alert('Este técnico ainda não possui faturamento apurado para esta competência.');
        return;
      }

      const contrato = contratos.find(c => c.id === tec.contratoId) || { codigo: 'STS36693/22', nome: 'SEDUC' };
      const setor = setores.find(s => s.id === tec.setorId) || { nome: 'Setor 01' };

      const formatMoeda = (val) => this.formatMoeda(val);
      const formatPct = (val) => this.formatPct(val);

      // Quantitativos para os donuts
      const q = fat.parsedFull?.quantitativos || {};
      const itens = Array.isArray(fat.itens) ? fat.itens : [];

      const itemMensal = itens.find(it => it.descricao.toUpperCase().includes('MENSAL')) || {};
      const itemSemestral = itens.find(it => it.descricao.toUpperCase().includes('SEMESTRAL')) || {};
      const itemCorretiva = itens.find(it => it.descricao.toUpperCase().includes('CORRETIVA')) || {};
      const itemEpi = itens.find(it => it.descricao.toUpperCase().includes('EPI')) || {};

      const pctMensal = Math.round((Number(itemMensal.executado) || 0) * 100);
      const pctSemestral = itemSemestral.executado !== undefined ? Math.round((Number(itemSemestral.executado) || 0) * 100) : 0;
      const pctCorretiva = Math.round((Number(itemCorretiva.executado) || 0) * 100);
      const pctEpi = Math.round((Number(itemEpi.executado) || 0) * 100);

      const renderDonutSvg = (pct, label, sub) => {
        const radius = 58;
        const circumference = 2 * Math.PI * radius;
        const offset = circumference * (1 - Math.min(100, Math.max(0, pct)) / 100);
        return `
          <div style="display: flex; flex-direction: column; align-items: center; text-align: center; width: 140px;">
            <div style="position: relative; width: 120px; height: 120px;">
              <svg viewBox="0 0 160 160" width="120" height="120">
                <circle cx="80" cy="80" r="${radius}" stroke="#ffedd5" fill="none" stroke-width="18" />
                <circle cx="80" cy="80" r="${radius}" stroke="#f97316" fill="none" stroke-width="18" 
                        stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" 
                        transform="rotate(-90 80 80)" stroke-linecap="butt" />
                <text x="80" y="88" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" 
                      font-weight="800" font-size="32px" fill="#0f172a" text-anchor="middle">${pct}%</text>
              </svg>
            </div>
            <div style="font-weight: 700; font-size: 13px; color: #1e293b; margin-top: 6px;">${label}</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 2px;">${sub}</div>
          </div>
        `;
      };

      const cubeLogoSvg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="80" height="80">
          <polygon points="50,12 85,32 50,52 15,32" fill="#f59e0b" />
          <polygon points="50,22 75,36 50,50 25,36" fill="#fbbf24" />
          <polygon points="15,32 50,52 50,90 15,70" fill="#ea580c" />
          <polygon points="25,40 45,52 45,82 25,65" fill="#f97316" />
          <polygon points="50,52 85,32 85,70 50,90" fill="#c2410c" />
          <polygon points="55,52 75,40 75,65 55,82" fill="#ea580c" />
          <polygon points="50,42 64,50 50,58 36,50" fill="#fef3c7" opacity="0.9" />
        </svg>
      `;

      const rowsTableHtml = itens.map(it => `
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="padding: 8px 12px; font-weight: 700; color: #1e293b; text-align: left;">${it.descricao}</td>
          <td style="padding: 8px 10px; text-align: center; color: #475569;">${formatPct(it.executado)}</td>
          <td style="padding: 8px 10px; text-align: right; color: #475569;">${formatPct(it.peso)}</td>
          <td style="padding: 8px 10px; text-align: right; color: #475569;">R$ ${formatMoeda(it.valor)}</td>
          <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: #0f172a;">R$ ${formatMoeda(it.total)}</td>
        </tr>
      `).join('');

      const exc = fat.excedente || { qtd: 0, tarifa: 10.75, unitario: 3.50, total: 0 };
      const inc = fat.incentivoVeicular || { ativo: false, valor: 1000, total: 0 };

      // Monta folha completa no padrão visual da imagem
      const reportDiv = document.createElement('div');
      reportDiv.id = 'reportPdfTemp';
      reportDiv.style.cssText = 'position: fixed; left: 0; top: 0; z-index: 99999; width: 780px; background: #ffffff; padding: 32px 36px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; box-sizing: border-box;';

      reportDiv.innerHTML = `
        <div style="margin-bottom: 24px;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start;">
            <div>
              <span style="display: inline-block; padding: 4px 10px; background: #ffedd5; color: #c2410c; border: 1px solid #fed7aa; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 8px;">
                MAR BRASIL &mdash; SISTEMA LIMPO
              </span>
              <h1 style="font-size: 24px; font-weight: 800; color: #0f172a; margin: 0 0 6px 0;">
                Medição de Desempenho - Mar Brasil
              </h1>
              <p style="font-size: 12px; color: #64748b; margin: 0; max-width: 520px; line-height: 1.4;">
                Prestador: <strong>${tec.nome}</strong> &bull; Contrato: <strong>${contrato.codigo}</strong> (${setor.nome}) &bull; Competência: <strong>${this.competencia}</strong>
              </p>
            </div>
            <div>
              ${cubeLogoSvg}
            </div>
          </div>
        </div>

        <!-- Donut Gauges em Grid de 2x2 ou 4x1 -->
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; justify-items: center; margin: 24px 0 32px 0;">
          ${renderDonutSvg(
            pctMensal,
            'PMOC Mensal',
            itemMensal.planejado && itemMensal.planejado !== '—' ? `${itemMensal.executadoQtd || 0} de ${itemMensal.planejado} serviços executados` : '0 de 0 serviços executados'
          )}
          ${renderDonutSvg(
            pctSemestral,
            'PMOC Semestral',
            itemSemestral.planejado && itemSemestral.planejado !== '—' ? `${itemSemestral.executadoQtd || 0} de ${itemSemestral.planejado} serviços executados` : '0 de 0 serviços executados'
          )}
          ${renderDonutSvg(
            pctCorretiva,
            'Manutenção Corretiva',
            itemCorretiva.planejado && itemCorretiva.planejado !== '—' ? `${itemCorretiva.executadoQtd || 0} de ${itemCorretiva.planejado} serviços executados` : '0 de 0 serviços executados'
          )}
          ${renderDonutSvg(
            pctEpi,
            'EPI',
            itemEpi.planejado && itemEpi.planejado !== '—' ? `${itemEpi.executadoQtd || 0} de ${itemEpi.planejado} itens entregues` : '0 de 0 itens entregues'
          )}
        </div>

        <div style="border-top: 1px dashed #cbd5e1; margin: 20px 0 24px 0;"></div>

        <!-- Tabela Financeira -->
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
            <strong style="font-size: 14px; color: #0f172a; text-transform: uppercase;">
              VALORES - MAR BRASIL ${this.competencia}
            </strong>
            <strong style="font-size: 15px; color: #0f172a;">
              R$ ${formatMoeda(fat.valorContrato || 6000)}
            </strong>
          </div>

          <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <tbody>
              ${rowsTableHtml}

              <!-- Excedente -->
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 8px 12px; font-weight: 700; color: #1e293b; text-align: left;">EXCEDENTE</td>
                <td style="padding: 8px 10px; text-align: center; color: #475569;">${(exc.qtd || 0) > 0 ? `${exc.qtd} un.` : '0'}</td>
                <td style="padding: 8px 10px; text-align: right; color: #475569;">${(exc.qtd || 0) > 0 ? `R$ ${formatMoeda(exc.tarifa)}` : 'R$ 10,75'}</td>
                <td style="padding: 8px 10px; text-align: right; color: #475569;">${(exc.qtd || 0) > 0 ? `R$ ${formatMoeda(exc.unitario)}` : 'R$ 3,50'}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: #0f172a;">${(exc.total || 0) > 0 ? `R$ ${formatMoeda(exc.total)}` : 'R$ -'}</td>
              </tr>

              <!-- Subtotal -->
              <tr style="border-top: 1px solid #cbd5e1; border-bottom: 1px solid #cbd5e1; background: #f8fafc; font-weight: 700;">
                <td colspan="4" style="padding: 10px 12px; font-weight: 800; color: #0f172a; text-transform: uppercase;">SUBTOTAL</td>
                <td style="padding: 10px 10px; text-align: right; font-weight: 800; color: #0f172a;">R$ ${formatMoeda(fat.subtotal)}</td>
              </tr>

              <!-- Incentivo Veicular -->
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 8px 12px; font-weight: 700; color: #1e293b; text-align: left;">INCENTIVO VEICULAR</td>
                <td style="padding: 8px 10px; text-align: center; color: #475569;">${formatPct(inc.executado || 0)}</td>
                <td style="padding: 8px 10px; text-align: right; color: #475569;">—</td>
                <td style="padding: 8px 10px; text-align: right; color: #475569;">R$ 1.000,00</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700; color: #0f172a;">${(inc.total || 0) > 0 ? `R$ ${formatMoeda(inc.total)}` : 'R$ -'}</td>
              </tr>

              <!-- Total Geral -->
              <tr style="border-top: 2px solid #0f172a; background: #f8fafc; font-weight: 800;">
                <td colspan="4" style="padding: 12px 12px; font-size: 13px; font-weight: 900; color: #0f172a; text-transform: uppercase;">TOTAL</td>
                <td style="padding: 12px 10px; text-align: right; font-size: 14px; font-weight: 900; color: #0f172a;">R$ ${formatMoeda(fat.totalGeral)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style="margin-top: 40px; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between;">
          <span>https://desempenho-five.vercel.app/medicao.html</span>
          <span>1/1</span>
        </div>
      `;

      document.body.appendChild(reportDiv);

      const opt = {
        margin: [5, 5, 5, 5],
        filename: `Relatorio_Medicao_${this.competencia}_${tec.nome.replace(/\s+/g, '_')}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, scrollX: 0, scrollY: 0 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };

      if (window.html2pdf) {
        window.html2pdf().set(opt).from(reportDiv).save().then(() => {
          document.body.removeChild(reportDiv);
        }).catch(err => {
          console.error(err);
          document.body.removeChild(reportDiv);
        });
      } else {
        window.print();
        document.body.removeChild(reportDiv);
      }
    },

    // -------------------------------------------------------------
    // Modais de Cadastro (Técnicos, Contratos, Setores, Tarefas)
    // -------------------------------------------------------------
    initModals() {
      // Cria o container do modal no body se não existir
      if (!document.getElementById('m03ModalContainer')) {
        const div = document.createElement('div');
        div.id = 'm03ModalContainer';
        document.body.appendChild(div);
      }
    },

    openModalCadastros(activeTab = 'tecnicos') {
      const container = document.getElementById('m03ModalContainer');
      if (!container) return;

      container.innerHTML = `
        <div class="m03-modal-overlay" style="position: fixed; inset: 0; background: rgba(0,0,0,0.55); display: flex; align-items: center; justify-content: center; z-index: 9999;">
          <div class="m03-modal-content" style="background: #ffffff; width: 90%; max-width: 800px; max-height: 90vh; border-radius: 12px; display: flex; flex-direction: column; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.3); overflow: hidden;">
            
            <!-- Cabeçalho do Modal -->
            <div style="padding: 16px 20px; background: #0f172a; color: #ffffff; display: flex; justify-content: space-between; align-items: center;">
              <h2 style="margin: 0; font-size: 16px; font-weight: 700;">⚙️ Gestão de Cadastros &bull; Módulo 03</h2>
              <button onclick="window.M03.closeModalCadastros()" style="background: none; border: none; color: #94a3b8; font-size: 20px; cursor: pointer;">&times;</button>
            </div>

            <!-- Tabs de Navegação -->
            <div style="display: flex; background: #f1f5f9; border-bottom: 1px solid #cbd5e1; padding: 0 16px;">
              <button class="m03-tab-btn ${activeTab === 'tecnicos' ? 'active' : ''}" onclick="window.M03.switchModalTab('tecnicos')" style="padding: 12px 16px; border: none; background: none; font-weight: 700; font-size: 13px; color: ${activeTab === 'tecnicos' ? '#2563eb' : '#64748b'}; border-bottom: 2px solid ${activeTab === 'tecnicos' ? '#2563eb' : 'transparent'}; cursor: pointer;">
                👷 Técnicos
              </button>
              <button class="m03-tab-btn ${activeTab === 'contratos' ? 'active' : ''}" onclick="window.M03.switchModalTab('contratos')" style="padding: 12px 16px; border: none; background: none; font-weight: 700; font-size: 13px; color: ${activeTab === 'contratos' ? '#2563eb' : '#64748b'}; border-bottom: 2px solid ${activeTab === 'contratos' ? '#2563eb' : 'transparent'}; cursor: pointer;">
                🏢 Contratos &amp; Setores
              </button>
              <button class="m03-tab-btn ${activeTab === 'tarefas' ? 'active' : ''}" onclick="window.M03.switchModalTab('tarefas')" style="padding: 12px 16px; border: none; background: none; font-weight: 700; font-size: 13px; color: ${activeTab === 'tarefas' ? '#2563eb' : '#64748b'}; border-bottom: 2px solid ${activeTab === 'tarefas' ? '#2563eb' : 'transparent'}; cursor: pointer;">
                📋 Tipos de Tarefas &amp; Pesos
              </button>
            </div>

            <!-- Corpo do Modal -->
            <div id="m03ModalTabBody" style="padding: 20px; overflow-y: auto; flex: 1;">
              <!-- Conteúdo dinâmico da tab -->
            </div>

          </div>
        </div>
      `;

      this.switchModalTab(activeTab);
    },

    closeModalCadastros() {
      const container = document.getElementById('m03ModalContainer');
      if (container) container.innerHTML = '';
      this.renderTecnicosStatusList();
      this.renderCentralCards();
    },

    switchModalTab(tab) {
      const body = document.getElementById('m03ModalTabBody');
      if (!body) return;

      if (tab === 'tecnicos') {
        this.renderTabTecnicos(body);
      } else if (tab === 'contratos') {
        this.renderTabContratos(body);
      } else if (tab === 'tarefas') {
        this.renderTabTarefas(body);
      }
    },

    // --- TAB TÉCNICOS ---
    renderTabTecnicos(container) {
      const tecnicos = window.M03Cadastros.getTecnicos();
      const contratos = window.M03Cadastros.getContratos();
      const setores = window.M03Cadastros.getSetores();

      container.innerHTML = `
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
          <h4 style="margin: 0 0 10px 0; font-size: 14px; color: #1e293b;">Novo Técnico / Editar</h4>
          <form id="formNovoTecnico" onsubmit="window.M03.salvarTecnico(event)">
            <input type="hidden" id="editTecnicoId" value="" />
            <div style="display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 10px; margin-bottom: 10px;">
              <div>
                <label style="font-size: 11px; font-weight: 700; color: #475569;">Nome do Técnico:</label>
                <input type="text" id="tecNome" class="form-input" required placeholder="Ex: Carlos Oliveira" style="width: 100%;" />
              </div>
              <div>
                <label style="font-size: 11px; font-weight: 700; color: #475569;">Nível (01 a 03):</label>
                <select id="tecNivel" class="form-input" style="width: 100%;" onchange="window.M03.atualizarValorContratoNivel(this.value)">
                  <option value="1" selected>Nível 01 (R$ 6.000,00)</option>
                  <option value="2">Nível 02 (R$ 5.250,00)</option>
                  <option value="3">Nível 03 (R$ 4.250,00)</option>
                </select>
              </div>
              <div>
                <label style="font-size: 11px; font-weight: 700; color: #475569;">Valor Contrato (R$):</label>
                <input type="number" id="tecValorContrato" class="form-input" value="6000" step="50" style="width: 100%; font-weight: 700;" />
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; align-items: center;">
              <div>
                <label style="font-size: 11px; font-weight: 700; color: #475569;">Contrato:</label>
                <select id="tecContratoId" class="form-input" style="width: 100%;">
                  ${contratos.map(c => `<option value="${c.id}">${c.codigo} - ${c.nome}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="font-size: 11px; font-weight: 700; color: #475569;">Setor:</label>
                <select id="tecSetorId" class="form-input" style="width: 100%;">
                  ${setores.map(s => `<option value="${s.id}">${s.nome}</option>`).join('')}
                </select>
              </div>
              <div style="padding-top: 14px;">
                <label style="font-size: 12px; font-weight: 700; color: #1e293b; display: flex; align-items: center; gap: 6px; cursor: pointer;">
                  <input type="checkbox" id="tecIncentivo" checked />
                  🚗 Incentivo Veicular (R$ 1.000)
                </label>
              </div>
            </div>

            <div style="margin-top: 12px; text-align: right;">
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.M03.resetFormTecnico()">Limpar</button>
              <button type="submit" class="btn btn-primary btn-sm">💾 Salvar Técnico</button>
            </div>
          </form>
        </div>

        <h4 style="margin: 0 0 8px 0; font-size: 13px; color: #475569;">Técnicos Cadastrados (${tecnicos.length})</h4>
        <div style="max-height: 240px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 8px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead style="background: #f1f5f9; color: #475569;">
              <tr>
                <th style="padding: 8px 10px; text-align: left;">Nome</th>
                <th style="padding: 8px 10px; text-align: center;">Nível</th>
                <th style="padding: 8px 10px; text-align: right;">Valor Contrato</th>
                <th style="padding: 8px 10px; text-align: center;">Incentivo (R$ 1.000)</th>
                <th style="padding: 8px 10px; text-align: center; width: 100px;">Ações</th>
              </tr>
            </thead>
            <tbody>
              ${tecnicos.map(t => `
                <tr style="border-bottom: 1px solid #f1f5f9;">
                  <td style="padding: 8px 10px; font-weight: 600; color: #1e293b;">${t.nome}</td>
                  <td style="padding: 8px 10px; text-align: center;">Nível 0${t.nivel}</td>
                  <td style="padding: 8px 10px; text-align: right; font-weight: 600;">R$ ${this.formatMoeda(t.valorContrato)}</td>
                  <td style="padding: 8px 10px; text-align: center;">${t.hasIncentivoVeicular ? '✅ Sim' : '❌ Não'}</td>
                  <td style="padding: 8px 10px; text-align: center;">
                    <button class="btn btn-outline btn-sm" onclick="window.M03.editarTecnico('${t.id}')" style="padding: 2px 6px; font-size: 11px;">✏️</button>
                    <button class="btn btn-danger btn-sm" onclick="window.M03.excluirTecnico('${t.id}')" style="padding: 2px 6px; font-size: 11px;">🗑️</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    },

    atualizarValorContratoNivel(nivel) {
      const input = document.getElementById('tecValorContrato');
      if (input) {
        input.value = window.M03Cadastros.getValorPadraoNivel(nivel);
      }
    },

    salvarTecnico(e) {
      e.preventDefault();
      const id = document.getElementById('editTecnicoId').value;
      const nome = document.getElementById('tecNome').value.trim();
      const nivel = document.getElementById('tecNivel').value;
      const valorContrato = parseFloat(document.getElementById('tecValorContrato').value) || 6000;
      const contratoId = document.getElementById('tecContratoId').value;
      const setorId = document.getElementById('tecSetorId').value;
      const hasIncentivo = document.getElementById('tecIncentivo').checked;

      window.M03Cadastros.saveTecnico({
        id: id || undefined,
        nome,
        nivel,
        valorContrato,
        contratoId,
        setorId,
        hasIncentivoVeicular: hasIncentivo
      });

      this.switchModalTab('tecnicos');
    },

    editarTecnico(id) {
      const tec = window.M03Cadastros.getTecnicos().find(t => t.id === id);
      if (!tec) return;
      document.getElementById('editTecnicoId').value = tec.id;
      document.getElementById('tecNome').value = tec.nome;
      document.getElementById('tecNivel').value = tec.nivel;
      document.getElementById('tecValorContrato').value = tec.valorContrato;
      document.getElementById('tecContratoId').value = tec.contratoId;
      document.getElementById('tecSetorId').value = tec.setorId;
      document.getElementById('tecIncentivo').checked = !!tec.hasIncentivoVeicular;
    },

    excluirTecnico(id) {
      if (confirm('Deseja excluir este técnico?')) {
        window.M03Cadastros.deleteTecnico(id);
        this.switchModalTab('tecnicos');
      }
    },

    resetFormTecnico() {
      document.getElementById('formNovoTecnico').reset();
      document.getElementById('editTecnicoId').value = '';
    },

    // --- TAB CONTRATOS & SETORES ---
    renderTabContratos(container) {
      const contratos = window.M03Cadastros.getContratos();
      const setores = window.M03Cadastros.getSetores();

      container.innerHTML = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
          <!-- Contratos -->
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px;">
            <h4 style="margin: 0 0 10px 0; font-size: 14px; color: #1e293b;">Contratos</h4>
            <form onsubmit="window.M03.salvarContrato(event)" style="display: flex; gap: 6px; margin-bottom: 12px;">
              <input type="text" id="contratoCodigo" placeholder="Código (ex: STS36693/22)" class="form-input" required style="width: 40%; font-size: 12px;" />
              <input type="text" id="contratoNome" placeholder="Nome do Contrato" class="form-input" required style="width: 45%; font-size: 12px;" />
              <button type="submit" class="btn btn-primary btn-sm">+ Add</button>
            </form>
            <div style="max-height: 200px; overflow-y: auto;">
              ${contratos.map(c => `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-size: 12px;">
                  <div>
                    <strong>${c.codigo}</strong> - ${c.nome}
                  </div>
                  <button class="btn btn-danger btn-sm" onclick="window.M03.excluirContrato('${c.id}')" style="padding: 2px 6px; font-size: 11px;">🗑️</button>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Setores -->
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px;">
            <h4 style="margin: 0 0 10px 0; font-size: 14px; color: #1e293b;">Setores do Contrato</h4>
            <form onsubmit="window.M03.salvarSetor(event)" style="display: flex; gap: 6px; margin-bottom: 12px;">
              <select id="setorContratoId" class="form-input" style="width: 45%; font-size: 12px;">
                ${contratos.map(c => `<option value="${c.id}">${c.codigo}</option>`).join('')}
              </select>
              <input type="text" id="setorNome" placeholder="Setor (ex: Setor 01)" class="form-input" required style="width: 40%; font-size: 12px;" />
              <button type="submit" class="btn btn-primary btn-sm">+ Add</button>
            </form>
            <div style="max-height: 200px; overflow-y: auto;">
              ${setores.map(s => {
                const c = contratos.find(x => x.id === s.contratoId);
                return `
                  <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-size: 12px;">
                    <div>
                      <strong>${s.nome}</strong> (${c ? c.codigo : '—'})
                    </div>
                    <button class="btn btn-danger btn-sm" onclick="window.M03.excluirSetor('${s.id}')" style="padding: 2px 6px; font-size: 11px;">🗑️</button>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    },

    salvarContrato(e) {
      e.preventDefault();
      const codigo = document.getElementById('contratoCodigo').value.trim();
      const nome = document.getElementById('contratoNome').value.trim();
      window.M03Cadastros.saveContrato({ codigo, nome });
      this.switchModalTab('contratos');
    },

    excluirContrato(id) {
      if (confirm('Deseja excluir este contrato e seus setores?')) {
        window.M03Cadastros.deleteContrato(id);
        this.switchModalTab('contratos');
      }
    },

    salvarSetor(e) {
      e.preventDefault();
      const contratoId = document.getElementById('setorContratoId').value;
      const nome = document.getElementById('setorNome').value.trim();
      window.M03Cadastros.saveSetor({ contratoId, nome });
      this.switchModalTab('contratos');
    },

    excluirSetor(id) {
      if (confirm('Deseja excluir este setor?')) {
        window.M03Cadastros.deleteSetor(id);
        this.switchModalTab('contratos');
      }
    },

    // --- TAB TAREFAS & PESOS ---
    renderTabTarefas(container) {
      const tarefas = window.M03Cadastros.getTarefas();
      const somaPesos = tarefas.reduce((acc, t) => acc + Number(t.peso || 0), 0);

      container.innerHTML = `
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
          <h4 style="margin: 0 0 10px 0; font-size: 14px; color: #1e293b;">Nova Tarefa / Peso</h4>
          <form onsubmit="window.M03.salvarTarefa(event)" style="display: flex; gap: 8px; align-items: flex-end;">
            <div style="flex: 2;">
              <label style="font-size: 11px; font-weight: 700; color: #475569;">Descrição da Tarefa:</label>
              <input type="text" id="tarefaNome" placeholder="Ex: MENSAL, SEMESTRAL, CORRETIVA..." class="form-input" required style="width: 100%; text-transform: uppercase;" />
            </div>
            <div style="flex: 1;">
              <label style="font-size: 11px; font-weight: 700; color: #475569;">Peso (%):</label>
              <input type="number" id="tarefaPeso" placeholder="Ex: 50" class="form-input" required step="1" min="0" max="100" style="width: 100%; font-weight: 700;" />
            </div>
            <button type="submit" class="btn btn-primary btn-sm" style="height: 38px;">💾 Salvar</button>
          </form>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <h4 style="margin: 0; font-size: 13px; color: #475569;">Tarefas Configuradas</h4>
          <span style="font-size: 12px; font-weight: 700; color: ${somaPesos === 100 ? '#16a34a' : '#dc2626'};">
            Soma dos Pesos: ${somaPesos}% ${somaPesos === 100 ? '✓' : '(deve somar 100%)'}
          </span>
        </div>

        <div style="max-height: 220px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 8px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead style="background: #f1f5f9; color: #475569;">
              <tr>
                <th style="padding: 8px 10px; text-align: left;">Descrição</th>
                <th style="padding: 8px 10px; text-align: right;">Peso (%)</th>
                <th style="padding: 8px 10px; text-align: center; width: 80px;">Ações</th>
              </tr>
            </thead>
            <tbody>
              ${tarefas.map(t => `
                <tr style="border-bottom: 1px solid #f1f5f9;">
                  <td style="padding: 8px 10px; font-weight: 700; color: #1e293b;">${t.nome}</td>
                  <td style="padding: 8px 10px; text-align: right; font-weight: 700;">${t.peso}%</td>
                  <td style="padding: 8px 10px; text-align: center;">
                    <button class="btn btn-danger btn-sm" onclick="window.M03.excluirTarefa('${t.id}')" style="padding: 2px 6px; font-size: 11px;">🗑️</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    },

    salvarTarefa(e) {
      e.preventDefault();
      const nome = document.getElementById('tarefaNome').value.trim().toUpperCase();
      const peso = parseFloat(document.getElementById('tarefaPeso').value) || 0;
      window.M03Cadastros.saveTarefa({ nome, peso });
      this.switchModalTab('tarefas');
    },

    excluirTarefa(id) {
      if (confirm('Deseja excluir esta tarefa?')) {
        window.M03Cadastros.deleteTarefa(id);
        this.switchModalTab('tarefas');
      }
    },

    // =========================================================================
    // PAINEL DE PRODUTIVIDADE & MÉDIAS POR PERÍODO
    // =========================================================================
    initPainelProdutividade() {
      const tabApuracao = document.getElementById('tabModoApuracao');
      const tabProd = document.getElementById('tabModoProdutividade');
      const secaoApuracao = document.getElementById('secaoApuracaoMensal');
      const secaoProd = document.getElementById('secaoPainelProdutividade');

      if (tabApuracao && tabProd && secaoApuracao && secaoProd) {
        tabApuracao.addEventListener('click', () => {
          tabApuracao.classList.add('active');
          tabProd.classList.remove('active');
          secaoApuracao.style.display = 'grid';
          secaoProd.style.display = 'none';
        });

        tabProd.addEventListener('click', () => {
          tabProd.classList.add('active');
          tabApuracao.classList.remove('active');
          secaoApuracao.style.display = 'none';
          secaoProd.style.display = 'block';
          this.prepararFiltrosProdutividade();
          this.calcularERenderizarProdutividade();
        });
      }

      // Atalhos de Período
      const btnAtalho3 = document.getElementById('btnAtalho3Meses');
      const btnAtalho6 = document.getElementById('btnAtalho6Meses');
      const btnAtalhoAno = document.getElementById('btnAtalhoAnoAtual');
      const btnFiltrar = document.getElementById('btnFiltrarProdutividade');

      if (btnAtalho3) {
        btnAtalho3.addEventListener('click', () => {
          this.setPeriodoAtalhoMeses(3);
          this.calcularERenderizarProdutividade();
        });
      }
      if (btnAtalho6) {
        btnAtalho6.addEventListener('click', () => {
          this.setPeriodoAtalhoMeses(6);
          this.calcularERenderizarProdutividade();
        });
      }
      if (btnAtalhoAno) {
        btnAtalhoAno.addEventListener('click', () => {
          const ano = (this.competencia ? this.competencia.slice(0, 4) : '2026');
          document.getElementById('prodDataInicio').value = `${ano}-01`;
          document.getElementById('prodDataFim').value = `${ano}-12`;
          this.calcularERenderizarProdutividade();
        });
      }
      if (btnFiltrar) {
        btnFiltrar.addEventListener('click', () => {
          this.calcularERenderizarProdutividade();
        });
      }
    },

    setPeriodoAtalhoMeses(qtdMeses) {
      const compRef = this.competencia || '2026-10';
      const [anoStr, mesStr] = compRef.split('-');
      let ano = parseInt(anoStr, 10);
      let mes = parseInt(mesStr, 10);

      document.getElementById('prodDataFim').value = `${ano}-${String(mes).padStart(2, '0')}`;

      // Recua N-1 meses
      for (let i = 1; i < qtdMeses; i++) {
        mes--;
        if (mes === 0) {
          mes = 12;
          ano--;
        }
      }
      document.getElementById('prodDataInicio').value = `${ano}-${String(mes).padStart(2, '0')}`;
    },

    prepararFiltrosProdutividade() {
      const inpIni = document.getElementById('prodDataInicio');
      const inpFim = document.getElementById('prodDataFim');

      if (inpIni && !inpIni.value) {
        // Padrão: Últimos 6 meses até a competência ativa
        this.setPeriodoAtalhoMeses(6);
      } else if (inpFim && !inpFim.value) {
        inpFim.value = this.competencia || '2026-10';
      }

      // Popula select de Técnicos
      const selTec = document.getElementById('prodFiltroTecnico');
      if (selTec) {
        const valAtual = selTec.value || 'all';
        const tecnicos = window.M03Cadastros.getTecnicos();
        selTec.innerHTML = '<option value="all">Todos os Técnicos (Visão Geral)</option>' +
          tecnicos.map(t => `<option value="${t.id}">${t.nome} (Nível 0${t.nivel || 1})</option>`).join('');
        selTec.value = valAtual;
      }

      // Popula select de Contratos
      const selCtr = document.getElementById('prodFiltroContrato');
      if (selCtr) {
        const valAtual = selCtr.value || 'all';
        const contratos = window.M03Cadastros.getContratos();
        selCtr.innerHTML = '<option value="all">Todos os Contratos</option>' +
          contratos.map(c => `<option value="${c.id}">${c.codigo} &bull; ${c.nome}</option>`).join('');
        selCtr.value = valAtual;
      }
    },

    obterListaMesesPeriodo(mesIni, mesFim) {
      if (!mesIni || !mesFim) return [];
      let [aIni, mIni] = mesIni.split('-').map(Number);
      let [aFim, mFim] = mesFim.split('-').map(Number);

      if (aIni > aFim || (aIni === aFim && mIni > mFim)) {
        // Inverte se o usuário colocou o início maior que o fim
        const tmpA = aIni; const tmpM = mIni;
        aIni = aFim; mIni = mFim;
        aFim = tmpA; mFim = tmpM;
      }

      const lista = [];
      let aCur = aIni;
      let mCur = mIni;

      while (aCur < aFim || (aCur === aFim && mCur <= mFim)) {
        lista.push(`${aCur}-${String(mCur).padStart(2, '0')}`);
        mCur++;
        if (mCur > 12) {
          mCur = 1;
          aCur++;
        }
      }
      return lista;
    },

    async calcularERenderizarProdutividade() {
      const inpIni = document.getElementById('prodDataInicio');
      const inpFim = document.getElementById('prodDataFim');
      const mesIni = (inpIni && inpIni.value) ? inpIni.value : '2026-05';
      const mesFim = (inpFim && inpFim.value) ? inpFim.value : (this.competencia || '2026-10');

      const meses = this.obterListaMesesPeriodo(mesIni, mesFim);
      const selTecId = document.getElementById('prodFiltroTecnico')?.value || 'all';
      const selCtrId = document.getElementById('prodFiltroContrato')?.value || 'all';

      // 1. Garante que os meses do período estejam sincronizados do Supabase para o cache local
      if (window.M03Cadastros && window.M03Cadastros.sincronizarDoSupabase) {
        for (const m of meses) {
          await window.M03Cadastros.sincronizarDoSupabase(m);
        }
      }

      const todosTecnicos = window.M03Cadastros.getTecnicos();
      const contratos = window.M03Cadastros.getContratos();
      const setores = window.M03Cadastros.getSetores();

      // Filtra técnicos por seleção ou contrato
      const tecnicosFiltrados = todosTecnicos.filter(t => {
        if (selTecId !== 'all' && t.id !== selTecId) return false;
        if (selCtrId !== 'all' && t.contratoId !== selCtrId) return false;
        return true;
      });

      // Consolidação de métricas por técnico no período
      const dadosTecnicos = [];
      let somaGeralPcts = 0;
      let countGeralPcts = 0;
      let somaMensalPcts = 0;
      let countMensal = 0;
      let somaSemestralPcts = 0;
      let countSemestral = 0;
      let somaCorretivaPcts = 0;
      let countCorretiva = 0;
      let totalExcedentesGeral = 0;
      let somaIncentivoValores = 0;
      let countIncentivoMeses = 0;
      let countMesesTetoIncentivo = 0;

      tecnicosFiltrados.forEach(tec => {
        const ctr = contratos.find(c => c.id === tec.contratoId);
        const set = setores.find(s => s.id === tec.setorId);
        const contratoNome = ctr ? (ctr.codigo ? `${ctr.codigo} &bull; ${ctr.nome}` : ctr.nome) : 'Contrato Padrão';
        const setorNome = set ? set.nome : 'Setor Único';

        let mesesApuradosCount = 0;
        let tSomaMensal = 0;
        let tCountMensal = 0;
        let tSomaSemestral = 0;
        let tCountSemestral = 0;
        let tSomaCorretiva = 0;
        let tCountCorretiva = 0;
        let tSomaEpi = 0;
        let tCountEpi = 0;
        let tSomaIncentivo = 0;
        let tExcedentesQtd = 0;

        meses.forEach(m => {
          const fat = window.M03Cadastros.getFaturamento(m, tec.id);
          const itens = (fat && Array.isArray(fat.itens)) ? fat.itens : ((fat && fat.dados && Array.isArray(fat.dados.itens)) ? fat.dados.itens : []);
          if (fat && fat.apurado && itens.length > 0) {
            mesesApuradosCount++;

            // Tarefas individuais
            itens.forEach(it => {
              let exec = Number(it.executado) || 0;
              if (exec > 1.0) exec = exec / 100; // Normaliza se salvo na escala 0-100%
              const nome = (it.descricao || it.nome || '').toUpperCase();

              if (nome.includes('MENSAL')) {
                tSomaMensal += exec;
                tCountMensal++;
                somaMensalPcts += exec;
                countMensal++;
              } else if (nome.includes('SEMESTRAL')) {
                tSomaSemestral += exec;
                tCountSemestral++;
                somaSemestralPcts += exec;
                countSemestral++;
              } else if (nome.includes('CORRETIVA')) {
                tSomaCorretiva += exec;
                tCountCorretiva++;
                somaCorretivaPcts += exec;
                countCorretiva++;
              } else if (nome.includes('EPI')) {
                tSomaEpi += exec;
                tCountEpi++;
              }

              somaGeralPcts += exec;
              countGeralPcts++;
            });

            // Excedentes
            if (fat.excedente && fat.excedente.qtd > 0) {
              tExcedentesQtd += Number(fat.excedente.qtd) || 0;
              totalExcedentesGeral += Number(fat.excedente.qtd) || 0;
            }

            // Incentivo Veicular
            if (fat.incentivoVeicular && fat.incentivoVeicular.ativo) {
              const valInc = Number(fat.incentivoVeicular.total) || 0;
              tSomaIncentivo += valInc;
              somaIncentivoValores += valInc;
              countIncentivoMeses++;
              if (valInc >= 1000) {
                countMesesTetoIncentivo++;
              }
            }
          }
        });

        const mediaMensal = tCountMensal > 0 ? (tSomaMensal / tCountMensal) : 0;
        const mediaSemestral = tCountSemestral > 0 ? (tSomaSemestral / tCountSemestral) : 0;
        const mediaCorretiva = tCountCorretiva > 0 ? (tSomaCorretiva / tCountCorretiva) : 0;
        const mediaEpi = tCountEpi > 0 ? (tSomaEpi / tCountEpi) : 0;

        const countTarefasValidas = (tCountMensal ? 1 : 0) + (tCountSemestral ? 1 : 0) + (tCountCorretiva ? 1 : 0) + (tCountEpi ? 1 : 0);
        const produtividadeGeral = countTarefasValidas > 0 
          ? ((mediaMensal + mediaSemestral + mediaCorretiva + mediaEpi) / countTarefasValidas) 
          : 0;

        const incentivoMedio = mesesApuradosCount > 0 ? (tSomaIncentivo / mesesApuradosCount) : 0;

        dadosTecnicos.push({
          tecnico: tec,
          contratoNome: `${contratoNome} (${setorNome})`,
          mesesApuradosCount,
          mediaMensal,
          mediaSemestral,
          mediaCorretiva,
          mediaEpi,
          produtividadeGeral,
          incentivoMedio,
          tExcedentesQtd
        });
      });

      // Ordena decrescente por produtividade geral
      dadosTecnicos.sort((a, b) => b.produtividadeGeral - a.produtividadeGeral);

      // Atualiza os Cards Superiores do Período
      const statMediaGeral = countGeralPcts > 0 ? (somaGeralPcts / countGeralPcts) : 0;
      const statMediaMensal = countMensal > 0 ? (somaMensalPcts / countMensal) : 0;
      const statMediaSemestral = countSemestral > 0 ? (somaSemestralPcts / countSemestral) : 0;
      const statMediaCorretiva = countCorretiva > 0 ? (somaCorretivaPcts / countCorretiva) : 0;
      const statMediaIncentivo = countIncentivoMeses > 0 ? (somaIncentivoValores / countIncentivoMeses) : 0;

      const elStatGeral = document.getElementById('statMediaGeralPct');
      const elStatMensal = document.getElementById('statMediaMensalPct');
      const elStatSemestral = document.getElementById('statMediaSemestralPct');
      const elStatCorretiva = document.getElementById('statMediaCorretivasPct');
      const elStatExcedentes = document.getElementById('statTotalExcedentesPeriodo');
      const elStatIncentivoVal = document.getElementById('statMediaIncentivoValor');
      const elStatIncentivoTeto = document.getElementById('statMesesIncentivoMaximo');
      const elContagem = document.getElementById('contagemTecnicosPeriodo');

      if (elStatGeral) elStatGeral.textContent = this.formatPct(statMediaGeral);
      if (elStatMensal) elStatMensal.textContent = this.formatPct(statMediaMensal);
      if (elStatSemestral) elStatSemestral.textContent = this.formatPct(statMediaSemestral);
      if (elStatCorretiva) elStatCorretiva.textContent = this.formatPct(statMediaCorretiva);
      if (elStatExcedentes) elStatExcedentes.textContent = `${totalExcedentesGeral} atendimentos excedentes acumulados`;
      if (elStatIncentivoVal) elStatIncentivoVal.textContent = `R$ ${this.formatMoeda(statMediaIncentivo)}`;
      if (elStatIncentivoTeto) elStatIncentivoTeto.textContent = `${countMesesTetoIncentivo} meses atingiram o teto (R$ 1.000,00)`;
      if (elContagem) elContagem.textContent = `${dadosTecnicos.length} técnico${dadosTecnicos.length !== 1 ? 's' : ''} analisado${dadosTecnicos.length !== 1 ? 's' : ''} no período (${meses.length} meses)`;

      // Renderiza Tabela de Produtividade
      const tbody = document.getElementById('tabelaProdutividadeBody');
      if (!tbody) return;

      if (dadosTecnicos.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="10" style="text-align: center; color: #64748b; padding: 32px;">
              Nenhum técnico encontrado para os filtros selecionados no período de ${mesIni} a ${mesFim}.
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = dadosTecnicos.map(d => {
        const pctGeralInt = Math.round(d.produtividadeGeral * 100);
        let badgeClassificacao = '';
        if (d.mesesApuradosCount === 0) {
          badgeClassificacao = `<span class="badge" style="background:#f1f5f9; color:#64748b; font-size:11px;">Sem apuração</span>`;
        } else if (pctGeralInt >= 95) {
          badgeClassificacao = `<span class="badge" style="background:#dcfce7; color:#15803d; font-size:11px; font-weight:700;">🟢 Excelente (${pctGeralInt}%)</span>`;
        } else if (pctGeralInt >= 90) {
          badgeClassificacao = `<span class="badge" style="background:#fef9c3; color:#854d0e; font-size:11px; font-weight:700;">🟡 Regular (${pctGeralInt}%)</span>`;
        } else {
          badgeClassificacao = `<span class="badge" style="background:#fee2e2; color:#b91c1c; font-size:11px; font-weight:700;">🔴 Abaixo (${pctGeralInt}%)</span>`;
        }

        return `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 12px;">
              <strong style="color: #1e293b; display: block;">${d.tecnico.nome}</strong>
              <span style="font-size: 11px; color: #64748b;">Nível 0${d.tecnico.nivel || 1} &bull; R$ ${this.formatMoeda(d.tecnico.valorContrato || 6000)}</span>
            </td>
            <td style="padding: 10px 12px; color: #475569; font-size: 12px;">
              ${d.contratoNome}
            </td>
            <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: #1e293b;">
              ${d.mesesApuradosCount} / ${meses.length}
            </td>
            <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: #16a34a;">
              ${d.mesesApuradosCount > 0 ? this.formatPct(d.mediaMensal) : '—'}
            </td>
            <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: #0284c7;">
              ${d.mesesApuradosCount > 0 ? this.formatPct(d.mediaSemestral) : '—'}
            </td>
            <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: #ea580c;">
              ${d.mesesApuradosCount > 0 ? this.formatPct(d.mediaCorretiva) : '—'}
              ${d.tExcedentesQtd > 0 ? `<span style="font-size:10px; display:block; color:#ea580c;">+${d.tExcedentesQtd} exc.</span>` : ''}
            </td>
            <td style="padding: 10px 12px; text-align: center; font-weight: 600; color: #64748b;">
              ${d.mesesApuradosCount > 0 ? this.formatPct(d.mediaEpi) : '—'}
            </td>
            <td style="padding: 10px 12px; text-align: center; font-size: 14px; font-weight: 800; color: #1e293b;">
              ${d.mesesApuradosCount > 0 ? this.formatPct(d.produtividadeGeral) : '—'}
            </td>
            <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #8b5cf6;">
              ${d.tecnico.hasIncentivoVeicular ? `R$ ${this.formatMoeda(d.incentivoMedio)}` : '<span style="color:#94a3b8; font-size:11px;">Inativo</span>'}
            </td>
            <td style="padding: 10px 12px; text-align: center;">
              ${badgeClassificacao}
            </td>
          </tr>
        `;
      }).join('');
    }
  };

  window.M03 = M03;

  document.addEventListener('DOMContentLoaded', () => {
    M03.init();
  });
})(window);

