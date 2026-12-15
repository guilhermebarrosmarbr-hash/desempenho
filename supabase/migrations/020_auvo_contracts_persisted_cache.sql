-- Migration 020: cache persistido da sincronização Auvo (Módulo 12)
-- Guarda grupos, unidades e equipamentos da última sincronização para
-- servir dados imediatamente após cold start, enquanto nova sync roda.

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

-- Mesmo padrão permissivo do restante do sistema para os dados locais do
-- Módulo 12: permite escrita com a chave pública caso a service role não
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
