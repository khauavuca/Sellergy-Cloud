-- Onde a cliente paga o pacote escolhido no link: ONLINE | LOJA | AMBOS.
ALTER TABLE "clientes" ADD COLUMN "pacotePagamento" TEXT NOT NULL DEFAULT 'ONLINE';
