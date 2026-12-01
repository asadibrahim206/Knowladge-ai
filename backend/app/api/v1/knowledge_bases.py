
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.dependencies import get_current_user, get_user_membership
from app.db.session import get_db
from app.models.identity import User, Membership
from app.models.knowledge import KnowledgeBase
from app.schemas.knowledge import KnowledgeBaseCreate, KnowledgeBaseResponse

router = APIRouter(tags=["knowledge bases"])


@router.post("/organizations/{organization_id}/knowledge-bases", response_model=KnowledgeBaseResponse, status_code=201)
async def create_knowledge_base(
    organization_id: UUID,
    payload: KnowledgeBaseCreate,
    user: User = Depends(get_current_user),
    membership: Membership = Depends(get_user_membership),
    db: AsyncSession = Depends(get_db),
):
    kb = KnowledgeBase(
        organization_id=organization_id,
        name=payload.name.strip(),
        description=payload.description,
        created_by=user.id,
    )
    db.add(kb)
    await db.commit()
    await db.refresh(kb)
    return KnowledgeBaseResponse(id=str(kb.id), organization_id=str(kb.organization_id), name=kb.name, description=kb.description)


@router.get("/organizations/{organization_id}/knowledge-bases")
async def list_knowledge_bases(
    organization_id: UUID,
    membership: Membership = Depends(get_user_membership),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(KnowledgeBase).where(KnowledgeBase.organization_id == organization_id).order_by(KnowledgeBase.created_at.desc()))
    return [
        {"id": str(kb.id), "organization_id": str(kb.organization_id), "name": kb.name, "description": kb.description}
        for kb in result.scalars().all()
    ]


@router.delete("/organizations/{organization_id}/knowledge-bases/{knowledge_base_id}", status_code=204)
async def delete_knowledge_base(
    organization_id: UUID,
    knowledge_base_id: UUID,
    membership: Membership = Depends(get_user_membership),
    db: AsyncSession = Depends(get_db),
):
    kb = await db.scalar(select(KnowledgeBase).where(
        KnowledgeBase.id == knowledge_base_id,
        KnowledgeBase.organization_id == organization_id,
    ))
    if not kb:
        raise HTTPException(status_code=404, detail="Knowledge base not found")
    if membership.role not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Admin privileges required")
    await db.delete(kb)
    await db.commit()
