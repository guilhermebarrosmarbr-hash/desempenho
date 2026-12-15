-- ============================================================
-- Migration 019: Módulo 12 — Tipo (B2G/B2B) e valor padrão por equipamento
-- ============================================================
-- Adiciona em auvo_contracts:
--   tipo_contrato          → 'B2G' (governo/público) ou 'B2B' (empresas)
--   valor_por_equipamento  → valor padrão (R$) por equipamento do contrato.
--                            Usado como fallback quando um equipamento não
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
  'Tipo do contrato Auvo: B2G (governo/público) ou B2B (empresas)';
COMMENT ON COLUMN public.auvo_contracts.valor_por_equipamento IS
  'Valor padrão (R$) por equipamento do contrato; o valor individual por equipamento prevalece quando informado';
