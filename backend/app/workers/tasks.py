import asyncio
from uuid import UUID
from app.workers.celery_app import celery_app
from app.services.document_processing import process_document


@celery_app.task(name="knowledgeai.ping")
def ping():
    return {"status": "ok", "message": "KnowledgeAI worker is ready"}


@celery_app.task(name="knowledgeai.process_document", bind=True, autoretry_for=(ConnectionError, TimeoutError), retry_backoff=True, retry_kwargs={"max_retries": 3})
def process_document_task(self, document_id: str):
    asyncio.run(process_document(UUID(document_id)))
    return {"document_id": document_id, "status": "processed"}
