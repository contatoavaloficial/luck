import "@fortawesome/fontawesome-free/css/all.min.css";
import "./CSS/htmll.css";
import { useRef, useState } from "react";

export default function Html({
  onSettingsChange,
  cameraPosition: initialCameraPosition = "front",
  roughness: initialRoughness = 0.5,
  metalness: initialMetalness = 0.5,
  texture: initialTexture = 0.5,
}) {
  const [cameraPosition, setCameraPosition] = useState(initialCameraPosition);
  const [roughness, setRoughness] = useState(initialRoughness);
  const [metalness, setMetalness] = useState(initialMetalness);
  const [texture, setTexture] = useState(initialTexture);
  const [color, setColor] = useState("#ffffff");
  const [bgColor, setBgColor] = useState("#ffffff");
  const [hasDesign, setHasDesign] = useState(false);
  const designImageRef = useRef(null);

  // Handle camera position change
  function handleCamera(position) {
    setCameraPosition(position);
    onSettingsChange({ cameraPosition: position });
  }

  // Handle roughness change
  function handleRoughness(value) {
    const roughnessValue = parseFloat(value);
    setRoughness(roughnessValue);
    onSettingsChange({ roughness: roughnessValue });
  }

  // Handle metalness change
  function handleMetalness(value) {
    const metalnessValue = parseFloat(value);
    setMetalness(metalnessValue);
    onSettingsChange({ metalness: metalnessValue });
  }

  // Handle texture detail change
  function handleTexture(value) {
    const textureValue = parseFloat(value);
    setTexture(textureValue);
    onSettingsChange({ texture: textureValue });
  }

  // Handle color change
  function handleColorChange(colorValue) {
    setColor(colorValue);
    onSettingsChange({ color: colorValue });
  }
  function handleBgColorChange(bgColorValue) {
    setBgColor(bgColorValue);
    onSettingsChange({ bgColor: bgColorValue });
  }
  // Handle design image upload
  function handleDesignUpload(event) {
    const file = event.target.files[0];
    if (file) {
      setHasDesign(true);
      onSettingsChange({ designImage: file });
    }
  }

  function handleClearDesign() {
    if (designImageRef.current) designImageRef.current.value = "";
    setHasDesign(false);
    onSettingsChange({ designImage: null });
  }

  return (
    <div className="main">
      <div className="header">
        <h1 className="brand-title">Seu Estilo!</h1>
      </div>
      <div className="centeral">
        <div className="design-controls">
          <input
            ref={designImageRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            name="design"
            id="design"
            onChange={handleDesignUpload}
          />
          <label className="design-upload-button" htmlFor="design">
            Coloque sua camisa aqui
          </label>
          <button
            className="reset-design-button"
            type="button"
            onClick={handleClearDesign}
            disabled={!hasDesign}
          >
            Resetar arte
          </button>
        </div>

        <div className="colors">
          <label htmlFor="color">Cor:</label>
          <input
            type="color"
            name="color"
            id="color"
            value={color}
            onChange={(e) => handleColorChange(e.target.value)}
          />
          <label htmlFor="bgColor">Fundo:</label>
          <input
            type="color"
            name="bgColor"
            id="bgColor"
            value={bgColor}
            onChange={(e) => handleBgColorChange(e.target.value)}
          />
        </div>
        <label htmlFor="camera-positions">Ângulo da câmera:</label>
        <div className="cameta-positions">
          <button
            onClick={() => handleCamera("front")}
            className={cameraPosition === "front" ? "active" : ""}
          >
            Frente
          </button>
          <button
            onClick={() => handleCamera("back")}
            className={cameraPosition === "back" ? "active" : ""}
          >
            Costas
          </button>
          <button
            onClick={() => handleCamera("left")}
            className={cameraPosition === "left" ? "active" : ""}
          >
            Esquerda
          </button>
          <button
            onClick={() => handleCamera("right")}
            className={cameraPosition === "right" ? "active" : ""}
          >
            Direita
          </button>
          <button
            onClick={() => handleCamera("top")}
            className={cameraPosition === "top" ? "active" : ""}
          >
            Cima
          </button>
          <button
            onClick={() => handleCamera("bottom")}
            className={cameraPosition === "bottom" ? "active" : ""}
          >
            Baixo
          </button>
        </div>

        <div className="Matrials">
          <div>
            <label htmlFor="roughness">Rugosidade:</label>
            <input
              type="range"
              max={1}
              min={0}
              step={0.01}
              value={roughness}
              onChange={(event) => handleRoughness(event.target.value)}
              name="roughness"
              id="roughness"
            />
          </div>
          <div>
            <label htmlFor="metalness">Metallicidade:</label>
            <input
              type="range"
              max={1}
              min={0}
              step={0.01}
              value={metalness}
              onChange={(event) => handleMetalness(event.target.value)}
              name="metalness"
              id="metalness"
            />
          </div>
          <div>
            <label htmlFor="texture">Detalhes:</label>
            <input
              type="range"
              max={1}
              min={0}
              step={0.01}
              value={texture}
              onChange={(event) => handleTexture(event.target.value)}
              name="texture"
              id="texture"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
