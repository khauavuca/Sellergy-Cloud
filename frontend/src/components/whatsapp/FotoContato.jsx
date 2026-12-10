import { useState } from 'react';
import clsx from 'clsx';
import api from '../../services/api';
import { iniciais } from './util';

/**
 * Avatar do contato: foto do perfil do WhatsApp quando existe (conversa.foto
 * e a versao da foto), senao as iniciais. Se a imagem falhar, volta pras
 * iniciais sem deixar buraco.
 */
export default function FotoContato({ conversa, nome, className }) {
  const versao = conversa?.foto || null;
  // Guarda QUAL foto falhou: trocou de conversa ou de foto, tenta de novo.
  const marca = `${conversa?.id}:${versao}`;
  const [falhouEm, setFalhouEm] = useState(null);
  const falhou = falhouEm === marca;

  const base = clsx('flex-none rounded-full overflow-hidden grid place-items-center font-bold bg-[var(--accent-soft)] text-[var(--accent-text)]', className);
  if (versao && !falhou) {
    return (
      <span className={base} aria-hidden="true">
        <img
          src={`${api.defaults.baseURL}/conversas/${conversa.id}/foto?v=${versao}`}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFalhouEm(marca)}
          className="w-full h-full object-cover"
        />
      </span>
    );
  }
  return <span className={base} aria-hidden="true">{iniciais(nome)}</span>;
}
