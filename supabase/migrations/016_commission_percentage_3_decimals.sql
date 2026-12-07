-- ============================================================
-- Migration 016: Suporte a 3 casas decimais em percentuais
--                de comissões (ex: 0,135%)
-- ============================================================

ALTER TABLE IF EXISTS contract_commission_rules
  ALTER COLUMN percentage TYPE NUMERIC(7,3);

ALTER TABLE IF EXISTS commission_rules
  ALTER COLUMN percentage TYPE NUMERIC(7,3);

ALTER TABLE IF EXISTS commission_entries
  ALTER COLUMN percentage TYPE NUMERIC(7,3);
