-- Conta de cortesia: usa o sistema sem pagar plano (loja de testes e lojas de
-- apresentacao). Fica fora da receita recorrente e dos relatorios de venda.
ALTER TABLE "clientes" ADD COLUMN IF NOT EXISTS "cortesia" BOOLEAN NOT NULL DEFAULT false;

-- Uso e erros de cada loja, somados por dia (sem dado pessoal): telas
-- visitadas, botoes clicados, caminho entre telas e erros.
CREATE TABLE IF NOT EXISTS "uso_diario" (
  "id" TEXT NOT NULL,
  "clienteId" TEXT NOT NULL,
  "dia" DATE NOT NULL,
  "tipo" TEXT NOT NULL,
  "chave" TEXT NOT NULL,
  "chave2" TEXT NOT NULL DEFAULT '',
  "quantidade" INTEGER NOT NULL DEFAULT 0,
  "segundos" INTEGER NOT NULL DEFAULT 0,
  "ultimoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "uso_diario_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uso_diario_clienteId_dia_tipo_chave_chave2_key" ON "uso_diario"("clienteId", "dia", "tipo", "chave", "chave2");
CREATE INDEX IF NOT EXISTS "uso_diario_clienteId_dia_idx" ON "uso_diario"("clienteId", "dia");
CREATE INDEX IF NOT EXISTS "uso_diario_dia_idx" ON "uso_diario"("dia");
DO $$ BEGIN
  ALTER TABLE "uso_diario" ADD CONSTRAINT "uso_diario_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
