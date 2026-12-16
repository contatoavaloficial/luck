import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import { startPixel } from "./pixel.js";
import { startTracking } from "./track.js";

startPixel();
startTracking();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
