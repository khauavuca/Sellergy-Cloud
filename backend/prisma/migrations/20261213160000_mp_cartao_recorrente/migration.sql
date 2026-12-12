-- Plano cobrado no cartao de credito, todo mes, pelo Mercado Pago da
-- plataforma (assinatura "preapproval"). Guarda so o id e a situacao; o
-- cartao fica no Mercado Pago.
ALTER TABLE "clientes" ADD COLUMN IF NOT EXISTS "mpAssinaturaId" TEXT;
ALTER TABLE "clientes" ADD COLUMN IF NOT EXISTS "mpAssinaturaStatus" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "clientes_mpAssinaturaId_key" ON "clientes"("mpAssinaturaId");

-- Um pagamento do cartao (mp:cartao:<id do pagamento>) so pode dar baixa em
-- UMA fatura, mesmo com aviso e rotina chegando juntos.
CREATE UNIQUE INDEX IF NOT EXISTS "faturas_assinatura_pagamento_cartao_mp_key"
  ON "faturas_assinatura"("cobrancaExternaId") WHERE "cobrancaExternaId" LIKE 'mp:cartao:%';
