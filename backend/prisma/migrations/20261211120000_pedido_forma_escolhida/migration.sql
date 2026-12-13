-- Loja online: forma que o cliente escolheu ao fechar o pedido (PIX | CARTAO)
-- e o motivo quando o banco recusou gerar a cobranca na hora.
ALTER TABLE "pedidos" ADD COLUMN "formaEscolhida" TEXT;
ALTER TABLE "pedidos" ADD COLUMN "erroCobranca" TEXT;
