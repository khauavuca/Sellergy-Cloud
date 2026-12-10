// Entrada da loja: quem nao tem conta (ou saiu) entra ou cria antes de ver a
// vitrine. A conta e o que liga o cliente a loja: campanhas e presentes do
// WhatsApp, pedidos e enderecos salvos. Quem ja entrou uma vez nao ve isto
// (a sessao se renova a cada visita).
import { Gift, Truck, ReceiptText, CalendarCheck, Clock } from 'lucide-react';
import EntrarCliente from '../conta/EntrarCliente';

const VANTAGENS = [
  { icone: Gift, texto: 'Recebe as ofertas e os presentes da loja no seu WhatsApp' },
  { icone: Truck, texto: 'Seus endereços ficam salvos: comprar de novo é rapidinho' },
  { icone: ReceiptText, texto: 'Acompanha seus pedidos num lugar só' },
];

const VANTAGENS_AGENDA = [
  { icone: Gift, texto: 'Recebe as ofertas e os presentes no seu WhatsApp' },
  { icone: CalendarCheck, texto: 'Vê, remarca e cancela seus horários num lugar só' },
  { icone: Clock, texto: 'Agendar de novo é rapidinho: seus dados já ficam salvos' },
];

export default function PortaoConta({ slug, negocio, onPronto, tipo = 'loja' }) {
  const agenda = tipo === 'agenda';
  return (
    <div className="min-h-[100dvh] bg-[var(--bg-app)] px-4 py-8">
      <div className="mx-auto w-full max-w-sm space-y-5">
        <header className="text-center space-y-1.5">
          {negocio?.logo && <img src={negocio.logo} alt="" className="mx-auto w-16 h-16 rounded-2xl object-cover" />}
          <h1 className="m-0 text-xl font-bold text-[var(--text-main)]">{agenda ? `Agende em ${negocio?.nome}` : `Bem-vindo à ${negocio?.nome}`}</h1>
          <p className="m-0 text-sm text-[var(--text-secondary)]">{agenda ? 'Entre ou crie sua conta pra ver os horários. É grátis e leva um minuto.' : 'Entre ou crie sua conta pra ver a loja. É grátis e leva um minuto.'}</p>
        </header>
        <ul className="m-0 p-0 list-none space-y-2.5">
          {(agenda ? VANTAGENS_AGENDA : VANTAGENS).map(({ icone: Icone, texto }) => (
            <li key={texto} className="flex items-center gap-3 text-sm text-[var(--text-main)]">
              <span className="flex-none w-9 h-9 grid place-items-center rounded-full bg-[var(--bg-subtle)] text-[var(--primary)]"><Icone size={18} aria-hidden="true" /></span>
              {texto}
            </li>
          ))}
        </ul>
        <EntrarCliente inline slug={slug} onPronto={onPronto} />
      </div>
    </div>
  );
}
