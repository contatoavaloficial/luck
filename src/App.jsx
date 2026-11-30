import { useEffect, useState, useRef } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import Loader from "./Loader";
import TShirtModel from "./TShirtModel.jsx";
import "./CSS/index.css";
import Html from "./Html.jsx";

// New component to handle taking screenshots
const ScreenshotHandler = ({ screenshotRef }) => {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    if (screenshotRef) {
      screenshotRef.current = () => {
        // Render the scene
        gl.render(scene, camera);

        // Get the canvas element and create a download link
        const canvas = gl.domElement;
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
  }, [gl, scene, camera, screenshotRef]);

  return null;
};

export default function App() {
  const takeScreenshotRef = useRef(null);
  const designReaderRef = useRef(null);
  const contactTriggerRef = useRef(null);
  const contactCloseRef = useRef(null);

  const [cameraPosition, setCameraPosition] = useState("front");
  const [roughness, setRoughness] = useState(0.5);
  const [metalness, setMetalness] = useState(0.5);
  const [texture, setTexture] = useState(0.5);
  const [designTexture, setDesignTexture] = useState(null);
  const [color, setColor] = useState("#ffffff");
  const [bgColor, setBgColor] = useState("#ffffff");
  const [contactOpen, setContactOpen] = useState(false);

  // Load status
  const [loaded, setLoaded] = useState(false);

  // Function to take screenshot
  const handleScreenshot = () => {
    if (takeScreenshotRef.current) {
      takeScreenshotRef.current();
    }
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
    if (settings.cameraPosition) setCameraPosition(settings.cameraPosition);
    if (settings.roughness !== undefined) setRoughness(settings.roughness);
    if (settings.metalness !== undefined) setMetalness(settings.metalness);
    if (settings.texture !== undefined) setTexture(settings.texture);
    if (settings.color) setColor(settings.color);
    if (settings.bgColor) setBgColor(settings.bgColor);

    if (Object.prototype.hasOwnProperty.call(settings, "designImage")) {
      designReaderRef.current?.abort();
      if (!settings.designImage) {
        designReaderRef.current = null;
        setDesignTexture(null);
        return;
      }

      const reader = new FileReader();
      designReaderRef.current = reader;
      reader.onload = () => {
        if (designReaderRef.current !== reader) return;
        setDesignTexture(reader.result);
        designReaderRef.current = null;
      };
      reader.onerror = () => {
        if (designReaderRef.current !== reader) return;
        console.error("Não foi possível ler a imagem enviada:", reader.error);
        designReaderRef.current = null;
      };
      reader.readAsDataURL(settings.designImage);
    }
  };

  return (
    <>
      {!loaded && <Loader onLoaded={() => setLoaded(true)} />}
      <div className="scenes">
        <button
          title="Baixar imagem do mockup"
          aria-label="Baixar imagem do mockup"
          className="icon-screenshot"
          onClick={handleScreenshot}
        >
          <i className="fa fa-download"></i>
        </button>
        <div className="viewPort">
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
              preserveDrawingBuffer: true, // Important for screenshots
            }}
            camera={{
              fov: 50,
            }}
          >
            <ScreenshotHandler screenshotRef={takeScreenshotRef} />
            <color attach="background" args={[bgColor]} />
            <OrbitControls />
            <ambientLight intensity={0.5} />
            <directionalLight position={[10, 10, 5]} intensity={1} castShadow />
            <TShirtModel
              color={color}
              roughness={roughness}
              metalness={metalness}
              texture={texture}
              designImage={designTexture}
              cameraPosition={cameraPosition}
            />
          </Canvas>
        </div>
      </div>
      <Html
        onSettingsChange={updateModelSettings}
        cameraPosition={cameraPosition}
        roughness={roughness}
        metalness={metalness}
        texture={texture}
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
      {contactOpen && (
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
    </>
  );
}
