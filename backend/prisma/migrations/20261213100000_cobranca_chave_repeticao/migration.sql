-- Chave de repeticao da cobranca: a mesma tentativa do navegador (clique duplo,
-- reenvio automatico, timeout seguido de nova tentativa) devolve a cobranca ja
-- criada em vez de gerar outra no provedor. So adiciona; nulo nas antigas
-- (varios nulos convivem no indice unico).
ALTER TABLE "cobrancas" ADD COLUMN IF NOT EXISTS "chaveRepeticao" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "cobrancas_clienteId_chaveRepeticao_key"
  ON "cobrancas"("clienteId", "chaveRepeticao");
