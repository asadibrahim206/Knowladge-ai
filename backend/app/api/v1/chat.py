import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.identity import User, Membership
from app.models.knowledge import Conversation, Message
from app.schemas.chat import (
    ChatRequest,
    ChatResponse,
    ConversationResponse,
    MessageResponse,
)
from app.api.v1.documents import get_accessible_kb
from app.services.retrieval import retrieve_relevant_chunks
from app.services.rag import generate_rag_answer

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])


async def get_accessible_conversation(
    conversation_id: UUID,
    user: User,
    db: AsyncSession,
) -> Conversation:
    result = await db.execute(
        select(Conversation)
        .join(
            Membership,
            Membership.organization_id == Conversation.organization_id,
        )
        .where(
            Conversation.id == conversation_id,
            Conversation.user_id == user.id,
            Membership.user_id == user.id,
        )
    )

    conversation = result.scalar_one_or_none()

    if not conversation:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found",
        )

    return conversation


def serialize_conversation(
    conversation: Conversation,
) -> dict[str, Any]:
    return {
        "id": conversation.id,
        "knowledge_base_id": conversation.knowledge_base_id,
        "title": conversation.title,
        "created_at": conversation.created_at,
    }


def serialize_message(message: Message) -> dict[str, Any]:
    return {
        "id": message.id,
        "role": message.role,
        "content": message.content,
        "citations": message.citations or [],
        "created_at": message.created_at,
    }


def build_citations(
    retrieved_chunks: list[dict],
) -> list[dict[str, Any]]:
    citations = []

    for index, chunk in enumerate(retrieved_chunks, start=1):
        citations.append(
            {
                "reference": index,
                "document_id": chunk["document_id"],
                "chunk_id": chunk["chunk_id"],
                "filename": chunk["filename"],
                "chunk_index": chunk["chunk_index"],
                "page_number": chunk["page_number"],
                "similarity": chunk["similarity"],
                "excerpt": chunk["content"][:600],
            }
        )

    return citations


@router.post(
    "/knowledge-bases/{knowledge_base_id}/conversations",
    response_model=ConversationResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_conversation(
    knowledge_base_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    kb = await get_accessible_kb(knowledge_base_id, user, db)

    conversation = Conversation(
        organization_id=kb.organization_id,
        knowledge_base_id=kb.id,
        user_id=user.id,
        title="New conversation",
    )

    db.add(conversation)
    await db.commit()
    await db.refresh(conversation)

    return serialize_conversation(conversation)


@router.get(
    "/conversations",
    response_model=list[ConversationResponse],
)
async def list_conversations(
    knowledge_base_id: UUID | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    query = (
        select(Conversation)
        .join(
            Membership,
            Membership.organization_id == Conversation.organization_id,
        )
        .where(
            Conversation.user_id == user.id,
            Membership.user_id == user.id,
        )
    )

    if knowledge_base_id:
        query = query.where(
            Conversation.knowledge_base_id == knowledge_base_id
        )

    query = query.order_by(Conversation.created_at.desc())

    result = await db.execute(query)

    return [
        serialize_conversation(item)
        for item in result.scalars().all()
    ]


@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=list[MessageResponse],
)
async def get_conversation_messages(
    conversation_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await get_accessible_conversation(
        conversation_id,
        user,
        db,
    )

    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
    )

    return [
        serialize_message(message)
        for message in result.scalars().all()
    ]


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=ChatResponse,
)
async def send_message(
    conversation_id: UUID,
    payload: ChatRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conversation = await get_accessible_conversation(
        conversation_id,
        user,
        db,
    )

    if not conversation.knowledge_base_id:
        raise HTTPException(
            status_code=409,
            detail="This conversation is no longer linked to a Knowledge Base.",
        )

    # Save the user's question first.
    user_message = Message(
        conversation_id=conversation.id,
        role="user",
        content=payload.question.strip(),
        citations=[],
    )

    db.add(user_message)

    # Give the conversation a title based on its first question.
    if conversation.title == "New conversation":
        conversation.title = payload.question.strip()[:80]

    await db.commit()
    await db.refresh(user_message)

    # Retrieve relevant document chunks.
    try:
        retrieved_chunks = await retrieve_relevant_chunks(
            db=db,
            knowledge_base_id=conversation.knowledge_base_id,
            question=payload.question,
            top_k=payload.top_k,
        )

        # Generate the answer using Gemini.
        answer = await generate_rag_answer(
            question=payload.question,
            retrieved_chunks=retrieved_chunks,
        )

    except Exception as exc:
        logger.exception(
            "RAG response generation failed for conversation %s",
            conversation.id,
        )

        raise HTTPException(
            status_code=502,
            detail=(
                "Your question was saved, but the AI provider could not "
                "complete the response. Gemini may be temporarily busy or "
                "unavailable. Please try sending the question again in a moment."
            ),
        ) from exc

    citations = build_citations(retrieved_chunks)

    # Save the assistant's answer and its retrieved sources.
    assistant_message = Message(
        conversation_id=conversation.id,
        role="assistant",
        content=answer,
        citations=citations,
    )

    db.add(assistant_message)
    await db.commit()
    await db.refresh(assistant_message)

    return {
        "conversation_id": conversation.id,
        "user_message": serialize_message(user_message),
        "assistant_message": serialize_message(assistant_message),
    }