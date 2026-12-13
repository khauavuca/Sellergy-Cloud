import { CalendarX2, CircleDollarSign, HelpCircle, MessageSquareOff } from 'lucide-react';
import Revelar from './Revelar';
import { container, titulo, tituloSecao } from './estilo';

// Pilar 1: a dor. O que custa dinheiro e tempo hoje, sem numero inventado.
const DORES = [
  { icone: CalendarX2, titulo: 'Horário vazio por esquecimento', texto: 'A cliente marcou, esqueceu e não avisou. A cadeira fica parada e ninguém cobra.' },
  { icone: CircleDollarSign, titulo: 'Pix que você não sabe se caiu', texto: 'Print de comprovante no WhatsApp, app do banco aberto o dia todo e venda anotada no papel.' },
  { icone: HelpCircle, titulo: 'Vende, mas não sabe se lucrou', texto: 'Faturamento é uma coisa, lucro é outra. Sem custo e despesa no mesmo lugar, o mês fecha no escuro.' },
  { icone: MessageSquareOff, titulo: 'Cliente que some e não volta', texto: 'Ninguém lembra de chamar quem parou de comprar. A venda mais fácil, a de quem já conhece você, fica pra trás.' },
];

export default function Dores() {
  return (
    <section aria-labelledby="titulo-dores" className={`${container} py-20 sm:py-28`}>
      <Revelar className="max-w-[720px]">
        <p className="m-0 text-[13px] font-semibold text-[#C2410C] uppercase tracking-[0.08em]">O problema</p>
        <h2 id="titulo-dores" className={`${tituloSecao} mt-3 mb-0`}>
          O dinheiro não some de uma vez. Ele escapa um pouco por dia.
        </h2>
        <p className="mt-4 mb-0 text-[18px] leading-[1.6] text-[#4A5059]">
          Caderno, calculadora, print de comprovante e mensagem um por um. Cada furo parece pequeno, mas no fim do mês pesa.
        </p>
      </Revelar>
      <ul className="list-none p-0 mt-12 mb-0 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {DORES.map((d, i) => {
          const Icone = d.icone;
          return (
            <Revelar key={d.titulo} como="li" atraso={i * 90} className="bg-white border border-[#F1D9CC] rounded-[20px] p-6">
              <span className="w-11 h-11 rounded-[12px] bg-[#FDECE3] text-[#C2410C] grid place-items-center">
                <Icone size={20} aria-hidden="true" />
              </span>
              <h3 className={`${titulo} mt-4 mb-0 text-[19px] font-bold tracking-[-0.01em]`}>{d.titulo}</h3>
              <p className="mt-2 mb-0 text-[15px] text-[#4A5059] leading-[1.6]">{d.texto}</p>
            </Revelar>
          );
        })}
      </ul>
    </section>
  );
}
