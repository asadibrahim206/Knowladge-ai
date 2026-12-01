
from fastapi import APIRouter
from app.api.v1 import auth, organizations, knowledge_bases, documents

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(organizations.router)
api_router.include_router(knowledge_bases.router)
api_router.include_router(documents.router)
