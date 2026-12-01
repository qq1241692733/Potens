"use client";

/**
 * webauto/BrowserConnectionPanel.tsx — the BrowserSkill connection surface,
 * mirroring WeKnora's 工具箱→浏览器连接 page: connection state pill, paired
 * devices, pairing flow (one-use link, 5-minute TTL), extension install
 * guidance, connection-mode settings (local / remote) with daemon restart,
 * and the capabilities + usage sections. Polls every 5s while visible.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  MousePointerClick,
  Camera,
  FileText,
  FormInput,
  Layers,
  Link2,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button, cn, ConfirmDialog, FORM_INPUT_CLASS, InlineAlert, Select, StatusChip } from "@/shared/ui";
import {
  getBrowserConnection,
  pairBrowserConnection,
  restartBrowserDaemon,
  revokeBrowserConnection,
  updateBrowserSettings,
} from "@/lib/webauto-api";
import type {
  BrowserConnectionSettings,
  BrowserConnectionStatus,
} from "@/lib/webauto-api";

const POLL_INTERVAL_MS = 5000;

/**
 * The public (W)WS address this deployment would expose for remote pairing:
 * same host the panel is served from, under ``/bsk/extension``. Seeding the
 * field with it means "apply" works behind a normal TLS reverse proxy without
 * the operator having to guess the shape of the URL — an example.com
 * placeholder reads as a filled value and fails validation with a confusing
 * "requires the public WebSocket URL" banner.
 */
