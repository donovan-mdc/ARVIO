// Settings > Home and appearance > Look. "liquid-glass" switches on the
// Liquid Glass material defined in app/liquid-glass.css.
export type AppearanceStyle = "standard" | "liquid-glass";

export const APPEARANCE_OPTIONS: Array<[AppearanceStyle, string]> = [
  ["standard", "Standard"],
  ["liquid-glass", "Liquid Glass"]
];

export function applyAppearance(style: AppearanceStyle | undefined) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-appearance", style === "liquid-glass" ? "liquid-glass" : "standard");
}

/**
 * Inline <head> script (ES5): applies the saved Look and Font before first
 * paint, so Liquid Glass or SF Pro never flash in after hydration.
 * Mirrors applyAppearance/applyUiFont; AppShell keeps them current afterwards.
 */
export const APPEARANCE_BOOT_SCRIPT = `(function(){try{var s=JSON.parse(localStorage.getItem("arvio.web.settings")||"{}")||{};` +
  `var d=document.documentElement;d.setAttribute("data-appearance",s.appearanceStyle==="liquid-glass"?"liquid-glass":"standard");` +
  `var f=s.uiFont||"inter";d.setAttribute("data-ui-font",f);` +
  `if(f!=="system"){var l=document.createElement("link");l.id="arvio-font-inter";l.rel="stylesheet";l.href="/fonts/inter/inter.css";document.head.appendChild(l)}` +
  `}catch(e){}})();`;
