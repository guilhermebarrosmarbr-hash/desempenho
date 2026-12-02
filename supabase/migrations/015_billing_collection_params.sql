-- ============================================================
-- Migration 015: E-mail em Contratos, Logo em Empresas e
--                Parametrização de Cobrança (Módulos 04 e 09)
-- ============================================================

-- 1. Campo de e-mail de cobrança no cadastro de contratos
ALTER TABLE IF EXISTS contracts
  ADD COLUMN IF NOT EXISTS billing_email TEXT;

-- 2. Campo de logo (URL ou Base64) e cor de cobrança nas empresas
ALTER TABLE IF EXISTS companies
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS collection_color TEXT;

-- 3. Tabela de regras de texto de cobrança por dias de atraso
CREATE TABLE IF NOT EXISTS collection_email_rules (
  id          BIGSERIAL PRIMARY KEY,
  days_overdue INTEGER NOT NULL UNIQUE,
  subject_template TEXT,
  body_template TEXT NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- RLS permissiva (mesmo padrão dos módulos financeiros)
ALTER TABLE collection_email_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "collection_email_rules_all" ON collection_email_rules;
CREATE POLICY "collection_email_rules_all" ON collection_email_rules
  FOR ALL USING (true) WITH CHECK (true);

-- Regra padrão inicial (1 dia de atraso) caso não exista nenhuma
INSERT INTO collection_email_rules (days_overdue, subject_template, body_template)
VALUES (
  1,
  'Lembrete de Vencimento – {{contrato}} (NF {{nf}})',
  'Prezados,

Identificamos que a fatura abaixo encontra-se vencida há {{dias_atraso}} dia(s):

• Nota Fiscal nº {{nf}} referente à prestação de serviços;
• Vencimento em {{vencimento}};
• Valor: {{valor}}.

Caso o pagamento já tenha sido efetuado, por favor desconsidere este aviso e nos encaminhe o comprovante.'
)
ON CONFLICT (days_overdue) DO NOTHING;
