import type { Paper, TagItem, UserPreferences } from "./types";

export const PREFERENCES_STORAGE_KEY = "paper_manager_preferences_v1";

export const DEFAULT_PREFERENCES: UserPreferences = {
  defaultSort: "imported_desc",
  defaultShowTitleTranslation: true,
  compactListDensity: false,
  confirmBeforeDiscardDraft: true
};

export function loadPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const validSort = parsed.defaultSort === "imported_desc" || parsed.defaultSort === "year_desc" || parsed.defaultSort === "year_asc"
      ? parsed.defaultSort
      : DEFAULT_PREFERENCES.defaultSort;
    return {
      defaultSort: validSort,
      defaultShowTitleTranslation: typeof parsed.defaultShowTitleTranslation === "boolean"
        ? parsed.defaultShowTitleTranslation
        : DEFAULT_PREFERENCES.defaultShowTitleTranslation,
      compactListDensity: typeof parsed.compactListDensity === "boolean"
        ? parsed.compactListDensity
        : DEFAULT_PREFERENCES.compactListDensity,
      confirmBeforeDiscardDraft: typeof parsed.confirmBeforeDiscardDraft === "boolean"
        ? parsed.confirmBeforeDiscardDraft
        : DEFAULT_PREFERENCES.confirmBeforeDiscardDraft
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
