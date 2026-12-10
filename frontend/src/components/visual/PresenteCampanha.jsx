// Presente de campanha na loja e na agenda: lê o código do link (?p=CODIGO),
// mostra o selo "Usou X de Y" e deixa digitar o código à mão. Quem confere e
// aplica é o servidor, no pedido ou no agendamento.
import { useState } from 'react';
import { Gift, X, Check } from 'lucide-react';

const fmtData = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) : '');

/**
 * Cartao do presente: foto, o que e (curto), validade e o botao de resgatar.
 * resgatado: ja esta aplicado no pedido/horario.
 */
export function SeloPresente({ presente, onResgatar, resgatado = false, onRemover }) {
  if (!presente) return null;
  const titulo = presente.tipo === 'BRINDE' ? presente.brinde?.nome : presente.descricao;
  const detalhe = [
    presente.tipo === 'BRINDE' ? 'Grátis pra você' : 'Presente pra você',
    presente.validoAte ? `até ${fmtData(presente.validoAte)}` : null,
    presente.limite > 1 ? (presente.restam === 1 ? 'resta 1' : `restam ${presente.restam}`) : null,
  ].filter(Boolean).join(' · ');
  const foto = presente.brinde?.imagemUrl;
  return (
    <div className="flex items-center gap-3 rounded-2xl p-2.5 pr-3 border border-[color-mix(in_srgb,var(--success-text)_30%,transparent)] bg-[var(--success-soft)]">
      {foto
        ? <img src={foto} alt="" className="flex-none w-14 h-14 rounded-xl object-cover" />
        : <span aria-hidden="true" className="flex-none w-14 h-14 rounded-xl grid place-items-center bg-[var(--bg-card)] text-[var(--success-text)]"><Gift size={24} /></span>}
      <div className="flex-1 min-w-0">
        <p className="m-0 text-sm font-semibold text-[var(--text-main)] line-clamp-1">{titulo}</p>
        <p className="m-0 text-xs text-[var(--success-text)] line-clamp-1">{detalhe}</p>
      </div>
      {resgatado ? (
        <span className="flex-none inline-flex items-center gap-1 text-xs font-semibold text-[var(--success-text)]"><Check size={15} aria-hidden="true" /> Aplicado</span>
      ) : onResgatar ? (
        <button type="button" onClick={onResgatar} className="flex-none min-h-10 px-4 rounded-full bg-[var(--success-text)] text-white text-sm font-semibold">Resgatar</button>
      ) : null}
      {onRemover && (
        <button type="button" onClick={onRemover} aria-label="Não usar o presente agora" className="flex-none w-8 h-8 grid place-items-center rounded-lg text-[var(--text-muted)] hover:bg-black/5"><X size={16} /></button>
      )}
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
