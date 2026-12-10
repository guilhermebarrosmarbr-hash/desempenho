-- ============================================================
-- Migration 018: Cotas societárias com até 3 casas decimais
--                (ex.: 16,666% em property_participants)
-- ============================================================
-- Contexto: a migration 011 já previa NUMERIC(12,6) para
-- property_participants.participation_pct / admin_pct e
-- rental_distributions.participation_pct, mas ela não foi
-- executada no projeto Supabase em uso. Com as colunas em
-- NUMERIC(5,2), o Postgres arredonda o valor gravado
-- (16.666 -> 16.67) e a tela de Locações volta a exibir
-- o percentual aproximado ao reabrir o contrato.
--
-- Esta migration é propositalmente focada apenas nas cotas
-- de locação e é idempotente: pode ser executada novamente
-- sem efeitos colaterais. Ampliar NUMERIC(5,2) -> NUMERIC(12,6)
-- preserva todos os valores existentes.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'property_participants'
          AND column_name = 'participation_pct'
    ) THEN
        ALTER TABLE public.property_participants
            ALTER COLUMN participation_pct TYPE NUMERIC(12,6);
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'property_participants'
          AND column_name = 'admin_pct'
    ) THEN
        ALTER TABLE public.property_participants
            ALTER COLUMN admin_pct TYPE NUMERIC(12,6);
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'rental_distributions'
          AND column_name = 'participation_pct'
    ) THEN
        ALTER TABLE public.rental_distributions
            ALTER COLUMN participation_pct TYPE NUMERIC(12,6);
    END IF;
END $$;

-- Conferência da precisão resultante:
-- SELECT table_name, column_name, numeric_precision, numeric_scale
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND ((table_name = 'property_participants' AND column_name IN ('participation_pct','admin_pct'))
--        OR (table_name = 'rental_distributions' AND column_name = 'participation_pct'))
-- ORDER BY table_name, column_name;
-- Esperado: numeric_scale = 6 nas três colunas.
