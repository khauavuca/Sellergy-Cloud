# Varredura de segurança do Sellergy (11/12/2026)

Varredura por leitura de código em 5 frentes: login e sessão, rotas públicas, webhooks e segredos, isolamento entre lojas, front e infraestrutura. Nada foi testado atacando a produção.

**Resumo:** nenhum problema crítico. Não há caminho pra uma loja ler dados de outra pelas rotas da API, nem pra forjar um pagamento por webhook. Os problemas estão em senha inicial, limites de tentativa, sessões que não caem e algumas permissões dentro da mesma loja.

## Fluxo: do achado à correção

```mermaid
flowchart TD
    V[Varredura em 5 frentes] --> T{Tem ataque real?}
    T -- não --> OK[Anota como conferido e sólido]
    T -- sim --> G{Gravidade}
    G -- alta --> A[Corrige agora]
    G -- média --> M{Muda regra de negócio?}
    G -- baixa --> B{Correção simples e segura?}
    M -- não --> A
    M -- sim --> D[Decisão do dono antes de mexer]
    B -- sim --> A
    B -- não --> D
    A --> TE[Testes + ESLint]
    TE -- falhou --> A
    TE -- passou --> R[Revisão do dono]
    R --> S[Commit e deploy só com OK]
    D --> R
```

## Onde cada problema entra

```mermaid
flowchart LR
    subgraph Internet
      AT[Atacante sem login]
      CF[Cliente final]
      EX[Ex-funcionário]
    end
    AT -- "senha 123456 da loja nova" --> LOGIN[Login do painel]
    AT -- "rajada de códigos / IPv6" --> CONTA[Conta do cliente final]
    AT -- "POST sem assinatura" --> WH[Webhooks de pagamento]
    CF -- "token que nunca vence" --> CONTA
    EX -- "token antigo" --> SOCKET[Tempo real: QR do WhatsApp]
    LOGIN --> API[API da loja]
    CONTA --> API
    WH --> API
    SOCKET --> API
```

## Achados e situação

| # | Gravidade | Problema | Situação |
|---|---|---|---|
| 1 | Alta | Loja criada pelo admin nascia com a senha `123456` | Corrigido: senha provisória aleatória |
| 2 | Alta | Código do WhatsApp da conta do cliente aceitava tentativas em rajada | Corrigido: tentativa reservada antes de comparar |
| 3 | Alta | Limites por IP contornáveis girando IPv6 | Corrigido: chave por IP real, IPv6 agrupado em /64 |
| 4 | Média | Tempo real (Socket.IO) aceitava token de quem já saiu ou foi excluído; `join_bot` sem permissão | Corrigido |
| 5 | Média | Senha nova gerada pelo admin não derrubava a sessão antiga | Corrigido |
| 6 | Média | Sessão do cliente final nunca vencia | Corrigido em parte: vence em 90 dias. Derrubar ao trocar a senha pede coluna nova no banco |
| 7 | Média | Webhook da mensalidade confiaria no corpo se a chave do Asaas sumisse | Corrigido: recusa com 503 |
| 8 | Baixa | Webhook de pagamento podia mandar a chave de um provedor pra outro | Corrigido: provedor tem que bater |
| 9 | Baixa | "Pago em parte" e "autorizado" contavam como pago | Corrigido: ficam pendentes |
| 10 | Média | Seed regravava a senha do admin com valor fixo do código | Corrigido: senha vem do ambiente e não é regravada |
| 11 | Baixa | Mídia do WhatsApp baixada sem validar o endereço | Corrigido |
| 12 | Baixa | Fila de encaixe ignorava o escopo "só as próprias" na escrita | Corrigido |
| 13 | Erro | CEP com hífen recusado na origem da entrega (`/D/` no lugar de `/\D/`) | Corrigido |
| 14 | Erro | Cartão cobrava o total em aluguel com entrada | Corrigido |

## Ficou pra decisão do dono

