from __future__ import annotations

import asyncio
import logging
import re
from pathlib import Path
from uuid import UUID

from docx import Document as DocxDocument
from pypdf import PdfReader
from sqlalchemy import delete, select

from app.core.config import settings
from app.services.provider_retry import call_with_gemini_retry
from app.db.session import AsyncSessionLocal
from app.models.knowledge import Document, DocumentChunk

logger = logging.getLogger(__name__)


def extract_text(path: Path, suffix: str) -> tuple[str, int | None]:
    if suffix == ".pdf":
        reader = PdfReader(str(path))
        pages = [(page.extract_text() or "").strip() for page in reader.pages]
        return "\n\n".join(f"[Page {i + 1}]\n{text}" for i, text in enumerate(pages) if text), len(reader.pages)
    if suffix == ".docx":
        doc = DocxDocument(str(path))
        paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                paragraphs.append(" | ".join(cell.text.strip() for cell in row.cells))
        return "\n".join(paragraphs), None
    return path.read_text(encoding="utf-8-sig", errors="replace"), None


def split_chunks(text: str, size: int = 1200, overlap: int = 180) -> list[str]:
    text = re.sub(r"\r\n?", "\n", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if not text:
        return []
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            boundary = max(text.rfind("\n", start, end), text.rfind(". ", start, end), text.rfind(" ", start, end))
            if boundary > start + size // 2:
                end = boundary + (1 if text[boundary] == "\n" else 2 if text[boundary:boundary + 2] == ". " else 0)
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return chunks


def embed_texts(texts: list[str]) -> list[list[float]]:
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured; add it to .env to generate embeddings")
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    vectors: list[list[float]] = []
    # Keep requests small and predictable; Gemini returns 768 dimensions to match pgvector.
    for content in texts:
        response = call_with_gemini_retry(
            lambda: client.models.embed_content(
                model=settings.embedding_model,
                contents=content,
                config=types.EmbedContentConfig(output_dimensionality=768),
            ),
            operation_name="Gemini text embedding",
        )
        if not response.embeddings or not response.embeddings[0].values:
            raise RuntimeError("The embedding provider returned an empty vector")
        vectors.append(list(response.embeddings[0].values))
    return vectors


async def process_document(document_id: UUID) -> None:
    async with AsyncSessionLocal() as db:
        document = await db.get(Document, document_id)
        if not document:
            return
        document.status = "processing"
        document.error_message = None
        await db.commit()
        try:
            path = Path(document.storage_key or "")
            if not path.is_file():
                raise FileNotFoundError("The uploaded file is missing from document storage")
            text, page_count = extract_text(path, path.suffix.lower())
            chunks = split_chunks(text, settings.chunk_size, settings.chunk_overlap)
            if not chunks:
                raise ValueError("No readable text was found. Scanned PDFs need OCR, which is not included in this phase.")
            vectors = await asyncio.to_thread(embed_texts, chunks)
            await db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == document_id))
            for index, (content, vector) in enumerate(zip(chunks, vectors)):
                db.add(DocumentChunk(
                    document_id=document.id,
                    knowledge_base_id=document.knowledge_base_id,
                    chunk_index=index,
                    content=content,
                    metadata_json={"source": document.filename, "chunk_index": index},
                    embedding=vector,
                ))
            document.page_count = page_count
            document.status = "ready"
            document.error_message = None
            await db.commit()
        except Exception as exc:
            logger.exception("Document processing failed for %s", document_id)
            await db.rollback()
            document = await db.get(Document, document_id)
            if document:
                document.status = "failed"
                document.error_message = str(exc)[:2000]
                await db.commit()
            raise
