import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { FilePlus2, Loader2, Moon, RefreshCw, Settings, Sun } from "lucide-react";
import "./styles.css";
import type {
  AddTagDialog,
  AppState,
  ConflictResolveResult,
  FileConflict,
  LibraryImportMode,
  LibraryInfo,
  ModelConfigState,
  Paper,
  PaperAttachment,
  PaperContextMenu,
  PaperStatusSummary,
  PartitionBatchScope,
  PartitionBatchStatus,
  PartitionSuggestion,
  RemoveAttachmentDialog,
  RemovePaperDialog,
  SettingsTab,
  SortMode,
  TagItem,
  TagSuggestion,
  Toast,
  UserPreferences
} from "./types";
import { api, isFileConflict } from "./api/client";
import {
  isPaperDraftEqual,
  loadPreferences,
  mergeDraftWithServer,
  paperSearchHaystack,
  resolveTheme,
  savePreferences,
  splitTextList,
  tagMatchesQuery
} from "./utils";

document.documentElement.dataset.theme = resolveTheme(loadPreferences().theme);
import { DetailPane } from "./components/PaperDetails";
import { Sidebar } from "./components/Sidebar";
import { PaperList } from "./components/PaperList";
import { SettingsModal } from "./components/SettingsModal";
import { Dialogs } from "./components/Dialogs";

type ErrorBoundaryState = {
  error: Error | null;
};

const emptyState: AppState = {
  papers: [],
  tags: [],
  config: { version: 2, active_profile_id: null, profiles: [] },
  library: { path: "", import_mode: "move" },
  counts: { all: 0, unclassified: 0, failed: 0, pending_suggestions: 0 }
};

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="app-error">
          <div>
            <p className="eyebrow">Local Paper Index</p>
            <h1>界面加载出错</h1>
            <p>前端组件渲染时遇到异常。请刷新页面；如果仍然出现，把下面这行错误发给我即可。</p>
            <code>{this.state.error.message}</code>
            <button className="primary-button" onClick={() => window.location.reload()}>
              <RefreshCw size={16} />
              刷新页面
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function isPaper(value: ConflictResolveResult): value is Paper {
  return typeof value === "object" && value !== null && "id" in value && "file_path" in value;
}

