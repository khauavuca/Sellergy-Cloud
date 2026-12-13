# Entrega por envio: frete com transportadora, etiqueta e impressão

> Pesquisa e proposta de fluxo (dezembro de 2026). **Nada aqui está implementado.**
> Pedido do usuário: ter formas de envio; quando o pedido é **entrega**, o cliente final escolhe a transportadora no checkout da loja; os pedidos de entrega geram a etiqueta pra colar no pacote; em **Pedidos**, o lojista abre o pedido e tem um botão **Imprimir**, no padrão de mercado.

## Resumo (a decisão em uma tela)

- **Integrar primeiro o Melhor Envio**, com a conta do próprio lojista (OAuth2). Ele cota Correios, Jadlog, Loggi e outras numa chamada só, compra e gera a etiqueta (PDF 10x15 / A4 / ZPL), devolve o rastreio e avisa por webhook. O dinheiro do frete sai do saldo do lojista no Melhor Envio, não do Sellergy.
- **O frete de hoje continua** (valor fixo, por km, por região) como "Entrega própria / motoboy". A transportadora entra como mais uma forma de envio. Lojista sem integração continua vendendo como hoje (fallback).
- **Etiqueta: o Sellergy não desenha a etiqueta da transportadora.** Ela vem pronta da API, com DataMatrix, código de barras do rastreio e CEP. O Sellergy só imprime, junta em lote e gera o que é dele: **lista de separação**, **romaneio de postagem** e a **etiqueta da entrega própria** (motoboy, ou postagem paga no balcão). Tudo nos dois formatos: 10x15 térmica e A4 com 4 por folha.
- **Declaração de conteúdo em papel acabou.** Desde 06/04/2026 vale só a **DC-e** (eletrônica), e a **DACE** é o papel impresso que vai no pacote. Desde 02/11/2026 a SEFAZ recusa a DC-e de quem é contribuinte de ICMS: essa loja precisa de NF-e. Pelo Melhor Envio a DC-e sai junto com a etiqueta, sem certificado digital. O Sellergy só manda itens, quantidades e valores no carrinho. **Ele não gera declaração própria.**
- **Falta dado no produto.** Hoje não há peso nem medidas, e sem isso não dá pra cotar transportadora. Entram peso (g) e medidas (cm) na variação, com uma "embalagem padrão" nas configurações como reserva.
- **Nota fiscal.** O Sellergy emite só NFC-e e NFS-e. NFC-e não serve pra venda à distância com envio, então a **DANFE Simplificada - Etiqueta** fica de fora por enquanto. Loja CPF/MEI/não contribuinte manda DC-e. Loja com IE precisa de NF-e modelo 55, que é um projeto à parte.
- **Ordem sugerida:** **Melhor Envio → SuperFrete** (o mesmo adaptador quase inteiro) **→ entrega local (Lalamove; Uber Direct se confirmar Brasil) → Correios direto, só pra quem tem contrato → Frenet, Loggi e Jadlog diretos sob demanda.** A Kangu foi encerrada em 2025 e fica de fora.

---

## 1. Como o sistema está hoje

### 1.1 Checkout da loja (link da loja)

- Tela: [frontend/src/pages/LojaPage.jsx](../frontend/src/pages/LojaPage.jsx). O cliente escolhe **Retirar no local** ou **Entrega** (linhas ~385-400), cadastra/escolhe o endereço ([frontend/src/components/loja/EnderecoEntrega.jsx](../frontend/src/components/loja/EnderecoEntrega.jsx)) e o frete é cotado quando o endereço fica completo (linhas ~167-184), chamando `POST /publico/loja/:slug/frete`.
- Rota pública: [backend/src/routes/publicoCatalogo.routes.js](../backend/src/routes/publicoCatalogo.routes.js) (`/:slug/frete`, linha ~334). Preço, frete e total **são sempre recalculados no servidor** ao criar o pedido ([backend/src/pedidos/pedidoService.js](../backend/src/pedidos/pedidoService.js) `criarPedido`, linha ~97). Isso tem que continuar valendo com transportadora.
- Só existe **um** valor de frete por pedido. O cliente **não escolhe** serviço nem transportadora; vê "Entrega · R$ X · 3 a 6 dias úteis".

### 1.2 Como o frete é calculado

- [backend/src/pedidos/frete.js](../backend/src/pedidos/frete.js): três modos, numa conta só (`cotarEntrega`):
  - **FIXO**: `freteEntrega`, valor por pedido.
  - **DISTANCIA**: faixas "até X km = R$ Y" a partir de `origemEntrega`; endereço → coordenada pelo Nominatim (OpenStreetMap) com BrasilAPI de reserva; distância de carro pelo OSRM público.
  - **Fora da cidade** ([backend/src/pedidos/freteRegioes.js](../backend/src/pedidos/freteRegioes.js)): tabela manual por estado/região com valor e prazo. O próprio código avisa: *"Não é tabela dos Correios: o lojista confere antes de salvar"*.
- Frete grátis acima de um valor (`freteGratisAcima`).
- Configuração: [frontend/src/components/pedidos/FreteConfig.jsx](../frontend/src/components/pedidos/FreteConfig.jsx); campos em `ConfiguracaoCatalogo` ([backend/prisma/schema.prisma](../backend/prisma/schema.prisma) ~linha 1337: `aceitaRetirada`, `aceitaEntrega`, `freteEntrega`, `freteModo`, `freteFaixas`, `origemEntrega`, `freteRegioes`, `freteGratisAcima`; migration [20261209235500_loja_frete_regioes](../backend/prisma/migrations/20261209235500_loja_frete_regioes/migration.sql)).
- Ao pagar, o frete entra no caixa como **receita** da mesma venda (`registrarPagamento`, pedidoService.js ~linha 437). Com transportadora, o custo da etiqueta vira **despesa** (hoje não existe esse lançamento).

### 1.3 Pedido e Pedidos

- Modelo `Pedido` (schema.prisma ~linha 2097): `entrega` = `RETIRADA | ENTREGA`, `endereco` (texto) + `enderecoDados` (JSON por partes), `frete` (número), `status` = `NOVO | AGUARDANDO_PAGAMENTO | PAGO | ENTREGUE | CANCELADO`. **Não há** transportadora, serviço, rastreio, etiqueta, volumes nem peso.
- Detalhe: [frontend/src/components/pedidos/PedidoDetalhe.jsx](../frontend/src/components/pedidos/PedidoDetalhe.jsx). No status PAGO, o botão é **"Saiu pra entrega e avisar cliente"**, que leva direto a `ENTREGUE` (`entregar`, pedidoService.js ~linha 507; texto em [backend/src/pedidos/regras.js](../backend/src/pedidos/regras.js) ~linha 305). Ou seja, hoje **"saiu pra entrega" e "entregue" são o mesmo status**. Com envio por transportadora isso precisa separar (postado → em trânsito → entregue).
- Rótulos das colunas: [frontend/src/components/pedidos/util.js](../frontend/src/components/pedidos/util.js) (`STATUS_PEDIDO`). Ajuda: [ajuda/vendas/acompanhar-um-pedido.md](../ajuda/vendas/acompanhar-um-pedido.md).

