-- Ambiente de teste (homologacao) da nota fiscal vira permissao por negocio:
-- so quem tem a marca ligada ve "Homologacao", emite a nota de teste e emite
-- em homologacao. Nasce desligado para todos; liga-se na conta de testes.
ALTER TABLE "clientes" ADD COLUMN IF NOT EXISTS "homologacaoFiscal" BOOLEAN NOT NULL DEFAULT false;
