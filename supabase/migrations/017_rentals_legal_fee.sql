-- ============================================================
-- Migration 017: Taxa Jurídico (%) em Contratos de Locação
-- ============================================================

ALTER TABLE IF EXISTS rental_contracts
  ADD COLUMN IF NOT EXISTS legal_fee_rate NUMERIC(6,3) DEFAULT 0;
