from __future__ import annotations

from pathlib import Path

import fitz


def _clean_page_text(raw: str) -> str:
    lines = [" ".join(line.split()) for line in raw.splitlines()]
    return "\n".join(line for line in lines if line)


def extract_first_page_text(path: Path) -> str:
    try:
        with fitz.open(path) as doc:
            if doc.page_count == 0:
                return ""
            page1 = _clean_page_text(doc[0].get_text("text"))
            if doc.page_count > 1 and (len(page1) < 400 or "abstract" not in page1.casefold()):
                page2 = _clean_page_text(doc[1].get_text("text"))
                if page2:
                    combined = f"{page1}\n\n{page2}".strip() if page1 else page2
                    return combined[:7000]
            return page1[:7000]
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"PDF 首页文本提取失败：{exc}") from exc
