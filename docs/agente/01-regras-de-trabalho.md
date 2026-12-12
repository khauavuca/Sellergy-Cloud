# 1. Regras de trabalho

## Como falar com o dono

- Sempre em **português do Brasil**. Ele gosta de ser chamado de "Grande mago".
- Resposta curta, com o resultado primeiro. Diga o que foi feito, o que foi conferido e o que **não** foi testado.
- Ele costuma aprovar com "Envia aí" (pode commitar, dar push e subir) e "Pode fazer".
- Mensagens dele vêm rápidas e com erros de digitação; entenda a intenção e siga. Só pergunte quando a decisão for realmente dele.
- Antes de perguntar "como funciona X", procure em `docs/` e na Central de Ajuda (`ajuda/`).

## O que precisa de autorização dele

| Ação | Regra |
|---|---|
| Commit e push | Só quando ele pedir. Aprovação de um commit não vale para o próximo |
| Deploy na VPS | Só quando ele pedir |
| Mexer em `.env` da VPS, compose do túnel, banco de produção | Só com OK explícito, e com cópia de segurança antes |
| Gastar dinheiro (saldo no Melhor Envio, cobrança real, anúncio) | É ele quem faz. O agente só prepara e mostra o valor |
| Digitar senha, token ou chave em site real | Nunca. Ele faz o login |
| Publicar em rede social, mandar mensagem em nome dele | Só com OK para aquele post ou mensagem |
| Apagar dado, arquivo ou branch | Mostrar o que vai ser apagado e pedir confirmação |

## Segredos

- `.env.production` (local) guarda as senhas reais e é a única cópia. **Não abrir, não imprimir, não copiar.**
- Na VPS, o `.env` fica em `~/Sellergy-Cloud/.env`. Para trocar um valor, use um script que grava sem mostrar (`sed`/`python` sem `cat`). Faça cópia antes (`cp -p .env .env.antes-...`, permissão 600).
- Nunca cole chave em commit, documento, mensagem ou log. Para dizer que uma chave existe, mostre só o nome da variável.
- Valor de `.env` que começa com `$` (a chave do Asaas) precisa de aspas simples, senão o Docker Compose interpola e a variável chega vazia.

## Pasta compartilhada

`C:\Users\khaua\dev\Sellergy-Cloud` é uma pasta só, usada por várias sessões ao
mesmo tempo, todas na branch `feat/fase-1-estrutura`.

- Antes de commitar, rode `git status` e veja o que é seu. **Nunca `git add -A` nem `git add .`**: adicione arquivo por arquivo.
- Se um arquivo seu também tem alteração de outra sessão, confira o diff antes. Se as mudanças dependem uma da outra, combine a subida.
- Não use `git stash`, `git reset --hard`, `git checkout -- arquivo` nem troque de branch: você apaga o trabalho dos outros.
- Não gere o build de produção do front com alteração alheia pela metade na pasta.
- O projeto **não pode ficar dentro do OneDrive**: os arquivos viram ReparsePoint e o build do Docker falha.

## Qualidade antes de entregar

1. `node --test` em `backend/` (hoje são mais de 800 testes, rodam em ~20 s, sem banco).
2. `npm run lint` em `frontend/` (ou `npx eslint <arquivos>`). O `vite build` **não** acusa variável indefinida; o ESLint acusa.
3. Código novo com regra de negócio ganha teste (`*.test.js` ao lado do arquivo, `node:test`).
4. Mudou tela? Abra no navegador e olhe em 375 px (celular) e em tela larga.
5. Diga com clareza o que foi verificado e o que não foi. "Não testei logado" é uma frase aceitável; fingir que testou não é.

## Estilo do código

- Nomes, comentários e mensagens em **português**, sem acento em comentários e identificadores (padrão do projeto).
- Comentário explica o **porquê** (a regra de negócio, o ataque evitado), não o óbvio.
- Mensagem de erro para o usuário: curta, em português, dizendo o que fazer. Campo `erro` no JSON; `campos` quando há campo inválido; `codigo` quando o front precisa reagir.
- Função pura sempre que der, marcada com `PURA` no comentário e testada.
- Commits no formato `tipo(area): resumo em portugues`, por exemplo `fix(seguranca): ...`, `feat(agenda): ...`, `docs(deploy): ...`.
- Muitos arquivos têm fim de linha CRLF. Ao editar por script, preserve o fim de linha do arquivo (ver armadilhas).
