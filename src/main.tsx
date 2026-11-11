// First, before anything reaches for storage: @agent8/gameserver touches localStorage while its
// module is being evaluated. See storageFallback.ts.
import "./storageFallback";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { GameServerProvider } from "@agent8/gameserver";
import { App } from "./App";
import "@fontsource/black-han-sans";
import "@kfonts/neodgm/index.css";
import "./index.css";
import "./game-screen.css";
import "./polish.css";
import "./duel.css";
import "./content.css";
import "./surfaces.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <GameServerProvider>
      <App />
    </GameServerProvider>
  </StrictMode>,
);