function defaultPublicUrl(): string {
  if (typeof window === "undefined") return "";
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}/bsk/extension`;
}

function sameSettings(a: BrowserConnectionSettings | null, b: BrowserConnectionSettings | null): boolean {
  if (!a || !b) return true;
  return (
    a.mode === b.mode &&
    (a.public_url ?? "") === (b.public_url ?? "") &&
    (a.listen ?? "") === (b.listen ?? "") &&
    (a.tls_cert ?? "") === (b.tls_cert ?? "") &&
    (a.tls_key ?? "") === (b.tls_key ?? "")
  );
}

const CAPABILITIES: Array<{ icon: typeof Globe; labelKey: string; fallback: string }> = [
  { icon: Link2, labelKey: "webauto.browser.cap.openPage", fallback: "Open pages and follow links" },
  { icon: FileText, labelKey: "webauto.browser.cap.readPage", fallback: "Read page content and structure" },
  { icon: MousePointerClick, labelKey: "webauto.browser.cap.clickPage", fallback: "Click and interact with elements" },
  { icon: FormInput, labelKey: "webauto.browser.cap.fillPage", fallback: "Fill forms and submit" },
  { icon: Camera, labelKey: "webauto.browser.cap.captureScreenshot", fallback: "Capture screenshots" },
  { icon: Layers, labelKey: "webauto.browser.cap.listTabs", fallback: "Manage tabs and windows" },
];

export function BrowserConnectionPanel() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<BrowserConnectionStatus | null>(null);  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pairing, setPairing] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);
  const [actionError, setActionError] = useState("");
  const [settingsDraft, setSettingsDraft] = useState<BrowserConnectionSettings | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const aliveRef = useRef(true);
  // True while the user has unsaved edits in the mode form. Until then the
  // form follows the server, so a tab opened before someone else changed the
  // settings can't silently overwrite them with stale values.
  const draftDirtyRef = useRef(false);
  const editDraft = (patch: Partial<BrowserConnectionSettings>) => {
    draftDirtyRef.current = true;
    setSettingsDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const refresh = useCallback(async () => {
    try {
      const next = await getBrowserConnection();
      if (!aliveRef.current) return;
      setStatus(next);
      setLoadError("");
      // Seed the public URL the first time remote mode is opened, so the
      // field shows the address this panel is actually served from instead
      // of an example.com placeholder that looks filled but saves as empty.
      const seeded: BrowserConnectionSettings = { ...next.settings };
      if (seeded.mode === "remote") {
        if (!(seeded.public_url ?? "").trim()) seeded.public_url = defaultPublicUrl();
        // In a container the host reverse proxy can only reach a non-loopback
        // listener; bsk then insists on TLS. On a desktop install the
        // loopback default is correct, so only seed the container case.
        if (!(seeded.listen ?? "").trim() && next.runtime?.container) {
          seeded.listen = "0.0.0.0";
        }
      }
      setSettingsDraft((prev) => (draftDirtyRef.current && prev ? prev : seeded));
    } catch (err) {
      if (aliveRef.current) {
        setLoadError(err instanceof Error ? err.message : String(err));
      }
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, POLL_INTERVAL_MS);
    return () => {
      aliveRef.current = false;
      clearInterval(timer);
    };
  }, [refresh]);

  const doPair = async () => {
    setBusy(true);
    setActionError("");
    try {
      const { pairing_link } = await pairBrowserConnection();
      setPairing(pairing_link);
      setCopied(false);
      setCopyFallback(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const pairingInputRef = useRef<HTMLInputElement>(null);

  const copyPairing = async () => {
    if (!pairing) {
      await doPair();
      return;
    }
    setCopied(false);
    setCopyFallback(false);
    // navigator.clipboard only exists in secure contexts (https / localhost);
    // a deployment opened as http://<ip>:3782 has none, so fall back to the
    // legacy selection copy instead of silently leaving the clipboard stale.
    try {
      if (window.isSecureContext && navigator.clipboard) {
        await navigator.clipboard.writeText(pairing);
        setCopied(true);
        return;
      }
    } catch {
      /* fall through to the selection copy */
    }
    const input = pairingInputRef.current;
    let ok = false;
    if (input) {
      input.focus();
      input.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
    }
    if (ok) setCopied(true);
    else setCopyFallback(true);
  };

  const doRevoke = async () => {
    setBusy(true);
    setActionError("");
    try {
      await revokeBrowserConnection({ all: true });
      setPairing("");
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const applySettings = async () => {
    if (!settingsDraft) return;
    setBusy(true);
    setActionError("");
    try {
      await updateBrowserSettings(settingsDraft);
      draftDirtyRef.current = false;
      // Any link generated before the restart belongs to the previous daemon
      // (and, in local mode, to the wrong endpoint entirely) — drop it so the
      // next copy produces a link that matches the mode just applied.
      setPairing("");
      setCopied(false);
      await restartBrowserDaemon();
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!status && !loadError) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("Loading", { defaultValue: "Loading…" })}
      </div>
    );
  }

  const state = status?.state ?? "not_paired";
  const daemon = status?.daemon ?? { running: false };
  const devices = status?.devices ?? [];
  const isRemote = (settingsDraft?.mode ?? "local") === "remote";
  // Remote pairing is only meaningful once the daemon has actually restarted
  // in server mode: a link generated before that points at 127.0.0.1 and the
  // extension follows it back to "this machine", which is exactly the loop
  // this panel used to let people walk into.
  const draftUnapplied = !sameSettings(settingsDraft, status?.settings ?? null);
  const publicUrl = (settingsDraft?.public_url ?? "").trim().replace(/\/+$/, "");
  const pairBlockedReason: "" | "apply" | "url" = !isRemote
    ? ""
    : draftUnapplied
      ? "apply"
      : !publicUrl
        ? "url"
        : "";
  // Our own Potens Bridge build. The public stores ship the upstream extension,
  // which may speak a different protocol major than this daemon — pointing at
  // the packaged zip keeps the two in lockstep.
  const extensionPackage = status?.extension_package ?? {
    url: "/extensions/potens-bridge-chrome.zip",
    filename: "potens-bridge-chrome.zip",
    version: status?.min_extension_version ?? "0.5.0",
    cli_version: "0.5.0",
    protocol: "1.9",
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {/* Connection card */}
      <div className="space-y-4 rounded-lg border border-border p-4">
        <div className="flex items-center gap-3">
          <Globe className="h-6 w-6 text-primary" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{t("webauto.browser.productName", { defaultValue: "BrowserSkill" })}</span>
              {daemon.version && (
                <code className="rounded bg-muted px-1.5 py-0.5 text-[10px]">v{daemon.version}</code>
              )}
              <a
                href="https://github.com/Tencent/BrowserSkill"
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t("webauto.browser.githubLink", { defaultValue: "GitHub" })}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("webauto.browser.productDescription", {
                defaultValue:
                  "Let agents use your real, logged-in browser: read pages, fill forms, and operate web apps — locally or paired remotely.",
              })}
            </p>
          </div>
          <StatusChip
            tone={state === "connected" ? "success" : state === "offline" ? "warning" : "neutral"}
          >
            <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-current" />
            {state === "connected"
              ? t("webauto.browser.connected", { defaultValue: "Connected" })
              : state === "offline"
                ? t("webauto.browser.offline", { defaultValue: "Offline" })
                : t("webauto.browser.notPaired", { defaultValue: "Not paired" })}
          </StatusChip>
        </div>

        {(loadError || actionError) && (
          <ConnectionErrorAlert message={actionError || loadError || ""} />
        )}

        {!status?.enabled && (
          <InlineAlert tone="warning">
            {t("webauto.browser.unavailable", {
              defaultValue:
                "BrowserSkill CLI (bsk) is not installed on this host. Install the CLI and the browser extension to enable browser connection.",
            })}
          </InlineAlert>
        )}

        {/* Paired devices */}
        {devices.length > 0 && (
          <section className="space-y-2">
            <h4 className="text-sm font-medium">
              {t("webauto.browser.devices", { defaultValue: "Paired browsers" })}
            </h4>
            {devices.map((device, index) => (
              <div
                key={String(device.device_id ?? device.id ?? index)}
                className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
                <span className="min-w-0 flex-1 truncate">
                  {String(
                    device.label ||
                      (device.browser_id
                        ? `${String(device.kind ?? "browser")} · ${String(device.browser_id).slice(0, 8)}`
                        : device.device_id || device.id || `device ${index + 1}`),
                  )}
                </span>
                {(device.activated_at ?? device.last_seen_at) != null && (
                  <span className="text-xs text-muted-foreground">
                    {t("webauto.browser.lastSeen", { defaultValue: "Last seen" })}{" "}
                    {new Date(
                      typeof (device.activated_at ?? device.last_seen_at) === "number"
                        ? ((device.activated_at ?? device.last_seen_at) as number) * 1000
                        : String(device.activated_at ?? device.last_seen_at),
                    ).toLocaleString()}
                  </span>
                )}
              </div>
            ))}
            <div className="flex gap-2">
              {isRemote && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={doPair}>
                  {t("webauto.browser.replaceDevice", { defaultValue: "Replace device" })}
                </Button>
              )}
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                icon={<Unplug className="h-3.5 w-3.5" />}
                onClick={() => setConfirmRevoke(true)}
              >
                {t("webauto.browser.revoke", { defaultValue: "Revoke" })}
              </Button>
            </div>
          </section>
        )}

        {/* Setup steps */}
        <section className="space-y-3">
          <h4 className="text-sm font-medium">
            {t("webauto.browser.setupTitle", { defaultValue: "Connect a browser" })}
          </h4>
          <ol className="space-y-3 text-sm">
            <li className="space-y-1.5">
              <p className="font-medium">
                1. {t("webauto.browser.step1Title", { defaultValue: "Install the extension" })}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  {t("webauto.browser.extensionMinVersion", {
                    defaultValue: "(v{{version}}+)",
                    version: status?.min_extension_version ?? "0.5.0",
                  })}
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={extensionPackage.url}
                  download={extensionPackage.filename}
                  className="inline-flex"
                >
                  <Button size="sm" icon={<Download className="h-3.5 w-3.5" />}>
                    {t("webauto.browser.downloadExtension", {
                      defaultValue: "Download extension (zip)",
                    })}
                  </Button>
                </a>
                <span className="text-xs text-muted-foreground">
                  {t("webauto.browser.downloadPackageMeta", {
                    defaultValue: "v{{version}} · {{size}}",
                    version: extensionPackage.version,
                    size: "1.2 MB",
                  })}
                </span>
              </div>
              <ol className="ml-1 list-[lower-alpha] space-y-1 pl-4 text-xs text-muted-foreground">
                <li>
                  {t("webauto.browser.installStep1", {
                    defaultValue:
                      "Unzip into a fixed folder and keep it there — the browser loads the extension from that path, so moving or deleting it breaks the install.",
                  })}
                </li>
                <li>
                  {t("webauto.browser.installStep2", {
                    defaultValue:
                      "Open chrome://extensions (Edge: edge://extensions), then turn on Developer mode in the top right.",
                  })}
                </li>
                <li>
                  {t("webauto.browser.installStep3", {
                    defaultValue: "Click Load unpacked and pick the folder you just unzipped.",
                  })}
                </li>
                <li>
                  {t("webauto.browser.installStep4", {
                    defaultValue:
                      "Click the extension icon and switch the connection on — in local mode it connects to this daemon directly.",
                  })}
                </li>
              </ol>
              <p className="text-xs text-muted-foreground">
                {t("webauto.browser.versionPairHint", {
                  defaultValue:
                    "This package targets bsk CLI {{cli}} / protocol {{protocol}}. If the extension reports an outdated service, run bsk update and restart the daemon.",
                  cli: extensionPackage.cli_version,
                  protocol: extensionPackage.protocol,
                })}
              </p>
            </li>
            {isRemote && (
              <li className="space-y-1.5">
                <p className="font-medium">
                  2. {t("webauto.browser.pairBrowser", { defaultValue: "Pair the browser" })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("webauto.browser.pairHint", {
                    defaultValue:
                      "Copy the one-use pairing link (valid for 5 minutes), paste it into the extension's connection settings (remote connection), and save.",
                  })}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    disabled={busy || !status?.enabled || !!pairBlockedReason}
                    icon={
                      busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )
                    }
                    onClick={copyPairing}
                  >
                    {copied
                      ? t("webauto.browser.copyAgain", { defaultValue: "Copy again" })
                      : pairing
                        ? t("webauto.browser.copyPairing", { defaultValue: "Copy pairing link" })
                        : t("webauto.browser.generatePairing", { defaultValue: "Generate pairing link" })}
                  </Button>
                  {pairing && (
                    <span
                      className={cn(
                        "text-xs",
                        copyFallback
                          ? "text-amber-600 dark:text-amber-400"
                          : copied
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-muted-foreground",
                      )}
                    >
                      {copyFallback
                        ? t("webauto.browser.copyBlocked", {
                            defaultValue:
                              "The browser blocked automatic copy — click the link below, press Ctrl+C, then paste it into the extension.",
                          })
                        : copied
                          ? t("webauto.browser.copiedPairing", {
                              defaultValue: "Copied — paste it into the extension within 5 minutes.",
                            })
                          : t("webauto.browser.pairingReady", {
                              defaultValue: "Link ready — valid for 5 minutes.",
                            })}
                    </span>
                  )}
                </div>
                {pairBlockedReason && (
                  <InlineAlert tone="warning">
                    {pairBlockedReason === "apply"
                      ? t("webauto.browser.pairNeedsApply", {
                          defaultValue:
                            "远程模式已修改但还没生效：先点右侧「应用并重启 daemon」，再复制配对链接——否则链接仍指向本机。",
                        })
                      : t("webauto.browser.pairNeedsUrl", {
                          defaultValue:
                            "先填写公开的 (W)WS 地址（一般是本站域名 + /bsk/extension），再复制配对链接。",
                        })}
                  </InlineAlert>
                )}
                {(copyFallback || pairing) && (
                  <input
                    ref={pairingInputRef}
                    readOnly
                    className={cn(FORM_INPUT_CLASS, "font-mono text-xs")}
                    value={pairing}
                    onFocus={(e) => e.target.select()}
                    aria-label={t("webauto.browser.manualCopy", { defaultValue: "Copy manually" })}
                  />
                )}
              </li>
            )}
            {!isRemote && (
              <li className="text-xs text-muted-foreground">
                {t("webauto.browser.localModeHint", {
                  defaultValue:
                    "Local mode: open your browser on this machine and enable the extension — it connects to the local daemon directly, no pairing needed. Switch to remote mode below to pair a browser from another machine.",
                })}
              </li>
            )}
          </ol>
        </section>

        {/* Capabilities */}
        <section>
          <h4 className="mb-2 text-sm font-medium">
            {t("webauto.browser.capabilitiesTitle", { defaultValue: "What agents can do" })}
          </h4>
          <ul className="grid grid-cols-1 gap-1.5 text-xs text-muted-foreground sm:grid-cols-2">
            {CAPABILITIES.map((cap) => (
              <li key={cap.labelKey} className="flex items-center gap-1.5">
                <cap.icon className="h-3.5 w-3.5 shrink-0" />
                {t(cap.labelKey, { defaultValue: cap.fallback })}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Side: mode settings + daemon */}
      <div className="space-y-4">
        <div className="space-y-3 rounded-lg border border-border p-4">
          <h4 className="text-sm font-medium">
            {t("webauto.browser.modeTitle", { defaultValue: "Connection mode" })}
          </h4>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("webauto.browser.mode", { defaultValue: "Mode" })}
            </label>
            <Select
              aria-label={t("webauto.browser.mode", { defaultValue: "Mode" })}
              className="w-full"
              value={settingsDraft?.mode ?? "local"}
              disabled={busy}
              onChange={(v) =>
                editDraft({ mode: v as BrowserConnectionSettings["mode"] })
              }
              options={[
                {
                  value: "local",
                  label: t("webauto.browser.modeLocal", { defaultValue: "Local (this machine's browser)" }),
                },
                {
                  value: "remote",
                  label: t("webauto.browser.modeRemote", { defaultValue: "Remote (pair browsers over the network)" }),
                },
              ]}
            />
          </div>
          {isRemote && (
            <>
              <div>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <label className="block text-xs font-medium text-muted-foreground">
                    {t("webauto.browser.publicUrl", { defaultValue: "Public WebSocket URL" })}
                  </label>
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() => editDraft({ public_url: defaultPublicUrl() })}
                  >
                    {t("webauto.browser.useThisOrigin", { defaultValue: "用当前地址" })}
                  </button>
                </div>
                <input
                  className={cn(FORM_INPUT_CLASS, "font-mono text-xs")}
                  placeholder="wss://<your-domain>/bsk/extension"
                  value={settingsDraft?.public_url ?? ""}
                  onChange={(e) =>
                    editDraft({ public_url: e.target.value })
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("webauto.browser.publicUrlHint", {
                    defaultValue:
                      "写进配对链接。反代需把该路径的 WebSocket 转发到 daemon（Upgrade / Connection 头不能丢）。",
                  })}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {t("webauto.browser.listen", { defaultValue: "监听地址" })}
                </label>
                <input
                  className={cn(FORM_INPUT_CLASS, "font-mono text-xs")}
                  placeholder="127.0.0.1"
                  value={settingsDraft?.listen ?? ""}
                  onChange={(e) => editDraft({ listen: e.target.value })}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("webauto.browser.listenHint", {
                    defaultValue:
                      "容器部署填 0.0.0.0（非回环监听必须配 TLS，证书在容器内的路径填在下面）；本机部署保持 127.0.0.1。",
                  })}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    {t("webauto.browser.tlsCert", { defaultValue: "TLS cert" })}
                  </label>
                  <input
                    className={cn(FORM_INPUT_CLASS, "font-mono text-xs")}
                    value={settingsDraft?.tls_cert ?? ""}
                    onChange={(e) =>
                      editDraft({ tls_cert: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    {t("webauto.browser.tlsKey", { defaultValue: "TLS key" })}
                  </label>
                  <input
                    className={cn(FORM_INPUT_CLASS, "font-mono text-xs")}
                    value={settingsDraft?.tls_key ?? ""}
                    onChange={(e) =>
                      editDraft({ tls_key: e.target.value })
                    }
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("webauto.browser.tlsHint", {
                  defaultValue:
                    "Non-loopback listen requires TLS. Leave both empty when the daemon listens on loopback behind a TLS-terminating proxy.",
                })}
              </p>
            </>
          )}
          <Button
            size="sm"
            disabled={busy || !settingsDraft}
            icon={
              busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )
            }
            onClick={applySettings}
          >
            {t("webauto.browser.applyRestart", { defaultValue: "Apply & restart daemon" })}
          </Button>

          {/* Daemon status */}
          <div className="rounded-md bg-muted/40 p-2.5 text-xs text-muted-foreground">
            {daemon.running ? (
              <>
                {t("webauto.browser.daemonRunning", {
                  defaultValue: "Daemon running",
                })}
                {daemon.version ? ` · v${daemon.version}` : ""}
                {daemon.pid ? ` · pid ${daemon.pid}` : ""}
                {typeof daemon.browsers_connected === "number"
                  ? ` · ${t("webauto.browser.browsersConnected", {
                      defaultValue: "{{count}} browser(s)",
                      count: daemon.browsers_connected,
                    })}`
                  : ""}
              </>
            ) : (
              t("webauto.browser.daemonStopped", {
                defaultValue: "Daemon not running — apply & restart to start it.",
              })
            )}
          </div>
        </div>

        {/* Usage */}
        <div className="rounded-lg border border-border p-4">
          <h4 className="mb-2 text-sm font-medium">
            {t("webauto.browser.usageTitle", { defaultValue: "How to use" })}
          </h4>
          <ol className="list-decimal space-y-1.5 pl-4 text-xs text-muted-foreground">
            <li>{t("webauto.browser.usageStep1", { defaultValue: "Install the extension and connect it (local: direct; remote: paste the pairing link)." })}</li>
            <li>{t("webauto.browser.usageStep2", { defaultValue: "In chat, toggle on \"Local browser\" in the composer before sending." })}</li>
            <li>{t("webauto.browser.usageStep3", { defaultValue: "Ask the agent to read or operate a page — it works in your browser with your login state." })}</li>
            <li>{t("webauto.browser.usageStep4", { defaultValue: "Use Web Automation to record explorations and generate Playwright scripts from them." })}</li>
          </ol>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRevoke}
        title={t("webauto.browser.revokeConfirmTitle", { defaultValue: "Revoke all paired browsers?" })}
        tone="danger"
        confirmLabel={t("webauto.browser.revoke", { defaultValue: "Revoke" })}
        cancelLabel={t("Cancel", { defaultValue: "Cancel" })}
        onConfirm={() => {
          setConfirmRevoke(false);
          void doRevoke();
        }}
        onCancel={() => setConfirmRevoke(false)}
      >
        {t("webauto.browser.revokeConfirm", {
          defaultValue:
            "This revokes every device grant and outstanding pairing link. Browsers must pair again to reconnect.",
        })}
      </ConfirmDialog>
    </div>
  );
}

/**
 * Daemon/bridge errors can be long, multi-line and jargon-heavy (bsk's own
 * guidance is several sentences). Show the headline in place and keep the
 * full text one click away instead of dumping it into the card.
 */
function ConnectionErrorAlert({ message }: { message: string }) {
  const { t } = useTranslation();
  const hintIndex = message.search(/hint:/i);
  let headline = hintIndex >= 0 ? message.slice(0, hintIndex).trim() : message.trim();
  let detail =
    hintIndex >= 0
      ? message
          .slice(hintIndex)
          .replace(/^\s*hint:\s*/i, "")
          .trim()
      : "";
  if (!detail && headline.length > 200) {
    detail = headline;
    headline = `${headline.slice(0, 200)}…`;
  }
  return (
    <InlineAlert tone="danger">
      <span className="break-words">{headline}</span>
      {detail ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-medium">
            {t("webauto.browser.errorDetail", { defaultValue: "Troubleshooting details" })}
          </summary>
          <p className="mt-1 whitespace-pre-wrap break-words text-xs opacity-90">{detail}</p>
        </details>
      ) : null}
    </InlineAlert>
  );
}
