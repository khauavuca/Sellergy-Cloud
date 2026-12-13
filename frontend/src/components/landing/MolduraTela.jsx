// Tela real do sistema dentro de uma moldura de navegador. As fotos ficam em
// public/landing/telas (capturadas da loja de demonstracao, nomes ficticios).
export default function MolduraTela({ src, alt, endereco = 'sellergycloud.com/app', prioridade = false, className = '' }) {
  return (
    <figure className={`m-0 rounded-[14px] overflow-hidden bg-white border border-[#E3E5E8] shadow-[0_30px_70px_rgba(21,23,26,0.14)] ${className}`}>
      <div className="flex items-center gap-2 px-3.5 h-9 bg-[#F1F2EF] border-b border-[#E3E5E8]" aria-hidden="true">
        <span className="w-2.5 h-2.5 rounded-full bg-[#E5735F]" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#F2C46B]" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#5FBF8A]" />
        <span className="ml-3 flex-1 max-w-[320px] h-6 rounded-md bg-white text-[11px] text-[#6B717A] flex items-center px-2.5 truncate">{endereco}</span>
      </div>
      <img
        src={src}
        alt={alt}
        width={800}
        height={506}
        loading={prioridade ? 'eager' : 'lazy'}
        decoding="async"
        className="block w-full h-auto"
      />
    </figure>
  );
}
