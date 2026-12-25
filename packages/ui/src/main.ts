import { hasAndroidFnosTitlebar } from "./utils/host-layout";
import { createApp } from "vue";
import App from "./App.vue";
import router from "./router";
import "./styles.css";
import "./settings.css";
import "./theme.css";
import "./typography.css";
import {initializeTheme} from "./composables/useTheme";
import {initializeKeyboardViewport} from "./composables/useKeyboardViewport";

initializeTheme();
initializeKeyboardViewport();

// Set before mounting so topbar and sticky offsets agree on the first frame.
if (hasAndroidFnosTitlebar(navigator.userAgent)) {
  document.documentElement.dataset.fnosNativeTopbar = 'true';
}

createApp(App).use(router).mount("#app");