### 1.4 Impressão

- Só existe a impressão de relatório: `exportarPDF()` em [frontend/src/utils/exportar.js](../frontend/src/utils/exportar.js) (chama `window.print()`) e o bloco `@media print` em [frontend/src/index.css](../frontend/src/index.css) (~linha 261), que esconde menu e botões. **Não há** etiqueta, `@page` com tamanho, nem lista de separação.

### 1.5 Produto e fiscal

- `Produto` / `VariacaoProduto` (schema.prisma ~linhas 662 e 693): **sem peso e sem medidas**. Tem `sku` e `localizacao` (útil na lista de separação).
- Fiscal ([backend/src/adapters/fiscal/](../backend/src/adapters/fiscal/), Focus NFe e Nuvem Fiscal): `TipoDocumentoFiscal` = **NFCE | NFSE** apenas. Não emite NF-e modelo 55.

---

## 2. Integrações pra cotar frete e gerar etiqueta

> Pesquisa nas documentações oficiais em dezembro de 2026. "Não confirmado" quer dizer que a documentação pública não trazia o dado. Confirme no sandbox antes de implementar.

### 2.1 Tabela resumo

| Serviço | O que cota | Etiqueta e rastreio | Quem paga | Autenticação | Sandbox | Webhook |
|---|---|---|---|---|---|---|
| **Melhor Envio** | Correios (PAC, SEDEX, Mini Envios), Jadlog, Loggi, J&T, Buslog, LATAM Cargo, Azul (só cota), Total Express (desde mar/2026) | Sim: link de impressão e arquivo PDF, ZPL ou JPEG | Saldo do lojista na carteira do Melhor Envio | OAuth2 (authorization code) por lojista + User-Agent obrigatório | Sim (`sandbox.melhorenvio.com.br`, saldo fictício) | Sim, ~11 eventos, HMAC-SHA256 |
| **SuperFrete** | PAC, SEDEX, Mini Envios, Jadlog, Loggi, J&T | Sim: link de PDF (opção A6/Zebra na conta) | Saldo do lojista, recarga por Pix | OAuth2 pra plataformas (pedido por formulário) ou token + User-Agent | Sim (`sandbox.superfrete.com`) | Sim, 6 eventos, HMAC (mesmo formato do Melhor Envio) |
| **Frenet** | As transportadoras que o lojista ativou na conta Frenet | Sim: A4 por padrão + URL de rastreio + URL de declaração | Saldo na Carteira Frenet do lojista | Token do lojista + `x-partner-token` | Não documentado (teste em conta real com saldo de teste) | Sim (só o último evento) |
| **Correios (Correios API / CWS)** | Só Correios. Preço e prazo exigem serviços no contrato | Sim: rótulo em PDF (padrão ou reduzido) pela pré-postagem | Contrato do próprio lojista | Token gerado com contrato ou cartão de postagem | Sim (homologação `apihom`) | Não encontrado: rastreio por consulta |
| **Loggi** | Só Loggi | Sim: PDF A4 ou A6 | Não confirmado | OAuth2 client credentials + `company_id` | Sim (staging) | Sim |
| **Jadlog** | Só Jadlog | PDF só com negociação comercial | Contrato/conta corrente | Token fornecido pela Jadlog | Não confirmado | Não (consulta) |
| **Kangu** | **Encerrada** (sem novas contas desde 23/01/2025, etiquetas até 23/02/2025) | — | — | — | — | — |
| **Lalamove** (local) | Corrida por veículo, mesmo dia (BH, RJ, SP, POA, Brasília, Curitiba, Fortaleza, Salvador, Florianópolis) | Não tem etiqueta: pedido + motorista | Carteira pré-paga | HMAC (`Authorization: hmac key:ts:sig`) | Sim | Sim (status, motorista, comprovante) |
| **Uber Direct** (local) | Corrida sob demanda | Não tem etiqueta | Cobrança cadastrada na conta | OAuth client credentials | Sim (modo Test) | Sim |
| Envia.com (alternativa) | Correios, Jadlog, J&T, Loggi, Buslog, Total… | PDF + rastreio | Conta da plataforma (preço Brasil não confirmado) | Bearer | Sim | Não confirmado |

### 2.2 Notas por integração

**Melhor Envio (recomendado primeiro)**
- **Fluxo da API:** cotar (`/me/shipment/calculate`) → carrinho (`/me/cart`, com produtos, volumes, remetente, destinatário, NF ou "não comercial") → checkout (`/me/shipment/checkout`, debita o saldo) → gerar (`/me/shipment/generate`) → imprimir. A impressão pode ser um link (`/me/shipment/print`, modo `private` ou `public`) ou um arquivo PDF/ZPL/JPEG.
- **Regras:** a etiqueta paga e não gerada se cancela sozinha em 7 dias. Nos Correios é uma etiqueta por volume. A Azul Cargo só cota.
- **Conta e tokens:** cada lojista conecta a própria conta (OAuth2). O access token vale 30 dias e o refresh token 45, então o Sellergy precisa renovar antes de vencer e avisar quando a conexão cair. O User-Agent é obrigatório, com nome do app e e-mail de contato.
- **Webhooks:** vão de `order.created` a `order.delivered` / `order.undelivered`, assinados com HMAC-SHA256 em `X-ME-Signature`, com 5 tentativas. Só disparam para etiquetas geradas pelo próprio app.
- **DC-e:** o Melhor Envio emite a DC-e sem certificado A1 do remetente. A DACE sai depois de gerar a etiqueta.
- **Custo:** a API é gratuita e o lojista paga só o frete, com o saldo dele. A "Parceria Verificada" paga comissão por envio à plataforma, o que pode virar receita do Sellergy.
- **Sandbox:** só simula Correios e Jadlog, e o status muda sozinho em cerca de 15 minutos.

**SuperFrete (segundo).** O OAuth2 foi feito pra plataformas com várias lojas. A recarga é por Pix e o preço mira loja pequena, o mesmo público do Sellergy. Os webhooks e o fluxo são quase iguais aos do Melhor Envio, então o adaptador é quase o mesmo.
- **Limites:** Loggi até 30 kg. J&T até 11 kg e soma dos lados até 200 cm. Loggi, Jadlog e J&T exigem ponto de postagem perto do CEP de origem.
- **Prazo pra postar:** a etiqueta vale 10 dias.

**Frenet.** Faz sentido pra quem já é cliente da Frenet.
- **Sem sandbox:** o teste é em conta real.
- **Saldo:** o erro 3000 significa saldo insuficiente.
- **Declaração:** a resposta já traz a URL dela.

**Correios direto.** Exige contrato. Sem contrato, pessoa física só usa a pré-postagem pela web, pagando na hora, e CNPJ precisa de contrato.
- **Preço e prazo:** são APIs que dependem de serviços específicos no contrato.
- **Pré-postagem e rastreio:** a pré-postagem expira em 15 dias. Não há webhook, e o rastreio é por consulta.
- **Para quem:** só no modelo "traga seu contrato", pra lojista grande que consegue preço melhor.

