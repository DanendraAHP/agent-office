import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { THEMES } from "@claude-office/shared";
import { App, THEME_KEY } from "./App.tsx";
import "./fonts.css";
import "./themes.css";
import "./styles.css";
import "./themeChrome.css";

// Start in the last theme used, so the page doesn't flash Modern before the settings arrive.
const saved = localStorage.getItem(THEME_KEY);
document.documentElement.dataset.theme = THEMES.find((t) => t === saved) ?? "modern";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
