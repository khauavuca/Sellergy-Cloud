import { X } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { haEscritaPendente } from '../services/api';

/**
 * Modal do design system v2.
 * Tamanhos: sm | md | lg | xl | 2xl
 *
 * Use '2xl' pra modals de cadastro denso (varios campos lado a lado) onde
 * a UX precisa de labels maiores e mais ar entre os controles.
 */
const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Faixa de botoes presa no fim da janela (fora da area que rola). Use
// <RodapeModal> dentro do conteudo; os botoes de envio precisam de form="id".
const RodapeCtx = createContext(null);

export function RodapeModal({ children }) {
  const slot = useContext(RodapeCtx);
  if (!slot) return <div className="flex flex-wrap items-center justify-end gap-2 pt-2">{children}</div>;
  return createPortal(children, slot);
}

export default function Modal({ isOpen, onClose, title, description, children, size = 'md', fecharAoClicarFora = false }) {
  const caixa = useRef(null);
  const idTitulo = useId();
  const [slotRodape, setSlotRodape] = useState(null);

  // Foco preso na janela: ao abrir, o foco entra nela (o que se digita nunca
  // cai num campo escondido atras); Tab circula so dentro; ao fechar, volta
  // pra onde estava.
  useEffect(() => {
    if (!isOpen) return undefined;
    const anterior = document.activeElement;
    const el = caixa.current;
    const t = setTimeout(() => {
      if (!el || el.contains(document.activeElement)) return;
      const campo = el.querySelector('input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])');
      (campo || el).focus();
    }, 30);
    const prender = (e) => {
      if (e.key !== 'Tab' || !el) return;
      const itens = [...el.querySelectorAll(FOCAVEIS)].filter((x) => x.offsetParent !== null);
      if (!itens.length) { e.preventDefault(); return; }
      const primeiro = itens[0];
      const ultimo = itens[itens.length - 1];
      if (!el.contains(document.activeElement)) { e.preventDefault(); primeiro.focus(); }
      else if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    document.addEventListener('keydown', prender);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', prender);
      if (anterior && typeof anterior.focus === 'function' && document.contains(anterior)) anterior.focus();
    };
  }, [isOpen]);

  // Clique duplo em Salvar: enquanto o primeiro envio do formulario ainda
  // esta gravando, o segundo submit e ignorado (vale pra todos os modais).
  useEffect(() => {
    const el = caixa.current;
    if (!isOpen || !el) return undefined;
    let ate = 0;
    const segurar = (e) => {
      if (Date.now() < ate || haEscritaPendente()) { e.preventDefault(); e.stopPropagation(); return; }
      ate = Date.now() + 800;
    };
    el.addEventListener('submit', segurar, true);
    return () => el.removeEventListener('submit', segurar, true);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = 'unset';
    return () => { document.body.style.overflow = 'unset'; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sizes = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    '2xl': 'max-w-5xl',
  };

  // Modais grandes (xl/2xl) tem tipografia maior no header pra equilibrar
  // com a area de conteudo mais espacosa.
  const ehGrande = size === 'xl' || size === '2xl';

  // No celular vira gaveta que sobe de baixo; no PC, janela no centro.
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-6">
      {/* Clique fora NAO fecha por padrao (evita perder dados de formulario por
          clique acidental). Fecha so pelo X ou Cancelar. Passe fecharAoClicarFora
          se algum modal quiser o dismiss por clique fora. */}
      <div
        className="absolute inset-0 bg-[var(--bg-overlay)] backdrop-blur-sm animate-in fade-in duration-200"
        onClick={fecharAoClicarFora ? onClose : undefined}
      />

      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? idTitulo : undefined}
        tabIndex={-1}
        className={clsx(
        'relative w-full outline-none bg-[var(--bg-card)] border border-[var(--border-main)] rounded-t-2xl sm:rounded-2xl shadow-[var(--shadow-lg)] overflow-hidden',
        'flex flex-col max-h-[92dvh] sm:max-h-[90vh]',
        'animate-in slide-in-from-bottom sm:slide-in-from-bottom-0 sm:zoom-in-95 fade-in duration-200',
        sizes[size]
      )}>
        {(title || onClose) && (
          <div className={clsx(
            'flex items-start justify-between gap-4 border-b border-[var(--border-main)] flex-shrink-0',
            ehGrande ? 'px-4 py-4 sm:px-8 sm:py-6' : 'px-4 py-4 sm:px-6 sm:py-5'
          )}>
            <div className="flex-1">
              {title && (
                <h3 id={idTitulo} className={clsx(
                  'font-semibold tracking-tight text-[var(--text-main)]',
                  ehGrande ? 'text-xl' : 'text-base'
                )}>
                  {title}
                </h3>
              )}
              {description && (
                <p className={clsx(
                  'text-[var(--text-muted)] mt-1 font-medium',
                  ehGrande ? 'text-base' : 'text-sm'
                )}>
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="p-2 -m-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-subtle)] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        )}

        <div className={clsx('overflow-y-auto overscroll-contain flex-1', ehGrande ? 'px-4 py-4 sm:px-8 sm:py-6' : 'px-4 py-4 sm:px-6 sm:py-5')}>
          <RodapeCtx.Provider value={slotRodape}>{children}</RodapeCtx.Provider>
        </div>
        <div
          ref={setSlotRodape}
          className={clsx(
            'empty:hidden flex-shrink-0 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-main)] bg-[var(--bg-card)]',
            // Celular: botoes do rodape dividem a largura e respeitam a barra do iPhone.
            'max-sm:[&>*]:flex-1 max-sm:pb-[max(0.875rem,env(safe-area-inset-bottom))]',
            ehGrande ? 'px-4 py-3.5 sm:px-8 sm:py-4' : 'px-4 py-3.5 sm:px-6'
          )}
        />
      </div>
    </div>
  );
}
