// Marca Aval: símbolo (camisa com o visto de aprovado) desenhado aqui mesmo, sem
// depender de arquivo externo. Fica branco com o visto verde, para a barra escura.

/** Símbolo da Aval para a barra do topo, login e páginas do cliente. */
export default function BrandMark({ size = 30 }) {
  return (
    <svg className="brand-mark-svg" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <rect width="100" height="100" rx="22" fill="#0E1A36" />
      <g transform="translate(15 15) scale(.7)">
        <path
          d="M37 18 23 24 10 38 21 51 30 46V84Q30 87 33 87H67Q70 87 70 84V46L79 51 90 38 77 24 63 18Q50 34 37 18Z"
          fill="#FFFFFF"
        />
        <path d="M38 30 48 41 66 14" fill="none" stroke="#19C37D" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
