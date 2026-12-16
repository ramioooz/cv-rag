"use client";

import Lenis from "lenis";
import { useEffect } from "react";

const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

export default function SmoothScroll() {
  useEffect(() => {
    const desktopMotion = window.matchMedia("(prefers-reduced-motion: no-preference) and (any-pointer: fine)");
    let scroller: Lenis | undefined;

    function updateScrollMode() {
      if (!desktopMotion.matches) {
        scroller?.destroy();
        scroller = undefined;
        return;
      }

      scroller ??= new Lenis({ autoRaf: true, lerp: 0.12, syncTouch: false });
    }

    function resetScroll() {
      scroller?.reset();
    }

    function handleLink(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (link instanceof HTMLAnchorElement && link.origin === window.location.origin
        && (!link.target || link.target === "_self")) resetScroll();
    }

    function handleScrollKey(event: KeyboardEvent) {
      if (!event.defaultPrevented && scrollKeys.has(event.key)) resetScroll();
    }

    desktopMotion.addEventListener("change", updateScrollMode);
    document.addEventListener("click", handleLink, true);
    document.addEventListener("keydown", handleScrollKey);
    window.addEventListener("popstate", resetScroll);
    window.addEventListener("pageshow", resetScroll);
    updateScrollMode();

    return () => {
      desktopMotion.removeEventListener("change", updateScrollMode);
      document.removeEventListener("click", handleLink, true);
      document.removeEventListener("keydown", handleScrollKey);
      window.removeEventListener("popstate", resetScroll);
      window.removeEventListener("pageshow", resetScroll);
      scroller?.destroy();
    };
  }, []);

  return null;
}
