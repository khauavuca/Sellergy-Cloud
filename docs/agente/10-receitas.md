# 10. Receitas

## Corrigir um bug

1. Reproduza ou ache a linha. Leia o arquivo e quem chama.
2. Corrija a causa, não o sintoma. Procure o mesmo erro em arquivos irmãos.
3. Escreva um teste que falhava antes.
4. `node --test` (backend) e ESLint (front).
5. Mostre ao dono: o que era, o que mudou, o que foi testado. Espere o "Envia aí".

## Rota nova no backend

1. Arquivo em `backend/src/routes/`, com `middlewareAutenticacao`, `requerModuloLiberado`, `requerPermissao`.
2. `clienteId` da sessão em toda consulta.
3. Valide cada campo do corpo; devolva `{ erro, campos }` com 422.
4. Monte em `index.js` (`app.use('/prefixo', rotas)`).
5. Rota pública? Limitador com `chaveDoIp`, token aleatório, resposta mínima.
6. Teste da regra pura.

## Coluna ou tabela nova

1. `schema.prisma`.
2. `prisma/migrations/<AAAAMMDDHHMMSS>_<nome>/migration.sql` (só adicionar).
3. `npx prisma validate && npx prisma generate`.
4. Em produção a migração roda sozinha na subida; confira o log do container `migrate`.

## Tela nova ou mudança de tela

1. Página em `frontend/src/pages/`, rota em `App.jsx`, item em `ClientLayout.jsx` se for do menu.
2. Use os moldes de `components/ui/` e as variáveis de cor (`var(--...)`); nada de cor fixa.
3. Esconda com `usePermissao` o que o usuário não pode.
4. Confira em 375 px e em tela larga, claro e escuro.
5. Atualize o artigo da Central de Ajuda e o mapa em `utils/ajuda.js`.
6. ESLint.

## Subir uma mudança (depois do "Envia aí")

1. `git status`; adicione só os seus arquivos; confira `git diff --cached --stat`.
2. Commit `tipo(area): resumo`.
3. `git push` (isso já publica o site).
4. Tem backend? Suba a VPS com os dois arquivos de compose e confira `/saude`, `docker ps` e o log.
5. Tem tela do painel admin? `npm run build:painel` e envio para `/srv/sellergy/painel`.
6. Confira no ar e relate, incluindo o que não foi testado.

## Mexer em configuração da VPS

1. Diga ao dono o que vai mudar e o risco, e espere o OK.
2. Cópia do arquivo antes (`cp -p`).
3. Teste o novo valor **antes** de trocar (por exemplo, rodando um script com a variável sobreposta).
4. Troque sem imprimir segredo; recrie só os containers afetados.
5. Verifique com um ciclo real (subir, ler, apagar um arquivo de teste; chamar `/saude`).
6. Apague scripts e arquivos de teste deixados na VPS. Diga onde ficou a cópia de segurança.

## Investigar segurança

1. Divida por frente: login e sessão, rotas públicas, webhooks e segredos, isolamento entre negócios, front e infraestrutura.
2. Para cada achado: onde, como se explora, o que ganha, correção mínima. Confirme no código antes de afirmar.
3. Corrija o que é seguro corrigir; o que muda regra de negócio vira decisão do dono.
4. Registre em `docs/seguranca-varredura-AAAA-MM.md`.

## Escrever artigo da Central de Ajuda

1. Copie `ajuda/MODELO-DE-ARTIGO.md` para a pasta do módulo.
2. Escreva do jeito que a tela mostra: nome do menu, nome do botão.
3. Ligue no mapa `frontend/src/utils/ajuda.js`.
4. `npm run build` em `ajuda/` para conferir os links.
