import { useNavigate } from 'react-router-dom';
import { Store } from 'lucide-react';
import Modal from '../Modal';
import { Button } from '../ui';

// Aparece quando o dono tenta colocar a loja online ou divulgar o link da
// agenda sem ter dado nome à loja (Configurações › Dados e marca).
export default function AvisoNomeLoja({ aberto, onFechar, onde = 'loja' }) {
  const navigate = useNavigate();
  const texto = onde === 'agenda'
    ? 'O link de agendamento mostra o nome e a logo da sua loja no topo. Defina antes de divulgar, senão o cliente vê o nome do cadastro.'
    : 'A loja online mostra o nome e a logo da sua loja no topo e no endereço do link. Defina antes de colocar no ar.';

  const irPraMarca = () => {
    onFechar?.();
    navigate('/app/configuracoes?secao=negocio');
  };

  return (
    <Modal isOpen={aberto} onClose={onFechar} title="Dê um nome pra sua loja" size="sm">
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-full bg-[var(--warning-soft)] text-[var(--warning-text)] grid place-items-center flex-shrink-0" aria-hidden="true">
            <Store size={18} />
          </span>
          <p className="m-0 text-sm text-[var(--text-secondary)]">{texto}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onFechar}>Agora não</Button>
          <Button variant="primary" onClick={irPraMarca}>Definir nome e logo</Button>
        </div>
      </div>
    </Modal>
  );
}
