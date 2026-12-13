// Lista em paginas: devolve a fatia da pagina atual e o rodape
// "1–10 de N · Anterior · 1/3 · Próxima" (some com 1 pagina so).
// Se a lista encolher (busca/filtro), a pagina se ajusta sozinha.
import { useState } from 'react';

export function usePaginas(lista, porPagina = 10) {
  const [pagina, setPagina] = useState(1);
  const total = lista?.length || 0;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const atual = Math.min(pagina, paginas);
  const fatia = (lista || []).slice((atual - 1) * porPagina, atual * porPagina);
  const rodape = paginas > 1 ? (
    <nav aria-label="Páginas" className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
      <span>{(atual - 1) * porPagina + 1}–{Math.min(atual * porPagina, total)} de {total}</span>
      <div className="flex items-center gap-1">
        <button type="button" disabled={atual <= 1} onClick={() => setPagina(atual - 1)} className="h-8 px-3 rounded-lg border border-[var(--border-main)] font-semibold text-[var(--text-main)] disabled:opacity-40">Anterior</button>
        <span className="px-2 tabular-nums">{atual} / {paginas}</span>
        <button type="button" disabled={atual >= paginas} onClick={() => setPagina(atual + 1)} className="h-8 px-3 rounded-lg border border-[var(--border-main)] font-semibold text-[var(--text-main)] disabled:opacity-40">Próxima</button>
      </div>
    </nav>
  ) : null;
  return { fatia, rodape, setPagina };
}
