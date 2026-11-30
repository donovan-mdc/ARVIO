// UI font setting. "Inter" is bundled (public/fonts/inter, SIL OFL) and is the
// typeface the Android app ships, so it is the default. SF Pro cannot be
// redistributed under Apple's licence: it loads from font files the user
// places in public/fonts/sf-pro on their own server (or a local install).
export type UiFont = "inter" | "sf-pro" | "system";

export const UI_FONT_OPTIONS: Array<[UiFont, string]> = [
  ["inter", "Inter"],
  ["sf-pro", "SF Pro"],
  ["system", "System"]
];

const FALLBACK = 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
export const UI_FONT_STACKS: Record<UiFont, string> = {
  inter: `"ARVIO Inter", Inter, ${FALLBACK}`,
  "sf-pro": `"ARVIO SF Pro", "SF Pro Text", "SF Pro Display", "SF Pro", -apple-system, BlinkMacSystemFont, "ARVIO Inter", Inter, ${FALLBACK}`,
  system: FALLBACK
};

/** Static weights: Chromium 53 (webOS 4.x) has no variable-font support. */
const SF_WEIGHTS: Array<[number, string]> = [[300, "Light"], [400, "Regular"], [500, "Medium"], [600, "Semibold"], [700, "Bold"], [800, "Heavy"]];
export const SF_PRO_PROBE_URL = "/api/fonts/sf-pro/SF-Pro-Text-Regular.otf";
export const SF_PRO_VARIABLE_URL = "/api/fonts/sf-pro/SF-Pro.ttf";

function sfProFaces() {
  return SF_WEIGHTS.map(([weight, name]) => `@font-face{font-family:"ARVIO SF Pro";font-style:normal;font-weight:${weight};font-display:swap;` +
    `src:local("SF Pro Text ${name}"),local("SFProText-${name}"),url(/api/fonts/sf-pro/SF-Pro-Text-${name}.otf) format("opentype"),` +
    `url(${SF_PRO_VARIABLE_URL}) format("truetype");}`).join("");
}

function ensureStylesheet(id: string, build: () => HTMLElement) {
  if (!document.getElementById(id)) document.head.appendChild(build());
}

/** Applies the chosen UI font to the whole document (portals and dialogs included). */
export function applyUiFont(font: UiFont | undefined) {
  if (typeof document === "undefined") return;
  const choice: UiFont = font && font in UI_FONT_STACKS ? font : "inter";
  if (choice !== "system") {
    ensureStylesheet("arvio-font-inter", () => {
      const link = document.createElement("link");
      link.id = "arvio-font-inter"; link.rel = "stylesheet"; link.href = "/fonts/inter/inter.css";
      return link;
    });
  }
  if (choice === "sf-pro") {
    ensureStylesheet("arvio-font-sf-pro", () => {
      const style = document.createElement("style");
      style.id = "arvio-font-sf-pro"; style.textContent = sfProFaces();
      return style;
    });
  }
  document.documentElement.style.setProperty("--arvio-ui-font", UI_FONT_STACKS[choice]);
  document.documentElement.setAttribute("data-ui-font", choice);
}

/** Whether this server has SF Pro font files (static OTFs or the variable TTF). */
export async function sfProFilesAvailable(): Promise<boolean> {
  for (const url of [SF_PRO_PROBE_URL, SF_PRO_VARIABLE_URL]) {
    try {
      const response = await fetch(url, { method: "HEAD", cache: "no-store" });
      if (response.ok) return true;
    } catch { /* try the next file */ }
  }
  return false;
}
