from __future__ import annotations

import asyncio
import json
from pathlib import Path

import fitz
import httpx
import pytest
from fastapi.testclient import TestClient

import backend.app as app_module
from backend.ai import call_ai
from backend.app import create_app
from backend.pdf_utils import extract_first_page_text


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(app_module, "DB_PATH", tmp_path / "library.sqlite3")
    monkeypatch.setattr(app_module, "CONFIG_PATH", tmp_path / "config.json")
    monkeypatch.setattr(app_module, "PDF_VIEWER_CONFIG_PATH", tmp_path / "pdf_viewer.json")
    monkeypatch.setattr(app_module, "LIBRARY_DIR", tmp_path / "library_files")
    monkeypatch.setattr(app_module, "PATH_BASE", tmp_path)
    app_module.FILE_CONFLICTS.clear()
    return TestClient(create_app())


def test_state_sort_by_year_desc_and_asc(client: TestClient, tmp_path: Path) -> None:
    pdf_a = tmp_path / "a.pdf"
    pdf_b = tmp_path / "b.pdf"
    pdf_c = tmp_path / "c.pdf"
    for p in (pdf_a, pdf_b, pdf_c):
        p.write_bytes(b"%PDF-1.4")

    id_a, _ = app_module.upsert_paper(str(pdf_a))
    id_b, _ = app_module.upsert_paper(str(pdf_b))
    id_c, _ = app_module.upsert_paper(str(pdf_c))

    client.patch(f"/api/papers/{id_a}", json={"title": "Paper 2021", "publication_date": "2021-05-01"})
    client.patch(f"/api/papers/{id_b}", json={"title": "Paper 2024", "publication_date": "2024-03-10"})
    client.patch(f"/api/papers/{id_c}", json={"title": "Paper unknown", "publication_date": None})

    desc = client.get("/api/state?sort=year_desc")
    assert desc.status_code == 200
    assert [p["title"] for p in desc.json()["papers"]] == ["Paper 2024", "Paper 2021", "Paper unknown"]

    asc = client.get("/api/state?sort=year_asc")
    assert asc.status_code == 200
    assert [p["title"] for p in asc.json()["papers"]] == ["Paper 2021", "Paper 2024", "Paper unknown"]


def test_papers_status_endpoint_filters_by_ids(client: TestClient, tmp_path: Path) -> None:
    pdf_a = tmp_path / "a.pdf"
    pdf_b = tmp_path / "b.pdf"
    pdf_a.write_bytes(b"%PDF-1.4")
    pdf_b.write_bytes(b"%PDF-1.4")
    id_a, _ = app_module.upsert_paper(str(pdf_a))
    id_b, _ = app_module.upsert_paper(str(pdf_b))

    all_status = client.get("/api/papers/status")
    assert all_status.status_code == 200
    assert {item["id"] for item in all_status.json()} == {id_a, id_b}

    filtered = client.get(f"/api/papers/status?ids={id_a}")
    assert filtered.status_code == 200
    assert [item["id"] for item in filtered.json()] == [id_a]
    assert filtered.json()[0]["status"] == "pending"


