// Presente de campanha na loja e na agenda: lê o código do link (?p=CODIGO),
// mostra o selo "Usou X de Y" e deixa digitar o código à mão. Quem confere e
// aplica é o servidor, no pedido ou no agendamento.
import { useState } from 'react';
import { Gift, X } from 'lucide-react';

const fmtData = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) : '');

/** Selo do presente: o que é, onde vale e a barrinha "usou X de Y". */
export function SeloPresente({ presente, onRemover, compacto = false }) {
  if (!presente) return null;
  const { usados, limite } = presente;
  return (
    <div className="rounded-2xl px-4 py-3 bg-[var(--success-soft)] text-[var(--success-text)]">
      <div className="flex items-start gap-2">
        <Gift size={18} aria-hidden="true" className="mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <strong className="block text-sm">
            {presente.nome ? `Presente pra você, ${presente.nome}: ` : 'Seu presente: '}{presente.descricao}
          </strong>
          {!compacto && (
            <span className="block text-xs mt-0.5">
              {presente.tipo === 'BRINDE'
                ? (presente.brinde?.tipoProduto === 'SERVICO' ? `Escolha ${presente.brinde.nome} e o valor sai zerado.` : 'Entra na sacola por R$ 0 quando você fizer o pedido.')
                : 'O desconto entra no total do pedido.'}
            </span>
          )}
          <div className="flex gap-1 mt-2" aria-hidden="true">
            {Array.from({ length: Math.min(limite, 10) }).map((_, i) => (
              <span key={i} className="flex-1 h-1.5 rounded-full" style={{ background: i < usados ? 'currentColor' : 'color-mix(in srgb, currentColor 25%, transparent)' }} />
            ))}
          </div>
          <span className="block text-xs mt-1">
            Usou {usados} de {limite} · {presente.restam === 1 ? 'resta 1' : `restam ${presente.restam}`}{presente.validoAte ? ` · até ${fmtData(presente.validoAte)}` : ''}
          </span>
        </div>
        {onRemover && (
          <button type="button" onClick={onRemover} aria-label="Não usar o presente agora" className="w-8 h-8 grid place-items-center rounded-lg hover:bg-black/5"><X size={16} /></button>
        )}
      </div>
    </div>
  );
}

/** "Tenho um código de presente": campo pra digitar quando não veio pelo link. */
export function CampoPresente({ hook }) {
  const [aberto, setAberto] = useState(false);
  const [codigo, setCodigo] = useState('');
  if (hook.presente) return null;
  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className="inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-[var(--text-secondary)]">
        <Gift size={16} aria-hidden="true" /> Tenho um código de presente
      </button>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 30))}
          placeholder="MARIA-7K2Q"
          aria-label="Código do presente"
          className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-sm text-[var(--text-main)] uppercase"
        />
        <button type="button" onClick={() => hook.aplicar(codigo)} disabled={!codigo || hook.carregando} className="h-11 px-4 rounded-xl border border-[var(--border-strong)] text-sm font-semibold text-[var(--text-main)] disabled:opacity-50">
          {hook.carregando ? 'Conferindo…' : 'Usar'}
        </button>
      </div>
      {hook.erro && <p role="alert" className="text-xs text-[var(--danger-text)]">{hook.erro}</p>}
    </div>
  );
}
