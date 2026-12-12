-- Cupom de meses gratis no plano anual (etapa 3): a pessoa paga o ano cheio
-- e ganha os meses de acesso no fim. O bonus fica pendente no cliente ate o
-- primeiro pagamento; ai vai pra fatura (que passa a cobrir 12 + N meses) e
-- a proxima cobranca do Asaas anda N meses (bonusAplicadoEm).

-- AlterTable
ALTER TABLE "clientes" ADD COLUMN "cupomPendente" TEXT,
ADD COLUMN "bonusPendenteMeses" INTEGER NOT NULL DEFAULT 0,
-- Cupom de % que gerou a mensalidade negociada: trocar pra um ciclo em que
-- ele nao vale tira o desconto.
ADD COLUMN "cupomDescontoCodigo" TEXT;

-- AlterTable
ALTER TABLE "faturas_assinatura" ADD COLUMN "cupomCodigo" TEXT,
ADD COLUMN "bonusMeses" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "bonusAplicadoEm" TIMESTAMP(3);