def test_targeted_tag_use_count_updates_on_assign_change_year_and_delete(client: TestClient, tmp_path: Path) -> None:
    pdf = tmp_path / "paper.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    paper_id, _ = app_module.upsert_paper(str(pdf))

    t1 = client.post("/api/tags", json={"name": "Battery", "aliases": ["Battery"]}).json()
    t2 = client.post("/api/tags", json={"name": "Electrolyte", "aliases": ["Electrolyte"]}).json()

    # Assign both tags
    res = client.post(f"/api/papers/{paper_id}/tags", json={"tag_ids": [t1["id"], t2["id"]]})
    assert res.status_code == 200
    tags_by_id = {t["id"]: t for t in client.get("/api/state").json()["tags"]}
    assert tags_by_id[t1["id"]]["use_count"] == 1
    assert tags_by_id[t2["id"]]["use_count"] == 1

    # Remove t1, keep t2
    res = client.post(f"/api/papers/{paper_id}/tags", json={"tag_ids": [t2["id"]]})
    assert res.status_code == 200
    tags_by_id = {t["id"]: t for t in client.get("/api/state").json()["tags"]}
    assert tags_by_id[t1["id"]]["use_count"] == 0
    assert tags_by_id[t2["id"]]["use_count"] == 1

    # Set year to 2022, then change to 2024
    client.patch(f"/api/papers/{paper_id}", json={"publication_date": "2022"})
    tags_by_name = {t["name"]: t for t in client.get("/api/state").json()["tags"]}
    assert tags_by_name["2022"]["use_count"] == 1

    client.patch(f"/api/papers/{paper_id}", json={"publication_date": "2024"})
    tags_by_name = {t["name"]: t for t in client.get("/api/state").json()["tags"]}
    assert tags_by_name["2022"]["use_count"] == 0
    assert tags_by_name["2024"]["use_count"] == 1

    # Remove paper and verify both t2 and 2024 recount to 0
    client.delete(f"/api/papers/{paper_id}")
    tags_by_name = {t["name"]: t for t in client.get("/api/state").json()["tags"]}
    assert tags_by_name["Electrolyte"]["use_count"] == 0
    assert tags_by_name["2024"]["use_count"] == 0


def test_extract_first_page_text_falls_back_to_second_page_when_needed(tmp_path: Path) -> None:
    pdf_path = tmp_path / "two_page.pdf"
    doc = fitz.open()
    page1 = doc.new_page()
    page1.insert_text((72, 72), "Cover Title Only")
    page2 = doc.new_page()
    page2.insert_text((72, 72), "Abstract\nThis study investigates Prussian blue analogues.")
    doc.save(pdf_path)
    doc.close()

    extracted = extract_first_page_text(pdf_path)
    assert "Cover Title Only" in extracted
    assert "Abstract" in extracted
    assert "Prussian blue analogues" in extracted


def test_call_ai_retries_transient_503_status(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, json=None):
            nonlocal calls
            calls += 1
            request = httpx.Request("POST", url, headers=headers)
            if calls == 1:
                return httpx.Response(503, request=request, text="Service Unavailable")
            return httpx.Response(
                200,
                request=request,
                json={"choices": [{"message": {"content": '{"title": "Recovered"}'}}]},
            )

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    result = asyncio.run(
        call_ai(
            {"base_url": "https://api.example/v1", "api_key": "test-key", "model": "gpt-test"},
            [{"role": "user", "content": "hi"}],
        )
    )
    assert calls == 2
    assert result == {"title": "Recovered"}


def test_library_import_mode_defaults_to_move_and_persists_copy(client: TestClient, tmp_path: Path) -> None:
    initial = client.get("/api/library")
    assert initial.status_code == 200
    assert initial.json()["import_mode"] == "move"

    updated = client.put("/api/library", json={"import_mode": "copy"})
    assert updated.status_code == 200
    assert updated.json()["import_mode"] == "copy"
    assert client.get("/api/state").json()["library"]["import_mode"] == "copy"

    invalid = client.put("/api/library", json={"import_mode": "invalid"})
    assert invalid.status_code == 422


