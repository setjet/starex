import { store } from "./store";
import { updater } from "./updater";
import { t } from "./i18n";

export const versionLabel = () => (store.testBuild ? t("version.testBuild", { n: store.testBuild }) : updater.appVersion());
