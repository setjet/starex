import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { createSignal } from "solid-js";
import { errorText } from "./api";
import { t } from "./i18n";

export type UpdateStatus = "idle" | "checking" | "upToDate" | "available" | "downloading" | "installing" | "error";

const [appVersion, setAppVersion] = createSignal("");
const [status, setStatus] = createSignal<UpdateStatus>("idle");
const [available, setAvailable] = createSignal<Update | null>(null);
const [progress, setProgress] = createSignal(0);
const [error, setError] = createSignal("");
const [lastChecked, setLastChecked] = createSignal<number | null>(null);
const [downloaded, setDownloaded] = createSignal(false);

const [simulated, setSimulated] = createSignal<{ fail: boolean } | null>(null);

export const updater = { appVersion, status, available, progress, error, lastChecked, downloaded, simulated };

export async function loadVersion() {
  try {
    setAppVersion(await getVersion());
  } catch {
    setAppVersion("dev");
  }
}

export async function checkForUpdates(manual = false, download = false) {
  if (status() === "checking" || status() === "downloading" || status() === "installing") return;
  setStatus("checking");
  setError("");
  try {
    const update = await check();
    setLastChecked(Date.now());
    setAvailable(update);
    setDownloaded(false);
    setStatus(update ? "available" : "upToDate");
    if (update && download) void downloadUpdate();
  } catch (e) {
    setStatus(manual ? "error" : "idle");
    setError(errorText(e));
  }
}

export async function downloadUpdate(options: { report?: boolean } = {}): Promise<boolean> {
  const update = available();
  if (!update) return false;
  if (downloaded()) return true;
  if (status() === "downloading" || status() === "installing") return false;
  const test = simulated();
  if (test) return options.report ? simulateDownload(test.fail) : false;
  setError("");
  setStatus("downloading");
  setProgress(0);
  let total = 0;
  let received = 0;
  try {
    await update.download((event) => {
      if (event.event === "Started") total = event.data.contentLength ?? 0;
      if (event.event === "Progress") {
        received += event.data.chunkLength;
        if (total > 0) setProgress(Math.min(1, received / total));
      }
    });
    setDownloaded(true);
    setStatus("available");
    return true;
  } catch (e) {
    if (options.report) {
      setStatus("error");
      setError(errorText(e));
    } else {
      setStatus("available");
    }
    return false;
  }
}

export async function installUpdate() {
  const update = available();
  if (!update) return;
  if (!downloaded() && !(await downloadUpdate({ report: true }))) return;
  setStatus("installing");
  try {
    if (simulated()) await new Promise((resolve) => setTimeout(resolve, 1500));
    else await update.install();
    await relaunch();
  } catch (e) {
    setStatus("error");
    setError(errorText(e));
  }
}

export function simulateUpdate(options: { ready?: boolean; fail?: boolean } = {}) {
  setSimulated({ fail: options.fail ?? false });
  setAvailable({ version: nextVersion(appVersion()), body: "" } as Update);
  setDownloaded(options.ready ?? false);
  setError("");
  setProgress(0);
  setStatus("available");
}

export function clearSimulatedUpdate() {
  if (!simulated()) return;
  setSimulated(null);
  setAvailable(null);
  setDownloaded(false);
  setError("");
  setStatus("idle");
}

async function simulateDownload(fail: boolean): Promise<boolean> {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  setError("");
  setStatus("downloading");
  setProgress(0);
  for (let step = 1; step <= 40; step++) {
    await wait(100);
    setProgress(step / 40);
    if (fail && step === 16) {
      setStatus("error");
      setError(t("update.testFailed"));
      return false;
    }
  }
  setDownloaded(true);
  setStatus("available");
  return true;
}

function nextVersion(version: string) {
  const parts = version.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "0.0.1";
  return `${parts[0]}.${parts[1]}.${(parts[2] ?? 0) + 1}`;
}
