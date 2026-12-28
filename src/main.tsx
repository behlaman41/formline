import "./fonts.css";
import "./base.css";
// Eager stylesheet order matches the single-bundle cascade so lazy JS chunks
// can never flip equal-specificity rules across screens.
import "./account/account.css";
import "./push/push.css";
import "./app.css";
import "./notes.css";
import "./workout/swap.css";
import "./setup.css";
import "./workout/set-log.css";
import "./workout.css";
import "./ui/press.css";
import "./ui/controls.css";
import "./ui/slider.css";
import "./ui/shell.css";
import "./ui/modal.css";
import { createRoot } from "react-dom/client";
import App from "./App";
import { watchInstall } from "./app/install";
import { register } from "./register";
import { watchPress } from "./ui/press";

watchInstall();
watchPress();
createRoot(document.getElementById("root")!).render(<App />);
register();
