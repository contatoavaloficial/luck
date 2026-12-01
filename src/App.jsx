import { useCallback, useEffect, useState, useRef } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import Loader from "./Loader";
import TShirtModel from "./TShirtModel.jsx";
import "./CSS/index.css";
import Html from "./Html.jsx";

const CAMERA_POSITIONS = ["front", "back", "left", "right", "top", "bottom"];
const SHIRT_STYLES = ["manga", "polo", "longa", "lakers"];
const GENDERS = ["masc", "fem"];

// Cores e acabamento padrão (o painel não tem mais seletor de cor da camisa).
const DEFAULT_SHIRT_COLOR = "#ffffff";
const DEFAULT_TRIM_COLOR = "#1f1f1f";
const DEFAULT_BG = { color: "#e9edf5", blur: 0.6 };

function getClientViewSettings() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("view") !== "client") return null;

  const getColor = (name, fallback) => {
    const value = params.get(name);
    return value && /^#[\da-f]{6}$/i.test(value) ? value : fallback;
  };
  const getAmount = (name, fallback) => {
    const value = Number(params.get(name));
    return params.has(name) && Number.isFinite(value)
      ? Math.min(1, Math.max(0, value))
      : fallback;
  };
  const pick = (name, list, fallback) =>
    list.includes(params.get(name)) ? params.get(name) : fallback;

  return {
    gender: pick("gender", GENDERS, "masc"),
    shirtStyle: pick("shirt", SHIRT_STYLES, "manga"),
    cameraPosition: pick("camera", CAMERA_POSITIONS, "front"),
    spinning: params.get("spin") === "1",
    roughness: getAmount("roughness", 0.8),
    metalness: getAmount("metalness", 0),
    texture: getAmount("texture", 0.5),
    bgColor: getColor("bgColor", DEFAULT_BG.color),
    bgBlur: getAmount("bgBlur", DEFAULT_BG.blur),
  };
}

/**
 * Fundo atrás do 3D: a cor escolhida com manchas de luz desfocadas.
 * blur = 0 deixa o fundo liso; quanto maior, mais suave e espalhado.
 */
function backgroundStyle(color, blur) {
  const base = new THREE.Color(color);
  const light = base.clone().lerp(new THREE.Color("#ffffff"), 0.55).getStyle();
  const dark = base.clone().lerp(new THREE.Color("#000000"), 0.25).getStyle();
  const spread = 30 + blur * 45;
  return {
    background: `radial-gradient(circle at 50% 35%, ${light} 0%, ${color} ${spread}%, ${dark} 100%)`,
    "--blob-light": light,
    "--blob-dark": dark,
    "--blob-blur": `${Math.round(blur * 90)}px`,
    "--blob-opacity": blur,
  };
}

