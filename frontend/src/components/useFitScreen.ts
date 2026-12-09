import { useLayoutEffect } from "react";

/** Faz a página ocupar exatamente a altura da tela, sem rolagem da janela.
 *  Mede a barra do topo e grava em --topbar-h; adiciona uma classe no <html> enquanto a página estiver aberta. */
export function useFitScreen(className: string) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      const bar = document.querySelector<HTMLElement>(".topbar");
      root.style.setProperty("--topbar-h", `${bar?.offsetHeight ?? 71}px`);
    };
    measure();
    root.classList.add(className);
    window.scrollTo(0, 0);
    window.addEventListener("resize", measure);
    return () => {
      root.classList.remove(className);
      window.removeEventListener("resize", measure);
    };
  }, [className]);
}
