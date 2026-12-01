
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.identity import User, Membership, Organization

router = APIRouter(prefix="/organizations", tags=["organizations"])


@router.get("")
async def list_organizations(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Organization, Membership.role)
        .join(Membership, Membership.organization_id == Organization.id)
        .where(Membership.user_id == user.id)
        .order_by(Organization.created_at.desc())
    )
    return [
        {"id": str(org.id), "name": org.name, "slug": org.slug, "role": role}
        for org, role in result.all()
    ]
