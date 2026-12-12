import { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  FileText,
  FolderInput,
  FolderOpen,
  GitMerge,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Trash2,
  X
} from "lucide-react";
import type {
  LibraryImportMode,
  ModelConfigState,
  PartitionBatchScope,
  PartitionBatchStatus,
  SettingsTab,
  SortMode,
  TagItem,
  Toast,
  UserPreferences
} from "../types";
import { aliasSummary, splitTextList, tagMatchesQuery } from "../utils";
import { ModelConfigSettings } from "./ModelConfigSettings";
import { PdfViewerSettings } from "./PdfViewerSettings";

type SettingsModalProps = {
  open: boolean;
  settingsTab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  onClose: () => void;
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => void;
  savedConfig: ModelConfigState;
  onSavedConfig: (next: ModelConfigState) => void;
  topicTags: TagItem[];
  onCreateTag: (name: string, aliases: string[]) => Promise<boolean>;
  onUpdateTag: (tagId: string, name: string, aliases: string[], description: string) => Promise<TagItem | null>;
  onMergeTag: (sourceTag: TagItem, targetTagId: string) => Promise<TagItem | null>;
  onPruneUnusedTags: () => Promise<number>;
  onRemoveTag: (tag: TagItem) => Promise<boolean>;
  partitionBatchScope: PartitionBatchScope;
  onChangePartitionBatchScope: (scope: PartitionBatchScope) => void;
  partitionBatchStatus: PartitionBatchStatus | null;
  onLookupAllPartitions: () => void;
  onCancelPartitionLookup: () => void;
  libraryPath: string;
  libraryImportMode: LibraryImportMode;
  librarySaving: boolean;
  libraryMigrating: boolean;
  onChangeLibraryImportMode: (mode: LibraryImportMode) => void;
  onOpenLibraryFolder: () => void;
  onMigrateLibrary: () => void;
  onNotice: (message: string, type?: Toast["type"]) => void;
};

const TAB_META: Record<SettingsTab, { title: string; subtitle: string }> = {
  general: {
    title: "通用与显示",
    subtitle: "设置列表默认排序、译名显示、卡片密度与编辑保护偏好。"
  },
  model_configs: {
    title: "模型配置",
    subtitle: "管理兼容 OpenAI 的 API 接口与本机 OAuth 订阅账号。"
  },
  tags: {
    title: "标签管理",
    subtitle: "维护研究主题标签、同义词别名与说明，辅助 AI 准确归类。"
  },
  partitions: {
    title: "分区补查",
    subtitle: "批量匹配 2025 中科院分区与 2026 新锐分区信息。"
  },
  pdf_viewer: {
    title: "PDF 阅读器",
    subtitle: "选择打开主文献和 PDF 补充文件时使用的本机应用程序。"
  },
  library: {
    title: "文件库与存储",
    subtitle: "查看本地文献目录，并整理尚未归档的 PDF 与补充文件。"
  }
};

