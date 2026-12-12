from __future__ import annotations

import asyncio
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
