# 6. Segurança: padrões que todo código novo segue

Histórico e achados: `docs/seguranca-varredura-2026-12.md`.

## Isolamento entre negócios

- O `clienteId` vem **sempre da sessão** (`req.usuario.clienteId`), nunca do corpo, da query ou da URL. A exceção é o `ADMIN` da plataforma.
- Padrão de leitura: `findFirst({ where: { id, clienteId } })`. Padrão de escrita: `updateMany/deleteMany` com `clienteId`, ou `findFirst` com `clienteId` antes do `update({ where: { id } })`.
- Todo id que chega no corpo (lead, produto, variação, especialista, venda, categoria) é conferido contra o negócio antes de usar.
- SQL cru só com template parametrizado (`$queryRaw\`...\``). Nunca montar SQL com texto do usuário.

## Quem pode o quê

Toda rota autenticada passa por, nesta ordem:

1. `middlewareAutenticacao`: token válido **e** conferido no banco (logout, senha trocada, usuário excluído e papel mudado valem na hora).
2. `requerModuloLiberado('MODULO')`: o negócio tem o módulo e a assinatura permite escrever.
3. `requerPermissao('MODULO', 'acao')`: `CLIENT` e `ADMINISTRADOR` passam; `VENDEDOR` precisa de `permissoes[MODULO][acao]`.
4. `requerPapelPrivilegiado` para ação estrutural (só dono e administrador).
5. Agenda: respeitar o escopo `PROPRIAS` (`agenda/escopoAgenda.js`) na leitura **e na escrita**.

Rotas com dinheiro (DRE, caixa, fechamento) pedem também `FINANCEIRO.visualizar`.
No painel: `requerAdmin` + `requerPapelAdmin('acao')`, com auditoria
(`registrarAuditoria`) em toda ação sensível.

O front esconde botões com `usePermissao`, mas isso é só conforto: quem barra é o backend.

## Sessões

| Quem | Como |
|---|---|
| Usuário do app e do painel | Cookie httpOnly + CSRF (double-submit). JWT de 7 dias (12 h no painel), com `versaoSessao` conferida no banco |
| Painel admin | Além disso: 2FA (TOTP), bloqueio após erros seguidos, origem permitida, API própria (`api-crm.`) |
| Suporte "entrar como o cliente" | Sessão de 30 min, somente leitura, auditada, sem tempo real |
| Cliente final | Cabeçalho `Authorization: Cliente <token>`, 90 dias. Use **`lerSessaoConferida(req)`** (confere a conta e o corte de sessão). Senha nova só logo após o código do WhatsApp |
| Socket.IO | `seguranca/sessaoSocket.js` repete a conferência do HTTP. Sala por negócio; QR do WhatsApp só para quem vê Bots |

Trocou senha, papel ou permissões de alguém? Incremente `versaoSessao` e chame
`sessaoUsuario.invalidar(id)`.

## Rotas públicas

- Toda rota sem login tem limitador com `keyGenerator: chaveDoIp` (`seguranca/ipCliente.js`): IP real do visitante (Cloudflare), IPv6 agrupado em /64.
- Rota pública que faz o WhatsApp do lojista mandar mensagem tem **teto por negócio** (`seguranca/tetoNegocio.js`).
- Preço, frete, desconto e total são **recalculados no servidor**. O que o navegador manda é só a escolha.
- Telefone de pedido e agendamento é o da sessão do cliente, nunca o digitado.
- Links públicos usam token aleatório de 18 bytes e a resposta traz o mínimo (primeiro nome, sem CPF nem telefone).
- Contador de tentativas (código, senha) é **reservado antes de comparar**, com `updateMany` condicional.
- GET nunca muda estado.

## Webhooks

- Assinatura conferida sobre o **corpo cru**, em tempo constante, antes de ler qualquer coisa.
- O corpo do webhook **nunca é a prova de pagamento**: o status é reconsultado no provedor com a credencial do negócio, e a referência externa tem que bater.
- Idempotente: o mesmo evento duas vezes não credita duas vezes.
- Sem segredo configurado em produção, a rota recusa (falha fechada).
- "Pago em parte" e "autorizado" não são pago.

## Segredos e credenciais

- Credencial de negócio (chave de pagamento, token do WhatsApp) fica cifrada no cofre (`cripto/cofre.js`, chave por negócio). Leitura sempre com `clienteId`; para a tela, só mascarada (`semSegredos`).
- Nada de segredo em `console.*`, mensagem de erro ou resposta.
- `seguranca/validarAmbiente.js` impede a API de subir em produção com segredo fraco ou de exemplo.

## Uploads e mídia

- Upload só em rota autenticada, com limite de tamanho e `uploadSeguro` (confere o tipo de verdade).
- O bucket é privado; o navegador recebe URL assinada de curta duração.
- Ao aceitar uma URL do storage vinda do usuário, confirme que a chave é da pasta do próprio `clienteId`.
- Download de URL externa só de host conhecido, com `redirect: 'error'`.

## Front

- Nada de `dangerouslySetInnerHTML`, `innerHTML` ou `eval`. Texto de usuário é sempre texto React.
- `href` dinâmico só com prefixo fixo (`https://wa.me/`, etc.).
- Recurso externo novo (script, fonte, API) precisa entrar na CSP: `frontend/public/.htaccess` (site) e `frontend/nginx-painel.conf` (painel).

## Antes de entregar algo sensível, pergunte

1. Um usuário de outro negócio consegue ler ou mudar isso trocando um id?
2. Um colaborador sem a permissão consegue?
3. Alguém sem login consegue chamar em rajada? O que isso custa ao lojista?
4. Se a integração externa falhar, o sistema libera ou segura? (Tem que segurar.)
5. O que aparece no log e na resposta de erro?
