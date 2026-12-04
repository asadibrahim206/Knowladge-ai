# KnowledgeAI

KnowledgeAI is a full-stack Retrieval-Augmented Generation (RAG) workspace. It lets users create organizations and Knowledge Bases, upload documents, process them asynchronously, and ask questions with source citations.

## Included functionality

- JWT authentication and organization workspaces
- Knowledge Base creation and selection
- PDF, DOCX, TXT and Markdown document upload
- Background document extraction, chunking and Gemini embeddings using Celery + Redis
- PostgreSQL with pgvector semantic retrieval
- Gemini-powered RAG answers with document citations
- AI Assistant UI with conversation history, Knowledge Base selection and source excerpts
- Bounded retry/backoff for transient Gemini rate-limit and server errors
- Docker Compose development environment

## Requirements

- Docker Desktop with Docker Compose
- A Gemini API key with access to the configured Gemini models

## First-time setup

1. Keep a backup of your existing project and `.env` file.
2. Copy `.env.example` to `.env` in the project root.
3. Add your Gemini API key to `.env` as `GEMINI_API_KEY=...`.
4. Set a strong random `JWT_SECRET_KEY` in `.env`.
5. Start the stack:

   ```bash
   docker compose up --build -d
   ```

6. Check service status:

   ```bash
   docker compose ps
   ```

7. Open the frontend at http://localhost:5173.
8. Register or sign in, create a Knowledge Base, upload documents, and wait until their status is `ready`.
9. Open **AI assistant**, select that Knowledge Base, and start asking questions.

## Useful commands

View API logs:

```bash
docker compose logs -f api
```

View background worker logs:

```bash
docker compose logs -f worker
```

Rebuild only the frontend:

```bash
docker compose up -d --build frontend
```

Rebuild the backend API and worker:

```bash
docker compose up -d --build api worker
```

Stop the stack without deleting database data:

```bash
docker compose down
```

**Do not use `docker compose down -v` unless you intentionally want to delete the PostgreSQL and uploaded-document volumes.**

## Environment

The Compose file expects a root-level `.env` file. `.env.example` is a safe template and does not contain an API key. Do not commit your real `.env` file or share it publicly.

## Notes

- The first question may take longer because the API must create an embedding and call Gemini.
- Transient Gemini 429/5xx errors are retried with bounded exponential backoff. If Gemini remains unavailable after retries, the API returns a user-friendly error and the saved question remains in the conversation history.
- The application uses Gemini for both document embeddings and answer generation. The embedding output is configured to 768 dimensions to match the pgvector column.
- Scanned/image-only PDFs are not OCR processed in this version; they need selectable text to be indexed.


## Gemini model fallback

KnowledgeAI uses `GEMINI_MODEL` as its primary answer-generation model. If that model continues returning transient errors after bounded retries, the backend automatically tries `GEMINI_FALLBACK_MODEL` with the same Gemini API key. The default fallback is `gemini-3.5-flash-lite`. This is a model-level fallback within Gemini, not a second provider, and does not require another API key.

Set these in your local `.env` file:

```env
LLM_PROVIDER=gemini
GEMINI_MODEL=gemini-3.8-flash
GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite
```

Do not commit `.env` or share API keys. The fallback is used for answer generation; document/question embeddings continue using the configured Gemini embedding model.
