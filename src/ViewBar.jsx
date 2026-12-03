import { CAMERAS } from "./config.js";

/**
 * Barra flutuante do visualizador: ângulos, giro 360°, zoom, centralizar e tela cheia.
 * Usada no editor e na página do cliente.
 */
export default function ViewBar({
  view,
  viewActive,
  spinning,
  presenting,
  angles = ["front", "back", "left", "right"],
  thumbs,
  onView,
  onSpin,
  onZoom,
  onReset,
  onPresent,
}) {
  return (
    <div className={`viewbar${thumbs ? " viewbar-thumbs" : ""}`} role="toolbar" aria-label="Controles da visualização">
      <div className="viewbar-group viewbar-angles">
        {CAMERAS.filter((camera) => angles.includes(camera.id)).map((camera) => {
          const active = viewActive && !spinning && view === camera.id;
          // Na página do cliente, cada ângulo mostra uma miniatura real daquele lado.
          if (thumbs) {
            return (
              <button
                key={camera.id}
                type="button"
                className={`thumb-btn${active ? " is-active" : ""}`}
                aria-label={`Ver ${camera.label}`}
                onClick={() => onView(camera.id)}
              >
                {thumbs[camera.id] ? <img src={thumbs[camera.id]} alt="" /> : <span />}
                <em>{camera.short || camera.label}</em>
              </button>
            );
          }
          return (
            <button
              key={camera.id}
              type="button"
              className={`chip${active ? " is-active" : ""}`}
              onClick={() => onView(camera.id)}
            >
              <span className="label-long">{camera.label}</span>
              <span className="label-short">{camera.short || camera.label}</span>
            </button>
          );
        })}
      </div>
      <div className="viewbar-group">
        <button
          type="button"
          className={`icon-btn${spinning ? " is-active" : ""}`}
          aria-pressed={spinning}
          title="Girar 360°"
          aria-label="Girar 360°"
          onClick={onSpin}
        >
          <i className="fa-solid fa-rotate" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn viewbar-zoom"
          title="Afastar"
          aria-label="Afastar"
          onClick={() => onZoom(1.2)}
        >
          <i className="fa-solid fa-minus" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn viewbar-zoom"
          title="Aproximar"
          aria-label="Aproximar"
          onClick={() => onZoom(1 / 1.2)}
        >
          <i className="fa-solid fa-plus" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Centralizar"
          aria-label="Centralizar"
          onClick={onReset}
        >
          <i className="fa-solid fa-crosshairs" aria-hidden="true" />
        </button>
        {onPresent && (
          <button
            type="button"
            className="icon-btn"
            title={presenting ? "Sair da tela cheia" : "Tela cheia"}
            aria-label={presenting ? "Sair da tela cheia" : "Tela cheia"}
            onClick={onPresent}
          >
            <i
              className={`fa-solid ${presenting ? "fa-compress" : "fa-expand"}`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>
    </div>
  );
}
