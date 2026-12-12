// No celular, as tabelas com a classe `tabela-cartao` viram cartoes (CSS em
// index.css). Cada celula precisa do nome da coluna em data-label; aqui ele
// e copiado do cabecalho sozinho, pra nenhuma tela precisar repetir isso.

function rotular(tabela) {
  const ths = [...tabela.querySelectorAll('thead th')];
  if (ths.length === 0) return;
  const nomes = [];
  for (const th of ths) {
    const nome = th.textContent.trim();
    for (let i = 0; i < (th.colSpan || 1); i += 1) nomes.push(nome);
  }
  for (const tr of tabela.querySelectorAll('tbody tr')) {
    let col = 0;
    for (const td of tr.children) {
      const nome = nomes[col];
      if (nome && td.getAttribute('data-label') !== nome) td.setAttribute('data-label', nome);
      col += td.colSpan || 1;
    }
  }
}

export function ligarTabelasCartao() {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return;
  let agendado = false;
  const varrer = () => {
    agendado = false;
    document.querySelectorAll('table.tabela-cartao').forEach(rotular);
  };
  new MutationObserver(() => {
    if (agendado) return;
    agendado = true;
    requestAnimationFrame(varrer);
  }).observe(document.body, { childList: true, subtree: true });
  varrer();
}
