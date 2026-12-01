from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.identity import User, Membership
from app.models.knowledge import Document, KnowledgeBase
from app.workers.tasks import process_document_task

router = APIRouter(tags=["documents"])
ALLOWED = {".pdf", ".docx", ".txt", ".md"}


async def get_accessible_kb(knowledge_base_id: UUID, user: User, db: AsyncSession) -> KnowledgeBase:
    result = await db.execute(
        select(KnowledgeBase)
        .join(Membership, Membership.organization_id == KnowledgeBase.organization_id)
        .where(KnowledgeBase.id == knowledge_base_id, Membership.user_id == user.id)
    )
    kb = result.scalar_one_or_none()
    if not kb:
        raise HTTPException(status_code=404, detail="Knowledge base not found")
    return kb


def serialize(document: Document) -> dict:
    return {
        "id": str(document.id), "knowledge_base_id": str(document.knowledge_base_id),
        "filename": document.filename, "content_type": document.content_type,
        "status": document.status, "page_count": document.page_count,
        "error_message": document.error_message, "created_at": document.created_at.isoformat(),
    }


@router.post("/knowledge-bases/{knowledge_base_id}/documents", status_code=status.HTTP_202_ACCEPTED)
async def upload_document(
    knowledge_base_id: UUID,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    kb = await get_accessible_kb(knowledge_base_id, user, db)
    original_name = Path(file.filename or "upload").name
    suffix = Path(original_name).suffix.lower()
    if suffix not in ALLOWED:
        raise HTTPException(status_code=415, detail="Supported formats: PDF, DOCX, TXT and Markdown")
    content = await file.read(settings.max_upload_size_mb * 1024 * 1024 + 1)
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded file is empty")
    if len(content) > settings.max_upload_size_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File exceeds the {settings.max_upload_size_mb} MB limit")
    storage_dir = Path(settings.upload_dir).resolve()
    storage_dir.mkdir(parents=True, exist_ok=True)
    document_id = uuid4()
    stored_path = storage_dir / f"{document_id}{suffix}"
    stored_path.write_bytes(content)
    document = Document(
        id=document_id, knowledge_base_id=kb.id, filename=original_name[:255],
        content_type=file.content_type or "application/octet-stream", storage_key=str(stored_path), status="queued",
    )
    db.add(document)
    await db.commit()
    try:
        process_document_task.delay(str(document_id))
    except Exception as exc:
        document.status = "failed"
        document.error_message = "Could not enqueue processing job. Check that the Redis-backed worker is running."
        await db.commit()
        raise HTTPException(status_code=503, detail=document.error_message) from exc
    return serialize(document)


@router.get("/knowledge-bases/{knowledge_base_id}/documents")
async def list_documents(
    knowledge_base_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await get_accessible_kb(knowledge_base_id, user, db)
    result = await db.execute(
        select(Document).where(Document.knowledge_base_id == knowledge_base_id).order_by(Document.created_at.desc())
    )
    return [serialize(item) for item in result.scalars().all()]


@router.get("/documents/{document_id}")
async def get_document(
    document_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Document).join(KnowledgeBase).join(Membership, Membership.organization_id == KnowledgeBase.organization_id)
        .where(Document.id == document_id, Membership.user_id == user.id)
    )
    document = result.scalar_one_or_none()
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")
    return serialize(document)


@router.delete("/documents/{document_id}", status_code=204)
async def delete_document(
    document_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Document).join(KnowledgeBase).join(Membership, Membership.organization_id == KnowledgeBase.organization_id)
        .where(Document.id == document_id, Membership.user_id == user.id)
    )
    document = result.scalar_one_or_none()
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")
    storage_path = Path(document.storage_key) if document.storage_key else None
    await db.delete(document)
    await db.commit()
    if storage_path:
        storage_path.unlink(missing_ok=True)