**Loggi e Jadlog diretos.** Só por demanda, porque já entram pelo Melhor Envio e pela SuperFrete. A integração direta exige negociação comercial.

**Lalamove e Uber Direct (entrega local, mesmo dia).** Combinam com salão e loja de bairro: substituem o motoboy próprio.
- **Sem etiqueta:** o fluxo é cotar, pedir e acompanhar o motorista por webhook. O Sellergy imprime a **etiqueta simples dele**.
- **Validade da cotação:** 5 minutos na Lalamove e 15 minutos na Uber Direct. Por isso a corrida é pedida **quando o lojista clica em "Chamar entregador"**, não no checkout. No checkout entra uma estimativa ou a faixa por km que já existe.
- **Uber Direct no Brasil:** a disponibilidade pela API não foi confirmada.

**Kangu:** encerrada, não integrar.

### 2.3 Conta do lojista ou conta da plataforma?

| | Conta do lojista (recomendado) | Conta da plataforma (Sellergy revende) |
|---|---|---|
| Dinheiro do frete | Sai do saldo do lojista na transportadora | Sai do caixa do Sellergy, que cobra do lojista depois |
| Risco | Nenhum pro Sellergy | Custódia de saldo, inadimplência, o Sellergy vira o remetente (responsabilidade fiscal e de extravio) |
| Preço | Tabela do agregador pra cada conta | Poderia negociar volume, mas só com escala |
| Onboarding | O lojista cria conta e põe saldo (Pix) | Mais fácil pro lojista |
| Receita pro Sellergy | Comissão de parceria (Melhor Envio) | Margem sobre o frete |

**Recomendação:** conta do lojista. O Sellergy nunca segura dinheiro de frete. Isso combina com a regra do Pix, que já cai na conta de recebimento do lojista.

### 2.4 Ordem recomendada

1. **Melhor Envio.** Uma integração cobre quase todo o mercado, tem sandbox e webhooks assinados e paga comissão de parceria.
2. **SuperFrete.** Reaproveita o adaptador e dá ao lojista uma segunda tabela de preços.
3. **Lalamove.** Entrega no mesmo dia, nas capitais atendidas. Depois a Uber Direct, se a API tiver o Brasil.
4. **Correios direto,** pra quem tem contrato.
5. **Frenet, Loggi e Jadlog diretos,** sob demanda.

**Arquitetura:** uma interface única de transportadora, como já existe pro fiscal (`adapters/fiscal/ProvedorFiscal.js`). Ela teria `cotar`, `comprar`, `gerar`, `etiqueta(formato)`, `cancelar` e `normalizarWebhook`, com um adapter por provedor e tokens OAuth criptografados por lojista.

---

## 3. "Padrão de mercado" da impressão

### 3.1 Etiqueta de envio

