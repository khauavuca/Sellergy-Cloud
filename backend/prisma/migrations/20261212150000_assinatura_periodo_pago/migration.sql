-- Periodo pago da assinatura (etapa 2): cada fatura paga cobre de
-- periodoInicio (o vencimento) ate periodoFim (+1 mes ou +12 meses), e o
-- cliente guarda ate quando o acesso esta pago. reciboUrl e o comprovante do
-- Asaas (transactionReceiptUrl) da cobranca paga.

-- AlterTable
ALTER TABLE "clientes" ADD COLUMN "periodoPagoAte" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "faturas_assinatura" ADD COLUMN "periodoInicio" TIMESTAMP(3),
ADD COLUMN "periodoFim" TIMESTAMP(3),
ADD COLUMN "reciboUrl" TEXT;

-- Faturas ja pagas: periodo a partir do vencimento, pelo ciclo atual do cliente.
UPDATE "faturas_assinatura" f
SET "periodoInicio" = f."vencimento",
    "periodoFim" = f."vencimento" + CASE WHEN c."cicloAssinatura" = 'ANUAL' THEN INTERVAL '12 months' ELSE INTERVAL '1 month' END
FROM "clientes" c
WHERE c."id" = f."clienteId" AND f."status" = 'PAGA';

UPDATE "clientes" c
SET "periodoPagoAte" = p."fim"
FROM (SELECT "clienteId", MAX("periodoFim") AS "fim" FROM "faturas_assinatura" WHERE "status" = 'PAGA' GROUP BY "clienteId") p
WHERE p."clienteId" = c."id";
