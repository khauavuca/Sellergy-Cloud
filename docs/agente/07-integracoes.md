# 7. Integrações

Cada integração é um adapter em `backend/src/adapters/`. A regra geral: a conta
é **do lojista** (ele conecta a própria), a credencial fica no cofre, e há modo
de teste (`fixture`) que nunca vale em produção.

## Pagamentos do lojista

| Provedor | Arquivo | Observações |
|---|---|---|
| Asaas | `adapters/pagamento/asaas.js` | Pix e link. Exige CPF/CNPJ do pagador |
| Mercado Pago | `adapters/pagamento/mercadoPago.js` | Pix, link e cartão (SDK no checkout) |
| Pagar.me | `adapters/pagamento/pagarme.js` | Pix e cartão na própria página |

- Orquestração: `services/pagamentoService.js` (`provedorDoTenant`, `criarCobranca`).
- Webhook: `POST /webhooks/pagamento/:provedor` (`routes/webhooks.routes.js`).
- O que acontece quando paga: `services/pagamentoHooks/` (sinal da agenda, pedido da loja, pacote).
- Conta de recebimento aberta pelo Sellergy (subconta Asaas): `pagamentos/contaRecebimento.js`, saque e repasse com trava e confirmação.

## Mensalidade do próprio Sellergy

Conta Asaas **da plataforma** (`assinatura/`). Webhook
`POST /webhooks/assinatura/asaas` com `ASAAS_PLATAFORMA_WEBHOOK_TOKEN`. A chave
pode ser salva pelo painel (Integrações) e é recarregada a cada minuto. Em
desenvolvimento usa o sandbox do Asaas.

## WhatsApp

| Canal | Arquivo | Observações |
|---|---|---|
| Oficial (Meta Cloud API) | `adapters/whatsapp/metaCloud.js`, `services/whatsappCloud.js` | Conta do lojista (Embedded Signup). Webhook assinado por número |
| QR Code (Baileys, não oficial) | `adapters/whatsapp/baileys.js`, `services/baileys/` | Pedido explícito do dono para campanhas. Risco de banimento é dele. A conexão vive no **worker** |

- Envio sempre por `services/mensagemTenant.js` (`enviarMensagemTenant`), que escolhe o canal e registra a conversa.
- Caixa de entrada: `conversas/`. Tempo real por Socket.IO, publicado via Redis.
- Campanhas: `services/campanha*.js`, fila no worker, com ritmo "humano" no Baileys.
- Bot por regras e IA: `services/botRouter.js`, `services/iaRouter.js`, limites em `services/iaLimites.js`.

## Frete e etiqueta

Melhor Envio (`adapters/frete/melhorEnvio.js`, `frete/`). OAuth do lojista,
cotação no checkout, compra de etiqueta em Pedidos, PDF 10x15 e A4, rastreio
por webhook (`POST /webhooks/frete/melhor-envio`, HMAC). Estados do envio:
`A_ETIQUETAR`, `COMPRANDO`, `ERRO_COMPRA`, `ETIQUETA_PRONTA`, `POSTADO`,
`EM_TRANSITO`, `ENTREGUE`, `PROBLEMA`, `CANCELADO`.

- Etiqueta custa dinheiro de verdade (saldo do lojista no Melhor Envio). Não há como simular por webhook: o PDF só existe depois da compra.
- O Melhor Envio recusa remetente e destinatário com o mesmo CPF.
- Tudo em `docs/frete-e-etiqueta.md`.

Entrega local (sem transportadora): tabela de frete por região/CEP em
`pedidos/frete.js`, com ViaCEP, Nominatim e OSRM para distância.

## Nota fiscal

`adapters/fiscal/` (Focus NFe e Nuvem Fiscal). NFC-e e NFS-e. Só vai a
produção com `FISCAL_LIVE=true` e ambiente `PRODUCAO`. O certificado digital e
a senha dele nunca passam pelo Sellergy em texto: `conteudoCertificadoProibido`.

## IA

`adapters/ia/deepseek.js`. Tokens por plano e excedente com teto
(`docs/custos-e-ajustes-integracoes.md`).

## Mídia

MinIO (compatível com S3), bucket privado `sellergy-midia`. `storage/minio.js`
faz upload pela rede interna e assina URL para o host público `midia.`. Em
produção o backend usa o usuário `sellergy-app` (só esse bucket) e o `midia.`
passa por um proxy só de leitura.

## Outros

- E-mail transacional: `assinatura/emailsConta.js`, `pedidos/emailVendaPaga.js`.
- CEP: ViaCEP. CNPJ: BrasilAPI.
- Cloudflare: DNS, túnel e Access (no `crm.`). **Não** pôr Access no `api-crm.`.

## Ao criar ou mexer numa integração

1. Credencial no cofre, por negócio. Nunca em variável global por conveniência.
2. Toda URL externa é fixa ou validada; ids que entram em URL passam por `encodeURIComponent` e formato.
3. Falhou? Segure o fluxo e diga ao usuário o que fazer. Não "siga sem cobrar".
4. Teste com o adapter em `fixture` e escreva teste do mapeamento de status.
5. Custo por chamada: quem paga? Há teto?
