from __future__ import annotations

from typing import Any

from fastapi import APIRouter, FastAPI

from backend.runtime import ApplicationRuntime
from backend.text_utils import extract_publication_year


def register(app: FastAPI, runtime: ApplicationRuntime) -> None:
    router = APIRouter()

    @router.get("/api/health")
    def health_check() -> dict[str, str]:
        return {"status": "ok"}

    @router.get("/api/papers/status")
    def get_papers_status(ids: list[str] = runtime.Query(default_factory=list)) -> list[dict[str, str]]:
        target_ids = runtime.normalize_tag_ids(ids)
        with runtime.connect() as conn:
            if target_ids:
                placeholders = ",".join("?" for _ in target_ids)
                rows = conn.execute(
                    f"SELECT id, status, updated_at FROM papers WHERE id IN ({placeholders})",
                    target_ids,
                ).fetchall()
            else:
                rows = conn.execute("SELECT id, status, updated_at FROM papers").fetchall()
        return [
            {
                "id": str(row["id"]),
                "status": str(row["status"]),
                "updated_at": str(row["updated_at"]),
            }
            for row in rows
        ]

    @router.get("/api/state")
    def get_state(
        tag_id: str | None = None,
        tag_ids: list[str] = runtime.Query(default_factory=list),
        status: str | None = None,
        sort: str = "imported_desc",
    ) -> dict[str, Any]:
        with runtime.connect() as conn:
            tags = runtime.get_all_tags(conn)
            clauses: list[str] = []
            params: list[Any] = []
            tag_filters = runtime.normalize_tag_ids(tag_ids)
            if tag_id and tag_id not in {"unclassified", "failed"}:
                tag_filters.append(tag_id)
            tag_filters = list(dict.fromkeys(tag_filters))
            year_tag_ids = {tag["id"] for tag in tags if tag["kind"] == "year"}
            selected_year_ids = [item for item in tag_filters if item in year_tag_ids]
            selected_topic_ids = [item for item in tag_filters if item not in year_tag_ids]
            if selected_year_ids:
                placeholders = ",".join("?" for _ in selected_year_ids)
                clauses.append(
                    f"EXISTS (SELECT 1 FROM paper_tags pt WHERE pt.paper_id = p.id AND pt.tag_id IN ({placeholders}))"
                )
                params.extend(selected_year_ids)
            for index, selected_tag_id in enumerate(selected_topic_ids):
                clauses.append(
                    f"""
                    EXISTS (
                      SELECT 1 FROM paper_tags pt{index}
                      WHERE pt{index}.paper_id = p.id AND pt{index}.tag_id = ?
                    )
                    """
                )
                params.append(selected_tag_id)
            if tag_id == "unclassified":
                clauses.append(
                    """
                    NOT EXISTS (
                      SELECT 1 FROM paper_tags pt
                      JOIN tags t ON t.id = pt.tag_id
                      WHERE pt.paper_id = p.id AND t.kind = 'topic'
                    )
                    """
                )
            if tag_id == "failed":
                clauses.append("p.status IN ('ai_failed', 'needs_config')")
            if status:
                clauses.append("p.status = ?")
                params.append(status)
            where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
            rows = conn.execute(
                f"""
                SELECT p.* FROM papers p
                {where}
                ORDER BY p.imported_at DESC
                """,
                params,
            ).fetchall()
            if sort == "year_desc":
                rows = sorted(
                    rows,
                    key=lambda row: (extract_publication_year(row["publication_date"]) or "0000", row["imported_at"]),
                    reverse=True,
                )
            elif sort == "year_asc":
                rows = sorted(
                    rows,
                    key=lambda row: (extract_publication_year(row["publication_date"]) or "9999", row["imported_at"]),
                )
            papers = runtime.rows_to_papers(rows, conn)
            counts_row = conn.execute(
                """
                SELECT
                  COUNT(*) AS all_count,
                  SUM(
                    CASE WHEN NOT EXISTS (
                      SELECT 1 FROM paper_tags pt
                      JOIN tags t ON t.id = pt.tag_id
                      WHERE pt.paper_id = p.id AND t.kind = 'topic'
                    ) THEN 1 ELSE 0 END
                  ) AS unclassified_count,
                  SUM(CASE WHEN p.status IN ('ai_failed', 'needs_config') THEN 1 ELSE 0 END) AS failed_count,
                  (SELECT COUNT(*) FROM tag_suggestions WHERE status = 'pending') +
                  (SELECT COUNT(*) FROM paper_partition_suggestions WHERE status = 'pending') AS pending_suggestions
                FROM papers p
                """
            ).fetchone()
            return {
                "papers": papers,
                "tags": tags,
                "config": runtime.read_model_config_public(mask_key=True),
                "library": runtime.library_status(),
                "counts": {
                    "all": int(counts_row["all_count"] or 0),
                    "unclassified": int(counts_row["unclassified_count"] or 0),
                    "failed": int(counts_row["failed_count"] or 0),
                    "pending_suggestions": int(counts_row["pending_suggestions"] or 0),
                },
            }

    app.include_router(router)
