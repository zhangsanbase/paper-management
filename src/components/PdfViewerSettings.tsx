import { useEffect, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";

import { api } from "../api/client";
import type { PdfViewerState, Toast } from "../types";

type Props = {
  onNotice: (message: string, type?: Toast["type"]) => void;
};

export function PdfViewerSettings({ onNotice }: Props) {
  const [settings, setSettings] = useState<PdfViewerState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    api<PdfViewerState>("/api/pdf-viewer")
      .then((value) => {
        if (mounted) setSettings(value);
      })
      .catch((cause) => {
        if (mounted) setError(cause instanceof Error ? cause.message : "读取 PDF 阅读器设置失败。");
      });
    return () => { mounted = false; };
  }, []);

  async function save(mode: "system" | "custom", executablePath?: string) {
    setBusy(true);
    setError(null);
    try {
      const value = await api<PdfViewerState>("/api/pdf-viewer", {
        method: "PUT",
        body: JSON.stringify({ mode, executable_path: executablePath ?? null })
      });
      setSettings(value);
      onNotice(mode === "custom" ? "已使用自选 PDF 阅读器。" : "已使用系统默认 PDF 阅读器。", "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存 PDF 阅读器设置失败。");
    } finally {
      setBusy(false);
    }
  }

  async function chooseProgram() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ cancelled: boolean; path: string | null }>("/api/pdf-viewer/select", {
        method: "POST"
      });
      if (result.cancelled || !result.path) return;
      const value = await api<PdfViewerState>("/api/pdf-viewer", {
        method: "PUT",
        body: JSON.stringify({ mode: "custom", executable_path: result.path })
      });
      setSettings(value);
      onNotice("已使用自选 PDF 阅读器。", "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "选择 PDF 阅读器失败。");
    } finally {
      setBusy(false);
    }
  }

  if (!settings) {
    return (
      <div className="apple-settings-groups">
        <div className="apple-group">
          <div className="apple-group-card">
            <div className="apple-setting-row">
              <p className="muted">{error ?? "正在读取设置…"}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="apple-settings-groups pdf-viewer-settings">
      <div className="apple-group">
        <div className="apple-group-title">打开方式</div>
        <div className="apple-group-card">
          <label className="apple-setting-row interactive">
            <div className="apple-setting-copy">
              <strong>系统默认程序</strong>
              <span>交由操作系统默认应用打开主 PDF 与 `.pdf` 补充文件；Excel、压缩包等非 PDF 补充文件始终使用系统默认程序打开。</span>
            </div>
            <input
              type="radio"
              name="pdf-viewer-mode"
              className="apple-radio"
              disabled={busy}
              checked={settings.mode === "system"}
              onChange={() => { if (settings.mode !== "system") void save("system"); }}
            />
          </label>
          <label className={`apple-setting-row interactive${!settings.supported ? " disabled" : ""}`}>
            <div className="apple-setting-copy">
              <strong>自选程序</strong>
              <span>
                {settings.supported
                  ? "指定一个可接收 PDF 文件路径作为启动参数的本机可执行程序（.exe）。"
                  : "自选程序目前仅支持 Windows。"}
              </span>
            </div>
            <input
              type="radio"
              name="pdf-viewer-mode"
              className="apple-radio"
              checked={settings.mode === "custom"}
              disabled={busy || !settings.supported}
              onChange={() => {
                if (settings.mode === "custom") return;
                if (settings.selected_available) void save("custom");
                else void chooseProgram();
              }}
            />
          </label>
        </div>
      </div>

      <div className="apple-group">
        <div className="apple-group-title">自定义阅读器路径</div>
        <div className="apple-group-card">
          <div className="apple-setting-row vertical">
            <div className="apple-setting-copy">
              <strong>已选程序</strong>
              <span>当前实际生效：{settings.effective_mode === "custom" ? "自选程序" : "系统默认程序"}。其他非 PDF 补充文件仍由系统默认打开。</span>
            </div>
            <div className="apple-path-action-row">
              <input
                className="apple-path-input"
                value={settings.executable_path ?? "尚未选择"}
                title={settings.executable_path ?? ""}
                readOnly
              />
              <button
                type="button"
                className="ghost-button"
                onClick={() => void chooseProgram()}
                disabled={!settings.supported || busy}
              >
                {busy ? <Loader2 size={15} className="spin" /> : <FolderOpen size={15} />}
                {settings.executable_path ? "更换程序" : "选择程序"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {settings.warning && <p className="settings-inline-status error" role="status">{settings.warning}</p>}
      {error && <p className="settings-inline-status error" role="alert">{error}</p>}
    </div>
  );
}
