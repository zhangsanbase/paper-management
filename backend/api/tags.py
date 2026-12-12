from __future__ import annotations

from typing import Any

from fastapi import APIRouter, FastAPI

from backend.models import SuggestionAliasRequest, TagCreate, TagMergeRequest, TagUpdate
from backend.runtime import ApplicationRuntime


def _assign_suggestion_tag(conn: Any, runtime: ApplicationRuntime, suggestion: Any, tag_id: str) -> None:
    paper_id = str(suggestion["paper_id"])
    already_bound = conn.execute(
        "SELECT 1 FROM paper_tags WHERE paper_id = ? AND tag_id = ?",
        (paper_id, tag_id),
    ).fetchone()
    if not already_bound and runtime.topic_tag_count_for_paper(conn, paper_id) >= 5:
        raise runtime.HTTPException(status_code=400, detail="这篇文献已有 5 个主题标签，请先移除一个后再确认")
    runtime.assign_tags(conn, paper_id, [tag_id])
    conn.execute("UPDATE tag_suggestions SET status = 'approved' WHERE id = ?", (suggestion["id"],))


def register(app: FastAPI, runtime: ApplicationRuntime) -> None:
    router = APIRouter()

    @router.post("/api/tags")
    def create_tag(payload: TagCreate) -> dict[str, Any]:
        name = payload.name.strip()
        if not name:
            raise runtime.HTTPException(status_code=400, detail="标签名不能为空")
        if runtime.is_method_tag(name):
            raise runtime.HTTPException(status_code=400, detail="常规测试/表征方法不应作为主标签")
        aliases = runtime.normalize_aliases(name, payload.aliases)
        with runtime.connect() as conn:
            similar = runtime.find_similar_tag(conn, name, "topic")
            if similar:
                row = conn.execute("SELECT * FROM tags WHERE id = ?", (similar,)).fetchone()
                return runtime.row_to_tag(row)
            tag_id = str(runtime.uuid.uuid4())
            conn.execute(
                """
                INSERT INTO tags (id, name, aliases_json, description, kind, created_at)
                VALUES (?, ?, ?, ?, 'topic', ?)
                """,
                (
                    tag_id,
                    name,
                    runtime.json.dumps(aliases, ensure_ascii=False),
                    payload.description,
                    runtime.now_iso(),
                ),
            )
            row = conn.execute("SELECT * FROM tags WHERE id = ?", (tag_id,)).fetchone()
            return runtime.row_to_tag(row)

    @router.put("/api/tags/{tag_id}")
    def update_tag(tag_id: str, payload: TagUpdate) -> dict[str, Any]:
        name = payload.name.strip()
        if not name:
            raise runtime.HTTPException(status_code=400, detail="标签名不能为空")
        if runtime.is_method_tag(name):
            raise runtime.HTTPException(status_code=400, detail="常规测试/表征方法不应作为主标签")
        aliases = runtime.normalize_aliases(name, payload.aliases)
        with runtime.connect() as conn:
            tag = conn.execute("SELECT kind FROM tags WHERE id = ?", (tag_id,)).fetchone()
            if not tag:
                raise runtime.HTTPException(status_code=404, detail="标签不存在")
            if tag["kind"] == "year":
                raise runtime.HTTPException(status_code=400, detail="年份标签由系统自动维护，不能手动编辑")
            for candidate in [name, *aliases]:
                conflict_id = runtime.find_similar_tag(conn, candidate, "topic", exclude_tag_id=tag_id)
                if conflict_id:
                    raise runtime.HTTPException(
                        status_code=409,
                        detail="标签名称或别名与已有标签重复，可直接编辑或使用合并功能",
                    )
            conn.execute(
                """
                UPDATE tags SET name = ?, aliases_json = ?, description = ?
                WHERE id = ?
                """,
                (
                    name,
                    runtime.json.dumps(aliases, ensure_ascii=False),
                    payload.description.strip(),
                    tag_id,
                ),
            )
            row = conn.execute("SELECT * FROM tags WHERE id = ?", (tag_id,)).fetchone()
            if not row:
                raise runtime.HTTPException(status_code=404, detail="标签不存在")
            return runtime.row_to_tag(row)

    @router.post("/api/tags/{tag_id}/merge")
    def merge_tag(tag_id: str, payload: TagMergeRequest) -> dict[str, Any]:
        target_id = payload.target_tag_id.strip()
        if not target_id or target_id == tag_id:
            raise runtime.HTTPException(status_code=400, detail="请选择不同的目标标签")
        with runtime.connect() as conn:
            source = conn.execute("SELECT * FROM tags WHERE id = ?", (tag_id,)).fetchone()
            target = conn.execute("SELECT * FROM tags WHERE id = ?", (target_id,)).fetchone()
            if not source or not target:
                raise runtime.HTTPException(status_code=404, detail="标签不存在")
            if source["kind"] != "topic" or target["kind"] != "topic":
                raise runtime.HTTPException(status_code=400, detail="只能合并主题标签")

            source_papers = [
                str(row["paper_id"])
                for row in conn.execute("SELECT paper_id FROM paper_tags WHERE tag_id = ?", (tag_id,)).fetchall()
            ]
            conn.execute("DELETE FROM paper_tags WHERE tag_id = ?", (tag_id,))
            for paper_id in source_papers:
                already = conn.execute(
                    "SELECT 1 FROM paper_tags WHERE paper_id = ? AND tag_id = ?",
                    (paper_id, target_id),
                ).fetchone()
                if not already and runtime.topic_tag_count_for_paper(conn, paper_id) < 5:
                    conn.execute(
                        "INSERT OR IGNORE INTO paper_tags (paper_id, tag_id) VALUES (?, ?)",
                        (paper_id, target_id),
                    )

            merged_aliases = runtime.normalize_aliases(
                target["name"],
                [
                    *runtime.loads_json(target["aliases_json"], []),
                    source["name"],
                    *runtime.loads_json(source["aliases_json"], []),
                ],
            )
            merged_description = (target["description"] or "").strip() or (source["description"] or "").strip()
            conn.execute(
                "UPDATE tags SET aliases_json = ?, description = ? WHERE id = ?",
                (runtime.json.dumps(merged_aliases, ensure_ascii=False), merged_description, target_id),
            )
            conn.execute("DELETE FROM tags WHERE id = ?", (tag_id,))
            runtime.recount_tag_usage(conn, [target_id])
            updated_target = conn.execute("SELECT * FROM tags WHERE id = ?", (target_id,)).fetchone()
            return {
                "status": "merged",
                "merged_tag_id": tag_id,
                "target": runtime.row_to_tag(updated_target),
            }

    @router.post("/api/tags/prune-unused")
    def prune_unused_tags() -> dict[str, Any]:
        with runtime.connect() as conn:
            unused = conn.execute(
                """
                SELECT id FROM tags
                WHERE kind = 'topic'
                  AND NOT EXISTS (SELECT 1 FROM paper_tags pt WHERE pt.tag_id = tags.id)
                """
            ).fetchall()
            removed_ids = [str(row["id"]) for row in unused]
            if removed_ids:
                placeholders = ",".join("?" for _ in removed_ids)
                conn.execute(f"DELETE FROM tags WHERE id IN ({placeholders})", removed_ids)
        return {"status": "pruned", "removed_count": len(removed_ids), "removed_ids": removed_ids}

    @router.delete("/api/tags/{tag_id}")
    def delete_tag(tag_id: str) -> dict[str, Any]:
        with runtime.connect() as conn:
            try:
                tag = runtime.remove_topic_tag(conn, tag_id)
            except KeyError as exc:
                raise runtime.HTTPException(status_code=404, detail="标签不存在") from exc
            except ValueError as exc:
                raise runtime.HTTPException(status_code=400, detail=str(exc)) from exc
        return {"status": "removed", "tag": tag}

    @router.post("/api/suggestions/{suggestion_id}/approve")
    def approve_suggestion(suggestion_id: str) -> dict[str, Any]:
        with runtime.connect() as conn:
            suggestion = conn.execute(
                "SELECT * FROM tag_suggestions WHERE id = ?",
                (suggestion_id,),
            ).fetchone()
            if not suggestion:
                raise runtime.HTTPException(status_code=404, detail="建议不存在")
            name = suggestion["name"].strip()
            if runtime.is_method_tag(name):
                conn.execute("UPDATE tag_suggestions SET status = 'rejected' WHERE id = ?", (suggestion_id,))
                raise runtime.HTTPException(status_code=400, detail="常规测试/表征方法不应作为主标签")
            tag_id = runtime.find_similar_tag(conn, name, "topic")
            if not tag_id:
                tag_id = str(runtime.uuid.uuid4())
                conn.execute(
                    """
                    INSERT INTO tags (id, name, aliases_json, description, kind, created_at)
                    VALUES (?, ?, ?, ?, 'topic', ?)
                    """,
                    (tag_id, name, runtime.json.dumps([name], ensure_ascii=False), "", runtime.now_iso()),
                )
            _assign_suggestion_tag(conn, runtime, suggestion, tag_id)
            row = conn.execute("SELECT * FROM papers WHERE id = ?", (suggestion["paper_id"],)).fetchone()
            return runtime.row_to_paper(row, conn)

    @router.post("/api/suggestions/{suggestion_id}/alias-to")
    def alias_suggestion_to_tag(suggestion_id: str, payload: SuggestionAliasRequest) -> dict[str, Any]:
        target_id = payload.target_tag_id.strip()
        with runtime.connect() as conn:
            suggestion = conn.execute(
                "SELECT * FROM tag_suggestions WHERE id = ?",
                (suggestion_id,),
            ).fetchone()
            if not suggestion:
                raise runtime.HTTPException(status_code=404, detail="建议不存在")
            target = conn.execute("SELECT * FROM tags WHERE id = ?", (target_id,)).fetchone()
            if not target:
                raise runtime.HTTPException(status_code=404, detail="目标标签不存在")
            if target["kind"] != "topic":
                raise runtime.HTTPException(status_code=400, detail="只能并入主题标签")
            name = suggestion["name"].strip()
            conflict_id = runtime.find_similar_tag(conn, name, "topic", exclude_tag_id=target_id)
            if conflict_id:
                raise runtime.HTTPException(status_code=409, detail="该建议名称已被其他标签或别名占用")
            merged_aliases = runtime.normalize_aliases(
                target["name"],
                [*runtime.loads_json(target["aliases_json"], []), name],
            )
            conn.execute(
                "UPDATE tags SET aliases_json = ? WHERE id = ?",
                (runtime.json.dumps(merged_aliases, ensure_ascii=False), target_id),
            )
            _assign_suggestion_tag(conn, runtime, suggestion, target_id)
            row = conn.execute("SELECT * FROM papers WHERE id = ?", (suggestion["paper_id"],)).fetchone()
            return runtime.row_to_paper(row, conn)

    @router.post("/api/suggestions/{suggestion_id}/reject")
    def reject_suggestion(suggestion_id: str) -> dict[str, str]:
        with runtime.connect() as conn:
            conn.execute("UPDATE tag_suggestions SET status = 'rejected' WHERE id = ?", (suggestion_id,))
        return {"status": "rejected"}


    app.include_router(router)
