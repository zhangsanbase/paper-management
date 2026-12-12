import React, { memo, useEffect, useRef, useState } from "react";
import {
  AlignLeft,
  BookOpen,
  Check,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  GitMerge,
  Languages,
  Link,
  Loader2,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X
} from "lucide-react";
import type { LibraryImportMode, Paper, PaperAttachment, PartitionSuggestion, TagItem, TagSuggestion } from "../types";
import { attachmentExtension, formatFileSize, splitTextList, statusText, tagMatchesQuery } from "../utils";

function AutoTextarea({
  value,
  onChange,
  rows,
  placeholder
}: {
  value: string;
  onChange: (value: string) => void;
  rows: number;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      rows={rows}
      placeholder={placeholder}
    />
  );
}

type DetailProps = {
  paper: Paper | null;
  dirty: boolean;
  tags: TagItem[];
  libraryImportMode: LibraryImportMode;
  aiBusy: string | null;
  onChange: (paper: Paper) => void;
  onSave: (paper: Paper) => void;
  onDiscardDraft: () => void;
  onOpenPaper: (paper: Paper) => void;
  onOpenDoi: (paper: Paper) => void;
  onReprocess: (paper: Paper) => void;
  onDelete: (paper: Paper) => void;
  onTranslateTitle: (paper: Paper) => void;
  onGenerateAbstract: (paper: Paper) => void;
  onLookupPartition: (paper: Paper) => void;
  onRelinkFile: (paper: Paper) => void;
  onOpenFolder: (paper: Paper) => void;
  onSelectAttachments: (paper: Paper) => void;
  onOpenAttachment: (paper: Paper, attachment: PaperAttachment) => void;
  onOpenAttachmentFolder: (paper: Paper, attachment: PaperAttachment) => void;
  onRelinkAttachment: (paper: Paper, attachment: PaperAttachment) => void;
  onRequestRemoveAttachment: (paper: Paper, attachment: PaperAttachment) => void;
  onSetTag: (paper: Paper, tagId: string) => void;
  onSuggestion: (suggestion: TagSuggestion, action: "approve" | "reject") => void;
  onAliasSuggestion: (suggestion: TagSuggestion, targetTagId: string) => void;
  onPartitionSuggestion: (suggestion: PartitionSuggestion, action: "approve" | "reject") => void;
  recentTagAction: { paperId: string; tagId: string; mode: "select" | "unselect" } | null;
};

