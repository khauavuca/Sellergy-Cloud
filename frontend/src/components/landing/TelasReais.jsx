import { useState } from 'react';
import { IconeCheck } from './Icones';
import MolduraTela from './MolduraTela';
import Revelar from './Revelar';
import { aba, container, titulo, tituloSecao } from './estilo';

// Pilar 2: a solucao, mostrada com telas reais do sistema. Relatorios primeiro.
const TELAS = [
  {
    id: 'relatorios', rotulo: 'Relatórios', foto: 'relatorios', endereco: 'sellergycloud.com/app/relatorios',
    titulo: 'Saiba quanto entrou, quanto sobrou e onde ganhar mais',
    dor: 'Vende, mas não sabe se lucrou',
    pontos: [
      'Faturamento, lucro líquido, ticket médio e margem comparados com o período anterior',
      '"Dinheiro na mesa": quem está devendo e quem parou de comprar, com o valor somado',
      'Relatórios de vendas, financeiro, estoque, caixa e clientes, prontos pra baixar',
    ],
    alt: 'Tela de relatórios do Sellergy com faturamento, lucro líquido, gráfico por semana e oportunidades de venda',
  },
  {
    id: 'agenda', rotulo: 'Agenda', foto: 'agenda', endereco: 'sellergycloud.com/app/agenda',
    titulo: 'Agenda por profissional, com lembrete que confirma sozinho',
    dor: 'Horário vazio por esquecimento',
    pontos: [
      'Lembrete no WhatsApp com Confirmar e Remarcar',
      'Link pra cliente marcar sozinha, a qualquer hora',
      'Fila de encaixe pra preencher quem desmarca',
    ],
    alt: 'Agenda do dia do Sellergy separada por profissional, com próximos horários e status de confirmação',
  },
  {
    id: 'hoje', rotulo: 'Dia a dia', foto: 'hoje', endereco: 'sellergycloud.com/app/hoje',
    titulo: 'O dia inteiro numa tela: quem está sendo atendido e o que falta',
    dor: 'Correria sem controle',
    pontos: [
      'Quem está em atendimento e o próximo da fila',
      '"Concluir e cobrar" lança a venda direto no caixa',
      'Quanto entrou, quanto falta receber e o saldo do caixa',
    ],
    alt: 'Tela Hoje do Sellergy com atendimentos em andamento, agenda do dia e saldo do caixa',
  },
  {
    id: 'pedidos', rotulo: 'Pedidos e Pix', foto: 'pedidos', endereco: 'sellergycloud.com/app/pedidos',
    titulo: 'Loja online e WhatsApp caindo no mesmo quadro',
    dor: 'Pix que você não sabe se caiu',
    pontos: [
      'Pedido muda de coluna sozinho quando o Pix cai',
      'Entrega ou retirada, com o estoque baixado na hora',
      'Venda pelo WhatsApp com link de pagamento',
    ],
    alt: 'Quadro de pedidos do Sellergy com colunas Novos, Aguardando pagamento e Pago',
  },
  {
    id: 'vendas', rotulo: 'Vendas', foto: 'vendas', endereco: 'sellergycloud.com/app/vendas',
    titulo: 'Toda venda registrada, com vendedor e forma de pagamento',
    dor: 'Venda anotada no papel',
    pontos: [
      'Balcão, serviço e loja online numa lista só',
      'Comissão por vendedor calculada sozinha',
      'Nota fiscal na mesma tela da venda',
    ],
    alt: 'Lista de vendas do Sellergy com vendido no mês, ticket médio e vendas por vendedor',
  },
  {
    id: 'estoque', rotulo: 'Estoque', foto: 'estoque', endereco: 'sellergycloud.com/app/estoque',
    titulo: 'Estoque que avisa antes de faltar',
    dor: 'Produto acaba quando o cliente pede',
    pontos: [
      'Cada venda baixa o estoque sozinha',
      'Fila de reposição com o que está abaixo do mínimo',
      'Entrada de mercadoria pelo XML da nota',
    ],
    alt: 'Visão geral do estoque do Sellergy com movimentações recentes e fila de reposição',
  },
  {
    id: 'campanhas', rotulo: 'Campanhas', foto: 'campanhas', endereco: 'sellergycloud.com/app/campanhas',
    titulo: 'Chame de volta quem sumiu, com presente e foto',
    dor: 'Cliente que some e não volta',
    pontos: [
      'Escolha o público: quem não volta há 60 dias, aniversariantes, quem mais gasta',
      'Presente com código pessoal, que só vale pra quem recebeu',
      'Veja quantos receberam e quantos voltaram pra usar',
    ],
    alt: 'Tela de campanhas do Sellergy com prévia da mensagem no celular e performance das campanhas',
  },
];

export default function TelasReais() {
  const [ativa, setAtiva] = useState(TELAS[0].id);
  const t = TELAS.find((x) => x.id === ativa);

  return (
    <section id="sistema" aria-labelledby="titulo-sistema" className="bg-[#EEF0EC] py-20 sm:py-28">
      <div className={container}>
        <Revelar className="max-w-[760px]">
          <p className="m-0 text-[13px] font-semibold text-[#136F4D] uppercase tracking-[0.08em]">A solução</p>
          <h2 id="titulo-sistema" className={`${tituloSecao} mt-3 mb-0`}>
            Cada furo tem uma tela. <span className="ld-texto-vivo">Veja o sistema de verdade.</span>
          </h2>
          <p className="mt-4 mb-0 text-[18px] leading-[1.6] text-[#4A5059]">
            Nada de desenho: estas são telas reais do Sellergy, numa loja de demonstração.
          </p>
        </Revelar>

        <div role="tablist" aria-label="Telas do sistema" className="mt-10 flex flex-wrap gap-1.5">
          {TELAS.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              id={`aba-tela-${x.id}`}
              aria-selected={x.id === ativa}
              aria-controls="painel-tela"
              onClick={() => setAtiva(x.id)}
              className={aba(x.id === ativa)}
            >
              {x.rotulo}
            </button>
          ))}
        </div>

        <div id="painel-tela" role="tabpanel" aria-labelledby={`aba-tela-${t.id}`} className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-center">
          <MolduraTela key={t.id} src={`/landing/telas/${t.foto}.webp`} alt={t.alt} endereco={t.endereco} className="ld-entrar" />
          <div>
            <p className="m-0 inline-flex items-center gap-2 text-[13px] font-semibold text-[#C2410C]">
              <span className="line-through decoration-[#C2410C]/60">{t.dor}</span>
            </p>
            <h3 className={`${titulo} mt-3 mb-0 text-[26px] sm:text-[30px] leading-[1.15] font-bold tracking-[-0.02em]`}>{t.titulo}</h3>
            <ul className="list-none p-0 mt-6 mb-0 flex flex-col gap-3.5">
              {t.pontos.map((p) => (
                <li key={p} className="flex gap-3 text-[16px] leading-[1.5] text-[#2A2E34]">
                  <span className="w-6 h-6 mt-0.5 shrink-0 rounded-full bg-[#E3F1EA] text-[#136F4D] grid place-items-center">
                    <IconeCheck tamanho={13} />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
