// Confirmação de devolução do sinal dentro do sistema. Antes era a janela
// nativa do navegador (window.confirm): no celular ela aparece fora do app,
// sem o valor em destaque, e alguns navegadores embutidos nem a mostram.
import { Undo2 } from 'lucide-react';
import Modal, { RodapeModal } from '../Modal';
import { Button } from '../ui';
import { fmtBRL } from './agendaUtils';

export default function DevolverSinal({ atendimento, enviando = false, onFechar, onConfirmar }) {
  if (!atendimento) return null;
  const nome = atendimento.nomeCliente || 'a cliente';
  const valor = fmtBRL(atendimento.sinalValor);
  return (
    <Modal
      isOpen
      onClose={enviando ? () => {} : onFechar}
      title="Devolver o sinal"
      description={`${nome}${atendimento.servico ? ` · ${atendimento.servico}` : ''}`}
      size="sm"
    >
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-[var(--text-secondary)]">Valor que volta para {nome}</span>
          <strong className="text-xl text-[var(--text-primary)] tabular-nums">{valor}</strong>
        </div>
        <ul className="m-0 pl-4 space-y-1.5 text-[13px] text-[var(--text-secondary)] leading-relaxed">
          <li>O dinheiro volta pelo mesmo meio em que foi pago.</li>
          <li>No Pix costuma cair na hora; no cartão pode aparecer só na próxima fatura.</li>
          <li>A entrada do sinal sai do seu financeiro. Não dá para desfazer depois.</li>
        </ul>
      </div>
      <RodapeModal>
        <Button variant="secondary" onClick={onFechar} disabled={enviando}>Voltar</Button>
        <Button variant="primary" icon={Undo2} loading={enviando} onClick={onConfirmar}>
          Devolver {valor}
        </Button>
      </RodapeModal>
    </Modal>
  );
}
