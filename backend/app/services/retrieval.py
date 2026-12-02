
from __future__ import annotations

import asyncio
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.knowledge import Document, DocumentChunk
from app.services.document_processing import embed_texts


async def retrieve_relevant_chunks(
    db: AsyncSession,
    knowledge_base_id: UUID,
    question: str,
    top_k: int = 5,
) -> list[dict]:
    """
    Retrieve the most relevant document chunks from one Knowledge Base.

    1. Convert the question into an embedding.
    2. Compare it with stored document embeddings using cosine distance.
    3. Return the closest chunks from ready documents only.
    """

    question = question.strip()

    if not question:
        raise ValueError("Question cannot be empty")

    top_k = max(1, min(top_k, 10))

    # Generate the question embedding using the same model and
    # dimensionality used during document ingestion.
    vectors = await asyncio.to_thread(embed_texts, [question])
    question_vector = vectors[0]

    # Smaller cosine distance means greater similarity.
    distance = DocumentChunk.embedding.cosine_distance(
        question_vector
    ).label("distance")

    query = (
        select(
            DocumentChunk,
            Document.filename,
            distance,
        )
        .join(
            Document,
            Document.id == DocumentChunk.document_id,
        )
        .where(
            DocumentChunk.knowledge_base_id == knowledge_base_id,
            DocumentChunk.embedding.is_not(None),
            Document.status == "ready",
        )
        .order_by(distance.asc())
        .limit(top_k)
    )

    result = await db.execute(query)

    retrieved = []

    for chunk, filename, cosine_distance in result.all():
        similarity = 1.0 - float(cosine_distance)

        retrieved.append({
            "chunk_id": str(chunk.id),
            "document_id": str(chunk.document_id),
            "filename": filename,
            "chunk_index": chunk.chunk_index,
            "page_number": chunk.page_number,
            "content": chunk.content,
            "similarity": round(similarity, 4),
        })

    return retrieved
