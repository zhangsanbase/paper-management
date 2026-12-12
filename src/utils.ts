import type { Paper, TagItem, ThemeMode, UserPreferences } from "./types";

export const PREFERENCES_STORAGE_KEY = "paper_manager_preferences_v1";

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "light",
  defaultSort: "imported_desc",
  defaultShowTitleTranslation: true,
  compactListDensity: false,
  autoStashDrafts: true
};

export function resolveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "dark" || mode === "light") return mode;
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const validTheme = parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system"
      ? parsed.theme
      : DEFAULT_PREFERENCES.theme;
    const validSort = parsed.defaultSort === "imported_desc" || parsed.defaultSort === "year_desc" || parsed.defaultSort === "year_asc"
      ? parsed.defaultSort
      : DEFAULT_PREFERENCES.defaultSort;
    return {
      theme: validTheme,
      defaultSort: validSort,
      defaultShowTitleTranslation: typeof parsed.defaultShowTitleTranslation === "boolean"
        ? parsed.defaultShowTitleTranslation
        : DEFAULT_PREFERENCES.defaultShowTitleTranslation,
      compactListDensity: typeof parsed.compactListDensity === "boolean"
        ? parsed.compactListDensity
        : DEFAULT_PREFERENCES.compactListDensity,
      autoStashDrafts: typeof parsed.autoStashDrafts === "boolean"
        ? parsed.autoStashDrafts
        : DEFAULT_PREFERENCES.autoStashDrafts
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(preferences: UserPreferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function splitTextList(value: string): string[] {
  return value
    .replace(/[,，]/g, "；")
    .split("；")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function tagMatchesQuery(tag: TagItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [tag.name, tag.description, ...tag.aliases]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export function paperSearchHaystack(paper: Paper): string {
  return [
    paper.title,
    paper.title_zh,
    paper.abstract,
    paper.notes,
    paper.file_name,
    paper.publication_date,
    paper.doi_url,
    paper.journal_name,
    ...paper.authors,
    ...paper.affiliations,
    ...paper.tags.map((tag) => tag.name)
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function isPaperDraftEqual(left: Paper | null, right: Paper | null): boolean {
  if (left === right) return true;
  if (!left || !right || left.id !== right.id) return false;
  return (
    (left.title ?? "") === (right.title ?? "") &&
    (left.title_zh ?? "") === (right.title_zh ?? "") &&
    (left.abstract ?? "") === (right.abstract ?? "") &&
    (left.notes ?? "") === (right.notes ?? "") &&
    (left.journal_name ?? "") === (right.journal_name ?? "") &&
    (left.publication_date ?? "") === (right.publication_date ?? "") &&
    (left.doi_url ?? "") === (right.doi_url ?? "") &&
    JSON.stringify(left.authors) === JSON.stringify(right.authors) &&
    JSON.stringify(left.affiliations) === JSON.stringify(right.affiliations)
  );
}

export function mergeDraftWithServer(
  draft: Paper,
  base: Paper,
  server: Paper
): { draft: Paper; base: Paper; dirty: boolean } {
  const sameText = (a: string | null | undefined, b: string | null | undefined) => (a ?? "") === (b ?? "");
  const sameList = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);

  const nextDraft: Paper = {
    ...server,
    title: sameText(draft.title, base.title) ? server.title : draft.title,
    title_zh: sameText(draft.title_zh, base.title_zh) ? server.title_zh : draft.title_zh,
    abstract: sameText(draft.abstract, base.abstract) ? server.abstract : draft.abstract,
    notes: sameText(draft.notes, base.notes) ? server.notes : draft.notes,
    journal_name: sameText(draft.journal_name, base.journal_name) ? server.journal_name : draft.journal_name,
    publication_date: sameText(draft.publication_date, base.publication_date) ? server.publication_date : draft.publication_date,
    doi_url: sameText(draft.doi_url, base.doi_url) ? server.doi_url : draft.doi_url,
    authors: sameList(draft.authors, base.authors) ? server.authors : draft.authors,
    affiliations: sameList(draft.affiliations, base.affiliations) ? server.affiliations : draft.affiliations
  };

  return {
    draft: nextDraft,
    base: server,
    dirty: !isPaperDraftEqual(nextDraft, server)
  };
}

export function statusText(status: string): string {
  const map: Record<string, string> = {
    pending: "等待处理",
    processing: "处理中",
    ready: "已完成",
    needs_config: "待配置",
    ai_failed: "提取失败"
  };
  return map[status] ?? status;
}

export function compactList(values: string[], fallback = "未识别"): string {
  const text = values.filter(Boolean).join("；");
  return text || fallback;
}

export function aliasSummary(tag: TagItem): string {
  return tag.aliases.filter((alias) => alias.trim() && alias.trim() !== tag.name).join("；");
}

export function formatFileSize(bytes?: number | null): string {
  if (typeof bytes !== "number" || Number.isNaN(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function attachmentExtension(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  if (index <= 0 || index === fileName.length - 1) return "FILE";
  return fileName.slice(index + 1).toUpperCase().slice(0, 6);
}
