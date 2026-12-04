import { COMPANY } from "./config.js";

// Marca Aval (identidade de 04/12/2026): "aval" minúsculo com o V trocado pelo
// check verde, slogan "Mostrou. Aprovou." com "Aprovou." em verde.
//
// PARA TROCAR A LOGO: substitua os arquivos em public/brand/ mantendo os nomes
// (ou mude os caminhos abaixo). O resto do site usa só estes componentes.
//   aval-logo-branco.png -> letras brancas, para fundo preto (principal)
//   aval-logo-preto.png  -> letras pretas, para fundo branco (alternativa)
//   aval-check.png       -> só o check verde
// Ícones do app/favicon ficam em public/icons/ (gerados a partir do check).
const BASE = import.meta.env.BASE_URL || "/";

const LOGO = {
  dark: `${BASE}brand/aval-logo-branco.png`,
  light: `${BASE}brand/aval-logo-preto.png`,
  check: `${BASE}brand/aval-check.png`,
  // proporção largura/altura do logotipo (1400 x 444)
  ratio: 1400 / 444,
};

/**
 * Logotipo "aval". `on="dark"` (padrão) para fundo preto, `on="light"` para fundo branco.
 * `height` em px; a largura acompanha a proporção do arquivo.
 */
export default function BrandMark({ height = 26, on = "dark", title }) {
  return (
    <img
      className="brand-logo-img"
      src={on === "light" ? LOGO.light : LOGO.dark}
      alt={title ?? COMPANY.name}
      width={Math.round(height * LOGO.ratio)}
      height={height}
      decoding="async"
    />
  );
}

/** Slogan "Mostrou. Aprovou." — Montserrat 500 / 700, segunda palavra em verde. */
export function BrandTagline({ className = "" }) {
  return (
    <span className={`brand-tagline ${className}`.trim()}>
      <span className="tagline-show">Mostrou.</span> <span className="tagline-ok">Aprovou.</span>
    </span>
  );
}