- **Sinal obrigatório que falha:** se a cobrança do sinal dá erro (por exemplo, cliente sem CPF no Asaas), o horário fica reservado sem sinal. Opções: recusar o agendamento e pedir o CPF, ou segurar com prazo.
- **Avisos pra toda a equipe:** qualquer usuário da loja vê avisos de pedido pago, caixa e contas a pagar. Restringir a dono e administrador?
- **Relatórios financeiros:** quem tem Relatórios sem Financeiro vê DRE e caixa. Exigir as duas permissões?
- **Chamados de suporte:** qualquer usuário da loja lê todos, inclusive os de cobrança.
- **Rota antiga `/usuarios` do painel:** cria admin sem auditoria nem 2FA. Remover (a tela Equipe já substitui)?
- **Token do webhook do Asaas igual em todas as subcontas:** trocar por um por subconta e girar o atual.
- **WhatsApp disparado por desconhecidos:** pedir código pra qualquer número e entrar na fila de encaixe sem conta verificada. Pôr teto por loja?
- **Painel sem CSP** (`frontend/nginx-painel.conf`), **MinIO com caminho de admin alcançável pelo Caddy** e **backend usando a credencial root do MinIO**: mexem no deploy.
- **Na VPS:** conferir com `ss -ltnp` se as portas 3333, 8088, 8089 e 9000 estão só em `127.0.0.1`.
- **Senha do admin em produção:** o seed antigo criava `admin@sellergy.cloud` com uma senha que estava no código (e continua no histórico do git). Se ela nunca foi trocada, trocar agora e ativar o código em 2 etapas.
- **Trocar a senha da conta do cliente final** não pede a senha atual nem derruba as sessões abertas: precisa de uma coluna nova no banco (migração).

## Conferência

- Backend: 829 testes passando (`node --test`), incluindo 6 novos em `backend/src/seguranca/varredura2026.test.js`.
- ESLint: sem erros nos arquivos alterados (front e back).
- Nada foi testado em produção e nada foi publicado.

## Segunda leva (11/12, à noite): os pontos que dependiam de decisão

| Ponto | O que foi feito |
|---|---|
| Sinal obrigatório que falha | Pelo link, se o sinal era devido e a cobrança falha, o horário é solto. Sem CPF, a tela pede o CPF e tenta de novo |
| Avisos pra toda a equipe | Dono e administrador veem tudo; colaborador só vê aviso do módulo que pode visualizar. A leitura passou a ser por pessoa |
| Relatórios financeiros | Visão executiva, Financeiro, Caixa e Fechamento mensal pedem também a permissão de ver o Financeiro |
| Chamados de suporte | Colaborador só vê os chamados que ele abriu |
| Rota antiga `/usuarios` | Removida (a tela Equipe substitui) |
| Token do webhook do Asaas | Cada subconta nova recebe um token próprio, derivado. Token de subconta nunca vale para a cobrança da mensalidade |
| WhatsApp disparado por desconhecidos | Teto por loja: 120 códigos por hora e 15 entradas na fila sem conta por hora. Com a conta aberta, a fila usa o número confirmado |
| Senha da conta do cliente final | Senha nova só logo após o código do WhatsApp, e a troca derruba as sessões anteriores |
| Painel sem CSP | CSP igual à do site no `frontend/nginx-painel.conf` |
| MinIO pelo Caddy | `/minio/*` responde 404 no `caddy/Caddyfile` |
| Portas na VPS | Conferido: 3333, 8088, 8089 e 9000 só em `127.0.0.1`; aberta para fora só a 22 (SSH) |

Ainda pendente na VPS (mexe em produção, precisa de OK):

- **Senha do admin:** conferido em 11/12 que `admin@sellergy.cloud` ainda usa a senha do seed antigo. O código em 2 etapas está ativo, então a senha sozinha não entra, mas ela precisa ser trocada.
- **MinIO no túnel:** feito em 11/12. O `midia.` passa pelo proxy só de leitura (`caddy/nginx-midia.conf`): escrita de fora responde 405, `/minio/*` e a raiz respondem 404.
- **Credencial root do MinIO no backend:** feito em 11/12. Backend e worker usam o usuário `sellergy-app`, restrito ao bucket de mídia.
- **Girar o token do webhook do Asaas** (`ASAAS_PLATAFORMA_WEBHOOK_TOKEN`) no `.env` e no painel do Asaas. Não há subconta aberta ainda, então nenhuma conta antiga depende do token atual.
