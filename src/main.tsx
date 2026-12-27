import "@fontsource-variable/manrope";
import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "./base.css";
import { createRoot } from "react-dom/client";
import App from "./App";
import { watchInstall } from "./app/install";
import { register } from "./register";

watchInstall();
createRoot(document.getElementById("root")!).render(<App />);
register();
