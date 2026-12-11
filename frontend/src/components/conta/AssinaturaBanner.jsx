import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, AlertTriangle, Lock, X } from 'lucide-react';
import clsx from 'clsx';
import { Button } from '../ui';
import { useAuthStore } from '../../store/auth.store';
import { useResumoConta } from './useResumoConta';
import ModalPlanos from './ModalPlanos';

// Faixa no topo do app: dias de teste restantes, atraso, conta limitada.
// "Escolher plano" abre os 3 planos; "Ver meu plano" leva para /app/plano.

const TEXTO = {
  TRIAL_ACABANDO: (s) => `Seu teste grátis acaba em ${s.diasRestantesTrial} dia(s).`,
  TRIAL_VENCIDO: () => 'Seu teste grátis terminou. Seus dados estão salvos — escolha um plano para voltar a registrar.',
  PAGAMENTO_ATRASADO: () => 'Sua mensalidade está em atraso. Regularize para não ter a conta limitada.',
  CONTA_SUSPENSA: () => 'Conta em modo somente leitura por pendência na mensalidade.',
  CONTA_CANCELADA: () => 'Assinatura cancelada. Você ainda consulta seus dados.',
};

// Fechar no X: aviso comum fica escondido neste navegador; aviso critico
// (atraso, somente leitura) so ate fechar a aba.
const CHAVE_FECHADO = 'sellergy:faixa-assinatura-fechada';
const lerFechado = () => {
  try { return localStorage.getItem(CHAVE_FECHADO) || sessionStorage.getItem(CHAVE_FECHADO); } catch { return null; }
};

export default function AssinaturaBanner() {
  const { resumo, recarregar } = useResumoConta();
  const user = useAuthStore((s) => s.user);
  const [aberto, setAberto] = useState(false);
  const [fechado, setFechado] = useState(lerFechado);
  const a = resumo?.assinatura;
  if (!a) return null;

  const emTeste = a.status === 'TRIAL' && !a.aviso;
  if (!emTeste && !a.aviso) return null;
  // Contratou e ainda nao pagou: o aviso de teste some; a primeira cobranca
  // aparece em Meu plano (e na regua de avisos), nao no topo de toda tela.
  if (a.aviso === 'AGUARDANDO_PAGAMENTO') return null;

  const critico = a.somenteLeitura || a.aviso === 'PAGAMENTO_ATRASADO';
  const Icone = a.somenteLeitura ? Lock : critico ? AlertTriangle : Sparkles;
  const texto = emTeste ? `Teste grátis: faltam ${a.diasRestantesTrial} dias com tudo liberado.` : TEXTO[a.aviso]?.(a);
  const motivo = emTeste ? 'TRIAL' : a.aviso;
  if (fechado === motivo) return null;
  const fechar = () => {
    try { (critico ? sessionStorage : localStorage).setItem(CHAVE_FECHADO, motivo); } catch { /* sem storage: so some agora */ }
    setFechado(motivo);
  };
  const podeAssinar = user?.perfil === 'CLIENT' && ['TRIAL', 'AGUARDANDO_PAGAMENTO', 'ATIVA', 'ATRASADA', 'CANCELADA'].includes(a.status);

  return (
    <>
      <div
        role={critico ? 'alert' : 'status'}
        className={clsx(
          'mb-5 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl px-4 py-3 text-sm',
          critico ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
        )}
      >
        <Icone size={16} className="flex-shrink-0" aria-hidden="true" />
        <p className="flex-1">{texto}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/app/plano"
            className="inline-flex items-center justify-center min-h-11 px-3 rounded-lg font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            Ver meu plano
          </Link>
          {podeAssinar && (
            <Button className="min-h-11" variant={critico ? 'primary' : 'secondary'} onClick={() => setAberto(true)}>Escolher plano</Button>
          )}
          <button type="button" onClick={fechar} aria-label="Fechar aviso" title="Fechar" className="w-11 h-11 grid place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">
            <X size={18} />
          </button>
        </div>
      </div>
      <ModalPlanos isOpen={aberto} onClose={() => setAberto(false)} assinatura={a} onAssinado={recarregar} />
    </>
  );
}
