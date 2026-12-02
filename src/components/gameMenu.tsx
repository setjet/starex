import {
  AppWindow,
  Eye,
  EyeOff,
  FolderOpen,
  FolderOutput,
  Globe,
  Image,
  Link,
  Monitor,
  ScanSearch,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  WifiOff,
} from "./icons";
import { api } from "../lib/api";
import {
  copyLaunchLink,
  createShortcut,
  fetchArtwork,
  patchGame,
  setDialog,
  isStoreGame,
  setOffline,
  store,
  verify,
} from "../lib/store";
import type { Game } from "../lib/types";
import type { MenuItem } from "./ui/Menu";
import { t } from "../lib/i18n";

export function gameMenuItems(g: Game): MenuItem[] {
  const own = !isStoreGame(g);
  return [
    {
      label: t("menu.properties"),
      icon: <SlidersHorizontal />,
      onSelect: () => setDialog({ type: "properties", id: g.id }),
    },
    {
      label: t("menu.openFolder"),
      icon: <FolderOpen />,
      onSelect: () => void api.reveal(g.id, "folder"),
    },
    ...(own
      ? [
          {
            label: t("menu.checkFiles"),
            icon: <ShieldCheck />,
            disabled: !!store.tasks[g.id],
            onSelect: () => void verify(g.id, "quick"),
          },
          {
            label: t("menu.move"),
            icon: <FolderOutput />,
            disabled: !!store.tasks[g.id] || !!store.running[g.id],
            onSelect: () => setDialog({ type: "move", id: g.id }),
          },
        ]
      : []),
    {
      separatorBefore: true,
      label: g.favorite ? t("menu.unfavorite") : t("menu.favorite"),
      icon: <Star />,
      onSelect: () => void patchGame(g.id, { favorite: !g.favorite }),
    },
    {
      label: g.hidden ? t("menu.show") : t("menu.hide"),
      icon: g.hidden ? <Eye /> : <EyeOff />,
      onSelect: () => void patchGame(g.id, { hidden: !g.hidden }),
    },
    {
      label: t("menu.changeArtwork"),
      icon: <Image />,
      onSelect: () => setDialog({ type: "properties", id: g.id, tab: "artwork" }),
    },
    {
      label: t("menu.findArtwork"),
      icon: <Sparkles />,
      disabled: !store.settings.steamgriddbKey,
      onSelect: () => void fetchArtwork(g.id, false),
    },
    ...(own
      ? [
          {
            label: t("menu.showExe"),
            icon: <ScanSearch />,
            onSelect: () => void api.reveal(g.id, "executable"),
          },
        ]
      : []),
    ...(store.hostOs === "macos"
      ? []
      : [
          {
            label: t("menu.desktopShortcut"),
            icon: <Monitor />,
            separatorBefore: true,
            onSelect: () => void createShortcut(g.id, "desktop"),
          },
          {
            label: store.hostOs === "linux" ? t("menu.applications") : t("menu.startMenu"),
            icon: <AppWindow />,
            onSelect: () => void createShortcut(g.id, "startMenu"),
          },
        ]),
    {
      label: t("menu.copyLink"),
      icon: <Link />,
      separatorBefore: store.hostOs === "macos",
      onSelect: () => void copyLaunchLink(g.id),
    },
    ...(store.hostOs === "windows" && own
      ? [
          {
            label: g.offline ? t("menu.allowOnline") : t("menu.blockOnline"),
            icon: g.offline ? <Globe /> : <WifiOff />,
            separatorBefore: true,
            onSelect: () => void setOffline(g.id, !g.offline),
          },
        ]
      : []),
    {
      label: t("menu.remove"),
      icon: <Trash2 />,
      danger: true,
      separatorBefore: true,
      onSelect: () => setDialog({ type: "remove", id: g.id }),
    },
  ];
}