function App() {
  const [preferences, setPreferences] = useState<UserPreferences>(() => loadPreferences());
  const [state, setState] = useState<AppState>(emptyState);
  const [activeTag, setActiveTag] = useState<string>("");
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [sortOrder, setSortOrder] = useState<SortMode>(() => loadPreferences().defaultSort);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stashedDrafts, setStashedDrafts] = useState<Record<string, { draft: Paper; base: Paper }>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("model_configs");
  const [savedConfig, setSavedConfig] = useState<ModelConfigState>(emptyState.config);
  const configInitialized = useRef(false);
  const [topicTagQuery, setTopicTagQuery] = useState("");
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [partitionBatchStatus, setPartitionBatchStatus] = useState<PartitionBatchStatus | null>(null);
  const [partitionBatchScope, setPartitionBatchScope] = useState<PartitionBatchScope>("all");
  const [libraryMigrating, setLibraryMigrating] = useState(false);
  const [librarySaving, setLibrarySaving] = useState(false);
  const [showTitleTranslation, setShowTitleTranslation] = useState(() => loadPreferences().defaultShowTitleTranslation);
  const [recentTagPick, setRecentTagPick] = useState<{ paperId: string; tagId: string; mode: "select" | "unselect" } | null>(null);
  const [paperContextMenu, setPaperContextMenu] = useState<PaperContextMenu | null>(null);
  const [addTagDialog, setAddTagDialog] = useState<AddTagDialog | null>(null);
  const [removePaperDialog, setRemovePaperDialog] = useState<RemovePaperDialog | null>(null);
  const [removeAttachmentDialog, setRemoveAttachmentDialog] = useState<RemoveAttachmentDialog | null>(null);
  const [tagSubmitting, setTagSubmitting] = useState(false);
  const [paperRemoving, setPaperRemoving] = useState(false);
  const [attachmentRemoving, setAttachmentRemoving] = useState(false);
  const [removePaperError, setRemovePaperError] = useState<string | null>(null);
  const [removeAttachmentError, setRemoveAttachmentError] = useState<string | null>(null);
  const [fileConflict, setFileConflict] = useState<FileConflict | null>(null);

  const selectedPaper = useMemo(
    () => state.papers.find((paper) => paper.id === selectedId) ?? state.papers[0] ?? null,
    [selectedId, state.papers]
  );

  const dirtyPaperIds = useMemo(
    () => new Set(Object.keys(stashedDrafts)),
    [stashedDrafts]
  );

  const draftPaper = useMemo(() => {
    if (!selectedPaper) return null;
    const entry = stashedDrafts[selectedPaper.id];
    if (!entry) return selectedPaper;
    return mergeDraftWithServer(entry.draft, entry.base, selectedPaper).draft;
  }, [selectedPaper, stashedDrafts]);

  const isPaperDirty = Boolean(selectedPaper && stashedDrafts[selectedPaper.id]);

  useEffect(() => {
    setStashedDrafts((current) => {
      const entries = Object.entries(current);
      if (entries.length === 0) return current;
      const byId = new Map(state.papers.map((paper) => [paper.id, paper]));
      let changed = false;
      const next: Record<string, { draft: Paper; base: Paper }> = {};
      for (const [paperId, entry] of entries) {
        const serverPaper = byId.get(paperId);
        if (!serverPaper) {
          next[paperId] = entry;
          continue;
        }
        const merged = mergeDraftWithServer(entry.draft, entry.base, serverPaper);
        if (merged.dirty) {
          if (merged.draft !== entry.draft || merged.base !== entry.base) changed = true;
          next[paperId] = { draft: merged.draft, base: merged.base };
        } else {
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [state.papers]);

  useEffect(() => {
    if (dirtyPaperIds.size === 0) return;
    function warnOnClose(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warnOnClose);
    return () => window.removeEventListener("beforeunload", warnOnClose);
  }, [dirtyPaperIds.size]);

  const handleDraftChange = useCallback((nextPaper: Paper) => {
    setStashedDrafts((current) => {
      const existing = current[nextPaper.id];
      const serverPaper = state.papers.find((paper) => paper.id === nextPaper.id);
      const base = existing?.base ?? serverPaper ?? nextPaper;
      if (isPaperDraftEqual(nextPaper, base)) {
        if (!existing) return current;
        const next = { ...current };
        delete next[nextPaper.id];
        return next;
      }
      return { ...current, [nextPaper.id]: { draft: nextPaper, base } };
    });
  }, [state.papers]);

  const yearTags = useMemo(() => state.tags.filter((tag) => tag.kind === "year"), [state.tags]);
  const topicTags = useMemo(() => state.tags.filter((tag) => tag.kind === "topic"), [state.tags]);
  const visibleTopicTags = useMemo(
    () => topicTags.filter((tag) => tagMatchesQuery(tag, topicTagQuery)),
    [topicTags, topicTagQuery]
  );

  const searchablePapers = useMemo(
    () => state.papers.map((paper) => ({ paper, haystack: paperSearchHaystack(paper) })),
    [state.papers]
  );

  const filteredPapers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return state.papers;
    return searchablePapers.filter((entry) => entry.haystack.includes(needle)).map((entry) => entry.paper);
  }, [query, state.papers, searchablePapers]);

  const showToast = useCallback((text: string, type: Toast["type"] = "info") => {
    setToast({ text, type });
  }, []);

  const load = useCallback(async (tag = activeTag, sort = sortOrder, tagIds = selectedTagIds) => {
    const params = new URLSearchParams();
    if (tag) params.set("tag_id", tag);
    for (const tagId of tagIds) params.append("tag_ids", tagId);
    params.set("sort", sort);
    const data = await api<AppState>(`/api/state?${params}`);
    setState(data);
    if (!configInitialized.current) {
      configInitialized.current = true;
      setSavedConfig(data.config);
    }
    setSelectedId((currentSelectedId) => {
      if (currentSelectedId && !data.papers.some((paper) => paper.id === currentSelectedId)) {
        return data.papers[0]?.id ?? null;
      }
      return currentSelectedId;
    });
  }, [activeTag, sortOrder, selectedTagIds]);

  const applySavedModelConfig = useCallback((next: ModelConfigState) => {
    setSavedConfig(next);
    setState((current) => ({ ...current, config: next }));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = toast.type === "error" ? 6000 : 2600;
    const timer = window.setTimeout(() => setToast(null), timeout);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const confirmDiscardIfDirty = useCallback(() => {
    if (!isPaperDirty || preferences.autoStashDrafts) return true;
    const confirmed = window.confirm("当前文献详情有尚未保存的更改，确定放弃这些更改并切换吗？");
    if (confirmed && selectedPaper) {
      setStashedDrafts((current) => {
        if (!current[selectedPaper.id]) return current;
        const next = { ...current };
        delete next[selectedPaper.id];
        return next;
      });
    }
    return confirmed;
  }, [isPaperDirty, preferences.autoStashDrafts, selectedPaper]);

  const selectPaper = useCallback((paperId: string) => {
    if (paperId === selectedPaper?.id) return;
    if (!confirmDiscardIfDirty()) return;
    setSelectedId(paperId);
  }, [selectedPaper?.id, confirmDiscardIfDirty]);

  const chooseSort = useCallback(async (nextSort: SortMode) => {
    setSortOrder(nextSort);
    setSelectedId(null);
    await load(activeTag, nextSort, selectedTagIds);
  }, [activeTag, selectedTagIds, load]);

  const updatePreferences = useCallback((next: UserPreferences) => {
    setPreferences((prev) => {
      if (next.defaultSort !== prev.defaultSort) {
        void chooseSort(next.defaultSort);
      }
      if (next.defaultShowTitleTranslation !== prev.defaultShowTitleTranslation) {
        setShowTitleTranslation(next.defaultShowTitleTranslation);
      }
      return next;
    });
    savePreferences(next);
  }, [chooseSort]);

  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">(() => resolveTheme(preferences.theme));

  useEffect(() => {
    const apply = () => {
      const next = resolveTheme(preferences.theme);
      document.documentElement.dataset.theme = next;
      setResolvedTheme(next);
    };
    apply();
    if (preferences.theme !== "system" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => apply();
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [preferences.theme]);

  const toggleQuickTheme = useCallback(() => {
    const nextTheme = resolvedTheme === "dark" ? "light" : "dark";
    updatePreferences({ ...preferences, theme: nextTheme });
  }, [resolvedTheme, preferences, updatePreferences]);

  useEffect(() => {
    load().catch((error) => showToast(error.message, "error"));
  }, []);

  useEffect(() => {
    if (!showConfig || settingsTab !== "partitions" || partitionBatchStatus?.status !== "running") return;
    const timer = window.setTimeout(() => {
      api<PartitionBatchStatus>("/api/partitions/lookup-all/status")
        .then(async (status) => {
          setPartitionBatchStatus(status);
          if (status.status !== "running") {
            await load().catch((error) => showToast(error.message, "error"));
          }
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "读取补查状态失败", "error"));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [showConfig, settingsTab, partitionBatchStatus, load, showToast]);

  useEffect(() => {
    const pendingPapers = state.papers.filter((paper) => ["pending", "processing"].includes(paper.status));
    if (pendingPapers.length === 0) return;

    const timer = window.setInterval(() => {
      const params = new URLSearchParams();
      for (const paper of pendingPapers) params.append("ids", paper.id);
      api<PaperStatusSummary[]>(`/api/papers/status?${params}`)
        .then((summaries) => {
          const changed = summaries.some((summary) => {
            const current = pendingPapers.find((paper) => paper.id === summary.id);
            return current && (current.status !== summary.status || current.updated_at !== summary.updated_at);
          });
          if (changed || summaries.length !== pendingPapers.length) {
            load().catch(() => undefined);
          }
        })
        .catch(() => {
          load().catch(() => undefined);
        });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [state.papers, load]);

  const dialogLockRef = useRef({ showConfig, tagSubmitting, paperRemoving, attachmentRemoving });
  dialogLockRef.current = { showConfig, tagSubmitting, paperRemoving, attachmentRemoving };

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const locks = dialogLockRef.current;
      if (locks.showConfig) return;
      setPaperContextMenu(null);
      if (!locks.tagSubmitting) setAddTagDialog(null);
      if (!locks.paperRemoving) setRemovePaperDialog(null);
      if (!locks.attachmentRemoving) setRemoveAttachmentDialog(null);
      setFileConflict(null);
    }
    function closeOnOutsideClick(event: MouseEvent) {
      if (event.target instanceof Element && !event.target.closest(".paper-context-menu")) {
        setPaperContextMenu(null);
      }
    }
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("mousedown", closeOnOutsideClick);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("mousedown", closeOnOutsideClick);
    };
  }, []);

  const applyPaper = useCallback((nextPaper: Paper) => {
    setState((current) => ({
      ...current,
      papers: current.papers.map((paper) => (paper.id === nextPaper.id ? nextPaper : paper))
    }));
    setSelectedId(nextPaper.id);
  }, []);

  const savePaper = useCallback(async (paper: Paper) => {
    try {
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: paper.title,
          title_zh: paper.title_zh,
          abstract: paper.abstract,
          notes: paper.notes,
          authors: paper.authors,
          affiliations: paper.affiliations,
          publication_date: paper.publication_date,
          doi_url: paper.doi_url,
          journal_name: paper.journal_name
        })
      });
      setStashedDrafts((current) => {
        if (!current[nextPaper.id]) return current;
        const next = { ...current };
        delete next[nextPaper.id];
        return next;
      });
      applyPaper(nextPaper);
      showToast("文献信息已保存", "success");
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "保存失败", "error");
    }
  }, [applyPaper, load, showToast]);

  const shortcutContextRef = useRef({
    showConfig,
    addTagDialog,
    removePaperDialog,
    removeAttachmentDialog,
    fileConflict,
    draftPaper,
    filteredPapers,
    selectedPaper,
    savePaper,
    selectPaper,
    showToast
  });
  shortcutContextRef.current = {
    showConfig,
    addTagDialog,
    removePaperDialog,
    removeAttachmentDialog,
    fileConflict,
    draftPaper,
    filteredPapers,
    selectedPaper,
    savePaper,
    selectPaper,
    showToast
  };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const ctx = shortcutContextRef.current;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (event.repeat || ctx.showConfig) return;
        if (!ctx.draftPaper) {
          ctx.showToast("当前没有可保存的文献", "info");
          return;
        }
        ctx.savePaper(ctx.draftPaper).catch(() => undefined);
        return;
      }

      if (ctx.showConfig || ctx.addTagDialog || ctx.removePaperDialog || ctx.removeAttachmentDialog || ctx.fileConflict) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const target = event.target;
      if (target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (ctx.filteredPapers.length === 0) return;

      event.preventDefault();
      const currentIndex = ctx.filteredPapers.findIndex((paper) => paper.id === ctx.selectedPaper?.id);
      const nextIndex = event.key === "ArrowDown"
        ? Math.min(ctx.filteredPapers.length - 1, currentIndex < 0 ? 0 : currentIndex + 1)
        : Math.max(0, currentIndex < 0 ? 0 : currentIndex - 1);
      const nextPaper = ctx.filteredPapers[nextIndex];
      if (nextPaper) ctx.selectPaper(nextPaper.id);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function showConflictIfNeeded(error: unknown): boolean {
    if (!isFileConflict(error)) return false;
    setFileConflict(error.body);
    return true;
  }

  const selectFiles = useCallback(async () => {
    setBusy(true);
    showToast("正在等待文件选择...");
    try {
      const result = await api<{ added: string[]; skipped: string[] }>("/api/papers/select", { method: "POST" });
      showToast(`新增 ${result.added.length} 篇，跳过重复 ${result.skipped.length} 篇`, "success");
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "导入失败", "error");
    } finally {
      setBusy(false);
    }
  }, [load, showToast]);

  const openPaper = useCallback(async (paper: Paper) => {
    try {
      const result = await api<{ status: string; message?: string }>(`/api/papers/${paper.id}/open`, { method: "POST" });
      showToast(result.message ?? "已请求打开 PDF，请查看任务栏。", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "打开失败", "error");
    }
  }, [showToast]);

  const openDoi = useCallback((paper: Paper) => {
    if (!paper.doi_url) {
      showToast("暂无 DOI 来源", "info");
      return;
    }
    window.open(paper.doi_url, "_blank", "noopener,noreferrer");
  }, [showToast]);

  const openFolder = useCallback(async (paper: Paper) => {
    try {
      const result = await api<{ status: string; message?: string }>(`/api/papers/${paper.id}/open-folder`, { method: "POST" });
      showToast(result.message ?? "已打开 PDF 所在文件夹。", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "打开文件夹失败", "error");
    }
  }, [showToast]);

  const relinkFile = useCallback(async (paper: Paper) => {
    try {
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}/relink-file`, { method: "POST" });
      applyPaper(nextPaper);
      showToast("本地 PDF 链接已更新", "success");
    } catch (error) {
      if (showConflictIfNeeded(error)) return;
      showToast(error instanceof Error ? error.message : "重新链接文件失败", "error");
    }
  }, [applyPaper, showToast]);

  const selectAttachments = useCallback(async (paper: Paper) => {
    try {
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}/attachments/select`, { method: "POST" });
      applyPaper(nextPaper);
      showToast("补充文件已关联", "success");
    } catch (error) {
      if (showConflictIfNeeded(error)) return;
      showToast(error instanceof Error ? error.message : "添加补充文件失败", "error");
    }
  }, [applyPaper, showToast]);

  const openLibraryFolder = useCallback(async () => {
    try {
      const result = await api<{ status: string; message?: string }>("/api/library/open", { method: "POST" });
      showToast(result.message ?? "已打开文件库文件夹。", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "打开文件库失败", "error");
    }
  }, [showToast]);

  const updateLibraryImportMode = useCallback(async (importMode: LibraryImportMode) => {
    if (librarySaving || state.library.import_mode === importMode) return;
    setLibrarySaving(true);
    try {
      const updated = await api<LibraryInfo>("/api/library", {
        method: "PUT",
        body: JSON.stringify({ import_mode: importMode })
      });
      setState((current) => ({ ...current, library: updated }));
      showToast(
        importMode === "copy"
          ? "已设为复制入库：原位置文件将保留副本。"
          : "已设为剪切入库：文件将直接移入文件库。",
        "success"
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "保存入库方式失败", "error");
    } finally {
      setLibrarySaving(false);
    }
  }, [librarySaving, state.library.import_mode, showToast]);

  const migrateLibrary = useCallback(async () => {
    if (libraryMigrating) return;
    setLibraryMigrating(true);
    try {
      const result = await api<{
        status: string;
        migrated?: number;
        already_in_library?: number;
        skipped_missing?: number;
        failed?: number;
        message?: string;
      }>("/api/library/migrate", { method: "POST" });
      showToast(
        `${result.message ?? "整理完成"}：迁入 ${result.migrated ?? 0} 个，已在库 ${result.already_in_library ?? 0} 个`,
        "success"
      );
      await load();
    } catch (error) {
      if (showConflictIfNeeded(error)) return;
      showToast(error instanceof Error ? error.message : "整理文件库失败", "error");
    } finally {
      setLibraryMigrating(false);
    }
  }, [libraryMigrating, load, showToast]);

  async function openConflictFolder(conflict: FileConflict) {
    try {
      const result = await api<{ status: string; message?: string }>(`/api/file-conflicts/${conflict.conflict_id}/open-folder`, { method: "POST" });
      showToast(result.message ?? "已打开同名文件所在文件夹。", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "打开文件夹失败", "error");
    }
  }

  async function resolveFileConflict(conflict: FileConflict, action: "auto_number" | "use_existing" | "cancel") {
    try {
      const result = await api<ConflictResolveResult>(`/api/file-conflicts/${conflict.conflict_id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ action })
      });
      if (isPaper(result)) {
        applyPaper(result);
        showToast(action === "auto_number" ? "已自动编号并更新记录" : "已改为使用已有文件", "success");
      } else {
        showToast(result.message ?? "已取消文件处理", "info");
      }
      setFileConflict(null);
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "处理文件冲突失败", "error");
    }
  }

  const openAttachment = useCallback(async (paper: Paper, attachment: PaperAttachment) => {
    try {
      const result = await api<{ status: string; message?: string }>(
        `/api/papers/${paper.id}/attachments/${attachment.id}/open`,
        { method: "POST" }
      );
      showToast(result.message ?? "已打开补充文件。", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "打开补充文件失败", "error");
    }
  }, [showToast]);

  const openAttachmentFolder = useCallback(async (paper: Paper, attachment: PaperAttachment) => {
    try {
      const result = await api<{ status: string; message?: string }>(
        `/api/papers/${paper.id}/attachments/${attachment.id}/open-folder`,
        { method: "POST" }
      );
      showToast(result.message ?? "已打开补充文件所在文件夹。", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "打开补充文件夹失败", "error");
    }
  }, [showToast]);

  const relinkAttachment = useCallback(async (paper: Paper, attachment: PaperAttachment) => {
    try {
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}/attachments/${attachment.id}/relink`, {
        method: "POST"
      });
      applyPaper(nextPaper);
      showToast("补充文件已重新链接", "success");
    } catch (error) {
      if (showConflictIfNeeded(error)) return;
      showToast(error instanceof Error ? error.message : "重新链接补充文件失败", "error");
    }
  }, [applyPaper, showToast]);

  const openRemoveAttachment = useCallback((paper: Paper, attachment: PaperAttachment) => {
    setPaperContextMenu(null);
    setRemoveAttachmentError(null);
    setRemoveAttachmentDialog({ paper, attachment, deleteLocalFiles: false });
  }, []);

  async function confirmRemoveAttachment() {
    if (!removeAttachmentDialog || attachmentRemoving) return;
    const { paper, attachment, deleteLocalFiles } = removeAttachmentDialog;
    setAttachmentRemoving(true);
    setRemoveAttachmentError(null);
    try {
      const suffix = deleteLocalFiles ? "?delete_local_files=true" : "";
      const nextPaper = await api<Paper>(
        `/api/papers/${paper.id}/attachments/${attachment.id}${suffix}`,
        { method: "DELETE" }
      );
      setRemoveAttachmentDialog(null);
      applyPaper(nextPaper);
      showToast(
        deleteLocalFiles ? "补充文件关联已移除，本地副本已移入回收站" : "补充文件关联已移除，本地文件已保留",
        "success"
      );
    } catch (error) {
      setRemoveAttachmentError(error instanceof Error ? error.message : "移除补充文件失败");
    } finally {
      setAttachmentRemoving(false);
    }
  }

  const reprocess = useCallback(async (paper: Paper) => {
    try {
      await api(`/api/papers/${paper.id}/reprocess`, { method: "POST" });
      showToast("已加入重新提取队列", "success");
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "重新提取失败", "error");
    }
  }, [load, showToast]);

  const openRemovePaper = useCallback((paper: Paper) => {
    setPaperContextMenu(null);
    setRemovePaperError(null);
    setRemovePaperDialog({ paper, deleteLocalFiles: false });
  }, []);

  async function removePaper() {
    if (!removePaperDialog || paperRemoving) return;
    const { paper, deleteLocalFiles } = removePaperDialog;
    setPaperRemoving(true);
    setRemovePaperError(null);
    try {
      const suffix = deleteLocalFiles ? "?delete_local_files=true" : "";
      const result = await api<{ status: string; moved_files: string[]; missing_files: string[] }>(
        `/api/papers/${paper.id}${suffix}`,
        { method: "DELETE" }
      );
      setRemovePaperDialog(null);
      setStashedDrafts((current) => {
        if (!current[paper.id]) return current;
        const next = { ...current };
        delete next[paper.id];
        return next;
      });
      if (deleteLocalFiles) {
        const missing = result.missing_files.length ? `，${result.missing_files.length} 个文件原本缺失` : "";
        showToast(`文献已移除，${result.moved_files.length} 个文件已移入回收站${missing}`, "success");
      } else {
        showToast("已从文献管理器移除，本地文件未删除", "success");
      }
      setSelectedId(null);
      load().catch((error) => showToast(error.message, "error"));
    } catch (error) {
      setRemovePaperError(error instanceof Error ? error.message : "移除失败");
    } finally {
      setPaperRemoving(false);
    }
  }

  const lookupPartition = useCallback(async (paper: Paper) => {
    setAiBusy(`partition:${paper.id}`);
    try {
      const result = await api<{ paper: Paper; matched: boolean; journal_name: string | null }>(
        `/api/papers/${paper.id}/lookup-partition`,
        { method: "POST", body: JSON.stringify({ journal_name: paper.journal_name }) }
      );
      setStashedDrafts((current) => {
        const entry = current[result.paper.id];
        if (!entry) return current;
        const merged = mergeDraftWithServer(entry.draft, entry.base, result.paper);
        const next = { ...current };
        if (merged.dirty) next[result.paper.id] = { draft: merged.draft, base: merged.base };
        else delete next[result.paper.id];
        return next;
      });
      applyPaper(result.paper);
      showToast(
        result.matched ? "期刊分区已更新，候选标签已放入待确认区" : `未匹配到分区${result.journal_name ? `：${result.journal_name}` : "，也未识别到期刊名"}`,
        result.matched ? "success" : "info"
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "期刊分区查询失败", "error");
    } finally {
      setAiBusy(null);
    }
  }, [applyPaper, showToast]);

  const lookupAllPartitions = useCallback(async () => {
    try {
      const status = await api<PartitionBatchStatus>("/api/partitions/lookup-all", {
        method: "POST",
        body: JSON.stringify({ scope: partitionBatchScope })
      });
      setPartitionBatchStatus(status);
      showToast(
        status.scope === "unchecked" ? "已开始补查未查询或上次失败的文献" : "已开始补查全部文献的期刊分区"
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "启动批量补查失败", "error");
    }
  }, [partitionBatchScope, showToast]);

  const cancelPartitionLookup = useCallback(async () => {
    try {
      const status = await api<PartitionBatchStatus>("/api/partitions/lookup-all/cancel", { method: "POST" });
      setPartitionBatchStatus(status);
      if (status.cancel_requested) showToast("当前文献查询结束后将停止补查");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "停止批量补查失败", "error");
    }
  }, [showToast]);

  const translateTitle = useCallback(async (paper: Paper) => {
    if (paper.title_zh && !window.confirm("当前已有标题翻译，是否用 AI 结果覆盖？")) return;
    setAiBusy(`translate:${paper.id}`);
    try {
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}/translate-title`, { method: "POST" });
      setStashedDrafts((current) => {
        const entry = current[nextPaper.id];
        if (!entry) return current;
        const updatedDraft = { ...entry.draft, title_zh: nextPaper.title_zh };
        const updatedBase = { ...entry.base, title_zh: nextPaper.title_zh };
        const next = { ...current };
        if (isPaperDraftEqual(updatedDraft, updatedBase)) delete next[nextPaper.id];
        else next[nextPaper.id] = { draft: updatedDraft, base: updatedBase };
        return next;
      });
      applyPaper(nextPaper);
      showToast("标题翻译已生成", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "标题翻译失败", "error");
    } finally {
      setAiBusy(null);
    }
  }, [applyPaper, showToast]);

  const generateAbstract = useCallback(async (paper: Paper) => {
    if (paper.abstract && !window.confirm("当前已有摘要，是否用 AI 结果覆盖？")) return;
    setAiBusy(`abstract:${paper.id}`);
    try {
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}/generate-abstract`, { method: "POST" });
      setStashedDrafts((current) => {
        const entry = current[nextPaper.id];
        if (!entry) return current;
        const updatedDraft = { ...entry.draft, abstract: nextPaper.abstract };
        const updatedBase = { ...entry.base, abstract: nextPaper.abstract };
        const next = { ...current };
        if (isPaperDraftEqual(updatedDraft, updatedBase)) delete next[nextPaper.id];
        else next[nextPaper.id] = { draft: updatedDraft, base: updatedBase };
        return next;
      });
      applyPaper(nextPaper);
      showToast("摘要已生成", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "摘要生成失败", "error");
    } finally {
      setAiBusy(null);
    }
  }, [applyPaper, showToast]);

  const createTagFromSettings = useCallback(async (name: string, aliases: string[]) => {
    try {
      await api<TagItem>("/api/tags", {
        method: "POST",
        body: JSON.stringify({ name, aliases, description: "" })
      });
      showToast("主题标签已创建", "success");
      await load();
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "创建标签失败", "error");
      return false;
    }
  }, [load, showToast]);

  const updateTagFromSettings = useCallback(async (tagId: string, name: string, aliases: string[], description: string) => {
    try {
      const updated = await api<TagItem>(`/api/tags/${tagId}`, {
        method: "PUT",
        body: JSON.stringify({ name, aliases, description })
      });
      showToast("标签已更新", "success");
      await load();
      return updated;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "标签更新失败", "error");
      return null;
    }
  }, [load, showToast]);

  const removeTagFromSettings = useCallback(async (tag: TagItem) => {
    const confirmed = window.confirm(`移除主题标签会把它从所有文献上解绑，但不会删除任何文献或 PDF。\n\n${tag.name}`);
    if (!confirmed) return false;
    try {
      await api<{ status: string; tag: TagItem }>(`/api/tags/${tag.id}`, { method: "DELETE" });
      const nextActiveTag = activeTag === tag.id ? "" : activeTag;
      if (activeTag === tag.id) setActiveTag("");
      const nextTagIds = selectedTagIds.filter((tagId) => tagId !== tag.id);
      setSelectedTagIds(nextTagIds);
      showToast("主题标签已移除", "success");
      await load(nextActiveTag, sortOrder, nextTagIds);
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "移除标签失败", "error");
      return false;
    }
  }, [activeTag, selectedTagIds, sortOrder, load, showToast]);

  const mergeTagFromSettings = useCallback(async (sourceTag: TagItem, targetTagId: string) => {
    const target = topicTags.find((item) => item.id === targetTagId);
    const targetName = target?.name ?? "目标标签";
    const confirmed = window.confirm(
      `确定将「${sourceTag.name}」合并到「${targetName}」？\n\n原标签的文献关联会自动迁移到目标标签，原名称和别名也会并入目标标签别名。`
    );
    if (!confirmed) return null;
    try {
      const result = await api<{ status: string; merged_tag_id: string; target: TagItem }>(
        `/api/tags/${sourceTag.id}/merge`,
        {
          method: "POST",
          body: JSON.stringify({ target_tag_id: targetTagId })
        }
      );
      const nextActiveTag = activeTag === sourceTag.id ? targetTagId : activeTag;
      if (activeTag === sourceTag.id) setActiveTag(targetTagId);
      const nextTagIds = Array.from(
        new Set(selectedTagIds.map((tagId) => (tagId === sourceTag.id ? targetTagId : tagId)))
      );
      setSelectedTagIds(nextTagIds);
      showToast(`已将「${sourceTag.name}」合并到「${result.target.name}」`, "success");
      await load(nextActiveTag, sortOrder, nextTagIds);
      return result.target;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "合并标签失败", "error");
      return null;
    }
  }, [topicTags, activeTag, selectedTagIds, sortOrder, load, showToast]);

  const pruneUnusedTagsFromSettings = useCallback(async () => {
    try {
      const result = await api<{ status: string; removed_count: number; removed_ids: string[] }>(
        "/api/tags/prune-unused",
        { method: "POST" }
      );
      if (result.removed_count === 0) {
        showToast("当前没有未使用的空标签", "info");
        return 0;
      }
      const removedSet = new Set(result.removed_ids);
      const nextActiveTag = removedSet.has(activeTag) ? "" : activeTag;
      if (removedSet.has(activeTag)) setActiveTag("");
      const nextTagIds = selectedTagIds.filter((tagId) => !removedSet.has(tagId));
      setSelectedTagIds(nextTagIds);
      showToast(`已清理 ${result.removed_count} 个未使用的空标签`, "success");
      await load(nextActiveTag, sortOrder, nextTagIds);
      return result.removed_count;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "清理空标签失败", "error");
      return 0;
    }
  }, [activeTag, selectedTagIds, sortOrder, load, showToast]);

  const openPaperContextMenu = useCallback((event: React.MouseEvent, paper: Paper) => {
    event.preventDefault();
    selectPaper(paper.id);
    setPaperContextMenu({
      paper,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 196)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 250))
    });
  }, [selectPaper]);

  function openAddTagDialog(paper: Paper) {
    setPaperContextMenu(null);
    setAddTagDialog({ paper, name: "", aliases: "" });
  }

  async function submitQuickTag() {
    if (!addTagDialog || tagSubmitting) return;
    const name = addTagDialog.name.trim();
    if (!name) return;
    const paper = state.papers.find((item) => item.id === addTagDialog.paper.id) ?? addTagDialog.paper;
    const currentTopicTags = paper.tags.filter((item) => item.kind === "topic");
    if (currentTopicTags.length >= 5) {
      showToast("这篇文献已有 5 个主题标签，请先移除一个", "error");
      return;
    }
    setTagSubmitting(true);
    try {
      const tag = await api<TagItem>("/api/tags", {
        method: "POST",
        body: JSON.stringify({ name, aliases: splitTextList(addTagDialog.aliases || name), description: "" })
      });
      if (currentTopicTags.some((item) => item.id === tag.id)) {
        showToast("这篇文献已经有关联标签", "info");
        setAddTagDialog(null);
        return;
      }
      setRecentTagPick({ paperId: paper.id, tagId: tag.id, mode: "select" });
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}/tags`, {
        method: "POST",
        body: JSON.stringify({ tag_ids: [tag.id, ...currentTopicTags.map((item) => item.id)] })
      });
      applyPaper(nextPaper);
      setAddTagDialog(null);
      showToast(
        topicTags.some((item) => item.id === tag.id)
          ? "已关联已有标签；如需调整别名，请到标签管理编辑"
          : "标签已创建并关联到文献",
        "success"
      );
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "添加标签失败", "error");
    } finally {
      setTagSubmitting(false);
    }
  }

  const setPaperTags = useCallback(async (paper: Paper, tagId: string) => {
    const currentTopicTags = paper.tags.filter((tag) => tag.kind === "topic");
    const exists = currentTopicTags.some((tag) => tag.id === tagId);
    const tag = topicTags.find((item) => item.id === tagId);
    const next = exists ? currentTopicTags.filter((item) => item.id !== tagId) : tag ? [tag, ...currentTopicTags] : currentTopicTags;
    try {
      setRecentTagPick({ paperId: paper.id, tagId, mode: exists ? "unselect" : "select" });
      const nextPaper = await api<Paper>(`/api/papers/${paper.id}/tags`, {
        method: "POST",
        body: JSON.stringify({ tag_ids: next.map((item) => item.id) })
      });
      applyPaper(nextPaper);
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "更新标签失败", "error");
    }
  }, [topicTags, applyPaper, load, showToast]);

  const handleSuggestion = useCallback(async (suggestion: TagSuggestion, action: "approve" | "reject") => {
    try {
      const next = await api<Paper | { status: string }>(`/api/suggestions/${suggestion.id}/${action}`, { method: "POST" });
      if ("id" in next) applyPaper(next);
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "处理标签建议失败", "error");
    }
  }, [applyPaper, load, showToast]);

  const handleAliasSuggestion = useCallback(async (suggestion: TagSuggestion, targetTagId: string) => {
    try {
      const next = await api<Paper>(`/api/suggestions/${suggestion.id}/alias-to`, {
        method: "POST",
        body: JSON.stringify({ target_tag_id: targetTagId })
      });
      applyPaper(next);
      showToast("已将建议设为别名并关联到当前文献", "success");
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "并入已有标签失败", "error");
    }
  }, [applyPaper, load, showToast]);

  const handlePartitionSuggestion = useCallback(async (suggestion: PartitionSuggestion, action: "approve" | "reject") => {
    try {
      const next = await api<Paper>(`/api/partition-suggestions/${suggestion.id}/${action}`, { method: "POST" });
      applyPaper(next);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "处理分区建议失败", "error");
    }
  }, [applyPaper, showToast]);

  const openSettings = useCallback((tab: SettingsTab = "model_configs") => {
    setSettingsTab(tab);
    setShowConfig(true);
    if (tab === "partitions") {
      api<PartitionBatchStatus>("/api/partitions/lookup-all/status")
        .then(async (status) => {
          setPartitionBatchStatus(status);
          if (status.status !== "running") {
            await load().catch((error) => showToast(error.message, "error"));
          }
        })
        .catch(() => undefined);
    }
  }, [load, showToast]);

  const chooseTag = useCallback(async (tagId: string) => {
    if (!confirmDiscardIfDirty()) return;
    const clearsTopicFilters = tagId === "" || tagId === "unclassified" || tagId === "failed";
    const nextTagIds = clearsTopicFilters ? [] : selectedTagIds;
    setActiveTag(tagId);
    if (clearsTopicFilters) setSelectedTagIds([]);
    setSelectedId(null);
    await load(tagId, sortOrder, nextTagIds);
  }, [confirmDiscardIfDirty, selectedTagIds, sortOrder, load]);

  const toggleTagFilter = useCallback(async (tagId: string) => {
    if (!confirmDiscardIfDirty()) return;
    const nextTagIds = selectedTagIds.includes(tagId)
      ? selectedTagIds.filter((item) => item !== tagId)
      : [...selectedTagIds, tagId];
    setSelectedTagIds(nextTagIds);
    setSelectedId(null);
    await load(activeTag, sortOrder, nextTagIds);
  }, [confirmDiscardIfDirty, selectedTagIds, activeTag, sortOrder, load]);

  const clearTagFilters = useCallback(async () => {
    if (!confirmDiscardIfDirty()) return;
    setSelectedTagIds([]);
    setSelectedId(null);
    await load(activeTag, sortOrder, []);
  }, [confirmDiscardIfDirty, activeTag, sortOrder, load]);

  const handleToggleTitleTranslation = useCallback(() => {
    setShowTitleTranslation((value) => !value);
  }, []);

  const handleRefresh = useCallback(() => {
    load().catch((error) => showToast(error.message, "error"));
  }, [load, showToast]);

  const handleDiscardDraft = useCallback(() => {
    if (!selectedPaper) return;
    setStashedDrafts((current) => {
      if (!current[selectedPaper.id]) return current;
      const next = { ...current };
      delete next[selectedPaper.id];
      return next;
    });
  }, [selectedPaper]);

  const handleOpenModelSettings = useCallback(() => {
    openSettings("model_configs");
  }, [openSettings]);

  const activeProfileName = savedConfig.profiles.find((p) => p.id === savedConfig.active_profile_id)?.name ?? null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark" aria-hidden="true">L</div>
          <div>
            <p className="eyebrow">Local Paper Index</p>
            <h1>科研文献管理器</h1>
          </div>
        </div>
        <div className="toolbar">
          <button
            type="button"
            className="model-chip-button"
            onClick={() => openSettings("model_configs")}
            title="打开模型配置"
          >
            <span className={`model-status-light${activeProfileName ? " is-active" : ""}`} />
            <span>{activeProfileName ? activeProfileName : "未配置模型"}</span>
          </button>
          <button
            type="button"
            className="ghost-button theme-toggle-button"
            onClick={toggleQuickTheme}
            title={resolvedTheme === "dark" ? "切换为浅色模式" : "切换为深色模式"}
            aria-label={resolvedTheme === "dark" ? "切换为浅色模式" : "切换为深色模式"}
          >
            {resolvedTheme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            type="button"
            className="ghost-button settings-trigger"
            onClick={() => openSettings("general")}
            title="偏好设置"
            aria-label="偏好设置"
          >
            <Settings size={16} />
            <span>设置</span>
          </button>
          <button type="button" className="primary-button" onClick={selectFiles} disabled={busy}>
            {busy ? <Loader2 className="spin" size={16} /> : <FilePlus2 size={16} />}
            导入 PDF
          </button>
        </div>
      </header>

      {toast && (
        <div className={`message ${toast.type}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}

      <main className="workspace">
        <Sidebar
          activeTag={activeTag}
          selectedTagIds={selectedTagIds}
          counts={state.counts}
          topicTagQuery={topicTagQuery}
          onTopicTagQueryChange={setTopicTagQuery}
          visibleTopicTags={visibleTopicTags}
          yearTags={yearTags}
          onChooseTag={chooseTag}
          onToggleTagFilter={toggleTagFilter}
          onClearTagFilters={clearTagFilters}
        />

        <PaperList
          papers={filteredPapers}
          selectedPaper={selectedPaper}
          query={query}
          onQueryChange={setQuery}
          showTitleTranslation={showTitleTranslation}
          onToggleTitleTranslation={handleToggleTitleTranslation}
          sortOrder={sortOrder}
          onChooseSort={chooseSort}
          onRefresh={handleRefresh}
          hasActiveFilter={Boolean(activeTag || selectedTagIds.length > 0 || query.trim())}
          hasActiveModel={Boolean(activeProfileName)}
          compactDensity={preferences.compactListDensity}
          dirtyPaperIds={dirtyPaperIds}
          onSelectPaper={selectPaper}
          onOpenPaper={openPaper}
          onContextMenu={openPaperContextMenu}
          onOpenModelSettings={handleOpenModelSettings}
          onImportPapers={selectFiles}
        />

        <DetailPane
          paper={draftPaper}
          dirty={isPaperDirty}
          tags={topicTags}
          libraryImportMode={state.library.import_mode}
          aiBusy={aiBusy}
          onChange={handleDraftChange}
          onSave={savePaper}
          onDiscardDraft={handleDiscardDraft}
          onOpenPaper={openPaper}
          onOpenDoi={openDoi}
          onReprocess={reprocess}
          onDelete={openRemovePaper}
          onTranslateTitle={translateTitle}
          onGenerateAbstract={generateAbstract}
          onLookupPartition={lookupPartition}
          onRelinkFile={relinkFile}
          onOpenFolder={openFolder}
          onSelectAttachments={selectAttachments}
          onOpenAttachment={openAttachment}
          onOpenAttachmentFolder={openAttachmentFolder}
          onRelinkAttachment={relinkAttachment}
          onRequestRemoveAttachment={openRemoveAttachment}
          onSetTag={setPaperTags}
          onSuggestion={handleSuggestion}
          onAliasSuggestion={handleAliasSuggestion}
          onPartitionSuggestion={handlePartitionSuggestion}
          recentTagAction={recentTagPick && draftPaper && recentTagPick.paperId === draftPaper.id ? recentTagPick : null}
        />
      </main>

      <Dialogs
        paperContextMenu={paperContextMenu}
        onOpenPaper={(paper) => {
          setPaperContextMenu(null);
          void openPaper(paper);
        }}
        onOpenFolder={(paper) => {
          setPaperContextMenu(null);
          void openFolder(paper);
        }}
        onSelectAttachments={(paper) => {
          setPaperContextMenu(null);
          void selectAttachments(paper);
        }}
        onReprocessPaper={(paper) => {
          setPaperContextMenu(null);
          void reprocess(paper);
        }}
        onOpenAddTagDialog={openAddTagDialog}
        onOpenRemovePaper={openRemovePaper}
        addTagDialog={addTagDialog}
        tagSubmitting={tagSubmitting}
        onChangeAddTagDialog={setAddTagDialog}
        onSubmitQuickTag={submitQuickTag}
        removePaperDialog={removePaperDialog}
        paperRemoving={paperRemoving}
        removePaperError={removePaperError}
        onChangeRemovePaperDialog={setRemovePaperDialog}
        onClearRemovePaperError={() => setRemovePaperError(null)}
        onConfirmRemovePaper={removePaper}
        removeAttachmentDialog={removeAttachmentDialog}
        attachmentRemoving={attachmentRemoving}
        removeAttachmentError={removeAttachmentError}
        onChangeRemoveAttachmentDialog={setRemoveAttachmentDialog}
        onClearRemoveAttachmentError={() => setRemoveAttachmentError(null)}
        onConfirmRemoveAttachment={confirmRemoveAttachment}
        fileConflict={fileConflict}
        onCloseFileConflict={() => setFileConflict(null)}
        onOpenConflictFolder={openConflictFolder}
        onResolveFileConflict={resolveFileConflict}
      />

      <SettingsModal
        open={showConfig}
        settingsTab={settingsTab}
        onSelectTab={openSettings}
        onClose={() => setShowConfig(false)}
        preferences={preferences}
        onUpdatePreferences={updatePreferences}
        savedConfig={savedConfig}
        onSavedConfig={applySavedModelConfig}
        topicTags={topicTags}
        onCreateTag={createTagFromSettings}
        onUpdateTag={updateTagFromSettings}
        onMergeTag={mergeTagFromSettings}
        onPruneUnusedTags={pruneUnusedTagsFromSettings}
        onRemoveTag={removeTagFromSettings}
        partitionBatchScope={partitionBatchScope}
        onChangePartitionBatchScope={setPartitionBatchScope}
        partitionBatchStatus={partitionBatchStatus}
        onLookupAllPartitions={lookupAllPartitions}
        onCancelPartitionLookup={cancelPartitionLookup}
        libraryPath={state.library.path}
        libraryImportMode={state.library.import_mode}
        librarySaving={librarySaving}
        libraryMigrating={libraryMigrating}
        onChangeLibraryImportMode={updateLibraryImportMode}
        onOpenLibraryFolder={openLibraryFolder}
        onMigrateLibrary={migrateLibrary}
        onNotice={showToast}
      />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
