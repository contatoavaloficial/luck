import { useLayoutEffect } from "react";

// O editor ocupa a tela toda e o body não rola. Nas páginas de texto (assinar, entrar,
// bem-vindo...) a rolagem volta a ser a da própria página: é a única que o Safari do
// iPhone e os navegadores Android tratam sempre bem (rolar com o dedo, barra de endereço).
let users = 0;

export default function PageScroll() {
  useLayoutEffect(() => {
    users += 1;
    document.documentElement.classList.add("doc-scroll");
    return () => {
      users -= 1;
      if (users <= 0) {
        users = 0;
        document.documentElement.classList.remove("doc-scroll");
        window.scrollTo(0, 0);
      }
    };
  }, []);
  return null;
}