def test_copy_import_mode_keeps_original_files_on_rename_relink_attachment_and_migrate(
    client: TestClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert client.put("/api/library", json={"import_mode": "copy"}).status_code == 200

    # 1. rename_pdf_to_title keeps external original, then moves if already in library_files
    external_pdf = tmp_path / "downloads" / "raw.pdf"
    external_pdf.parent.mkdir(parents=True)
    external_pdf.write_bytes(b"%PDF-1.4 raw")
    paper_id, _ = app_module.upsert_paper(str(external_pdf))
    with app_module.connect() as conn:
        renamed_path = app_module.rename_pdf_to_title(conn, paper_id, "Copied Paper")
    library_pdf = tmp_path / "library_files" / "Copied Paper.pdf"
    assert renamed_path == str(library_pdf)
    assert external_pdf.exists()
    assert library_pdf.exists()

    with app_module.connect() as conn:
        renamed_again = app_module.rename_pdf_to_title(conn, paper_id, "Renamed Inside Library")
    library_pdf_2 = tmp_path / "library_files" / "Renamed Inside Library.pdf"
    assert renamed_again == str(library_pdf_2)
    assert not library_pdf.exists()
    assert library_pdf_2.exists()

    # 2. relink-file in copy mode keeps newly selected source file
    relink_src = tmp_path / "downloads" / "relink.pdf"
    relink_src.write_bytes(b"%PDF-1.4 relink")
    monkeypatch.setattr(app_module, "choose_pdf_files", lambda: [str(relink_src)])
    relink_resp = client.post(f"/api/papers/{paper_id}/relink-file")
    assert relink_resp.status_code == 200
    assert relink_src.exists()

    # 3. attachments/select in copy mode keeps original supplement
    client.patch(f"/api/papers/{paper_id}", json={"title": "Renamed Inside Library"})
    supp_src = tmp_path / "downloads" / "supp.xlsx"
    supp_src.write_bytes(b"xlsx")
    monkeypatch.setattr(app_module, "choose_attachment_files", lambda: [str(supp_src)])
    supp_resp = client.post(f"/api/papers/{paper_id}/attachments/select")
    assert supp_resp.status_code == 200
    assert supp_src.exists()
    assert (tmp_path / "library_files" / "Renamed Inside Library_sp.xlsx").exists()

    # 4. migrate in copy mode keeps external source file
    ext_migrate = tmp_path / "downloads" / "legacy.pdf"
    ext_migrate.write_bytes(b"%PDF-1.4 legacy")
    with app_module.connect() as conn:
        conn.execute(
            """
            INSERT INTO papers (
              id, file_path, file_name, file_size, modified_at, imported_at,
              title, status, updated_at
            ) VALUES ('p-migrate', ?, 'legacy.pdf', 15, '2026', '2026', 'Migrated Copy', 'ready', '2026')
            """,
            (str(ext_migrate),),
        )
    migrate_resp = client.post("/api/library/migrate")
    assert migrate_resp.status_code == 200
    assert migrate_resp.json()["migrated"] == 1
    assert ext_migrate.exists()
    assert (tmp_path / "library_files" / "Migrated Copy.pdf").exists()


def test_attachment_relink_and_optional_local_delete(
    client: TestClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    pdf_path = tmp_path / "library_files" / "Attachment Test.pdf"
    pdf_path.parent.mkdir(parents=True, exist_ok=True)
    pdf_path.write_bytes(b"%PDF-1.4 main")
    paper_id, _ = app_module.upsert_paper(str(pdf_path))
    client.patch(f"/api/papers/{paper_id}", json={"title": "Attachment Test"})

    supp_1 = tmp_path / "downloads" / "data_v1.xlsx"
    supp_1.parent.mkdir(parents=True, exist_ok=True)
    supp_1.write_bytes(b"v1-bytes")
    monkeypatch.setattr(app_module, "choose_attachment_files", lambda: [str(supp_1)])
    select_resp = client.post(f"/api/papers/{paper_id}/attachments/select")
    assert select_resp.status_code == 200
    attachments = select_resp.json()["attachments"]
    assert len(attachments) == 1
    attachment_id = attachments[0]["id"]
    assert attachments[0]["file_size"] == len(b"v1-bytes")

    # Relink attachment replaces stored path in-place on conflict resolution or direct transfer
    supp_2 = tmp_path / "downloads" / "data_v2.csv"
    supp_2.write_bytes(b"a,b,c")
    monkeypatch.setattr(app_module, "choose_attachment_files", lambda: [str(supp_2)])
    relink_resp = client.post(f"/api/papers/{paper_id}/attachments/{attachment_id}/relink")
    assert relink_resp.status_code == 200
    relinked = relink_resp.json()["attachments"]
    assert len(relinked) == 1
    assert relinked[0]["id"] == attachment_id
    assert relinked[0]["file_name"] == "Attachment Test_sp.csv"
    assert relinked[0]["file_size"] == len(b"a,b,c")
    relinked_path = Path(relinked[0]["file_path"])
    assert relinked_path.exists()

    # Delete with delete_local_files=true moves library file to trash
    trashed: list[str] = []
    monkeypatch.setattr(app_module, "send2trash", lambda p: trashed.append(p))
    del_resp = client.delete(
        f"/api/papers/{paper_id}/attachments/{attachment_id}",
        params={"delete_local_files": "true"},
    )
    assert del_resp.status_code == 200
    assert del_resp.json()["attachments"] == []
    assert trashed == [str(relinked_path)]


def test_ai_prompt_includes_aliases_and_tag_governance_apis(
    client: TestClient,
    tmp_path: Path,
) -> None:
    # 1. AI prompt includes aliases field
    t1 = client.post(
        "/api/tags",
        json={"name": "Solid-state electrolyte", "aliases": ["SSE", "固态电解质"]},
    ).json()
    t2 = client.post(
        "/api/tags",
        json={"name": "All-solid battery", "aliases": ["ASSB"]},
    ).json()
    t_unused = client.post("/api/tags", json={"name": "Unused Tag"}).json()

    with app_module.connect() as conn:
        topic_tags = app_module.get_topic_tags(conn)
    messages = app_module.build_ai_prompt("demo.pdf", "sample text", topic_tags)
    user_payload = json.loads(messages[1]["content"])
    by_name = {item["name"]: item for item in user_payload["existing_tags"]}
    assert set(by_name["Solid-state electrolyte"]["aliases"]) >= {"SSE", "固态电解质"}

    # 2. update_tag normalizes aliases and rejects duplicate name/alias conflicts (409)
    dup_resp = client.put(
        f"/api/tags/{t2['id']}",
        json={"name": "SSE", "aliases": [], "description": ""},
    )
    assert dup_resp.status_code == 409

    # 3. Merge tag moves paper links, merges aliases, and recounts usage
    pdf_path = tmp_path / "library_files" / "Tag Merge.pdf"
    pdf_path.parent.mkdir(parents=True, exist_ok=True)
    pdf_path.write_bytes(b"%PDF-1.4 merge")
    paper_id, _ = app_module.upsert_paper(str(pdf_path))
    assert client.post(f"/api/papers/{paper_id}/tags", json={"tag_ids": [t2["id"]]}).status_code == 200

    merge_resp = client.post(f"/api/tags/{t2['id']}/merge", json={"target_tag_id": t1["id"]})
    assert merge_resp.status_code == 200
    merged = merge_resp.json()["target"]
    assert merged["id"] == t1["id"]
    assert merged["use_count"] == 1
    assert set(merged["aliases"]) >= {"SSE", "固态电解质", "All-solid battery", "ASSB"}

    # 4. Prune unused removes t_unused but keeps used tags
    prune_resp = client.post("/api/tags/prune-unused")
    assert prune_resp.status_code == 200
    assert t_unused["id"] in prune_resp.json()["removed_ids"]
    remaining_ids = {t["id"] for t in client.get("/api/state").json()["tags"]}
    assert t1["id"] in remaining_ids
    assert t2["id"] not in remaining_ids
    assert t_unused["id"] not in remaining_ids

    # 5. Alias suggestion into existing tag + 5-tag limit guard
    with app_module.connect() as conn:
        conn.execute(
            """
            INSERT INTO tag_suggestions (id, paper_id, name, reason, status, created_at)
            VALUES ('s_alias', ?, 'Garnet LLZO', 'AI suggested synonym', 'pending', '2026')
            """,
            (paper_id,),
        )
    alias_resp = client.post("/api/suggestions/s_alias/alias-to", json={"target_tag_id": t1["id"]})
    assert alias_resp.status_code == 200
    state_tags = {t["id"]: t for t in client.get("/api/state").json()["tags"]}
    assert "Garnet LLZO" in state_tags[t1["id"]]["aliases"]

    extra_ids = [
        client.post("/api/tags", json={"name": f"Extra Topic {idx}"}).json()["id"]
        for idx in range(4)
    ]
    assert client.post(
        f"/api/papers/{paper_id}/tags",
        json={"tag_ids": [t1["id"], *extra_ids]},
    ).status_code == 200
    with app_module.connect() as conn:
        conn.execute(
            """
            INSERT INTO tag_suggestions (id, paper_id, name, reason, status, created_at)
            VALUES ('s_over', ?, 'Sixth Topic', 'Would exceed 5', 'pending', '2026')
            """,
            (paper_id,),
        )
    over_resp = client.post("/api/suggestions/s_over/approve")
    assert over_resp.status_code == 400