export const DetailPane = memo(function DetailPane({
  paper,
  dirty,
  tags,
  libraryImportMode,
  aiBusy,
  onChange,
  onSave,
  onDiscardDraft,
  onOpenPaper,
  onOpenDoi,
  onReprocess,
  onDelete,
  onTranslateTitle,
  onGenerateAbstract,
  onLookupPartition,
  onRelinkFile,
  onOpenFolder,
  onSelectAttachments,
  onOpenAttachment,
  onOpenAttachmentFolder,
  onRelinkAttachment,
  onRequestRemoveAttachment,
  onSetTag,
  onSuggestion,
  onAliasSuggestion,
  onPartitionSuggestion,
  recentTagAction
}: DetailProps) {
  const [detailTagQuery, setDetailTagQuery] = useState("");
  const [aliasPicker, setAliasPicker] = useState<{ suggestionId: string; targetTagId: string } | null>(null);
  const filesSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setDetailTagQuery("");
    setAliasPicker(null);
  }, [paper?.id]);

  if (!paper) {
    return (
      <aside className="detail-pane empty-state">
        <div>
          <p className="empty-title">未选择文献</p>
          <p className="muted">从左侧列表中点选一篇文献，即可查看与编辑详细信息。</p>
        </div>
      </aside>
    );
  }

  function patch(changes: Partial<Paper>) {
    onChange({ ...paper!, ...changes });
  }

  const translating = aiBusy === `translate:${paper.id}`;
  const summarizing = aiBusy === `abstract:${paper.id}`;
  const partitioning = aiBusy === `partition:${paper.id}`;
  const attachments = paper.attachments ?? [];
  const selectedTopicIds = new Set(paper.tags.filter((tag) => tag.kind === "topic").map((tag) => tag.id));
  const paperTopicOrder = paper.tags.filter((tag) => tag.kind === "topic").map((tag) => tag.id);
  const selectedTags = tags
    .filter((tag) => selectedTopicIds.has(tag.id))
    .sort((a, b) => {
      if (recentTagAction?.mode === "select" && a.id === recentTagAction.tagId) return -1;
      if (recentTagAction?.mode === "select" && b.id === recentTagAction.tagId) return 1;
      return paperTopicOrder.indexOf(a.id) - paperTopicOrder.indexOf(b.id);
    });
  const unselectedTags = tags
    .filter((tag) => !selectedTopicIds.has(tag.id))
    .filter((tag) => tagMatchesQuery(tag, detailTagQuery))
    .sort((a, b) => {
      if (recentTagAction?.mode === "unselect" && a.id === recentTagAction.tagId) return -1;
      if (recentTagAction?.mode === "unselect" && b.id === recentTagAction.tagId) return 1;
      return 0;
    });
  const isIncomplete = paper.tag_suggestions.length > 0 || paper.partition_suggestions.length > 0;

  function jumpToFiles() {
    filesSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <aside className="detail-pane" aria-label="文献详情">
      <div className="detail-header">
        <div className="detail-header-status">
          <span className={`status-pill compact ${isIncomplete ? "incomplete" : paper.status}`}>
            {isIncomplete ? "未完成" : statusText(paper.status)}
          </span>
          {attachments.length > 0 && (
            <button
              type="button"
              className="detail-jump-pill"
              onClick={jumpToFiles}
              title="定位到文件与补充材料"
            >
              <Paperclip size={11} />
              <span>补充 {attachments.length}</span>
            </button>
          )}
          {dirty && <span className="dirty-pill">未保存</span>}
        </div>
        <div className="detail-header-actions">
          {dirty && (
            <button type="button" className="inline-action" onClick={onDiscardDraft} title="放弃当前未保存修改">
              <RotateCcw size={13} />
              还原
            </button>
          )}
          <button
            type="button"
            className={`inline-action${dirty ? " accent" : ""}`}
            onClick={() => onSave(paper)}
            title="保存当前文献信息 (Ctrl+S)"
          >
            <Save size={13} />
            保存
          </button>
          <button
            type="button"
            className="inline-action"
            onClick={() => onOpenPaper(paper)}
            disabled={!paper.exists}
            title="使用 PDF 阅读器打开"
          >
            <BookOpen size={13} />
            阅读
          </button>
          <button
            type="button"
            className="inline-action"
            onClick={() => onOpenDoi(paper)}
            disabled={!paper.doi_url}
            title={paper.doi_url ? "打开 DOI 链接" : "暂无 DOI"}
          >
            <ExternalLink size={13} />
            DOI
          </button>
          <button
            type="button"
            className="icon-mini-button"
            onClick={() => onReprocess(paper)}
            title="重新提取首页信息和主题标签"
            aria-label="重新提取首页信息和主题标签"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="icon-mini-button danger"
            onClick={() => onDelete(paper)}
            title="移除文献"
            aria-label="移除文献"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <div className="detail-content">
        {!paper.exists && <div className="warning">原文件不存在或已移动，请在下方“文件”区域重新链接。</div>}
        {paper.error && <div className="warning">{paper.error}</div>}

        <div className="inspector-card">
          <label>
            标题
            <AutoTextarea value={paper.title ?? ""} onChange={(value) => patch({ title: value })} rows={2} placeholder="论文原始标题。" />
          </label>
          <label>
            <span className="field-label-row">
              标题翻译
              <button type="button" className="inline-action" onClick={() => onTranslateTitle(paper)} disabled={translating}>
                {translating ? <Loader2 className="spin" size={14} /> : <Languages size={14} />}
                {paper.title_zh ? "重新翻译" : "AI 翻译标题"}
              </button>
            </span>
            <AutoTextarea value={paper.title_zh ?? ""} onChange={(value) => patch({ title_zh: value })} rows={2} placeholder="可以手动填写中文标题翻译。" />
          </label>
          <label>
            <span className="field-label-row">
              期刊名
              <button type="button" className="inline-action" onClick={() => onLookupPartition(paper)} disabled={partitioning}>
                {partitioning ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />}
                {partitioning ? "查询中" : "查询分区"}
              </button>
            </span>
            <input value={paper.journal_name ?? ""} onChange={(event) => patch({ journal_name: event.target.value })} placeholder="可填写或修正期刊名，再查询分区。" />
          </label>
          {paper.confirmed_partition_labels.length > 0 && (
            <div className="detail-partition-strip">
              {paper.confirmed_partition_labels.map((label) => (
                <span className={`partition-badge inline ${label.category}`} key={label.id} title={label.reason}>
                  {label.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="inspector-card">
          <label>
            <span className="field-label-row">
              摘要
              <button type="button" className="inline-action" onClick={() => onGenerateAbstract(paper)} disabled={summarizing}>
                {summarizing ? <Loader2 className="spin" size={14} /> : <AlignLeft size={14} />}
                {paper.abstract ? "重新生成" : "AI 生成摘要"}
              </button>
            </span>
            <AutoTextarea value={paper.abstract ?? ""} onChange={(value) => patch({ abstract: value })} rows={7} placeholder="可以手动填写摘要，也可以用 AI 基于首页文字生成。" />
          </label>
          <label>
            备注
            <AutoTextarea value={paper.notes ?? ""} onChange={(value) => patch({ notes: value })} rows={3} placeholder="可以写阅读进度、重点结论、待办等。" />
          </label>
        </div>

        <div className="inspector-card">
          <label>
            作者
            <textarea value={paper.authors.join("；")} onChange={(event) => patch({ authors: splitTextList(event.target.value) })} rows={2} />
          </label>
          <label>
            单位
            <textarea value={paper.affiliations.join("；")} onChange={(event) => patch({ affiliations: splitTextList(event.target.value) })} rows={2} />
          </label>
          <div className="two-col">
            <label>
              出版时间
              <input value={paper.publication_date ?? ""} onChange={(event) => patch({ publication_date: event.target.value })} />
            </label>
            <label>
              DOI 链接
              <input value={paper.doi_url ?? ""} onChange={(event) => patch({ doi_url: event.target.value })} />
            </label>
          </div>
        </div>

        <section ref={filesSectionRef} id="paper-files-section" className="inspector-card detail-section-card file-meta">
          <div className="section-title-row">
            <div className="section-title-meta">
              <h3>文件与补充材料</h3>
              <span className="file-mode-hint" title="可在设置 → 文件库与存储中更改">
                {libraryImportMode === "copy" ? "复制入库" : "剪切入库"}
              </span>
            </div>
            <button type="button" className="inline-action" onClick={() => onSelectAttachments(paper)} title="添加补充文件">
              <FilePlus2 size={13} />
              添加补充文件
            </button>
          </div>
          <div className="file-list">
            <div className={paper.exists ? "file-row" : "file-row missing"}>
              <span className="file-badge is-main">主 PDF</span>
              <div className="file-main">
                <button
                  type="button"
                  className="file-name-link"
                  onClick={() => onOpenPaper(paper)}
                  disabled={!paper.exists}
                  title={paper.exists ? "点击用 PDF 阅读器打开" : "文件缺失"}
                >
                  {paper.file_name}
                </button>
                <div className="file-submeta">
                  <span className="file-status">{paper.exists ? "可用" : "缺失"}</span>
                  {paper.exists && paper.file_size != null && <span>{formatFileSize(paper.file_size)}</span>}
                </div>
              </div>
              <div className="file-actions">
                <button type="button" onClick={() => onRelinkFile(paper)} title="重新链接本地 PDF" aria-label="重新链接本地 PDF">
                  <Link size={14} />
                </button>
                <button type="button" onClick={() => onOpenFolder(paper)} disabled={!paper.exists} title="打开所在文件夹" aria-label="打开所在文件夹">
                  <FolderOpen size={14} />
                </button>
              </div>
            </div>

            {attachments.map((attachment) => (
              <div className={attachment.exists ? "file-row" : "file-row missing"} key={attachment.id}>
                <span className="file-badge">{attachmentExtension(attachment.file_name)}</span>
                <div className="file-main">
                  <button
                    type="button"
                    className="file-name-link"
                    onClick={() => onOpenAttachment(paper, attachment)}
                    disabled={!attachment.exists}
                    title={attachment.exists ? "点击打开补充文件" : "文件缺失，可点击右侧链接图标重新指定"}
                  >
                    {attachment.file_name}
                  </button>
                  <div className="file-submeta">
                    <span className="file-status">{attachment.exists ? "补充材料" : "文件缺失"}</span>
                    {attachment.exists && attachment.file_size != null && <span>{formatFileSize(attachment.file_size)}</span>}
                  </div>
                </div>
                <div className="file-actions">
                  <button type="button" onClick={() => onOpenAttachment(paper, attachment)} disabled={!attachment.exists} title="打开补充文件" aria-label="打开补充文件">
                    <ExternalLink size={14} />
                  </button>
                  <button type="button" onClick={() => onRelinkAttachment(paper, attachment)} title="重新链接补充文件" aria-label="重新链接补充文件">
                    <Link size={14} />
                  </button>
                  <button type="button" onClick={() => onOpenAttachmentFolder(paper, attachment)} disabled={!attachment.exists} title="打开所在文件夹" aria-label="打开所在文件夹">
                    <FolderOpen size={14} />
                  </button>
                  <button type="button" className="danger" onClick={() => onRequestRemoveAttachment(paper, attachment)} title="移除补充文件" aria-label="移除补充文件">
                    <X size={14} />
                  </button>
                </div>
              </div>
            ))}
            {attachments.length === 0 && <p className="muted file-empty">暂无补充文件关联，可添加 SI、数据表或压缩包，将自动随主文献策略归档。</p>}
          </div>
        </section>

        <section className="inspector-card detail-section-card">
          <h3>待确认建议</h3>
          {paper.tag_suggestions.length === 0 && paper.partition_suggestions.length === 0 ? (
            <p className="muted">暂无待确认建议。</p>
          ) : (
            <div className="suggestion-stack">
              {paper.tag_suggestions.map((suggestion) => {
                const pickingAlias = aliasPicker?.suggestionId === suggestion.id;
                return (
                  <div className="suggestion-card" key={`tag:${suggestion.id}`}>
                    <div className="suggestion">
                      <div>
                        <b>{suggestion.name}</b>
                        <p>{suggestion.reason || "AI 未给出理由"}</p>
                      </div>
                      <div className="suggestion-actions">
                        <button type="button" onClick={() => onSuggestion(suggestion, "approve")} title="确认并新建正式标签">
                          <Check size={15} />
                        </button>
                        {tags.length > 0 && (
                          <button
                            type="button"
                            className={pickingAlias ? "active" : ""}
                            onClick={() => setAliasPicker(
                              pickingAlias
                                ? null
                                : { suggestionId: suggestion.id, targetTagId: tags[0]?.id ?? "" }
                            )}
                            title="并入已有标签（设为别名）"
                          >
                            <GitMerge size={14} />
                          </button>
                        )}
                        <button type="button" onClick={() => onSuggestion(suggestion, "reject")} title="拒绝">
                          <X size={15} />
                        </button>
                      </div>
                    </div>
                    {pickingAlias && aliasPicker && (
                      <div className="suggestion-alias-row">
                        <select
                          value={aliasPicker.targetTagId}
                          onChange={(event) => setAliasPicker({
                            suggestionId: suggestion.id,
                            targetTagId: event.target.value
                          })}
                          aria-label="选择要并入的已有标签"
                        >
                          {tags.map((tag) => (
                            <option key={tag.id} value={tag.id}>
                              {tag.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="inline-action accent"
                          disabled={!aliasPicker.targetTagId}
                          onClick={() => {
                            onAliasSuggestion(suggestion, aliasPicker.targetTagId);
                            setAliasPicker(null);
                          }}
                        >
                          设为别名并关联
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {paper.partition_suggestions.map((suggestion) => (
                <div className="suggestion partition-suggestion" key={`partition:${suggestion.id}`}>
                  <div>
                    <b>{suggestion.name}</b>
                    <p>{suggestion.reason}</p>
                  </div>
                  <div className="suggestion-actions">
                    <button type="button" onClick={() => onPartitionSuggestion(suggestion, "approve")} title="确认并显示">
                      <Check size={15} />
                    </button>
                    <button type="button" onClick={() => onPartitionSuggestion(suggestion, "reject")} title="忽略">
                      <X size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="inspector-card detail-section-card">
          <h3>主题标签</h3>
          <div className="tag-search detail-tag-search">
            <Search size={14} />
            <input
              value={detailTagQuery}
              onChange={(event) => setDetailTagQuery(event.target.value)}
              placeholder="检索可添加标签或别名"
            />
            {detailTagQuery && (
              <button
                type="button"
                className="search-clear-button"
                onClick={() => setDetailTagQuery("")}
                aria-label="清空标签筛选"
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div className="tag-checkboxes">
            {selectedTags.map((tag) => (
              <button
                type="button"
                key={tag.id}
                className="tag-toggle active"
                onClick={() => onSetTag(paper, tag.id)}
                title={tag.description || tag.name}
              >
                {tag.name}
              </button>
            ))}
            {unselectedTags.map((tag) => (
              <button
                type="button"
                key={tag.id}
                className="tag-toggle"
                onClick={() => onSetTag(paper, tag.id)}
                title={tag.description || tag.name}
              >
                {tag.name}
              </button>
            ))}
            {tags.length === 0 && <p className="muted">暂无正式标签，可以从设置里的标签管理新建，或确认 AI 的新标签建议。</p>}
            {tags.length > 0 && unselectedTags.length === 0 && detailTagQuery.trim() && (
              <p className="muted">没有匹配的可添加标签。</p>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
});
