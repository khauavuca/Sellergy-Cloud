# 8. Armadilhas (coisas que já deram errado)

## Git e pasta

- **Pasta compartilhada.** Um `git add -A` leva o trabalho pela metade de outra sessão para produção (e o push publica o site). Adicione arquivo por arquivo.
- **Push = publicação do site.** Não existe "só guardar no GitHub" nessa branch.
- **`git pull` na VPS traz commits dos outros.** Sem `--build` eles não rodam; com `--build` você sobe o trabalho deles junto. Saiba o que está subindo (`git log` antes).
- **CRLF.** Muitos arquivos são CRLF. Substituição por script que procura `\n` não acha nada, ou acha pela metade e deixa o arquivo quebrado. Detecte o fim de linha do arquivo e preserve. Em 09/12 isso deixou a conversa do WhatsApp em branco em produção.
- **`vite build` passa com variável indefinida.** Só o ESLint pega. Rode antes de subir.
- **OneDrive.** Projeto dentro dele quebra o build do Docker.

## Produção

- **Compose do túnel.** Subir só com `docker-compose.prod.yml` liga o Caddy e derruba a API (502). Sempre os dois arquivos.
- **Painel admin não sobe com o backend.** São estáticos em `/srv/sellergy/painel`. Mudou tela do painel e não enviou o build: a tela antiga fica falando com a API nova.
- **Arquivo montado no container** (`nginx-*.conf`): depois do `git pull` o container continua com o arquivo antigo até ser recriado.
- **ssh como root ou em laço** bloqueia o IP no fail2ban.
- **VPS de 1 GB.** Build pesado ou container sem limite de memória derruba tudo. Respeite os `mem_limit`.
- **Porta errada no túnel** já expôs o pgAdmin uma vez (8080 no lugar de 8088). Confira a porta antes de apontar uma rota do Cloudflare.
- **`.env` com `$`** sem aspas simples chega vazio no container.
- **Front e back fora de sincronia.** Backend que passa a exigir um campo novo quebra o site antigo até o build novo publicar. Confira a data do build no ar.

## Código

- **GET que muda estado.** Em outro sistema do dono, abrir um link `pagina=cancelar` cancelou uma reserva real. Aqui, GET nunca altera nada, e o agente não "abre para ver" um link de ação.
- **Fallback de credencial.** `apiKey || accessToken` já fez o adapter de um provedor receber a chave de outro. Cada provedor lê só o seu campo.
- **"Nunca lança, segue sem cobrar."** O sinal da agenda fazia isso e reservava horário sem pagamento. Falha de cobrança obrigatória segura o fluxo.
- **Contador lido antes de incrementar** deixa passar rajada. Reserve com `updateMany` condicional.
- **Regex sem barra** (`/D/g` no lugar de `/\D/g`) recusou CEP com hífen por semanas. Teste com o dado como o usuário digita.
- **`select` do Prisma esquecendo campo** (`valorEntrada`) fez o cartão cobrar o total no aluguel. Ao usar um helper que lê um campo, confira o `select`.
- **Default perigoso no esquema.** `Usuario.perfil` tem padrão `ADMIN`: todo `usuario.create` precisa dizer o perfil.
- **Senha padrão.** Nada de senha fixa em código ou seed. Senha provisória é aleatória e mostrada uma vez.
- **Aviso para a equipe toda** (`usuarioId: null`) só aparece para quem pode ver o módulo; ao criar tipo ou link novo, registre o módulo em `utils/notificacoes.js`.
- **Datas.** O negócio vive em horário de Brasília; use os helpers de BRT de `utils/`, não `new Date()` cru para "hoje".

## Testes em produção

- Não faça pedido, cobrança ou etiqueta real sem o dono pedir e ver o valor.
- Leitura no banco de produção só com script de leitura, sem imprimir dado pessoal (mascare e-mail e telefone).
- Dado de teste criado em produção tem nome claro ("TESTE ...") e é apagado no fim.
- Simular pagamento por webhook forjado não funciona (e não deve): o status vem do provedor.

## Documentos

- `README.md` está desatualizado. `docs/telas.md` e os documentos do "pivô" são históricos.
- Documento com data antiga pode descrever um plano que mudou. Confirme no código antes de afirmar.
