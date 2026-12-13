// Pergunta como a cliente pagou antes de concluir o atendimento. Sem isto a
// venda do servico nascia sem forma de pagamento ("Não informado" em Vendas e
// no fechamento do caixa). Só aparece quando há valor a receber: pacote e
// serviço de preço zero concluem direto.
import { useState } from 'react';
import clsx from 'clsx';
import { Banknote, CreditCard, QrCode, CheckCircle2 } from 'lucide-react';
import Modal, { RodapeModal } from '../Modal';
import { Button } from '../ui';
import { valorAReceber } from './agendaUtils';

const FORMAS = [
  { value: 'PIX', label: 'Pix', icone: QrCode },
  { value: 'DINHEIRO', label: 'Dinheiro', icone: Banknote },
  { value: 'DEBITO', label: 'Débito', icone: CreditCard },
  { value: 'CREDITO', label: 'Crédito', icone: CreditCard },
];

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// A chave por atendimento zera a escolha a cada abertura.
export default function ConcluirAtendimento({ atendimento, ...resto }) {
  if (!atendimento) return null;
  return <Conteudo key={atendimento.id} atendimento={atendimento} {...resto} />;
}

function Conteudo({ atendimento, enviando = false, onFechar, onConfirmar }) {
  const [forma, setForma] = useState('');
  const valor = valorAReceber(atendimento);
  const nome = atendimento.nomeCliente || atendimento.cliente || 'a cliente';

  return (
    <Modal isOpen onClose={enviando ? () => {} : onFechar} title="Concluir atendimento" description={`${nome}${atendimento.servico ? ` · ${atendimento.servico}` : ''}`} size="sm">
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-[var(--text-secondary)]">A receber agora</span>
          <strong className="text-xl text-[var(--text-primary)] tabular-nums">{fmtBRL(valor)}</strong>
        </div>
        <div>
          <p className="m-0 mb-2 text-sm font-medium text-[var(--text-primary)]">Como a cliente pagou?</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma de pagamento">
            {FORMAS.map((f) => {
              const Icone = f.icone;
              const ativa = forma === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  role="radio"
                  aria-checked={ativa}
                  onClick={() => setForma(f.value)}
                  className={clsx(
                    'h-12 px-3 rounded-xl border text-sm font-medium flex items-center gap-2 transition-colors',
                    ativa
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-main)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                  )}
                >
                  <Icone size={16} aria-hidden="true" />
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className="m-0 text-xs text-[var(--text-muted)] leading-relaxed">
          A venda do serviço entra no caixa com esta forma de pagamento.
        </p>
      </div>
      <RodapeModal>
        <Button variant="secondary" onClick={onFechar} disabled={enviando}>Voltar</Button>
        <Button variant="primary" icon={CheckCircle2} loading={enviando} disabled={!forma} onClick={() => onConfirmar(forma)}>
          Concluir e gerar venda
        </Button>
      </RodapeModal>
    </Modal>
  );
}
