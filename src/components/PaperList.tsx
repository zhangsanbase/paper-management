import { memo } from "react";
import { CheckCircle2, FilePlus2, Languages, Paperclip, RefreshCw, Search, Sparkles, Tags, X } from "lucide-react";
import type { Paper, SortMode } from "../types";
import { compactList, statusText } from "../utils";

type PaperListProps = {
  papers: Paper[];
  selectedPaper: Paper | null;
  query: string;
  onQueryChange: (value: string) => void;
  showTitleTranslation: boolean;
  onToggleTitleTranslation: () => void;
  sortOrder: SortMode;
  onChooseSort: (sort: SortMode) => void;
  onRefresh: () => void;
  hasActiveFilter: boolean;
  hasActiveModel: boolean;
  compactDensity: boolean;
  dirtyPaperIds: Set<string>;
  onSelectPaper: (paperId: string) => void;
  onOpenPaper: (paper: Paper) => void;
  onContextMenu: (event: React.MouseEvent, paper: Paper) => void;
  onOpenModelSettings: () => void;
  onImportPapers: () => void;
};

export const PaperList = memo(function PaperList({
  papers,
  selectedPaper,
  query,
  onQueryChange,
  showTitleTranslation,
  onToggleTitleTranslation,
  sortOrder,
  onChooseSort,
  onRefresh,
  hasActiveFilter,
  hasActiveModel,
  compactDensity,
  dirtyPaperIds,
  onSelectPaper,
  onOpenPaper,
  onContextMenu,
  onOpenModelSettings,
  onImportPapers
}: PaperListProps) {
  return (
    <section className="paper-pane" aria-label="文献列表">
      <div className="search-row">
        <div className="search-input-box">
          <Search size={15} />
          <input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="搜索标题、译名、摘要、作者、DOI 或标签"
            aria-label="搜索文献"
          />
          {query && (
            <button
              type="button"
              className="search-clear-button"
              onClick={() => onQueryChange("")}
              aria-label="清空搜索"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <button
          type="button"
          className={showTitleTranslation ? "toggle-button active" : "toggle-button"}
          onClick={onToggleTitleTranslation}
          title="显示或隐藏列表中的中文标题译名"
          aria-pressed={showTitleTranslation}
        >
          <Languages size={14} />
          <span>译名</span>
        </button>
        <select
          value={sortOrder}
          onChange={(event) => onChooseSort(event.target.value as SortMode)}
          title="排序方式"
          aria-label="排序方式"
        >
          <option value="imported_desc">导入时间</option>
          <option value="year_desc">年份新到旧</option>
          <option value="year_asc">年份旧到新</option>
        </select>
        <button type="button" className="ghost-button refresh-icon-button" onClick={onRefresh} title="刷新列表" aria-label="刷新列表">
          <RefreshCw size={15} />
        </button>
      </div>

      <div className="paper-result-count" role="status">
        <span>{hasActiveFilter ? "筛选结果" : "全部文献"}</span>
        <b>{papers.length} 篇</b>
      </div>

      <div className={compactDensity ? "paper-list compact" : "paper-list"}>
        {papers.length === 0 ? (
          hasActiveFilter ? (
            <div className="empty-state">
              <div>
                <p className="empty-title">没有符合条件的文献</p>
                <p className="muted">请尝试更换搜索关键词，或清除左侧标签筛选条件。</p>
              </div>
            </div>
          ) : (
            <div className="onboarding-wrap">
              <div className="onboarding-card">
                <span className="onboarding-eyebrow">快速上手</span>
                <h3>欢迎使用本地科研文献管理器</h3>
                <p className="onboarding-subtitle">
                  所有 PDF 与笔记仅保存在本地目录；调用 AI 时只发送首页文本用于抽取元数据，不上传原文件。
                </p>
                <div className="onboarding-steps">
                  <div className={`onboarding-step${hasActiveModel ? " is-done" : ""}`}>
                    <div className="onboarding-step-icon">
                      {hasActiveModel ? <CheckCircle2 size={17} /> : <Sparkles size={17} />}
                    </div>
                    <div className="onboarding-step-body">
                      <strong>1. 配置 AI 模型</strong>
                      <span>支持 OpenAI 兼容 API（如 DeepSeek、通义、OpenAI 等）或本机订阅账号。</span>
                    </div>
                    <button type="button" className="ghost-button" onClick={onOpenModelSettings}>
                      {hasActiveModel ? "已配置 · 查看" : "前往配置"}
                    </button>
                  </div>

                  <div className="onboarding-step">
                    <div className="onboarding-step-icon">
                      <FilePlus2 size={17} />
                    </div>
                    <div className="onboarding-step-body">
                      <strong>2. 导入 PDF 文献</strong>
                      <span>选择一篇或多篇论文，自动提取标题、作者、DOI、中文译名与摘要并重命名归档。</span>
                    </div>
                    <button type="button" className="primary-button" onClick={onImportPapers}>
                      选择 PDF
                    </button>
                  </div>

                  <div className="onboarding-step">
                    <div className="onboarding-step-icon">
                      <Tags size={17} />
                    </div>
                    <div className="onboarding-step-body">
                      <strong>3. 确认标签与期刊分区</strong>
                      <span>在右侧详情页一键确认 AI 建议的研究主题标签以及 2025 中科院 / 2026 新锐分区。</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )
        ) : (
          papers.map((paper) => {
            const isSelected = selectedPaper?.id === paper.id;
            const isIncomplete = paper.tag_suggestions.length > 0 || paper.partition_suggestions.length > 0;
            const isDirty = dirtyPaperIds.has(paper.id);
            const attachmentsCount = paper.attachments?.length ?? 0;
            return (
              <article
                key={paper.id}
                className={`${isSelected ? "paper-row selected" : "paper-row"}${compactDensity ? " is-compact" : ""}`}
                onClick={() => onSelectPaper(paper.id)}
                onDoubleClick={() => onOpenPaper(paper)}
                onContextMenu={(event) => onContextMenu(event, paper)}
              >
                <div className="paper-main">
                  <div className="paper-title-line">
                    <h2>{paper.title || paper.file_name}</h2>
                    {isDirty && <span className="unsaved-dot" title="有未保存更改" />}
                  </div>
                  {showTitleTranslation && paper.title_zh && <p className="title-zh">{paper.title_zh}</p>}
                  <p className="paper-subtitle">
                    {compactList(paper.authors)}
                    {" · "}
                    {paper.publication_date || "出版时间未识别"}
                    {paper.journal_name ? ` · ${paper.journal_name}` : ""}
                  </p>
                  <div className="tag-chips">
                    {paper.tags.map((tag) => (
                      <span className={tag.kind} key={tag.id}>{tag.name}</span>
                    ))}
                    {!paper.tags.some((tag) => tag.kind === "topic") && <span className="muted-chip">无主题标签</span>}
                    {attachmentsCount > 0 && (
                      <span className="attachment-chip" title={`已关联 ${attachmentsCount} 个补充文件`}>
                        <Paperclip size={11} />
                        补充 {attachmentsCount}
                      </span>
                    )}
                  </div>
                </div>
                <div className="paper-status-stack">
                  <div className={`status-pill ${isIncomplete ? "incomplete" : paper.status}`}>
                    {isIncomplete ? "未完成" : statusText(paper.status)}
                  </div>
                  {paper.confirmed_partition_labels.length > 0 && (
                    <div className="partition-badges">
                      {paper.confirmed_partition_labels.map((label) => (
                        <span
                          className={`partition-badge ${label.category}`}
                          key={label.id}
                          title={`${label.name}：${label.reason}`}
                        >
                          {label.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
});
