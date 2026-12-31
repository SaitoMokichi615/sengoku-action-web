import { useEffect, useState } from "react";

/**
 * PWA / fullscreen support for the standalone (GitHub Pages) build.
 *
 * Inside the Muse space the game runs in an app WebView iframe:
 * there is no address bar to hide, a service worker cannot take
 * scope over the shell's routes, and fullscreen requests are at
 * the shell's mercy — so everything here is gated on being the
 * top-level document and simply never activates in the space.
 * In the standalone build (top-level, https) it links the web
 * app manifest + icons and registers the service worker, so
 * "add to home screen" launches standalone with no address bar.
 * The files themselves live in `pwa/` at the artifact root and
 * are copied next to the standalone index.html at export time
 * (see pwa/README.md); until they are copied the manifest link
 * 404s harmlessly and registration fails silently.
 */
function isTopLevel(): boolean {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

let pwaSetupDone = false;

export function setupPwa(): void {
  if (pwaSetupDone || !isTopLevel()) return;
  pwaSetupDone = true;
  const { protocol, hostname } = window.location;
  if (protocol !== "https:" && hostname !== "localhost" && hostname !== "127.0.0.1") return;

  const head = document.head;
  const addLink = (rel: string, href: string) => {
    if (head.querySelector(`link[rel="${rel}"]`)) return;
    const link = document.createElement("link");
    link.rel = rel;
    link.href = href;
    head.appendChild(link);
  };
  const addMeta = (name: string, content: string) => {
    if (head.querySelector(`meta[name="${name}"]`)) return;
    const meta = document.createElement("meta");
    meta.name = name;
    meta.content = content;
    head.appendChild(meta);
  };

  // Relative URLs: the standalone build is served from a subpath
  // (GitHub Pages project site), so scope/start_url must follow
  // the page, not the domain root.
  addLink("manifest", "./manifest.webmanifest");
  addLink("apple-touch-icon", "./icon-192.png");
  addMeta("theme-color", "#000000");
  // iOS home-screen launch: standalone, no Safari chrome.
  addMeta("apple-mobile-web-app-capable", "yes");
  addMeta("apple-mobile-web-app-status-bar-style", "black-translucent");
  addMeta("apple-mobile-web-app-title", "戦国アクション");

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // No sw.js next to the page (files not copied yet) or the
      // browser refused: the game runs as a plain web page.
    });
  }
}

/**
 * Trial fullscreen toggle (Fullscreen API). A browser tab cannot
 * hide its address bar on request; fullscreen is the only way,
 * it needs this user gesture, and support/behaviour varies by
 * device and browser — hence 試行 in the label. Rendered only
 * top-level with fullscreen available, so the space WebView
 * never shows it. Exit paths: this button again (title screen /
 * pause menu), Esc on PC, the browser's back gesture on phones.
 */
export function FullscreenButton({ className }: { className: string }) {
  const [available] = useState(
    () => isTopLevel() && typeof document !== "undefined" && document.fullscreenEnabled,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!available) return;
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    onChange();
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [available]);

  if (!available) return null;

  const toggle = async () => {
    setFailed(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setFailed(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-label={isFullscreen ? "全画面表示を解除する" : "全画面表示にする（試行。アドレスバーを隠します）"}
        className={className}
      >
        {isFullscreen ? "⛶ 全画面を解除" : "⛶ 全画面表示（試行）"}
      </button>
      {failed && (
        <span aria-live="polite" className="text-xs font-semibold text-[#ffb3a0]">
          このブラウザでは全画面表示にできませんでした
        </span>
      )}
    </>
  );
}
