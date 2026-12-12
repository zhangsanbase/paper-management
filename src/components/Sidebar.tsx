import { memo } from "react";
import { AlertTriangle, BookOpen, FolderSearch, Search, X } from "lucide-react";
import type { TagItem } from "../types";

type SidebarProps = {
  activeTag: string;
  selectedTagIds: string[];
  counts: {
    all: number;
    unclassified: number;
    failed: number;
    pending_suggestions: number;
  };
  topicTagQuery: string;
  onTopicTagQueryChange: (value: string) => void;
  visibleTopicTags: TagItem[];
  yearTags: TagItem[];
  onChooseTag: (tagId: string) => void;
  onToggleTagFilter: (tagId: string) => void;
  onClearTagFilters: () => void;
};

export const Sidebar = memo(function Sidebar({
  activeTag,
  selectedTagIds,
  counts,
  topicTagQuery,
  onTopicTagQueryChange,
  visibleTopicTags,
  yearTags,
  onChooseTag,
  onToggleTagFilter,
  onClearTagFilters
}: SidebarProps) {
  return (
    <aside className="sidebar" aria-label="文献导航">
      <div className="sidebar-group">
        <div className="sidebar-section-header">
          <span>资料库</span>
          {counts.pending_suggestions > 0 && (
            <span className="sidebar-badge" title="待确认的标签或分区建议数量">
              待确认 {counts.pending_suggestions}
            </span>
          )}
        </div>
        <button
          className={activeTag === "" && selectedTagIds.length === 0 ? "nav-item active" : "nav-item"}
          onClick={() => onChooseTag("")}
        >
          <span className="nav-item-label">
            <BookOpen size={15} />
            全部文献
          </span>
          <span className="nav-item-count">{counts.all}</span>
        </button>
        <button
          className={activeTag === "unclassified" ? "nav-item active" : "nav-item"}
          onClick={() => onChooseTag("unclassified")}
        >
          <span className="nav-item-label">
            <FolderSearch size={15} />
            无主题标签
          </span>
          <span className="nav-item-count">{counts.unclassified}</span>
        </button>
        <button
          className={activeTag === "failed" ? "nav-item active" : "nav-item"}
          onClick={() => onChooseTag("failed")}
        >
          <span className="nav-item-label">
            <AlertTriangle size={15} />
            提取异常
          </span>
          <span className="nav-item-count">{counts.failed}</span>
        </button>
      </div>

      <div className="sidebar-section-header">
        <span>主题标签</span>
        {selectedTagIds.length > 0 && (
          <button className="sidebar-clear-link" type="button" onClick={onClearTagFilters}>
            清除 ({selectedTagIds.length})
          </button>
        )}
      </div>
      <div className="tag-search">
        <Search size={14} />
        <input
          value={topicTagQuery}
          onChange={(event) => onTopicTagQueryChange(event.target.value)}
          placeholder="检索标签或别名"
          aria-label="检索主题标签或别名"
        />
        {topicTagQuery && (
          <button
            type="button"
            className="search-clear-button"
            onClick={() => onTopicTagQueryChange("")}
            aria-label="清空标签搜索"
          >
            <X size={12} />
          </button>
        )}
      </div>
      <div className="tag-list topic-list">
        {visibleTopicTags.map((tag) => (
          <button
            key={tag.id}
            className={selectedTagIds.includes(tag.id) ? "tag-toggle filter-chip active" : "tag-toggle filter-chip"}
            onClick={() => onToggleTagFilter(tag.id)}
            aria-pressed={selectedTagIds.includes(tag.id)}
            title={tag.description || tag.name}
          >
            <span className="filter-chip-label">{tag.name}</span>
            <b>{tag.use_count}</b>
          </button>
        ))}
        {visibleTopicTags.length === 0 && <p className="muted mini">没有匹配的主题标签。</p>}
      </div>

      <div className="sidebar-section-header">
        <span>年份</span>
        {yearTags.length > 0 && (
          <span className="sidebar-section-meta">{yearTags.length} 个年份</span>
        )}
      </div>
      <div className="tag-list year-list">
        {yearTags.length === 0 ? (
          <p className="muted mini">导入或保存出版时间后自动生成。</p>
        ) : (
          yearTags.map((tag) => (
            <button
              type="button"
              key={tag.id}
              className={selectedTagIds.includes(tag.id) ? "tag-filter year active" : "tag-filter year"}
              onClick={() => onToggleTagFilter(tag.id)}
              aria-pressed={selectedTagIds.includes(tag.id)}
              title={tag.description || tag.name}
            >
              <span className="year-chip-label">{tag.name}</span>
              <b>{tag.use_count}</b>
            </button>
          ))
        )}
      </div>
    </aside>
  );
});