**Tamanhos usados no mercado:**
- **10x15 cm (100x150 mm, 4x6")**: rolo térmico, uma etiqueta por página. É o padrão de Mercado Livre, Shopee e dos agregadores. Impressoras comuns: Zebra ZD220/ZD420 (ZPL, 203 dpi), Elgin L42 Pro (EPL/ZPL/PPLA/PPLB), Argox (PPLA/PPLB).
- **A4 com 4 etiquetas por folha**: papel adesivo, impressora comum. O guia de endereçamento dos Correios cita a folha de 4 por A4 (cada uma com 138,11x106,36 mm, Pimaco 6088/6288) e a de 6 por A4 (84,7x101,6 mm, Pimaco 6184). Resolução mínima de 240 dpi.

**O que a etiqueta dos Correios traz** (o Guia de Endereçamento lista como recomendado):
- **DataMatrix** de pelo menos 25x25 mm, com CEPs, rastreio, serviços adicionais, número, valor declarado e telefone.
- **Símbolo do serviço.**
- **Bloco do contratante**: contrato, NF, pedido, peso e volumes.
- **Rastreio** de 13 caracteres (ex.: `AB123456789BR`), em texto e em código de barras **GS1-128**.
- **Siglas de adicionais**: AR, MP, DD, VD.
- **Campo do recebedor**, pra assinatura na entrega.
- **Destinatário** em destaque, com o **CEP em código de barras Code 128C**.
- **Remetente.**

**O que vem pronto e o que o Sellergy faz:**
- Pelo Melhor Envio ou pela SuperFrete, **a etiqueta inteira vem pronta** (link ou arquivo PDF/ZPL). O Sellergy baixa pelo backend (o token nunca vai pro navegador), guarda e imprime.
- Montar o rótulo com DataMatrix, GS1-128 e CEP 128C seguindo o guia só é preciso no **Correios direto** (fase 4).

### 3.2 DANFE Simplificado - Etiqueta

- **Base legal:** Ajuste SINIEF 10/2020, em vigor desde 01/05/2020. O layout está na **NT 2020.004**; a v1.10, de 2024, deixou o valor total opcional.
- **Quando vale:** venda no varejo pra consumidor final, inclusive e-commerce, e **só com NF-e modelo 55**.
- **O que traz:**
  - chave de acesso com código de barras;
  - protocolo de autorização;
  - emitente (nome, UF, CNPJ, IE);
  - tipo de operação, série, número e data;
  - destinatário (nome, UF, CPF/CNPJ);
  - valor total (opcional).
- **Regras de impressão:** largura mínima de 55 mm e fonte de pelo menos 6 pt.
- **No Sellergy:** hoje não se aplica, porque ele não emite NF-e 55. Quando emitir, quem entrega o PDF é o emissor (Focus NFe / Nuvem Fiscal), ou o Sellergy desenha a partir do XML. A chave da NF-e vai no carrinho do Melhor Envio.

### 3.3 Declaração de conteúdo: agora é DC-e + DACE

- O formulário em papel dos Correios (base no Protocolo ICMS 32/01) **não é mais aceito desde 06/04/2026**. O Ajuste SINIEF 05/2021 criou a **DC-e**, e o Ajuste SINIEF 22/2025 marcou a data.
- **DACE** é a versão impressa, com QR Code, que vai do lado de fora do pacote. Com vários volumes, vai uma cópia em cada um.
- **Desde 02/11/2026** a SEFAZ confere o CNPJ do remetente. Contribuinte de ICMS tem a DC-e recusada (Rejeição 812) e precisa de NF-e.
- **Quem pode usar:** pessoa física, MEI e empresa sem IE.
- **No Sellergy:** **não gerar declaração própria.**
  - Com Melhor Envio, mandar no carrinho os itens (nome, quantidade, valor unitário) e marcar como não comercial. O Melhor Envio emite a DC-e sem exigir certificado A1, e a DACE sai junto com a etiqueta.
  - Sem integração, o lojista emite a DC-e na pré-postagem dos Correios.
  - O Sellergy precisa saber **se o lojista tem IE**. O cadastro fiscal já tem CNPJ, e falta guardar a IE pra escolher entre DC-e e NF-e e avisar antes.

### 3.4 Lista de separação, romaneio e a antiga PLP

- **PLP** (pré-lista de postagem do SIGEP Web) foi substituída pela **Pré-Postagem (PPN)** dos Correios, que não usa mais "lista de postagem".
- **Lista de separação (picking)** e **romaneio** não são documentos oficiais. São relatórios do próprio sistema, e é o Sellergy que gera os dois:
  - **Lista de separação:** itens somados por produto e variação, com SKU e **localização** (o campo `localizacao` já existe na variação), foto pequena, quantidade e a lista dos pedidos onde aparecem. Tem caixa de marcar. Formato A4, com opção 10x15 por pedido.
  - **Romaneio de postagem:** uma linha por pacote, com pedido, destinatário, CEP, serviço, rastreio e volumes, mais assinatura e data de quem recebeu na agência ou na coleta.

### 3.5 Como o Sellergy imprime

- **Página só de impressão**, sem o layout do app: `/app/pedidos/imprimir?ids=...&doc=etiqueta|dace|separacao|romaneio&formato=10x15|a4`.
- **Tamanho da página:** `@page { size: 100mm 150mm; margin: 0 }` pra térmica e `@page { size: A4; margin: 8mm }` pra folha.
- **A4 com 4 por folha:** grade 2x2 com linhas de corte e opção "começar na posição 1 a 4" pra aproveitar folha usada.
- **PDFs da transportadora:** o backend baixa e, pra lote, junta num PDF só (pdf-lib). Pra A4, posiciona 4 rótulos 10x15 por folha.
- **Aviso ao lojista:** escolher o papel 100x150 no driver e a escala 100% ("Tamanho real"), senão a etiqueta sai reduzida.
- **ZPL direto pra térmica:** imprimir sem a janela do navegador exige um agente local (QZ Tray). Fica pra depois.
- **Desenhado pelo Sellergy:** só a **etiqueta simples** (entrega própria e postagem sem integração). Ela traz remetente, destinatário em destaque, CEP, telefone, número do pedido em Code 128, volume "1/2" e observação. Não imita a etiqueta de nenhuma transportadora.

---

## 4. Fluxograma do caso feliz

Do carrinho até "entregue", com Melhor Envio. Em azul o que o cliente faz, em verde o lojista, em cinza o sistema.

```mermaid
flowchart TD
  A(["Cliente monta o carrinho na loja"]):::cli --> B{"Retirar ou receber?"}:::cli
  B -- "Retirar" --> R["Fluxo de retirada (como hoje)"]:::sis
  B -- "Receber" --> C["Digita o CEP e o endereço"]:::cli
  C --> D["Sellergy soma peso e medidas dos itens<br/>e monta o(s) volume(s)"]:::sis
  D --> E["Cota em paralelo: Melhor Envio<br/>+ entrega própria (km/região)"]:::sis
  E --> F["Mostra as opções com preço e prazo<br/>ex.: PAC, SEDEX, Jadlog, Motoboy da loja"]:::cli
  F --> G["Cliente escolhe a transportadora"]:::cli
  G --> H["Servidor recota e grava no pedido:<br/>serviço, valor cobrado, prazo, volumes"]:::sis
  H --> I["Gera o Pix: produtos + frete"]:::sis
  I --> J["Cliente paga o Pix"]:::cli
  J --> K["Banco confirma: PAGO<br/>venda no caixa, estoque baixa"]:::sis
  K --> L["Envio: A etiquetar<br/>aviso pro lojista"]:::sis
  L --> M["Lojista abre Pedidos → pedido<br/>confere volumes → Comprar etiqueta"]:::loj
  M --> N["Melhor Envio: carrinho (com DC-e ou NF-e) → pagar<br/>com o saldo do lojista → gerar → rastreio"]:::sis
  N --> O["Imprimir: etiqueta 10x15 ou A4<br/>+ DACE (DC-e) ou DANFE"]:::loj
  O --> P["Lojista embala, cola e posta<br/>(agência ou coleta)"]:::loj
  P --> Q["Webhook: postado → em trânsito<br/>WhatsApp pro cliente com o rastreio"]:::sis
  Q --> S["Webhook: saiu pra entrega"]:::sis
  S --> T(["Entregue: pedido ENTREGUE<br/>WhatsApp de obrigado"]):::ok

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 4.1 Estados do envio

O `Pedido.status` continua cuidando do dinheiro (NOVO → AGUARDANDO_PAGAMENTO → PAGO). O caminho físico vai pra um registro novo, `Envio`, com o seu próprio status:

```mermaid
stateDiagram-v2
  [*] --> A_ETIQUETAR: pedido pago
  A_ETIQUETAR --> ERRO_COMPRA: sem saldo, API fora, preço mudou
  ERRO_COMPRA --> A_ETIQUETAR: resolver e tentar de novo
  A_ETIQUETAR --> ETIQUETA_PRONTA: comprar etiqueta
  ETIQUETA_PRONTA --> ETIQUETA_PRONTA: imprimir / reimprimir
  ETIQUETA_PRONTA --> CANCELADA: cancelar antes de postar
  ETIQUETA_PRONTA --> POSTADA: webhook postado
  POSTADA --> EM_TRANSITO
  EM_TRANSITO --> SAIU_PARA_ENTREGA
  SAIU_PARA_ENTREGA --> ENTREGUE
  EM_TRANSITO --> PROBLEMA: extravio, endereço não achado
  SAIU_PARA_ENTREGA --> PROBLEMA: ausente, recusado
  PROBLEMA --> EM_TRANSITO: resolvido
  PROBLEMA --> DEVOLVIDA: volta ao remetente
  ENTREGUE --> [*]
  DEVOLVIDA --> [*]
  CANCELADA --> [*]
```

---

## 5. Cenários hipotéticos (o que pode dar errado)

| # | Cenário | O que o Sellergy faz (resumo) |
|---|---|---|
| 1 | [CEP inválido ou fora da área](#c-cep) | Valida o CEP antes de cotar (8 dígitos + consulta de endereço). |
| 2 | [API da transportadora fora do ar na cotação](#c-api) | Tempo limite curto (cerca de 6 s) e uma retentativa. |
| 3 | [Preço do frete mudou entre a cotação e a compra da etiqueta](#c-preco) | O pedido guarda o valor cobrado e o serviço escolhido. |
| 4 | [Pix não caiu](#c-pix) | Nada de etiqueta antes do pagamento: o carrinho na transportadora só é criado com o pedido PAGO, então não há nada pra desfazer. |
| 5 | [Saldo insuficiente na conta da transportadora](#c-saldo) | O envio vai pra "Erro na compra" com a mensagem clara ("Falta saldo no Melhor Envio: R$ 12,40") e dois botões: Adicionar saldo (abre o Melhor Envio) e Tentar de novo. |
| 6 | [Etiqueta gerada e o pedido foi cancelado](#c-cancelado) | Cancelar o pedido pergunta também pela etiqueta. |
| 7 | [Endereço errado depois da postagem](#c-endereco) | Prevenir é o principal: CEP preenche rua e cidade, número e complemento obrigatórios (ou "sem número"), e o WhatsApp de confirmação mostra o endereço e pede pra responder se algo estiver errado antes da etiqueta. |
| 8 | [Extravio ou devolução](#c-extravio) | Webhook muda o envio pra Problema e avisa o lojista. |
| 9 | [Vários volumes e peso ou medidas faltando](#c-volumes) | O Sellergy monta os volumes: soma pesos e encaixa na embalagem padrão; se passar do limite, divide em mais volumes (nos Correios, uma etiqueta por volume). |
| 10 | [Reimpressão](#c-reimpressao) | Imprimir de novo nunca compra outra etiqueta: reusa o mesmo arquivo (ou pede de novo à transportadora o mesmo rótulo). |
| 11 | [Impressora térmica ou A4](#c-impressora) | Formato padrão nas configurações, e trocável na hora de imprimir. |
| 12 | [Lojista sem conta integrada (fallback)](#c-semconta) | O checkout funciona como hoje: entrega própria e tabela por região. |

### 5.1 CEP inválido ou fora da área<a id="c-cep"></a>

**Quando:** O CEP não existe, está incompleto, ou nenhuma transportadora atende o trecho.

**O que fazer:** Valida o CEP antes de cotar (8 dígitos + consulta de endereço). Serviço que volta com erro some só ele da lista. Se não sobrar nenhuma opção: mostra a entrega própria se o endereço cair na área dela; senão, "Essa loja ainda não entrega no seu CEP" com retirada e botão do WhatsApp da loja. Nunca deixa fechar pedido de entrega sem frete calculado.

```mermaid
flowchart TD
  A["Cliente digita o CEP"]:::cli --> B{"CEP válido?"}:::sis
  B -- "não" --> B1["Confira o CEP"]:::ruim
  B -- "sim" --> C["Cota as transportadoras"]:::sis
  C --> D{"Sobrou alguma opção?"}:::sis
  D -- "sim" --> E["Mostra só as que atendem"]:::cli
  D -- "não" --> G{"Entrega própria atende?"}:::sis
  G -- "sim" --> H["Mostra a entrega própria"]:::cli
  G -- "não" --> I["Não entregamos no seu CEP:<br/>retirada ou WhatsApp da loja"]:::ruim

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.2 API da transportadora fora do ar na cotação<a id="c-api"></a>

**Quando:** A cotação demora ou devolve erro (timeout, 5xx, token vencido).

**O que fazer:** Tempo limite curto (cerca de 6 s) e uma retentativa. Guarda cotações recentes por CEP+pacote por alguns minutos. Se falhar: mostra as opções que não dependem da API (entrega própria, tabela por região marcada como reserva) e "Não conseguimos calcular o frete das transportadoras agora" com Tentar de novo. Nunca cobra frete zero por falha. Token vencido: renova sozinho; se não der, avisa o lojista pra reconectar.

```mermaid
flowchart TD
  A["Cotar no Melhor Envio"]:::sis --> B{"Respondeu em 6 s?"}:::sis
  B -- "sim" --> C["Mostra opções"]:::cli
  B -- "não" --> D["Tenta 1 vez de novo"]:::sis
  D --> E{"Respondeu?"}:::sis
  E -- "sim" --> C
  E -- "não" --> F{"Tem cotação recente<br/>ou tabela de reserva?"}:::sis
  F -- "sim" --> G["Mostra a reserva<br/>(entrega própria / região)"]:::cli
  F -- "não" --> H["Frete indisponível agora:<br/>tentar de novo ou WhatsApp"]:::ruim
  H --> I["Alerta pro lojista<br/>se repetir"]:::loj

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.3 Preço do frete mudou entre a cotação e a compra da etiqueta<a id="c-preco"></a>

**Quando:** O cliente pagou R$ 24,90; na hora de comprar a etiqueta o serviço custa R$ 27,20 (tabela mudou, peso real maior, promoção acabou).

**O que fazer:** O pedido guarda o valor cobrado e o serviço escolhido. Antes de gerar o Pix, o servidor recota; se subiu, o cliente vê o novo valor e confirma. Depois de pago, ao comprar a etiqueta, se o custo passar do cobrado, mostra a diferença ao lojista ("vai custar R$ 2,30 a mais que o cobrado") e ele escolhe: comprar assim mesmo, trocar de serviço ou de transportadora. Tolerância configurável pra compra automática. A diferença entra como despesa de frete no financeiro.

```mermaid
flowchart TD
  A["Lojista: comprar etiqueta"]:::loj --> B["Recota o serviço escolhido"]:::sis
  B --> C{"Custo ≤ cobrado<br/>+ tolerância?"}:::sis
  C -- "sim" --> D["Compra e gera a etiqueta"]:::sis
  C -- "não" --> E["Mostra a diferença"]:::ruim
  E --> F{"Lojista decide"}:::loj
  F -- "comprar mesmo assim" --> D
  F -- "trocar serviço" --> G["Escolhe outro serviço<br/>do mesmo trecho"]:::loj
  G --> D
  D --> H["Custo real vira despesa;<br/>cobrado já é receita"]:::sis

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.4 Pix não caiu<a id="c-pix"></a>

**Quando:** O cliente escolheu o frete mas não pagou.

**O que fazer:** Nada de etiqueta antes do pagamento: o carrinho na transportadora só é criado com o pedido PAGO, então não há nada pra desfazer. O pedido fica em Aguardando pagamento e expira como já expira hoje (expirarPedidosVencidos). Se o cliente pedir um Pix novo depois que a cotação venceu, o frete é recotado antes.

```mermaid
flowchart TD
  A["Pix gerado"]:::sis --> B{"Pagou dentro do prazo?"}:::cli
  B -- "sim" --> C["PAGO → A etiquetar"]:::ok
  B -- "não" --> D["Lembrete no WhatsApp"]:::sis
  D --> E{"Pagou?"}:::cli
  E -- "sim" --> C
  E -- "não" --> F["Pedido expira e cancela<br/>(nenhuma etiqueta comprada)"]:::ruim
  F --> G["Cliente pede de novo:<br/>recota o frete"]:::sis

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.5 Saldo insuficiente na conta da transportadora<a id="c-saldo"></a>

**Quando:** A compra da etiqueta volta com erro de saldo na carteira do Melhor Envio do lojista.

**O que fazer:** O envio vai pra "Erro na compra" com a mensagem clara ("Falta saldo no Melhor Envio: R$ 12,40") e dois botões: Adicionar saldo (abre o Melhor Envio) e Tentar de novo. O pedido continua pago. Na compra em lote, compra o que der e lista os que faltaram. Entra no resumo diário por e-mail.

```mermaid
flowchart TD
  A["Comprar etiqueta(s)"]:::loj --> B["Checkout na transportadora"]:::sis
  B --> C{"Tem saldo?"}:::sis
  C -- "sim" --> D["Etiqueta pronta"]:::ok
  C -- "não" --> E["Erro na compra:<br/>falta R$ X de saldo"]:::ruim
  E --> F["Lojista adiciona saldo<br/>no Melhor Envio (Pix)"]:::loj
  F --> G["Tentar de novo"]:::loj
  G --> B

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.6 Etiqueta gerada e o pedido foi cancelado<a id="c-cancelado"></a>

**Quando:** O cliente desistiu ou o lojista cancelou depois de comprar a etiqueta.

**O que fazer:** Cancelar o pedido pergunta também pela etiqueta. Se ainda não foi postada, o Sellergy pede o cancelamento na transportadora (o valor volta pro saldo do lojista, dentro do prazo que ela aceita) e estorna o cliente. Se já foi postada, não dá pra cancelar a etiqueta: marca "cancelado com envio em andamento" e acompanha a volta como devolução.

```mermaid
flowchart TD
  A["Cancelar pedido"]:::loj --> B{"Tem etiqueta?"}:::sis
  B -- "não" --> X["Cancela como hoje"]:::sis
  B -- "sim" --> C{"Já foi postada?"}:::sis
  C -- "não" --> D["Cancela a etiqueta na API<br/>valor volta pro saldo"]:::sis
  D --> E["Estorna o cliente<br/>e avisa no WhatsApp"]:::sis
  C -- "sim" --> F["Não dá pra cancelar a etiqueta"]:::ruim
  F --> G["Acompanha como devolução<br/>e estorna quando voltar"]:::loj

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.7 Endereço errado depois da postagem<a id="c-endereco"></a>

**Quando:** O cliente digitou o número errado ou mudou de endereço e o pacote já está em trânsito.

**O que fazer:** Prevenir é o principal: CEP preenche rua e cidade, número e complemento obrigatórios (ou "sem número"), e o WhatsApp de confirmação mostra o endereço e pede pra responder se algo estiver errado antes da etiqueta. Corrigir antes de comprar a etiqueta: edita o endereço e recota. Depois de postado, a correção depende da transportadora (normalmente pelo painel dela, não pela API); se voltar, nova etiqueta com custo.

```mermaid
flowchart TD
  A["Cliente avisa: endereço errado"]:::cli --> B{"Etiqueta comprada?"}:::sis
  B -- "não" --> C["Lojista corrige o endereço<br/>e recota"]:::loj
  B -- "sim" --> D{"Já postou?"}:::sis
  D -- "não" --> E["Cancela a etiqueta<br/>e compra outra"]:::loj
  D -- "sim" --> F["Pede alteração na transportadora<br/>(painel ou atendimento)"]:::loj
  F --> G{"Conseguiu?"}:::sis
  G -- "sim" --> H["Segue em trânsito"]:::ok
  G -- "não" --> I["Volta pro remetente:<br/>reenviar com nova etiqueta"]:::ruim

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.8 Extravio ou devolução<a id="c-extravio"></a>

**Quando:** O rastreio fica parado, aparece "objeto extraviado", ou o pacote volta (ausente três vezes, recusado, endereço não encontrado).

**O que fazer:** Webhook muda o envio pra Problema e avisa o lojista. Rastreio parado por mais dias que o prazo + margem também vira alerta. Extravio: o lojista abre a indenização no painel da transportadora (o Sellergy mostra o link e os dados) e decide se reenvia ou reembolsa o cliente. Devolvido: quando o lojista marca "recebi de volta", o estoque volta e ele escolhe reenviar (nova etiqueta) ou estornar.

```mermaid
flowchart TD
  A["Webhook ou rastreio parado"]:::sis --> B["Envio: PROBLEMA<br/>aviso pro lojista"]:::ruim
  B --> C{"O que houve?"}:::sis
  C -- "extraviado" --> D["Abrir indenização<br/>na transportadora"]:::loj
  D --> E{"Reenviar ou reembolsar?"}:::loj
  C -- "devolvido" --> F["Lojista: recebi de volta<br/>estoque volta"]:::loj
  F --> E
  E -- "reenviar" --> G["Nova etiqueta"]:::sis
  E -- "reembolsar" --> H["Estorno pro cliente"]:::sis

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.9 Vários volumes e peso ou medidas faltando<a id="c-volumes"></a>

**Quando:** O pedido não cabe numa caixa, passa do limite da transportadora, ou algum produto não tem peso e medidas cadastrados.

**O que fazer:** O Sellergy monta os volumes: soma pesos e encaixa na embalagem padrão; se passar do limite, divide em mais volumes (nos Correios, uma etiqueta por volume). Item sem peso usa o peso padrão das configurações e a cotação fica marcada como estimada; sem peso padrão, a transportadora nem aparece no checkout (só a entrega própria) e o painel avisa "3 produtos sem peso". Antes de comprar a etiqueta, o lojista pode corrigir peso e medidas (balança) e o sistema recota.

```mermaid
flowchart TD
  A["Itens do pedido"]:::sis --> B{"Todos com peso<br/>e medidas?"}:::sis
  B -- "sim" --> C["Monta os volumes"]:::sis
  B -- "não" --> D{"Tem embalagem<br/>e peso padrão?"}:::sis
  D -- "sim" --> E["Usa o padrão<br/>cotação estimada"]:::ok
  E --> C
  D -- "não" --> F["Só entrega própria no checkout<br/>aviso: produtos sem peso"]:::ruim
  C --> G{"Cabe num volume?"}:::sis
  G -- "sim" --> H["1 etiqueta"]:::ok
  G -- "não" --> I["Divide: 1 etiqueta por volume"]:::sis

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.10 Reimpressão<a id="c-reimpressao"></a>

**Quando:** A impressora travou, o papel acabou ou a etiqueta rasgou.

**O que fazer:** Imprimir de novo nunca compra outra etiqueta: reusa o mesmo arquivo (ou pede de novo à transportadora o mesmo rótulo). O Sellergy guarda quando e quantas vezes imprimiu e avisa: "É a mesma etiqueta. Não cole em dois pacotes." Se a etiqueta foi cancelada, o botão some.

```mermaid
flowchart TD
  A["Imprimir de novo"]:::loj --> B{"Etiqueta ativa?"}:::sis
  B -- "não" --> C["Botão some: etiqueta cancelada"]:::ruim
  B -- "sim" --> D["Mesmo PDF/ZPL<br/>(sem custo)"]:::sis
  D --> E["Aviso: mesma etiqueta,<br/>um pacote só"]:::loj
  E --> F["Registra reimpressão"]:::sis

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.11 Impressora térmica ou A4<a id="c-impressora"></a>

**Quando:** Uma loja tem Zebra/Elgin de 10x15; outra só tem jato de tinta ou laser.

**O que fazer:** Formato padrão nas configurações, e trocável na hora de imprimir. Térmica: um rótulo de 10x15 cm por página (PDF) e, mais adiante, ZPL direto. A4: 4 etiquetas por folha com linhas de corte, juntando vários pedidos; dá pra escolher em que posição começar (folha de adesivo já usada pela metade). A DACE (declaração de conteúdo eletrônica impressa) e a lista de separação saem nos dois formatos.

```mermaid
flowchart TD
  A["Imprimir"]:::loj --> B{"Formato"}:::loj
  B -- "Térmica 10x15" --> C["PDF 100x150 mm<br/>1 por página"]:::sis
  B -- "A4" --> D["PDF A4<br/>4 por folha + linhas de corte"]:::sis
  D --> E["Começar na posição 1 a 4"]:::loj
  C --> F["Navegador imprime<br/>(escala 100%, sem margem)"]:::loj
  E --> F

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```

### 5.12 Lojista sem conta integrada (fallback)<a id="c-semconta"></a>

**Quando:** O lojista não conectou o Melhor Envio (ou desconectou), ou prefere postar no balcão.

**O que fazer:** O checkout funciona como hoje: entrega própria e tabela por região. No pedido, o Sellergy gera a etiqueta simples dele (remetente, destinatário, número do pedido em código de barras, sem nada da transportadora). A declaração de conteúdo agora é eletrônica (DC-e): sem integração, o lojista emite na pré-postagem dos Correios ou no balcão. Ele paga a postagem lá e digita o código de rastreio no pedido; o Sellergy manda o link de rastreio ao cliente. O painel convida a conectar a conta.

```mermaid
flowchart TD
  A["Pedido pago"]:::sis --> B{"Conta integrada?"}:::sis
  B -- "sim" --> C["Fluxo com etiqueta da API"]:::ok
  B -- "não" --> D["Imprime a etiqueta simples<br/>(DC-e feita nos Correios)"]:::loj
  D --> E["Posta no balcão<br/>e paga lá"]:::loj
  E --> F["Digita o rastreio no pedido"]:::loj
  F --> G["WhatsApp pro cliente<br/>com o link de rastreio"]:::sis

  classDef cli fill:#dbeafe,stroke:#2563eb,color:#0b1f44
  classDef loj fill:#dcfce7,stroke:#16a34a,color:#052e16
  classDef sis fill:#f1f5f9,stroke:#64748b,color:#0f172a
  classDef ruim fill:#fee2e2,stroke:#dc2626,color:#450a0a
  classDef ok fill:#fef9c3,stroke:#ca8a04,color:#422006
```


---

## 6. Telas do lojista e o que muda no cadastro

### 6.1 Fluxo de telas do lojista

```mermaid
flowchart LR
  P["Pedidos<br/>quadro"] --> C1["Coluna Pago · separar<br/>chip: A etiquetar"]
  C1 -->|"clica no card"| D["Detalhe do pedido<br/>bloco Envio"]
  D -->|"Comprar etiqueta"| V["Confirma volumes<br/>peso e medidas<br/>custo × cobrado"]
  V --> E["Etiqueta pronta<br/>rastreio no bloco Envio"]
  E -->|"Imprimir ▾"| I["Etiqueta 10x15 · Etiqueta A4<br/>DACE · Lista de separação"]
  I --> J["Página de impressão<br/>diálogo do navegador"]
  C1 -->|"marca vários cards"| L["Barra de lote:<br/>Comprar etiquetas (R$ total)<br/>Imprimir etiquetas · Lista de separação · Romaneio"]
  L --> J
  E -->|"webhook: postado"| C2["Coluna Enviados<br/>chip: Em trânsito"]
  C2 -->|"webhook: entregue"| C3["Entregues e cancelados"]
```

**Quadro de Pedidos** ([frontend/src/pages/](../frontend/src/pages/), componentes em [frontend/src/components/pedidos/](../frontend/src/components/pedidos/)):
- Colunas: **Novos · Aguardando pagamento · Pago · separar · Enviados**. Embaixo, **Entregues e cancelados**.
- O card de envio mostra a transportadora e um chip com o estado do Envio: *A etiquetar*, *Etiqueta pronta*, *Impressa*, *Em trânsito*, *Problema*.
- **Seleção em lote** só na coluna Pago · separar. A barra mostra o custo somado antes de comprar.

**Detalhe do pedido** ([PedidoDetalhe.jsx](../frontend/src/components/pedidos/PedidoDetalhe.jsx)), com o novo bloco **Envio** entre os itens e o histórico:
- **O que o bloco mostra:**
  - Serviço escolhido pelo cliente (ex.: "Correios · SEDEX · até 3 dias úteis") e o endereço completo, com Copiar.
  - **Valor cobrado** e **custo da etiqueta**, com a diferença em vermelho quando passar.
  - **Volumes**: peso e medidas, editáveis até a compra, com Recotar.
  - **Rastreio**: código, Copiar, link, e a linha do tempo da transportadora dentro do Histórico.
- **Botões por estado:**

  | Estado do envio | Botão principal | Outros |
  |---|---|---|
  | A etiquetar | **Comprar etiqueta** | Trocar serviço · Editar volumes · Imprimir lista de separação |
  | Erro na compra | **Tentar de novo** | Adicionar saldo (abre a transportadora) · Trocar serviço |
  | Etiqueta pronta / impressa | **Imprimir ▾** (Etiqueta 10x15 · Etiqueta A4 · DACE · Lista de separação) | Cancelar etiqueta |
  | Postada / em trânsito | Ver rastreio | Reenviar rastreio pro cliente no WhatsApp |
  | Problema | Ver o que houve | Abrir indenização (link) · Recebi de volta |
  | Sem integração | **Imprimir etiqueta simples** | **Informar rastreio** |
  | Entrega própria | **Imprimir etiqueta simples** | Saiu pra entrega · Entregue |

- **Saiu pra entrega e entregue:** o botão de hoje, "Saiu pra entrega e avisar cliente", vira dois passos na entrega própria (**Saiu pra entrega**, depois **Entregue**). Com transportadora, quem move é o webhook.

### 6.2 Cadastro de produto

| Campo | Onde | Regra |
|---|---|---|
| Peso (g) | Variação (com "mesmo pra todas" no produto) | Peso **com embalagem**. Obrigatório pra aparecer transportadora no checkout, senão usa o padrão da loja. |
| Altura, largura, comprimento (cm) | Variação | Opcional. Se faltar, usa a embalagem padrão. |
| Só produtos físicos | — | Serviço (`TipoProduto.SERVICO`) não entra no envio |

Também entram o filtro **"sem peso"** na lista de produtos e um aviso no painel: "12 produtos sem peso: a transportadora não aparece pra eles".

### 6.3 Configurações (Loja online → Entrega)

Duas partes na tela de hoje ([FreteConfig.jsx](../frontend/src/components/pedidos/FreteConfig.jsx)):

1. **Entrega própria** é o que já existe: valor fixo, por km, por região e frete grátis acima de um valor. Ganha o nome de serviço que o cliente vê (ex.: "Motoboy da loja").
2. **Transportadoras** é a parte nova:
   - **Conectar Melhor Envio**: OAuth, mostra a conta e o saldo, e tem Desconectar.
   - **Serviços oferecidos**: lista com liga e desliga (PAC, SEDEX, Jadlog .Package, Loggi…).
   - **Remetente / endereço de origem**: nome, CPF ou CNPJ, IE (se tiver), telefone, e-mail e endereço completo. Reaproveita `origemEntrega`, que hoje só tem o necessário pro cálculo por km.
   - **Embalagem padrão**: medidas e peso da caixa. Dá pra cadastrar algumas embalagens ("envelope", "caixa P", "caixa M").
   - **Peso padrão por item**: reserva pra produto sem peso.
   - **Dias pra postar**: somados ao prazo da transportadora.
   - **Ajuste do frete**: +R$, +% ou desconto. O frete grátis acima de X vale pro serviço mais barato.
   - **Formato de impressão padrão**: térmica 10x15 ou A4.
   - **Comprar a etiqueta sozinho quando o pedido for pago**: desligado por padrão, com tolerância de diferença de preço.

### 6.4 Dados novos (rascunho pra fase de implementação)

- **`IntegracaoFrete`** (por lojista): `provedor`, `contaExternaId`, `accessToken` e `refreshToken` (criptografados), `expiraEm`, `status`.
- **`Envio`** (1 por pedido, N volumes):
  - Identificação: `pedidoId`, `provedor`, `transportadora`, `servicoId`, `servicoNome`.
  - Valores e prazo: `valorCobrado`, `custoEtiqueta`, `prazoDe`, `prazoAte`.
  - Pacote: `volumes` (JSON com peso e medidas), `idExterno`, `rastreio`.
  - Estado: `status` (ver 4.1), `eventos` (JSON da linha do tempo).
  - Impressão: `urlEtiqueta` / arquivo guardado no MinIO, `impressoEm`, `reimpressoes`.
  - Erro: `erro`.
- **`Pedido`** ganha `enderecoDados` completo (já existe) e `envioServico` (a escolha do cliente, com a cotação usada). O `frete` continua sendo o valor cobrado.
- **Financeiro:** o custo da etiqueta vira **despesa** ("Etiqueta do pedido #N"). A receita de frete já entra hoje.
- **Webhook:** `POST /webhooks/frete/:provedor`, que valida o HMAC e acha o Envio pelo `idExterno` (o modelo já existe em [backend/src/routes/webhooks.routes.js](../backend/src/routes/webhooks.routes.js)).

### 6.5 Checkout da loja (o que muda pro cliente)

- Com o endereço completo, a seção **Entrega** vira uma lista de opções. Cada uma traz nome, preço e prazo, ordenadas pelo preço, com a mais barata e a mais rápida marcadas. A entrega própria aparece junto quando o endereço está na área dela.
- O valor escolhido vai no pedido, e o **servidor recota** antes de gerar o Pix, como já faz com os produtos.
- **Produto sem peso, sem embalagem padrão:** a transportadora não aparece e ficam só as outras formas.

---

## 7. Fontes

Consultadas em dezembro de 2026.

**Melhor Envio**
- Introdução à API: https://docs.melhorenvio.com.br/docs/introducao-a-api
- Autenticação e fluxo OAuth: https://docs.melhorenvio.com.br/docs/autenticacao-1 · https://docs.melhorenvio.com.br/reference/fluxo-de-autorização
- Compra de fretes: https://docs.melhorenvio.com.br/docs/compra-de-fretes
- Impressão (link): https://docs.melhorenvio.com.br/reference/impressao-de-etiquetas
- Impressão em arquivo (PDF/ZPL/JPEG): https://docs.melhorenvio.com.br/reference/impressao-de-etiquetas-em-arquivo
- Sandbox: https://docs.melhorenvio.com.br/docs/sandbox
- Webhooks: https://docs.melhorenvio.com.br/docs/webhooks
- Parcerias: https://lp.melhorenvio.com.br/melhor-parceiro/
- Transportadoras: https://melhorenvio.com.br/blog/frete-e-logistica/lista-de-transportadoras/
- DC-e no Melhor Envio: https://melhorenvio.com.br/blog/frete-e-logistica/declaracao-de-conteudo-eletronica/
- Fim da Kangu: https://melhorenvio.com.br/blog/ecommerce-e-marketplace/fim-da-kangu-o-que-aconteceu

**SuperFrete**
- Primeiros passos: https://superfrete.readme.io/reference/primeiros-passos
- Autenticação: https://superfrete.readme.io/reference/autenticação
- Cotação: https://superfrete.readme.io/reference/cotacao-de-frete
- Webhook: https://superfrete.readme.io/reference/webhook

**Frenet**
- Gerar etiqueta: https://docs.frenet.com.br/reference/createshipmentasync
- Webhook: https://docs.frenet.com.br/docs/webhook-atualização-de-tracking

**Correios**
- Manual Correios API: https://www.correios.com.br/atendimento/developers/arquivos/manual-para-integracao-correios-api
- Pré-postagem (PPN): https://www.correios.com.br/atendimento/developers/manual-do-usuario-ppn · https://www.correios.com.br/ppn/perguntas-frequentes
- Como endereçar (guia de etiqueta): https://www.correios.com.br/enviar/precisa-de-ajuda/como-enderecar-suas-encomendas
- Comunicado de 19/10/2026 sobre a DC-e: https://www.correios.com.br/central-de-informacoes/boletim-aos-clientes/copy_of_comunicado-19-10-2026-carta-ajustes-nas-regras-fiscais-da-sefaz

**Outras transportadoras**
- Loggi: https://docs.api.loggi.com/
- Jadlog: https://www.jadlog.com.br/jadlog/arquivos/api_integracao.pdf
- Lalamove: https://developers.lalamove.com/
- Uber Direct: https://developer.uber.com/docs/deliveries/getting-started · https://developer.uber.com/docs/deliveries/faq
- Envia.com: https://docs.envia.com/docs/core-workflow

**Fiscal**
- DANFE Simplificado: https://legislacao.fazenda.sp.gov.br/Paginas/RC22644_2020.aspx · https://focusnfe.com.br/notas-tecnicas/nfe/2020-004/
- DC-e: https://www.legisweb.com.br/legislacao/?id=483772 · https://www.avalara.com/br/pt/blog/2025/10/declaracao-de-conteudo-eletronica-dce.html

**Etiquetas de marketplaces e impressoras**
- Mercado Livre: https://developers.mercadolivre.com.br/en_us/mercadoenvios-mode-2
- Shopee (via ERPs): https://blog.bling.com.br/como-imprimir-etiqueta-shopee/ · https://upseller.com/pt/help-doc-article-1725
- Elgin L42 Pro: https://www.kabum.com.br/produto/404780/impressora-termica-de-etiquetas-elgin-l42-pro-full-usb-ethernet-e-serial-preta

**Pontos não confirmados** (conferir no sandbox antes de implementar):
- se o PDF do Melhor Envio sai em 10x15 ou dá pra escolher o tamanho;
- o layout da DACE;
- se a Uber Direct atende o Brasil pela API;
- a data oficial de desligamento do SIGEP Web;
- o prazo exato pra cancelar a etiqueta com reembolso em cada transportadora.
