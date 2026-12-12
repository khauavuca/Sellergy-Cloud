-- Como a loja online entrega: PROPRIA (motoboy/o proprio lojista, valor fixo
-- ou por km) ou ENVIO (transportadoras pelo Melhor Envio). Um por vez.
ALTER TABLE "configuracoes_catalogo" ADD COLUMN "entregaModo" TEXT NOT NULL DEFAULT 'PROPRIA';
