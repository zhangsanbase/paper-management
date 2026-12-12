import { BookOpen, FilePlus2, FolderOpen, RefreshCw, Tag, Trash2, X } from "lucide-react";
import type { AddTagDialog, FileConflict, Paper, PaperContextMenu, RemoveAttachmentDialog, RemovePaperDialog } from "../types";

type DialogsProps = {
  paperContextMenu: PaperContextMenu | null;
  onOpenPaper: (paper: Paper) => void;
  onOpenFolder: (paper: Paper) => void;
  onSelectAttachments: (paper: Paper) => void;
  onReprocessPaper: (paper: Paper) => void;
  onOpenAddTagDialog: (paper: Paper) => void;
  onOpenRemovePaper: (paper: Paper) => void;
  addTagDialog: AddTagDialog | null;
  tagSubmitting: boolean;
  onChangeAddTagDialog: (dialog: AddTagDialog | null) => void;
  onSubmitQuickTag: () => void;
  removePaperDialog: RemovePaperDialog | null;
  paperRemoving: boolean;
  removePaperError: string | null;
  onChangeRemovePaperDialog: (dialog: RemovePaperDialog | null) => void;
  onClearRemovePaperError: () => void;
  onConfirmRemovePaper: () => void;
  removeAttachmentDialog: RemoveAttachmentDialog | null;
  attachmentRemoving: boolean;
  removeAttachmentError: string | null;
  onChangeRemoveAttachmentDialog: (dialog: RemoveAttachmentDialog | null) => void;
  onClearRemoveAttachmentError: () => void;
  onConfirmRemoveAttachment: () => void;
  fileConflict: FileConflict | null;
  onCloseFileConflict: () => void;
  onOpenConflictFolder: (conflict: FileConflict) => void;
  onResolveFileConflict: (conflict: FileConflict, action: "auto_number" | "use_existing" | "cancel") => void;
};

