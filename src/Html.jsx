import "@fortawesome/fontawesome-free/css/all.min.css";
import "./CSS/htmll.css";
import { useState } from "react";
import { PART_CAMERA } from "./shirtParts.js";

const GENDERS = [
  { id: "fem", label: "Feminino" },
  { id: "masc", label: "Masculino" },
];

const STYLES = [
  { id: "manga", label: "Com manga" },
  { id: "polo", label: "Gola polo" },
  { id: "longa", label: "Mangas compridas" },
  { id: "lakers", label: "Basquete" },
];

const CAMERAS = [
  { id: "front", label: "Frente" },
  { id: "back", label: "Costas" },
  { id: "left", label: "Esquerda" },
  { id: "right", label: "Direita" },
  { id: "top", label: "Cima" },
  { id: "bottom", label: "Baixo" },
];

const BG_SWATCHES = [
  "#e9edf5",
  "#ffffff",
  "#f3e6d8",
  "#d8f0e3",
  "#ffd9d9",
  "#cfe0ff",
  "#2a3045",
  "#0b1020",
];

export default function Html({
  onSettingsChange,
  onShare,
  shirtStyle: initialShirtStyle = "manga",
  gender = "masc",
  spinning = false,
  bgColor = "#e9edf5",
  bgBlur = 0.6,
  cameraPosition: initialCameraPosition = "front",
  parts = [],
  partArts = {},
  onPartArtChange,
  showHanger = true,
  paintHanger = true,
  hasHanger = false,
}) {
  const [selectedPart, setSelectedPart] = useState("Frente");
  const [shirtStyle, setShirtStyle] = useState(initialShirtStyle);
  const [cameraPosition, setCameraPosition] = useState(initialCameraPosition);
  const [shareUrl, setShareUrl] = useState("");
  const [shareStatus, setShareStatus] = useState("");

  function handleShirtStyle(style) {
    setShirtStyle(style);
    onSettingsChange({ shirtStyle: style });
  }

  // Handle camera position change
  function handleCamera(position) {
    setCameraPosition(position);
    onSettingsChange({ cameraPosition: position });
  }

  const activePart = parts.includes(selectedPart) ? selectedPart : parts[0];
  const activeArt = activePart ? partArts[activePart] : null;

  function handleSelectPart(name) {
    setSelectedPart(name);
    if (PART_CAMERA[name]) handleCamera(PART_CAMERA[name]);
  }

  function handlePartUpload(event) {
    const file = event.target.files[0];
    if (file && activePart) onPartArtChange(activePart, file);
    event.target.value = "";
  }


  async function handleShare() {
    const url = onShare();
    setShareUrl(url);
    setShareStatus("");

    if (navigator.share) {
      try {
        await navigator.share({
          title: "Visualização 3D - Seu Estilo!",
          url,
        });
        setShareStatus("Link pronto para enviar ao cliente.");
      } catch (error) {
        if (error.name !== "AbortError") {
          setShareStatus("Não foi possível abrir o compartilhamento.");
        }
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      setShareStatus("Link copiado! Envie para o cliente.");
    } catch {
      setShareStatus("Copie o link abaixo e envie para o cliente.");
    }
  }

  async function handleCopyShareUrl() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus("Link copiado! Envie para o cliente.");
    } catch {
      setShareStatus("Não foi possível copiar. Selecione e copie o link.");
    }
  }

  return (
    <div className="main">
      <div className="header">
        <h1 className="brand-title">Seu Estilo!</h1>
      </div>
      <div className="centeral">
        <div className="shirt-style-picker">
          <div className="shirt-style-tabs gender-tabs" role="group" aria-label="Gênero">
            {GENDERS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={gender === id}
                className={gender === id ? "active" : ""}
                onClick={() => onSettingsChange({ gender: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="shirt-style-label">Modelo da camisa</span>
          <div className="shirt-style-tabs style-tabs" role="group" aria-label="Modelo da camisa">
            {STYLES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={shirtStyle === id}
                className={shirtStyle === id ? "active" : ""}
                onClick={() => handleShirtStyle(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {parts.length > 0 ? (
          <div className="part-controls">
            <span className="shirt-style-label">Partes da camisa</span>
            <div className="part-tabs" role="group" aria-label="Parte da camisa">
              {parts.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={name === activePart}
                  className={`${name === activePart ? "active" : ""}${
                    partArts[name] ? " has-art" : ""
                  }`}
                  onClick={() => handleSelectPart(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <input
              className="visually-hidden"
              type="file"
              accept="image/*"
              id="part-design"
              onChange={handlePartUpload}
            />
            <label
              className={`part-drop${activeArt ? " has" : ""}`}
              htmlFor="part-design"
              style={
                activeArt ? { backgroundImage: `url(${activeArt.src})` } : undefined
              }
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const file = event.dataTransfer.files[0];
                if (file?.type.startsWith("image/") && activePart) {
                  onPartArtChange(activePart, file);
                }
              }}
            >
              <span>
                {activeArt
                  ? `Arte aplicada em: ${activePart}`
                  : `Enviar arte para: ${activePart}`}
              </span>
            </label>
            <button
              className="reset-design-button"
              type="button"
              disabled={!activeArt}
              onClick={() => onPartArtChange(activePart, null)}
            >
              Remover arte desta parte
            </button>
            {[
              ["zoom", "Tamanho", 0.5, 3, 1],
              ["ox", "Horizontal", -0.5, 0.5, 0],
              ["oy", "Vertical", -0.5, 0.5, 0],
            ].map(([key, label, min, max, fallback]) => (
              <div className="part-slider" key={key}>
                <label htmlFor={`part-${key}`}>{label}</label>
                <input
                  type="range"
                  id={`part-${key}`}
                  min={min}
                  max={max}
                  step={0.01}
                  disabled={!activeArt}
                  value={activeArt ? activeArt[key] : fallback}
                  onChange={(event) =>
                    onPartArtChange(activePart, {
                      [key]: parseFloat(event.target.value),
                    })
                  }
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="part-note">Carregando partes da camisa…</p>
        )}

        <div className="bg-controls">
          <span className="shirt-style-label">Fundo</span>
          <div className="bg-swatches" role="group" aria-label="Cor do fundo">
            {BG_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                aria-label={`Fundo ${swatch}`}
                aria-pressed={bgColor === swatch}
                className={bgColor === swatch ? "active" : ""}
                style={{ background: swatch }}
                onClick={() => onSettingsChange({ bgColor: swatch })}
              />
            ))}
            <input
              type="color"
              aria-label="Cor de fundo personalizada"
              value={bgColor}
              onChange={(e) => onSettingsChange({ bgColor: e.target.value })}
            />
          </div>
          <div className="part-slider">
            <label htmlFor="bg-blur">Desfoque</label>
            <input
              type="range"
              id="bg-blur"
              min={0}
              max={1}
              step={0.01}
              value={bgBlur}
              onChange={(e) =>
                onSettingsChange({ bgBlur: parseFloat(e.target.value) })
              }
            />
          </div>
        </div>
        {hasHanger && (
          <div className="hanger-options">
            <label>
              <input
                type="checkbox"
                checked={paintHanger}
                onChange={(e) =>
                  onSettingsChange({ paintHanger: e.target.checked })
                }
              />
              Pintar o cabide da mesma cor
            </label>
            <label>
              <input
                type="checkbox"
                checked={showHanger}
                onChange={(e) =>
                  onSettingsChange({ showHanger: e.target.checked })
                }
              />
              Mostrar o cabide
            </label>
          </div>
        )}
        <label htmlFor="camera-positions">Ângulo da câmera:</label>
        <div className="cameta-positions">
          {CAMERAS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => handleCamera(id)}
              className={!spinning && cameraPosition === id ? "active" : ""}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={spinning}
            className={`spin-button${spinning ? " active" : ""}`}
            onClick={() => onSettingsChange({ spinning: !spinning })}
          >
            <i className="fa fa-rotate" aria-hidden="true"></i> Girar
          </button>
        </div>

        <button
          className="share-client-button"
          type="button"
          onClick={handleShare}
        >
          ENVIAR PARA O CLIENTE
        </button>
        {shareUrl && (
          <div className="share-client-result">
            <label htmlFor="client-share-url">Link do visualizador 3D:</label>
            <input
              id="client-share-url"
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(event) => event.target.select()}
            />
            <button type="button" onClick={handleCopyShareUrl}>
              Copiar link
            </button>
            {shareStatus && <p role="status">{shareStatus}</p>}
          </div>
        )}

      </div>
    </div>
  );
}
