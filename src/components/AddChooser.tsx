import { For, type JSX, Show } from "solid-js";
import epicLogo from "../assets/epic-logo.webp";
import steamLogo from "../assets/steam-logo.webp";
import { type Dialog as DialogState, setDialog } from "../lib/store";
import { GithubMark } from "./GithubDialog";
import { ChevronRight, FolderInput } from "./icons";
import { Dialog } from "./ui/Dialog";
import { t } from "../lib/i18n";

interface Choice {
  title: () => string;
  text: () => string;
  mark: JSX.Element;
  logo?: boolean;
  experimental?: boolean;
  open: DialogState;
}

const choices: Choice[] = [
  {
    title: () => "Steam",
    text: () => t("add.steam.text"),
    mark: <img class="add-choice-logo" src={steamLogo} alt="" draggable={false} />,
    logo: true,
    open: { type: "import", store: "steam" },
  },
  {
    title: () => "Epic Games",
    text: () => t("add.epic.text"),
    mark: <img class="add-choice-logo" src={epicLogo} alt="" draggable={false} data-dark />,
    logo: true,
    open: { type: "import", store: "epic" },
  },
  {
    title: () => t("add.folder.title"),
    text: () => t("add.folder.text"),
    mark: <FolderInput />,
    open: { type: "addFolder" },
  },
  {
    title: () => "GitHub",
    text: () => t("add.github.text"),
    mark: <GithubMark class="add-choice-github" />,
    logo: true,
    experimental: true,
    open: { type: "github" },
  },
];

export function AddChooser() {
  return (
    <Dialog
      title={t("add.title")}
      description={t("add.description")}
      onClose={() => setDialog(null)}
      size="md"
    >
      <div class="add-choices">
        <For each={choices}>
          {(choice, i) => (
            <button
              type="button"
              class="add-choice"
              onClick={() => setDialog(choice.open)}
              data-autofocus={i() === 0 || undefined}
            >
              <span class="add-choice-mark" data-logo={choice.logo || undefined} aria-hidden="true">
                {choice.mark}
              </span>
              <span class="add-choice-copy">
                <span class="add-choice-title">
                  {choice.title()}
                  <Show when={choice.experimental}>
                    <span class="badge">{t("add.experimental")}</span>
                  </Show>
                </span>
                <span class="add-choice-text">{choice.text()}</span>
              </span>
              <ChevronRight class="add-choice-arrow" aria-hidden="true" />
            </button>
          )}
        </For>
      </div>
    </Dialog>
  );
}
