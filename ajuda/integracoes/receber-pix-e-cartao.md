---
title: Receber por Pix e cartão (Mercado Pago, Asaas ou Pagar.me)
description: Ligue a conta em que você já recebe pra gerar Pix e link de cartão pelo Sellergy.
ordem: 1
---

# Receber por Pix e cartão

Ligue a conta de pagamento que você já tem. Depois disso, o Sellergy gera Pix e link de pagamento nas vendas, nos pedidos da loja online e no sinal da agenda, e **o dinheiro cai direto na sua conta**. O Sellergy não segura o seu dinheiro.

<small>Leva 5 minutos · quem pode fazer: dono e administrador</small>

## Qual escolher

| Provedor | Recebe | Chave que você vai colar |
|---|---|---|
| **Mercado Pago** | Pix e link de pagamento (cartão) | **Access Token** (começa com `APP_USR-`) |
| **Asaas** | Pix, boleto e cartão | **Chave de API** (começa com `$aact_`) |
| **Pagar.me** | Pix e cartão | **Chave secreta** (começa com `sk_`) |

Já tem conta em um deles? Use esse. Não tem nenhuma? Veja [Abrir a conta de recebimento](/pagamentos/abrir-conta-de-recebimento).

## Passo a passo

<Passo n="1">

No menu, abra **Configurações** e, no bloco **Integrações**, clique em **Pagamento (Pix)**.

</Passo>

<Passo n="2">

Em **Onde você tem conta**, escolha **Mercado Pago**, **Asaas** ou **Pagar.me**.

![Escolha do provedor e campo da chave](/prints/integracoes/pagamento-escolher-provedor.webp)

</Passo>

<Passo n="3">

Pegue a chave no site do provedor. Se precisar, clique em **Onde acho a chave?** na própria tela:

- **Mercado Pago:** entre em mercadopago.com.br/developers › **Suas integrações** › abra (ou crie) a sua aplicação › **Credenciais de produção** › copie o **Access Token**. Não use a Public Key aqui.
- **Asaas:** entre no Asaas › **Integrações** › em **Chave de API**, gere uma chave e copie.
- **Pagar.me:** entre na Dashboard › **Desenvolvimento › Chaves** › copie a **Chave secreta**.

</Passo>

<Passo n="4">

Cole a chave no campo e deixe **Cobrar por Pix** ligado.

</Passo>

<Passo n="5">

**Cartão na sua página (opcional, Mercado Pago e Pagar.me):** cole também a chave pública. No Mercado Pago é a **Public Key** (começa com `APP_USR-`, fica em Credenciais de produção, ao lado do Access Token). No Pagar.me é a **Chave pública** (começa com `pk_`). Com ela, o cliente digita o cartão sem sair da sua loja ou agenda. Sem ela, o cartão abre a página do provedor.

</Passo>

<Passo n="6">

Clique em **Salvar**. O quadro passa a mostrar a conta conectada, com a chave escondida.

![Mercado Pago conectado, com Cobrar por Pix ligado](/prints/integracoes/pagamento-conectado.webp)

</Passo>

<Passo n="7">

Se você vende pela loja online, ligue **Mandar o Pix sozinho nos pedidos da loja**: o pedido já chega com o Pix enviado pro cliente, e muda pra pago sozinho quando o Pix cai.

</Passo>

::: tip Dica
Quer pausar as cobranças sem perder a configuração? Desligue **Cobrar por Pix**. A chave continua salva.
:::

::: warning Atenção
Use sempre a chave de **produção**. Chave de teste gera cobranças que não valem dinheiro de verdade.
:::

## Perguntas frequentes

<Pergunta titulo="Quem paga a taxa do cartão?">

A taxa é a do seu provedor, cobrada na sua conta, como já acontece hoje quando você usa a maquininha ou o link dele.

</Pergunta>

<Pergunta titulo="Troquei de banco. Como mudo?">

Clique em **Trocar**, escolha o novo provedor, cole a chave nova e salve. As cobranças antigas continuam no histórico.

</Pergunta>

<Pergunta titulo="Aparece que a chave é inválida.">

Confira se copiou a chave inteira, sem espaço no começo ou no fim, e se é a chave certa: Access Token no Mercado Pago, Chave de API no Asaas, Chave secreta no Pagar.me.

</Pergunta>

## Leia também

- [Cobrar pelo sistema](/pagamentos/cobrar-pelo-sistema)
- [Sacar o saldo](/pagamentos/sacar-saldo)