export function Dialogs({
  paperContextMenu,
  onOpenPaper,
  onOpenFolder,
  onSelectAttachments,
  onReprocessPaper,
  onOpenAddTagDialog,
  onOpenRemovePaper,
  addTagDialog,
  tagSubmitting,
  onChangeAddTagDialog,
  onSubmitQuickTag,
  removePaperDialog,
  paperRemoving,
  removePaperError,
  onChangeRemovePaperDialog,
  onClearRemovePaperError,
  onConfirmRemovePaper,
  removeAttachmentDialog,
  attachmentRemoving,
  removeAttachmentError,
  onChangeRemoveAttachmentDialog,
  onClearRemoveAttachmentError,
  onConfirmRemoveAttachment,
  fileConflict,
  onCloseFileConflict,
  onOpenConflictFolder,
  onResolveFileConflict
}: DialogsProps) {
  return (
    <>
      {paperContextMenu && (
        <div
          className="paper-context-menu"
          role="menu"
          style={{ left: paperContextMenu.x, top: paperContextMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button
            role="menuitem"
            disabled={!paperContextMenu.paper.exists}
            onClick={() => onOpenPaper(paperContextMenu.paper)}
          >
            <BookOpen size={14} />阅读 PDF
          </button>
          <button
            role="menuitem"
            disabled={!paperContextMenu.paper.exists}
            onClick={() => onOpenFolder(paperContextMenu.paper)}
          >
            <FolderOpen size={14} />打开文件夹
          </button>
          <button role="menuitem" onClick={() => onSelectAttachments(paperContextMenu.paper)}>
            <FilePlus2 size={14} />添加补充文件
          </button>
          <button role="menuitem" onClick={() => onReprocessPaper(paperContextMenu.paper)}>
            <RefreshCw size={14} />重新提取
          </button>
          <div className="context-menu-divider" />
          <button role="menuitem" onClick={() => onOpenAddTagDialog(paperContextMenu.paper)}>
            <Tag size={14} />新建并添加标签
          </button>
          <button role="menuitem" className="danger" onClick={() => onOpenRemovePaper(paperContextMenu.paper)}>
            <Trash2 size={14} />移除文献
          </button>
        </div>
      )}

      {addTagDialog && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !tagSubmitting) onChangeAddTagDialog(null);
          }}
        >
          <div className="modal paper-dialog" role="dialog" aria-modal="true" aria-labelledby="add-tag-title">
            <div className="modal-title">
              <h2 id="add-tag-title">添加标签</h2>
              <button
                className="ghost-button modal-close-button"
                onClick={() => onChangeAddTagDialog(null)}
                disabled={tagSubmitting}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <p className="paper-dialog-subject">{addTagDialog.paper.title || addTagDialog.paper.file_name}</p>
            <form onSubmit={(event) => { event.preventDefault(); onSubmitQuickTag(); }}>
              <label>
                标签名
                <input
                  autoFocus
                  required
                  disabled={tagSubmitting}
                  value={addTagDialog.name}
                  onChange={(event) => onChangeAddTagDialog({ ...addTagDialog, name: event.target.value })}
                  placeholder="输入主题标签名"
                />
              </label>
              <label>
                别名
                <input
                  disabled={tagSubmitting}
                  value={addTagDialog.aliases}
                  onChange={(event) => onChangeAddTagDialog({ ...addTagDialog, aliases: event.target.value })}
                  placeholder="可选，默认同标签名"
                />
              </label>
              <div className="paper-dialog-actions">
                <button type="button" className="ghost-button" onClick={() => onChangeAddTagDialog(null)} disabled={tagSubmitting}>
                  取消
                </button>
                <button type="submit" className="primary-button" disabled={tagSubmitting || !addTagDialog.name.trim()}>
                  添加
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {removePaperDialog && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !paperRemoving) onChangeRemovePaperDialog(null);
          }}
        >
          <div className="modal paper-dialog" role="dialog" aria-modal="true" aria-labelledby="remove-paper-title">
            <div className="modal-title">
              <h2 id="remove-paper-title">移除文献</h2>
              <button
                className="ghost-button modal-close-button"
                onClick={() => onChangeRemovePaperDialog(null)}
                disabled={paperRemoving}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <p className="paper-dialog-subject">{removePaperDialog.paper.title || removePaperDialog.paper.file_name}</p>
            <p className="paper-dialog-help">
              {removePaperDialog.paper.attachments?.length
                ? `关联 1 个主 PDF 和 ${removePaperDialog.paper.attachments.length} 个补充文件。`
                : "关联 1 个主 PDF。"}
              {!removePaperDialog.deleteLocalFiles && "本地文件将保留。"}
            </p>
            {removePaperError && <div className="warning" role="alert">{removePaperError}</div>}
            <label className="paper-delete-option">
              <input
                type="checkbox"
                checked={removePaperDialog.deleteLocalFiles}
                disabled={paperRemoving}
                onChange={(event) => {
                  onChangeRemovePaperDialog({ ...removePaperDialog, deleteLocalFiles: event.target.checked });
                  onClearRemovePaperError();
                }}
              />
              同时将本地文件移入回收站（主 PDF 和补充文件）
            </label>
            <div className="paper-dialog-actions">
              <button autoFocus className="ghost-button" onClick={() => onChangeRemovePaperDialog(null)} disabled={paperRemoving}>
                取消
              </button>
              <button className="danger-button" onClick={onConfirmRemovePaper} disabled={paperRemoving}>
                {removePaperDialog.deleteLocalFiles ? "移除并移入回收站" : "移除文献"}
              </button>
            </div>
          </div>
        </div>
      )}

      {removeAttachmentDialog && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !attachmentRemoving) onChangeRemoveAttachmentDialog(null);
          }}
        >
          <div className="modal paper-dialog" role="dialog" aria-modal="true" aria-labelledby="remove-attachment-title">
            <div className="modal-title">
              <h2 id="remove-attachment-title">移除补充文件</h2>
              <button
                className="ghost-button modal-close-button"
                onClick={() => onChangeRemoveAttachmentDialog(null)}
                disabled={attachmentRemoving}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <p className="paper-dialog-subject">{removeAttachmentDialog.attachment.file_name}</p>
            <p className="paper-dialog-help">
              属于文献：{removeAttachmentDialog.paper.title || removeAttachmentDialog.paper.file_name}。
              {!removeAttachmentDialog.deleteLocalFiles && "仅解除关联，本地文件将保留。"}
            </p>
            {removeAttachmentError && <div className="warning" role="alert">{removeAttachmentError}</div>}
            <label className="paper-delete-option">
              <input
                type="checkbox"
                checked={removeAttachmentDialog.deleteLocalFiles}
                disabled={attachmentRemoving}
                onChange={(event) => {
                  onChangeRemoveAttachmentDialog({ ...removeAttachmentDialog, deleteLocalFiles: event.target.checked });
                  onClearRemoveAttachmentError();
                }}
              />
              同时将文献库中的该本地补充文件移入回收站
            </label>
            <div className="paper-dialog-actions">
              <button autoFocus className="ghost-button" onClick={() => onChangeRemoveAttachmentDialog(null)} disabled={attachmentRemoving}>
                取消
              </button>
              <button className="danger-button" onClick={onConfirmRemoveAttachment} disabled={attachmentRemoving}>
                {removeAttachmentDialog.deleteLocalFiles ? "移除并移入回收站" : "仅移除关联"}
              </button>
            </div>
          </div>
        </div>
      )}

      {fileConflict && (
        <div
          className="modal-backdrop"
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        >
          <div className="modal conflict-modal" role="dialog" aria-modal="true" aria-labelledby="file-conflict-title">
            <div className="modal-title">
              <h2 id="file-conflict-title">文件名冲突</h2>
              <button className="ghost-button modal-close-button" onClick={onCloseFileConflict} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <p className="conflict-help">
              目标文件名已经存在。自动编号会把当前文件改成不冲突的新名字；使用已有文件只会更新管理器记录，不会删除当前文件。
            </p>
            <div className="conflict-paths">
              <div>
                <b>当前文件</b>
                <p>{fileConflict.source_path}</p>
              </div>
              <div>
                <b>已存在同名文件</b>
                <p>{fileConflict.target_path}</p>
              </div>
            </div>
            {fileConflict.target_in_library && (
              <div className="warning compact-warning">该文件已在文献管理器中存在，不能直接“使用已有文件”。</div>
            )}
            <div className="conflict-actions">
              <button type="button" onClick={() => onOpenConflictFolder(fileConflict)}>打开文件夹</button>
              <button type="button" onClick={() => onResolveFileConflict(fileConflict, "auto_number")}>自动编号</button>
              <button
                type="button"
                onClick={() => onResolveFileConflict(fileConflict, "use_existing")}
                disabled={fileConflict.target_in_library}
              >
                使用已有文件
              </button>
              <button type="button" onClick={() => onResolveFileConflict(fileConflict, "cancel")}>取消</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
