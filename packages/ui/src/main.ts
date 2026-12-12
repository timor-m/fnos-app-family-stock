import { createApp } from "vue";
import App from "./App.vue";
import router from "./router";
import "./styles.css";
import "./settings.css";
import "./theme.css";
import "./typography.css";
import {initializeTheme} from "./composables/useTheme";

initializeTheme();

createApp(App).use(router).mount("#app");