// New component to handle taking screenshots
const ScreenshotHandler = ({ screenshotRef, bgColor }) => {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    if (screenshotRef) {
      screenshotRef.current = () => {
        // Render the scene
        gl.render(scene, camera);

        // Get the canvas element and create a download link
        // O canvas é transparente (o fundo é CSS): pinta a cor do fundo na imagem.
        const source = gl.domElement;
        const canvas = document.createElement("canvas");
        canvas.width = source.width;
        canvas.height = source.height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(source, 0, 0);
        const dataURL = canvas.toDataURL("image/png");

        // Create a link element and trigger download
        const link = document.createElement("a");
        link.href = dataURL;
        link.download = `mockup-camiseta-${new Date()
          .toISOString()
          .slice(0, 10)}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      };
    }
  }, [gl, scene, camera, screenshotRef, bgColor]);

  return null;
};

export default function App() {
  const takeScreenshotRef = useRef(null);
  const contactTriggerRef = useRef(null);
  const contactCloseRef = useRef(null);
  const [clientViewSettings] = useState(getClientViewSettings);
  const isClientView = clientViewSettings !== null;

  const [gender, setGender] = useState(clientViewSettings?.gender ?? "masc");
  const [cameraPosition, setCameraPosition] = useState(
    clientViewSettings?.cameraPosition ?? "front",
  );
  const [spinning, setSpinning] = useState(
    clientViewSettings?.spinning ?? false,
  );
  const [roughness, setRoughness] = useState(
    clientViewSettings?.roughness ?? 0.8,
  );
  const [metalness, setMetalness] = useState(
    clientViewSettings?.metalness ?? 0,
  );
  const [texture, setTexture] = useState(clientViewSettings?.texture ?? 0.5);
  const [shirtStyle, setShirtStyle] = useState(
    clientViewSettings?.shirtStyle ?? "manga",
  );
  const [bgColor, setBgColor] = useState(
    clientViewSettings?.bgColor ?? DEFAULT_BG.color,
  );
  const [bgBlur, setBgBlur] = useState(
    clientViewSettings?.bgBlur ?? DEFAULT_BG.blur,
  );
  const [contactOpen, setContactOpen] = useState(false);
  const [partsInfo, setPartsInfo] = useState({
    parts: [],
    hasHanger: false,
    hasTrim: false,
  });
  const [partArts, setPartArts] = useState({});
  const [showHanger, setShowHanger] = useState(true);
  const [paintHanger, setPaintHanger] = useState(true);

  // Ao trocar de modelo as peças mudam, então as artes começam do zero.
  const handlePartsReady = useCallback((info) => {
    setPartsInfo(info);
    setPartArts({});
  }, []);

  // Arte de cada peça: { img, src, zoom, ox, oy }
  const updatePartArt = (name, change) => {
    if (change === null) {
      setPartArts((current) => {
        const next = { ...current };
        delete next[name];
        return next;
      });
      return;
    }

    if (change instanceof File) {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () =>
          setPartArts((current) => ({
            ...current,
            [name]: { img, src: reader.result, zoom: 1, ox: 0, oy: 0 },
          }));
        img.src = reader.result;
      };
      reader.onerror = () =>
        console.error("Não foi possível ler a imagem enviada:", reader.error);
      reader.readAsDataURL(change);
      return;
    }

    setPartArts((current) =>
      current[name]
        ? { ...current, [name]: { ...current[name], ...change } }
        : current,
    );
  };

  // Load status
  const [loaded, setLoaded] = useState(false);

  // Function to take screenshot
  const handleScreenshot = () => {
    if (takeScreenshotRef.current) {
      takeScreenshotRef.current();
    }
  };

  const createClientLink = () => {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("view", "client");
    url.searchParams.set("gender", gender);
    url.searchParams.set("shirt", shirtStyle);
    url.searchParams.set("camera", cameraPosition);
    url.searchParams.set("spin", spinning ? "1" : "0");
    url.searchParams.set("roughness", String(roughness));
    url.searchParams.set("metalness", String(metalness));
    url.searchParams.set("texture", String(texture));
    url.searchParams.set("bgColor", bgColor);
    url.searchParams.set("bgBlur", String(bgBlur));
    return url.toString();
  };

  useEffect(() => {
    const contactTrigger = contactTriggerRef.current;
    if (!contactOpen) return undefined;
    contactCloseRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") setContactOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      contactTrigger?.focus();
    };
  }, [contactOpen]);

  // Update the model properties from the controls
  const updateModelSettings = (settings) => {
    if (settings.cameraPosition) {
      setCameraPosition(settings.cameraPosition);
      setSpinning(false);
    }
    if (settings.spinning !== undefined) setSpinning(settings.spinning);
    if (settings.gender) setGender(settings.gender);
    if (settings.bgBlur !== undefined) setBgBlur(settings.bgBlur);
    if (settings.roughness !== undefined) setRoughness(settings.roughness);
    if (settings.metalness !== undefined) setMetalness(settings.metalness);
    if (settings.texture !== undefined) setTexture(settings.texture);
    if (settings.shirtStyle) setShirtStyle(settings.shirtStyle);
    if (settings.bgColor) setBgColor(settings.bgColor);
    if (settings.showHanger !== undefined) setShowHanger(settings.showHanger);
    if (settings.paintHanger !== undefined) setPaintHanger(settings.paintHanger);
  };

  return (
    <div className={`app-shell${isClientView ? " client-view-only" : ""}`}>
      {!loaded && <Loader onLoaded={() => setLoaded(true)} />}
      <div className="scenes">
        {!isClientView && (
          <button
            title="Baixar imagem do mockup"
            aria-label="Baixar imagem do mockup"
            className="icon-screenshot"
            onClick={handleScreenshot}
          >
            <i className="fa fa-download"></i>
          </button>
        )}
        <div className="viewPort" style={backgroundStyle(bgColor, bgBlur)}>
          <div className="bg-blobs" aria-hidden="true">
            <span className="bg-blob bg-blob-light" />
            <span className="bg-blob bg-blob-dark" />
          </div>
          <Canvas
            style={{
              width: "100%",
              height: "100%",
            }}
            shadows
            gl={{
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.5,
              outputColorSpace: THREE.SRGBColorSpace,
              shadowMap: { type: THREE.PCFSoftShadowMap },
              antialias: true,
              alpha: true,
              preserveDrawingBuffer: true, // Important for screenshots
            }}
            camera={{
              fov: 50,
            }}
          >
            <ScreenshotHandler screenshotRef={takeScreenshotRef} bgColor={bgColor} />
            <OrbitControls />
            <ambientLight intensity={0.5} />
            <directionalLight position={[10, 10, 5]} intensity={1} castShadow />
            <TShirtModel
              color={DEFAULT_SHIRT_COLOR}
              trimColor={DEFAULT_TRIM_COLOR}
              gender={gender}
              spinning={spinning}
              roughness={roughness}
              metalness={metalness}
              texture={texture}
              cameraPosition={cameraPosition}
              shirtStyle={shirtStyle}
              partArts={partArts}
              showHanger={showHanger}
              paintHanger={paintHanger}
              onPartsReady={handlePartsReady}
            />
          </Canvas>
        </div>
      </div>
      {!isClientView && (
        <>
          <Html
            onSettingsChange={updateModelSettings}
            onShare={createClientLink}
            shirtStyle={shirtStyle}
            gender={gender}
            cameraPosition={cameraPosition}
            spinning={spinning}
            bgColor={bgColor}
            bgBlur={bgBlur}
            parts={partsInfo.parts}
            hasHanger={partsInfo.hasHanger}
            partArts={partArts}
            onPartArtChange={updatePartArt}
            showHanger={showHanger}
            paintHanger={paintHanger}
          />
          <div className="footer">
            <button
              ref={contactTriggerRef}
              type="button"
              className="contact-trigger"
              onClick={() => setContactOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={contactOpen}
            >
              Contato
            </button>
          </div>
        </>
      )}
      {!isClientView && contactOpen && (
        <div
          className="contact-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setContactOpen(false);
          }}
        >
          <section
            className="contact-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="contact-title"
          >
            <button
              ref={contactCloseRef}
              type="button"
              className="contact-close"
              onClick={() => setContactOpen(false)}
              aria-label="Fechar contato"
            >
              &times;
            </button>
            <h2 id="contact-title">Entre em contato</h2>
            <a
              className="contact-option"
              href="https://wa.me/5593984102544"
              target="_blank"
              rel="noreferrer"
            >
              <i className="fab fa-whatsapp" aria-hidden="true"></i>
              <span>WhatsApp</span>
              <span className="contact-detail">+55 93 98410-2544</span>
            </a>
            <a
              className="contact-option"
              href="mailto:luckfrost100@gmail.com"
            >
              <i className="fa fa-envelope" aria-hidden="true"></i>
              <span>E-mail</span>
              <span className="contact-detail">luckfrost100@gmail.com</span>
            </a>
          </section>
        </div>
      )}
    </div>
  );
}
