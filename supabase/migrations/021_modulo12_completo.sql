-- Módulo 12 completo (014+019+020) — cole tudo de uma vez no SQL Editor
SET search_path = public;

-- ============================================================
-- Migration 014: MÃ³dulo 12 â€” Contratos (Auvo)
-- ============================================================
-- Tabelas:
--   auvo_contracts              â†’ metadados locais por grupo Auvo
--   auvo_contract_equipment_values â†’ valor por equipamento Ã— contrato
--   auvo_contract_value_audit   â†’ auditoria de alteraÃ§Ãµes de valor
--   auvo_contract_snapshots     â†’ snapshots mensais de contagem
-- ============================================================

-- 1. Metadados locais do contrato (grupo de clientes Auvo)
CREATE TABLE IF NOT EXISTS auvo_contracts (
  id                  BIGSERIAL PRIMARY KEY,
  auvo_group_id       BIGINT UNIQUE NOT NULL,
  nome_exibicao       TEXT,
  referencia          TEXT,
  responsavel         TEXT,
  observacoes         TEXT,
  data_inicio         DATE,
  data_fim            DATE,
  situacao_manual     TEXT CHECK (situacao_manual IN ('ativo','inativo') OR situacao_manual IS NULL),
  maquinas_contratadas INTEGER,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Valor por equipamento dentro de um contrato
CREATE TABLE IF NOT EXISTS auvo_contract_equipment_values (
  id                  BIGSERIAL PRIMARY KEY,
  auvo_group_id       BIGINT NOT NULL,
  auvo_equipment_id   BIGINT NOT NULL,
  valor               NUMERIC(14,2),
  incluido_contrato   BOOLEAN DEFAULT TRUE,
  updated_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_by          TEXT DEFAULT 'sistema',
  UNIQUE (auvo_group_id, auvo_equipment_id)
);

-- 3. Auditoria de alteraÃ§Ãµes de valor
CREATE TABLE IF NOT EXISTS auvo_contract_value_audit (
  id                  BIGSERIAL PRIMARY KEY,
  auvo_group_id       BIGINT NOT NULL,
  auvo_equipment_id   BIGINT NOT NULL,
  valor_anterior      NUMERIC(14,2),
  valor_novo          NUMERIC(14,2),
  alterado_por        TEXT,
  alterado_em         TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Snapshots mensais de quantidades
CREATE TABLE IF NOT EXISTS auvo_contract_snapshots (
  id                  BIGSERIAL PRIMARY KEY,
  ano_mes             TEXT NOT NULL,            -- "YYYY-MM"
  total_equipamentos  INTEGER,
  grupos_count        INTEGER,
  created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auvo_contracts_group    ON auvo_contracts (auvo_group_id);
CREATE INDEX IF NOT EXISTS idx_auvo_equip_values_group ON auvo_contract_equipment_values (auvo_group_id);
CREATE INDEX IF NOT EXISTS idx_auvo_snapshots_mes      ON auvo_contract_snapshots (ano_mes);

-- RLS: acesso via service_role apenas (backend)
ALTER TABLE auvo_contracts                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE auvo_contract_equipment_values   ENABLE ROW LEVEL SECURITY;
ALTER TABLE auvo_contract_value_audit        ENABLE ROW LEVEL SECURITY;
ALTER TABLE auvo_contract_snapshots          ENABLE ROW LEVEL SECURITY;

-- Trigger: auditoria de valores
CREATE OR REPLACE FUNCTION fn_audit_equip_value()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.valor IS DISTINCT FROM NEW.valor THEN
    INSERT INTO auvo_contract_value_audit
      (auvo_group_id, auvo_equipment_id, valor_anterior, valor_novo, alterado_por)
    VALUES
      (NEW.auvo_group_id, NEW.auvo_equipment_id, OLD.valor, NEW.valor, NEW.updated_by);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_equip_value ON auvo_contract_equipment_values;
CREATE TRIGGER trg_audit_equip_value
  BEFORE UPDATE ON auvo_contract_equipment_values
  FOR EACH ROW EXECUTE FUNCTION fn_audit_equip_value();


-- ===== 019 =====

-- ============================================================
-- Migration 019: MÃ³dulo 12 â€” Tipo (B2G/B2B) e valor padrÃ£o por equipamento
-- ============================================================
-- Adiciona em auvo_contracts:
--   tipo_contrato          â†’ 'B2G' (governo/pÃºblico) ou 'B2B' (empresas)
--   valor_por_equipamento  â†’ valor padrÃ£o (R$) por equipamento do contrato.
--                            Usado como fallback quando um equipamento nÃ£o
--                            tem valor individual em auvo_contract_equipment_values.
-- Idempotente.
-- ============================================================

ALTER TABLE public.auvo_contracts
  ADD COLUMN IF NOT EXISTS tipo_contrato TEXT
    CHECK (tipo_contrato IN ('B2G', 'B2B') OR tipo_contrato IS NULL);

ALTER TABLE public.auvo_contracts
  ADD COLUMN IF NOT EXISTS valor_por_equipamento NUMERIC(14,2)
    CHECK (valor_por_equipamento >= 0 OR valor_por_equipamento IS NULL);

COMMENT ON COLUMN public.auvo_contracts.tipo_contrato IS
  'Tipo do contrato Auvo: B2G (governo/pÃºblico) ou B2B (empresas)';
COMMENT ON COLUMN public.auvo_contracts.valor_por_equipamento IS
  'Valor padrÃ£o (R$) por equipamento do contrato; o valor individual por equipamento prevalece quando informado';


-- ===== 020 =====

-- Migration 020: cache persistido da sincronizaÃ§Ã£o Auvo (MÃ³dulo 12)
-- Guarda grupos, unidades e equipamentos da Ãºltima sincronizaÃ§Ã£o para
-- servir dados imediatamente apÃ³s cold start, enquanto nova sync roda.

CREATE TABLE IF NOT EXISTS public.auvo_contracts_cache (
  id TEXT PRIMARY KEY DEFAULT 'current',
  grupos JSONB NOT NULL DEFAULT '[]'::jsonb,
  clientes JSONB NOT NULL DEFAULT '{}'::jsonb,
  equipamentos JSONB NOT NULL DEFAULT '[]'::jsonb,
  synced_at TIMESTAMPTZ,
  grupos_count INTEGER NOT NULL DEFAULT 0,
  equipamentos_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT auvo_contracts_cache_singleton CHECK (id = 'current')
);

ALTER TABLE public.auvo_contracts_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auvo_contracts_cache_all_policy ON public.auvo_contracts_cache;
CREATE POLICY auvo_contracts_cache_all_policy
  ON public.auvo_contracts_cache
  FOR ALL TO public
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.auvo_contracts_cache TO anon, authenticated, service_role;

-- Mesmo padrÃ£o permissivo do restante do sistema para os dados locais do
-- MÃ³dulo 12: permite escrita com a chave pÃºblica caso a service role nÃ£o
-- esteja configurada no ambiente serverless (backend usa service_role).
DO $$
BEGIN
  IF to_regclass('public.auvo_contracts') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'auvo_contracts' AND policyname = 'auvo_contracts_all_policy') THEN
      CREATE POLICY auvo_contracts_all_policy ON public.auvo_contracts FOR ALL TO public USING (true) WITH CHECK (true);
    END IF;
    EXECUTE 'GRANT ALL ON TABLE public.auvo_contracts TO anon, authenticated, service_role';
  END IF;
  IF to_regclass('public.auvo_contract_equipment_values') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'auvo_contract_equipment_values' AND policyname = 'auvo_contract_equipment_values_all_policy') THEN
      CREATE POLICY auvo_contract_equipment_values_all_policy ON public.auvo_contract_equipment_values FOR ALL TO public USING (true) WITH CHECK (true);
    END IF;
    EXECUTE 'GRANT ALL ON TABLE public.auvo_contract_equipment_values TO anon, authenticated, service_role';
  END IF;
END $$;

