-- Etapa 4: cancelar mantem o acesso ate o fim do periodo pago, estorno
-- integral em ate 7 dias do primeiro pagamento e nota fiscal pelo Asaas.

-- AlterTable
ALTER TABLE "clientes" ADD COLUMN "cancelamentoAgendadoPara" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "faturas_assinatura" ADD COLUMN "estornoErro" TEXT,
ADD COLUMN "notaFiscalId" TEXT,
ADD COLUMN "notaFiscalStatus" TEXT,
ADD COLUMN "notaFiscalErro" TEXT;
