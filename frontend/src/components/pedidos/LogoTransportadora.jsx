// Logo da transportadora (Correios, Jadlog, Loggi...). A imagem vem da nossa
// API (/publico/loja/logo-transportadora/:id). Se nao carregar, mostra o
// caminhao: o nome ao lado continua dizendo quem e.
import { useState } from 'react';
import { Truck } from 'lucide-react';
import clsx from 'clsx';
import api from '../../services/api';

const base = () => String(api.defaults.baseURL || '').replace(/\/$/, '');

export default function LogoTransportadora({ logo, nome, className }) {
  const [falhou, setFalhou] = useState(false);
  // So caminho da propria API (nunca URL de fora).
  const ok = typeof logo === 'string' && /^\/publico\/loja\/logo-transportadora\/\d+$/.test(logo) && !falhou;
  return (
    <span className={clsx('grid place-items-center shrink-0 rounded-lg bg-white border border-[var(--border-subtle)] overflow-hidden', className || 'w-14 h-9')}>
      {ok
        ? <img src={`${base()}${logo}`} alt={nome ? `Logo ${nome}` : ''} loading="lazy" onError={() => setFalhou(true)} className="max-w-full max-h-full object-contain p-1" />
        : <Truck size={18} className="text-slate-500" aria-hidden="true" />}
    </span>
  );
}