export function SettingsModal({
  open,
  settingsTab,
  onSelectTab,
  onClose,
  preferences,
  onUpdatePreferences,
  savedConfig,
  onSavedConfig,
  topicTags,
  onCreateTag,
  onUpdateTag,
  onMergeTag,
  onPruneUnusedTags,
  onRemoveTag,
  partitionBatchScope,
  onChangePartitionBatchScope,
  partitionBatchStatus,
  onLookupAllPartitions,
  onCancelPartitionLookup,
  libraryPath,
  libraryImportMode,
  librarySaving,
  libraryMigrating,
  onChangeLibraryImportMode,
  onOpenLibraryFolder,
  onMigrateLibrary,
  onNotice
}: SettingsModalProps) {
  const [configDraft, setConfigDraft] = useState<ModelConfigState>(savedConfig);
  const [visitedTabs, setVisitedTabs] = useState<Set<SettingsTab>>(() => new Set([settingsTab]));
  const [newTagName, setNewTagName] = useState("");
  const [newTagAliases, setNewTagAliases] = useState("");
  const [settingsTagQuery, setSettingsTagQuery] = useState("");
  const [settingsTagSort, setSettingsTagSort] = useState<"usage" | "name">("usage");
  const [editingTag, setEditingTag] = useState<TagItem | null>(null);
  const [tagDraft, setTagDraft] = useState({ name: "", aliases: "", description: "" });
  const [mergeTargetId, setMergeTargetId] = useState("");
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setConfigDraft(savedConfig);
      setVisitedTabs(new Set([settingsTab]));
    }
    wasOpen.current = open;
  }, [open, savedConfig, settingsTab]);

  useEffect(() => {
    if (!open) return;
    setVisitedTabs((prev) => {
      if (prev.has(settingsTab)) return prev;
      const next = new Set(prev);
      next.add(settingsTab);
      return next;
    });
  }, [open, settingsTab]);

  const visibleSettingsTags = useMemo(() => {
    const filtered = topicTags.filter((tag) => tagMatchesQuery(tag, settingsTagQuery));
    if (settingsTagSort === "name") {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    }
    return filtered;
  }, [topicTags, settingsTagQuery, settingsTagSort]);

  const unusedTagCount = useMemo(
    () => topicTags.filter((tag) => tag.use_count === 0).length,
    [topicTags]
  );

  const mergeTargets = useMemo(
    () => topicTags.filter((tag) => editingTag && tag.id !== editingTag.id),
    [topicTags, editingTag]
  );

  function resetDrafts() {
    setConfigDraft(savedConfig);
    setNewTagName("");
    setNewTagAliases("");
    setEditingTag(null);
    setTagDraft({ name: "", aliases: "", description: "" });
    setMergeTargetId("");
  }

  function requestClose() {
    const tagDraftChanged = editingTag && (
      tagDraft.name !== editingTag.name ||
      tagDraft.aliases !== editingTag.aliases.join("；") ||
      tagDraft.description !== editingTag.description
    );
    const hasUnsavedTags = Boolean(tagDraftChanged || newTagName.trim() || newTagAliases.trim());
    const hasUnsavedConfig = JSON.stringify(configDraft) !== JSON.stringify(savedConfig);
    if ((hasUnsavedConfig || hasUnsavedTags) && !window.confirm("设置中有尚未保存的更改，放弃这些更改并关闭吗？")) {
      return;
    }
    resetDrafts();
    onClose();
  }

  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!open) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        requestCloseRef.current();
      }
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [open]);

  if (!open) return null;

  async function handleCreateTag() {
    const name = newTagName.trim();
    if (!name) return;
    const aliases = newTagAliases.trim() ? splitTextList(newTagAliases) : [name];
    const ok = await onCreateTag(name, aliases);
    if (ok) {
      setNewTagName("");
      setNewTagAliases("");
    }
  }

  function openTagEditor(tag: TagItem) {
    setEditingTag(tag);
    setMergeTargetId("");
    setTagDraft({
      name: tag.name,
      aliases: tag.aliases.join("；"),
      description: tag.description
    });
  }

  async function handleSaveTagEdit() {
    if (!editingTag) return;
    const updated = await onUpdateTag(
      editingTag.id,
      tagDraft.name.trim(),
      splitTextList(tagDraft.aliases),
      tagDraft.description.trim()
    );
    if (updated) {
      setEditingTag(updated);
      setTagDraft({
        name: updated.name,
        aliases: updated.aliases.join("；"),
        description: updated.description
      });
    }
  }

  async function handleMergeTag() {
    if (!editingTag || !mergeTargetId) return;
    const mergedTarget = await onMergeTag(editingTag, mergeTargetId);
    if (mergedTarget) {
      openTagEditor(mergedTarget);
    }
  }

  async function handleRemoveTag(tag: TagItem) {
    const removed = await onRemoveTag(tag);
    if (removed) {
      setEditingTag(null);
      setMergeTargetId("");
    }
  }

  async function handlePruneUnused() {
    const removedCount = await onPruneUnusedTags();
    if (removedCount > 0 && editingTag && editingTag.use_count === 0) {
      setEditingTag(null);
      setMergeTargetId("");
    }
  }

  const meta = TAB_META[settingsTab];
  const progressPercent = partitionBatchStatus && partitionBatchStatus.total > 0
    ? Math.min(100, Math.round((partitionBatchStatus.processed / partitionBatchStatus.total) * 100))
    : 0;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div className="modal settings-modal mac-settings-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <aside className="settings-sidebar">
          <div className="settings-sidebar-header">
            <h2 id="settings-title">设置</h2>
          </div>
          <nav className="settings-nav" aria-label="设置分类">
            <button
              type="button"
              className={settingsTab === "general" ? "settings-tab active" : "settings-tab"}
              onClick={() => onSelectTab("general")}
            >
              <span className="settings-squircle slate"><SlidersHorizontal size={14} /></span>
              <span>通用与显示</span>
            </button>
            <button
              type="button"
              className={settingsTab === "model_configs" ? "settings-tab active" : "settings-tab"}
              onClick={() => onSelectTab("model_configs")}
            >
              <span className="settings-squircle teal"><Sparkles size={14} /></span>
              <span>模型配置</span>
              <span
                className={`settings-nav-dot${savedConfig.active_profile_id ? " ready" : ""}`}
                title={savedConfig.active_profile_id ? "已启用模型" : "未启用模型"}
              />
            </button>
            <button
              type="button"
              className={settingsTab === "tags" ? "settings-tab active" : "settings-tab"}
              onClick={() => onSelectTab("tags")}
            >
              <span className="settings-squircle amber"><Tags size={14} /></span>
              <span>标签管理</span>
            </button>
            <button
              type="button"
              className={settingsTab === "partitions" ? "settings-tab active" : "settings-tab"}
              onClick={() => onSelectTab("partitions")}
            >
              <span className="settings-squircle indigo"><Award size={14} /></span>
              <span>分区补查</span>
            </button>
            <button
              type="button"
              className={settingsTab === "pdf_viewer" ? "settings-tab active" : "settings-tab"}
              onClick={() => onSelectTab("pdf_viewer")}
            >
              <span className="settings-squircle coral"><FileText size={14} /></span>
              <span>PDF 阅读器</span>
            </button>
            <button
              type="button"
              className={settingsTab === "library" ? "settings-tab active" : "settings-tab"}
              onClick={() => onSelectTab("library")}
            >
              <span className="settings-squircle blue"><FolderOpen size={14} /></span>
              <span>文件库与存储</span>
            </button>
          </nav>
        </aside>

        <section className="settings-content">
          <header className="settings-content-header">
            <div>
              <h3>{meta.title}</h3>
              <p>{meta.subtitle}</p>
            </div>
            <button
              type="button"
              className="ghost-button modal-close-button"
              onClick={requestClose}
              aria-label="关闭设置"
              title="关闭设置 (Esc)"
            >
              <X size={16} />
            </button>
          </header>

          <div className="settings-panel">
            {visitedTabs.has("general") && (
              <div className="settings-tab-panel apple-settings-groups" hidden={settingsTab !== "general"}>
                <div className="apple-group">
                  <div className="apple-group-title">外观主题</div>
                  <div className="apple-group-card">
                    <div className="apple-setting-row">
                      <div className="apple-setting-copy">
                        <strong>界面色彩模式</strong>
                        <span>切换浅色、深色或跟随系统外观，保护长时间阅读时的视觉舒适度。</span>
                      </div>
                      <div className="segmented-control" role="radiogroup" aria-label="界面色彩模式">
                        <button
                          type="button"
                          className={preferences.theme === "light" ? "segmented-item active" : "segmented-item"}
                          onClick={() => onUpdatePreferences({ ...preferences, theme: "light" })}
                        >
                          浅色
                        </button>
                        <button
                          type="button"
                          className={preferences.theme === "dark" ? "segmented-item active" : "segmented-item"}
                          onClick={() => onUpdatePreferences({ ...preferences, theme: "dark" })}
                        >
                          深色
                        </button>
                        <button
                          type="button"
                          className={preferences.theme === "system" ? "segmented-item active" : "segmented-item"}
                          onClick={() => onUpdatePreferences({ ...preferences, theme: "system" })}
                        >
                          跟随系统
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="apple-group">
                  <div className="apple-group-title">列表与阅读体验</div>
                  <div className="apple-group-card">
                    <div className="apple-setting-row">
                      <div className="apple-setting-copy">
                        <strong>默认排序方式</strong>
                        <span>每次打开文献管理器时列表的初始排序规则。</span>
                      </div>
                      <select
                        className="apple-inline-select"
                        value={preferences.defaultSort}
                        onChange={(event) => onUpdatePreferences({
                          ...preferences,
                          defaultSort: event.target.value as SortMode
                        })}
                      >
                        <option value="imported_desc">按导入时间</option>
                        <option value="year_desc">年份新到旧</option>
                        <option value="year_asc">年份旧到新</option>
                      </select>
                    </div>

                    <label className="apple-setting-row interactive">
                      <div className="apple-setting-copy">
                        <strong>默认显示标题译名</strong>
                        <span>在文献列表中同时展示 AI 生成或手动填写的中文题名。</span>
                      </div>
                      <input
                        type="checkbox"
                        className="apple-switch"
                        checked={preferences.defaultShowTitleTranslation}
                        onChange={(event) => onUpdatePreferences({
                          ...preferences,
                          defaultShowTitleTranslation: event.target.checked
                        })}
                      />
                    </label>

                    <label className="apple-setting-row interactive">
                      <div className="apple-setting-copy">
                        <strong>紧凑列表密度</strong>
                        <span>减小卡片间距，在同一屏幕内浏览更多文献条目。</span>
                      </div>
                      <input
                        type="checkbox"
                        className="apple-switch"
                        checked={preferences.compactListDensity}
                        onChange={(event) => onUpdatePreferences({
                          ...preferences,
                          compactListDensity: event.target.checked
                        })}
                      />
                    </label>
                  </div>
                </div>

                <div className="apple-group">
                  <div className="apple-group-title">数据与编辑保护</div>
                  <div className="apple-group-card">
                    <label className="apple-setting-row interactive">
                      <div className="apple-setting-copy">
                        <strong>切换文献时自动暂存未保存修改</strong>
                        <span>开启后切换其他文献或筛选标签时自动保留当前草稿，并在列表中显示圆点提示；关闭则切换前弹窗确认是否放弃修改。</span>
                      </div>
                      <input
                        type="checkbox"
                        className="apple-switch"
                        checked={preferences.autoStashDrafts}
                        onChange={(event) => onUpdatePreferences({
                          ...preferences,
                          autoStashDrafts: event.target.checked
                        })}
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {visitedTabs.has("model_configs") && (
              <div className="settings-tab-panel" hidden={settingsTab !== "model_configs"}>
                <ModelConfigSettings
                  value={configDraft}
                  savedValue={savedConfig}
                  onChange={setConfigDraft}
                  onSaved={(next) => {
                    setConfigDraft(next);
                    onSavedConfig(next);
                  }}
                />
              </div>
            )}

            {visitedTabs.has("tags") && (
              <div className="settings-tab-panel settings-tags-container" hidden={settingsTab !== "tags"}>
                <div className="new-tag settings-new-tag">
                  <input
                    value={newTagName}
                    onChange={(event) => setNewTagName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void handleCreateTag();
                    }}
                    placeholder="新标签名（如 Solid-state electrolyte）"
                  />
                  <input
                    value={newTagAliases}
                    onChange={(event) => setNewTagAliases(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void handleCreateTag();
                    }}
                    placeholder="别名，用分号或逗号分隔"
                  />
                  <button type="button" className="primary-button" onClick={() => void handleCreateTag()} disabled={!newTagName.trim()}>
                    <Plus size={15} />
                    添加
                  </button>
                </div>
                <div className="settings-tag-workspace">
                  <div className="settings-tag-browser">
                    <div className="tag-search settings-tag-search">
                      <Search size={14} />
                      <input
                        value={settingsTagQuery}
                        onChange={(event) => setSettingsTagQuery(event.target.value)}
                        placeholder="检索标签、别名或说明"
                      />
                    </div>
                    <div className="settings-tag-toolbar">
                      <button
                        type="button"
                        className="tag-sort-link"
                        onClick={() => setSettingsTagSort((mode) => (mode === "usage" ? "name" : "usage"))}
                      >
                        排序：{settingsTagSort === "usage" ? "使用次数" : "名称 A–Z"}
                      </button>
                      {unusedTagCount > 0 && (
                        <button type="button" className="sidebar-clear-link" onClick={() => void handlePruneUnused()}>
                          清理空标签 ({unusedTagCount})
                        </button>
                      )}
                    </div>
                    <div className="settings-tag-list">
                      {visibleSettingsTags.map((tag) => (
                        <button
                          type="button"
                          key={tag.id}
                          className={editingTag?.id === tag.id ? "settings-tag active" : "settings-tag"}
                          onClick={() => openTagEditor(tag)}
                        >
                          <span>
                            <strong>{tag.name}</strong>
                            {aliasSummary(tag) && <em>{aliasSummary(tag)}</em>}
                          </span>
                          <b>{tag.use_count}</b>
                        </button>
                      ))}
                      {visibleSettingsTags.length === 0 && <p className="muted mini">没有匹配的主题标签。</p>}
                    </div>
                  </div>
                  <div className="settings-tag-editor">
                    {editingTag ? (
                      <div className="tag-editor-panel">
                        <label>
                          标签名
                          <input
                            value={tagDraft.name}
                            onChange={(event) => setTagDraft({ ...tagDraft, name: event.target.value })}
                          />
                        </label>
                        <label>
                          别名
                          <textarea
                            value={tagDraft.aliases}
                            onChange={(event) => setTagDraft({ ...tagDraft, aliases: event.target.value })}
                            rows={2}
                            placeholder="用分号或逗号分隔"
                          />
                          <span className="help-text">别名用于同义词归并，不会作为单独标签显示。</span>
                        </label>
                        <label>
                          说明
                          <textarea
                            value={tagDraft.description}
                            onChange={(event) => setTagDraft({ ...tagDraft, description: event.target.value })}
                            rows={3}
                            placeholder="可选，帮助 AI 更精准地判断该标签的适用范围"
                          />
                        </label>
                        <div className="modal-actions">
                          <button type="button" className="danger-button" onClick={() => void handleRemoveTag(editingTag)}>
                            <Trash2 size={15} />
                            移除标签
                          </button>
                          <button type="button" className="primary-button" onClick={() => void handleSaveTagEdit()}>
                            <Save size={15} />
                            保存标签
                          </button>
                        </div>
                        {mergeTargets.length > 0 && (
                          <div className="tag-merge-box">
                            <span className="tag-merge-label">合并到已有标签</span>
                            <div className="tag-merge-row">
                              <select
                                value={mergeTargetId}
                                onChange={(event) => setMergeTargetId(event.target.value)}
                                aria-label="选择合并目标标签"
                              >
                                <option value="">选择目标标签…</option>
                                {mergeTargets.map((target) => (
                                  <option key={target.id} value={target.id}>
                                    {target.name} ({target.use_count})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="ghost-button"
                                disabled={!mergeTargetId}
                                onClick={() => void handleMergeTag()}
                              >
                                <GitMerge size={14} />
                                合并并归入别名
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="settings-tag-empty">
                        <p className="muted">在左侧选择一个主题标签，即可编辑标签名称、同义词别名与适用说明。年份标签由系统根据出版日期自动维护。</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {visitedTabs.has("pdf_viewer") && (
              <div className="settings-tab-panel" hidden={settingsTab !== "pdf_viewer"}>
                <PdfViewerSettings onNotice={onNotice} />
              </div>
            )}

            {visitedTabs.has("partitions") && (
              <div className="settings-tab-panel apple-settings-groups" hidden={settingsTab !== "partitions"}>
                <div className="apple-group">
                  <div className="apple-group-title">查询范围</div>
                  <div className="apple-group-card">
                    <div className="apple-setting-row">
                      <div className="apple-setting-copy">
                        <strong>补查范围</strong>
                        <span>缺失期刊名时会调用当前模型从首页提取；候选项进入详情页待确认区。</span>
                      </div>
                      <div className="segmented-control" role="radiogroup" aria-label="分区补查范围">
                        <button
                          type="button"
                          className={partitionBatchScope === "all" ? "segmented-item active" : "segmented-item"}
                          disabled={partitionBatchStatus?.status === "running"}
                          onClick={() => onChangePartitionBatchScope("all")}
                        >
                          全部文献
                        </button>
                        <button
                          type="button"
                          className={partitionBatchScope === "unchecked" ? "segmented-item active" : "segmented-item"}
                          disabled={partitionBatchStatus?.status === "running"}
                          onClick={() => onChangePartitionBatchScope("unchecked")}
                        >
                          仅未查询或失败
                        </button>
                      </div>
                    </div>
                    <div className="apple-setting-row">
                      <div className="apple-setting-copy">
                        <strong>执行任务</strong>
                        <span>{partitionBatchScope === "unchecked" ? "筛选分区检查时间为空的文献并补查。" : "重新查询库内每一篇文献的期刊分区。"}</span>
                      </div>
                      {partitionBatchStatus?.status === "running" ? (
                        <button
                          type="button"
                          className="danger-button partition-cancel-button"
                          onClick={onCancelPartitionLookup}
                          disabled={partitionBatchStatus.cancel_requested}
                        >
                          <X size={15} />
                          {partitionBatchStatus.cancel_requested ? "正在停止…" : "停止补查"}
                        </button>
                      ) : (
                        <button type="button" className="primary-button" onClick={onLookupAllPartitions}>
                          <RefreshCw size={15} />
                          {partitionBatchScope === "unchecked" ? "开始补查未查文献" : "开始补查全部文献"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {partitionBatchStatus && partitionBatchStatus.status !== "idle" && (
                  <div className="apple-group">
                    <div className="apple-group-title">补查进度与结果</div>
                    <div className="apple-group-card partition-progress-card">
                      <div className="partition-progress-head">
                        <span>
                          {partitionBatchStatus.status === "running"
                            ? partitionBatchStatus.cancel_requested ? "正在完成当前队列后停止…" : "正在补查分区…"
                            : partitionBatchStatus.status === "cancelled" ? "补查已停止" : "上次补查已完成"}
                        </span>
                        <b>{partitionBatchStatus.processed} / {partitionBatchStatus.total} ({progressPercent}%)</b>
                      </div>
                      <div className="apple-progress-track" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
                        <div className="apple-progress-fill" style={{ width: `${progressPercent}%` }} />
                      </div>
                      <div className="partition-stat-grid">
                        <div className="partition-stat">
                          <span>已匹配</span>
                          <strong>{partitionBatchStatus.matched}</strong>
                        </div>
                        <div className="partition-stat">
                          <span>未匹配</span>
                          <strong>{partitionBatchStatus.unmatched}</strong>
                        </div>
                        <div className="partition-stat is-danger">
                          <span>失败</span>
                          <strong>{partitionBatchStatus.failed}</strong>
                        </div>
                      </div>
                      {partitionBatchStatus.failed_items.length > 0 && (
                        <details className="partition-failures">
                          <summary>查看失败详情（{partitionBatchStatus.failed_items.length}）</summary>
                          <ul>
                            {partitionBatchStatus.failed_items.map((item, index) => (
                              <li key={`${item.title}-${index}`}>
                                <strong>{item.title}</strong>
                                <span>{item.message}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {visitedTabs.has("library") && (
              <div className="settings-tab-panel apple-settings-groups" hidden={settingsTab !== "library"}>
                <div className="apple-group">
                  <div className="apple-group-title">入库策略</div>
                  <div className="apple-group-card">
                    <div className="apple-setting-row">
                      <div className="apple-setting-copy">
                        <strong>入库方式</strong>
                        <span>
                          {libraryImportMode === "copy"
                            ? "复制入库：导入主 PDF 与添加补充文件时，在文件库中保存按标题重命名的副本，原位置文件保持不变。"
                            : "剪切入库（默认）：导入主 PDF 与添加补充文件时，将原文件移入文件库并按标题重命名，原位置不再保留。"}
                        </span>
                      </div>
                      <div className="segmented-control" role="radiogroup" aria-label="入库方式">
                        <button
                          type="button"
                          className={libraryImportMode === "move" ? "segmented-item active" : "segmented-item"}
                          disabled={librarySaving}
                          onClick={() => onChangeLibraryImportMode("move")}
                        >
                          剪切入库
                        </button>
                        <button
                          type="button"
                          className={libraryImportMode === "copy" ? "segmented-item active" : "segmented-item"}
                          disabled={librarySaving}
                          onClick={() => onChangeLibraryImportMode("copy")}
                        >
                          复制入库
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="apple-group">
                  <div className="apple-group-title">本地文献目录</div>
                  <div className="apple-group-card">
                    <div className="apple-setting-row vertical">
                      <div className="apple-setting-copy">
                        <strong>文件库位置</strong>
                        <span>新导入、重链接和补充文件会集中存放于此，数据库仅保存相对路径以支持整体搬迁。</span>
                      </div>
                      <input className="apple-path-input" value={libraryPath} readOnly />
                    </div>
                    <div className="apple-setting-row">
                      <div className="apple-setting-copy">
                        <strong>在文件管理器中浏览</strong>
                        <span>打开本地 `library_files` 目录查看实际归档文件。</span>
                      </div>
                      <button type="button" className="ghost-button" onClick={onOpenLibraryFolder}>
                        <FolderOpen size={15} />
                        打开文件库
                      </button>
                    </div>
                    <div className="apple-setting-row">
                      <div className="apple-setting-copy">
                        <strong>归档未迁移的外部文件</strong>
                        <span>将仍保存在 `library_files` 之外的历史主 PDF 与补充文件统一迁入并按标题规范命名。</span>
                      </div>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={onMigrateLibrary}
                        disabled={libraryMigrating}
                      >
                        <FolderInput size={15} />
                        {libraryMigrating ? "整理中…" : "一键整理归档"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
