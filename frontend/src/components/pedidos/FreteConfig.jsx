// Frete da loja online: valor fixo ou por distância (faixas "até X km = R$ Y"
// a partir do endereço de onde saem as entregas). A conta é feita no servidor.
import { useState } from 'react';
import clsx from 'clsx';
import { Bike, Plus, Trash2, MapPin } from 'lucide-react';
import api from '../../services/api';
import { Button, Card, Input } from '../ui';

const num = (v) => String(v ?? '').replace('.', ',');
const FAIXAS_EXEMPLO = [{ ateKm: '5', valor: '' }, { ateKm: '10', valor: '' }, { ateKm: '20', valor: '' }];

export default function FreteConfig({ loja, salvar, salvando, podeEditar }) {
  const [modo, setModo] = useState(loja.freteModo || 'FIXO');
  const [fixo, setFixo] = useState(loja.freteEntrega === null || loja.freteEntrega === undefined ? '' : num(loja.freteEntrega));
  const [faixas, setFaixas] = useState(loja.freteFaixas?.length ? loja.freteFaixas.map((f) => ({ ateKm: num(f.ateKm), valor: num(f.valor) })) : FAIXAS_EXEMPLO);
  const o = loja.origemEntrega || {};
  const [origem, setOrigem] = useState({ cep: o.cep || '', rua: o.rua || '', numero: o.numero || '', bairro: o.bairro || '', cidade: o.cidade || '', uf: o.uf || '' });
  const [buscandoCep, setBuscandoCep] = useState(false);
  const desab = !podeEditar || !loja.aceitaEntrega;

  const buscarCep = async (cep) => {
    const d = cep.replace(/\D/g, '');
    if (d.length !== 8 || !loja.slug) return;
    setBuscandoCep(true);
    try {
      const r = await api.get(`/publico/loja/cep/${d}`);
      if (r.data.encontrado) setOrigem((x) => ({ ...x, rua: r.data.rua || x.rua, bairro: r.data.bairro || x.bairro, cidade: r.data.cidade, uf: r.data.uf }));
    } catch { /* digita na mao */ } finally { setBuscandoCep(false); }
  };

  const mudarFaixa = (i, campo, v) => setFaixas((l) => l.map((f, j) => (j === i ? { ...f, [campo]: v } : f)));

  const enviar = (e) => {
    e.preventDefault();
    if (modo === 'FIXO') {
      const v = fixo.trim() === '' ? null : Number(fixo.replace(/\./g, '').replace(',', '.'));
      salvar({ freteModo: 'FIXO', freteEntrega: v });
      return;
    }
    salvar({
      freteModo: 'DISTANCIA',
      freteFaixas: faixas.filter((f) => f.ateKm !== '' || f.valor !== ''),
      origemEntrega: { ...origem, cep: origem.cep.replace(/\D/g, '') },
    });
  };

  const ordenadas = [...faixas].filter((f) => f.ateKm).sort((a, b) => Number(a.ateKm.replace(',', '.')) - Number(b.ateKm.replace(',', '.')));

  return (
    <Card padding="md">
      <div className="flex items-start gap-3">
        <Bike size={20} className="text-[var(--text-muted)] mt-0.5" />
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-[var(--text-main)]">Frete da entrega</h2>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">{loja.aceitaEntrega ? 'Quanto o cliente paga para receber em casa.' : 'Ligue "Entrega" ao lado para configurar.'}</p>
        </div>
      </div>

      <form onSubmit={enviar} className="mt-4 space-y-4">
        <fieldset disabled={desab} className="space-y-4 border-0 p-0 m-0">
          <div role="radiogroup" aria-label="Como cobrar o frete" className="grid grid-cols-2 gap-2">
            {[{ v: 'FIXO', t: 'Valor fixo', d: 'O mesmo para qualquer endereço.' }, { v: 'DISTANCIA', t: 'Por distância', d: 'Por faixas de km, de carro.' }].map((m) => (
              <button key={m.v} type="button" role="radio" aria-checked={modo === m.v} onClick={() => setModo(m.v)}
                className={clsx('text-left p-3 rounded-xl border', modo === m.v ? 'border-[var(--primary)] bg-[var(--bg-subtle)]' : 'border-[var(--border-main)]')}>
                <span className="block text-sm font-semibold text-[var(--text-main)]">{m.t}</span>
                <span className="block text-xs text-[var(--text-muted)]">{m.d}</span>
              </button>
            ))}
          </div>

          {modo === 'FIXO' ? (
            <Input label="Frete (R$)" inputMode="decimal" placeholder="0,00 = grátis" value={fixo} onChange={(e) => setFixo(e.target.value)} hint="Valor por pedido." />
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-[var(--text-main)]">Faixas</p>
                {faixas.map((f, i) => (
                  <div key={i} className="flex items-end gap-2">
                    <Input label={i === 0 ? 'Até (km)' : undefined} aria-label={`Faixa ${i + 1}: até quantos km`} inputMode="decimal" placeholder="10" value={f.ateKm} onChange={(e) => mudarFaixa(i, 'ateKm', e.target.value)} />
                    <Input label={i === 0 ? 'Valor (R$)' : undefined} aria-label={`Faixa ${i + 1}: valor`} inputMode="decimal" placeholder="0,00" value={f.valor} onChange={(e) => mudarFaixa(i, 'valor', e.target.value)} />
                    <button type="button" onClick={() => setFaixas((l) => l.filter((_, j) => j !== i))} disabled={faixas.length <= 1} aria-label={`Tirar faixa ${i + 1}`}
                      className="w-11 h-11 shrink-0 grid place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] disabled:opacity-30"><Trash2 size={16} /></button>
                  </div>
                ))}
                {faixas.length < 10 && <Button type="button" variant="ghost" size="sm" icon={Plus} onClick={() => setFaixas((l) => [...l, { ateKm: '', valor: '' }])}>Adicionar faixa</Button>}
                {ordenadas.length > 0 && (
                  <p className="text-xs text-[var(--text-muted)]">
                    {ordenadas.map((f, i) => `${i === 0 ? 'até' : `de ${ordenadas[i - 1].ateKm} a`} ${f.ateKm} km: R$ ${f.valor || '0'}`).join(' · ')} · acima de {ordenadas[ordenadas.length - 1].ateKm} km não entrega.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5"><MapPin size={14} /> De onde saem as entregas</p>
                {o.lat && <p className="text-xs text-[var(--success-text,var(--text-muted))]">Endereço encontrado no mapa.</p>}
                <div className="grid grid-cols-[140px_1fr] gap-2">
                  <Input label="CEP" inputMode="numeric" placeholder="00000-000" value={origem.cep} hint={buscandoCep ? 'Buscando…' : undefined}
                    onChange={(e) => { const c = e.target.value.replace(/\D/g, '').slice(0, 8); setOrigem((x) => ({ ...x, cep: c })); if (c.length === 8) buscarCep(c); }} />
                  <Input label="Rua" value={origem.rua} onChange={(e) => setOrigem((x) => ({ ...x, rua: e.target.value }))} />
                </div>
                <div className="grid grid-cols-[100px_1fr_1fr_64px] gap-2">
                  <Input label="Número" value={origem.numero} onChange={(e) => setOrigem((x) => ({ ...x, numero: e.target.value }))} />
                  <Input label="Bairro" value={origem.bairro} onChange={(e) => setOrigem((x) => ({ ...x, bairro: e.target.value }))} />
                  <Input label="Cidade" value={origem.cidade} onChange={(e) => setOrigem((x) => ({ ...x, cidade: e.target.value }))} />
                  <Input label="UF" maxLength={2} value={origem.uf} onChange={(e) => setOrigem((x) => ({ ...x, uf: e.target.value.toUpperCase() }))} />
                </div>
              </div>
            </>
          )}
        </fieldset>
        {podeEditar && loja.aceitaEntrega && <Button type="submit" variant="secondary" loading={salvando} className="min-h-11">Salvar frete</Button>}
      </form>
    </Card>
  );
}
