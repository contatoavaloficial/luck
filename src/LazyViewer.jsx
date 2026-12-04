import { forwardRef, lazy, Suspense } from "react";

// O 3D (three.js) é a parte mais pesada do site. Ele só é baixado quando um visualizador
// aparece na tela: login, cadastro e painel abrem sem esperar por ele.
const Viewer3D = lazy(() => import("./Viewer.jsx"));

const LazyViewer = forwardRef(function LazyViewer(props, ref) {
  const fallback = (
    <div className="viewer" style={{ background: props.bg?.color }}>
      <div className="viewer-status" role="status">
        <span className="spinner" aria-hidden="true" />
        Carregando 3D…
      </div>
      {props.children}
    </div>
  );
  return (
    <Suspense fallback={fallback}>
      <Viewer3D ref={ref} {...props} />
    </Suspense>
  );
});

export default LazyViewer;
