# Lojas modelo do Sellergy (apresentação)

Entrar em https://sellergycloud.com/login

## 1. Clínica Bem Viver (modelo de clínica)

Clínica de saúde: consultas, fisioterapia, odontologia, nutrição, psicologia e exames, mais 6 produtos de farmácia e bem-estar. Todos os módulos liberados. 4 profissionais, 160 clientes, 1.058 horários e 1.085 vendas em 5 meses.
Agenda pública: https://sellergycloud.com/agendar/clinica-bem-viver
Loja pública: https://sellergycloud.com/loja/clinica-bem-viver

| Quem | Papel | Login | Senha |
|---|---|---|---|
| Dra. Camila Azevedo | Dona | clinica.saude@sellergycloud.com | (arquivo local ACESSOS.md) |
| Thiago Barros | Gerente | gerente.saude@sellergycloud.com | (arquivo local ACESSOS.md) |
| Larissa Pinto | Recepção | recepcao.saude@sellergycloud.com | (arquivo local ACESSOS.md) |

Profissionais: Dra. Camila Azevedo (consultas e exames), Dr. Rafael Moura (odontologia), Fernanda Lopes (fisioterapia), Beatriz Nunes (nutrição e psicologia).

## 2. TecFix Assistência Técnica (modelo de serviços em geral)

Assistência técnica: conserto de celular e computador, instalações e visita técnica, mais 9 produtos (acessórios e peças). Todos os módulos liberados. 4 técnicos, 160 clientes, 990 horários e 1.166 vendas em 5 meses.
Agenda pública: https://sellergycloud.com/agendar/tecfix-assistencia-tecnica
Loja pública: https://sellergycloud.com/loja/tecfix-assistencia-tecnica

| Quem | Papel | Login | Senha |
|---|---|---|---|
| Lucas Ferraz | Dono | servicos.modelo@sellergycloud.com | (arquivo local ACESSOS.md) |
| Patrícia Gomes | Gerente | gerente.servicos@sellergycloud.com | (arquivo local ACESSOS.md) |
| Diego Martins | Atendimento | atendimento.servicos@sellergycloud.com | (arquivo local ACESSOS.md) |

Técnicos: Lucas Ferraz (manutenção), Bruno Carvalho (celulares), André Lima (computadores), Vinícius Souza (instalações).

## 3. Boutique Aurora (modelo de loja de produtos)

Loja de moda, acessórios e aluguel de vestidos. 14 produtos com foto, 170 clientes, 845 vendas em 5 meses. Sem agenda (é loja só de produto).
Loja pública: https://sellergycloud.com/loja/boutique-aurora

| Quem | Papel | Login | Senha |
|---|---|---|---|
| Marina Duarte | Dona | loja.modelo@sellergycloud.com | (arquivo local ACESSOS.md) |
| Rafael Nogueira | Gerente | gerente.loja@sellergycloud.com | (arquivo local ACESSOS.md) |
| Bianca Teles | Vendedora | vendas.loja@sellergycloud.com | (arquivo local ACESSOS.md) |

## 4. Espaço Vitalle Estética (modelo de estética e salão)

17 serviços (cabelo, unhas, estética facial e corporal, massagem, maquiagem) e 1 produto, 4 profissionais, 150 clientes, 1.151 horários e 1.044 vendas em 5 meses.
Agenda pública: https://sellergycloud.com/agendar/espaco-vitalle-estetica

| Quem | Papel | Login | Senha |
|---|---|---|---|
| Helena Prado | Dona | clinica.modelo@sellergycloud.com | (arquivo local ACESSOS.md) |
| Rodrigo Sales | Gerente | gerente.clinica@sellergycloud.com | (arquivo local ACESSOS.md) |
| Paula Reis | Recepção | recepcao.clinica@sellergycloud.com | (arquivo local ACESSOS.md) |

## Observações

- Todos os dados são fictícios. Ninguém tem telefone cadastrado, então o sistema não manda mensagem para ninguém.
- As quatro contas estão com assinatura ativa, sem cobrança e sem aviso de teste.
- Nenhuma tem conta de pagamento nem WhatsApp conectados: Pix e bot não funcionam nelas até conectar.
- Na Clínica Bem Viver e na TecFix os itens usam figuras ilustradas (não fotos); na Boutique Aurora e no Espaço Vitalle as fotos são cópias das da Fashion.
- Os e-mails de login são endereços inventados no domínio sellergycloud.com.
- As senhas não ficam neste repositório enquanto ele for público: estão em docs/lojas-modelo/ACESSOS.md e senhas.json, só no computador (ignorados pelo git).

## Como recriar

1. node docs/lojas-modelo/montar.js (monta o criar.js)
2. Rodar o criar.js dentro do container do backend, com MODELO=loja|clinica|saude|servicos, MODO=simular|gravar e SENHAS em JSON.
3. node docs/lojas-modelo/figuras.js gera as figuras dos itens (pasta figuras/, ignorada pelo git).
