# KnowledgeAI — Phase 2: Document ingestion

Phase 2 extends the existing Phase 1 authentication and organization foundation with a background document-ingestion pipeline.

## Included

- Authenticated, organization-scoped document upload and listing
- PDF, DOCX, TXT and Markdown text extraction
- File size limit (25 MB by default) and extension allow-list
- Shared Docker volume for files, accessible to both API and worker
- Celery + Redis background processing with visible `queued`, `processing`, `ready` and `failed` states
- Text normalization and configurable overlapping chunks
- Gemini embeddings (`gemini-embedding-001`) stored as 768-dimensional pgvector vectors
- Document deletion removes its database record/chunks and stored file
- React UI for knowledge-base creation, upload, status refresh and deletion

Scanned/image-only PDFs are not OCR processed in this phase. They will be marked failed with a clear message if no extractable text is present.

## Setup (Windows / Git Bash)

1. Extract the project ZIP. Keep `backend/`, `frontend/`, `docker-compose.yml`, `.env.example` and `.gitignore` in the same project root.
2. Create your environment file:

   ```bash
   cp .env.example .env
   ```

3. Open `.env` and set `GEMINI_API_KEY` to your own key. Replace `JWT_SECRET_KEY` with a long random secret. Never commit `.env` or share screenshots containing the key.
4. Build and start services:

   ```bash
   docker compose up --build -d
   ```

5. Apply database migrations (Phase 1 migration already creates the document and chunk tables):

   ```bash
   docker compose exec api alembic upgrade head
   ```

6. Check services:

   ```bash
   docker compose ps
   docker compose logs -f api worker
   ```

7. Open the app at http://localhost:5173 and sign in with your existing Phase 1 account. Select an organization, create/select a knowledge base, then upload a supported file. API documentation is at http://localhost:8000/docs.

## Important: preserve your database

Do **not** run `docker compose down -v` if you want to keep your existing users and workspace. `postgres_data` contains your database. `document_uploads` contains uploaded source files. Back up both volumes before making destructive changes.

## API routes

- `POST /api/v1/knowledge-bases/{knowledge_base_id}/documents` — multipart upload (`file` field), returns HTTP 202
- `GET /api/v1/knowledge-bases/{knowledge_base_id}/documents` — list documents and processing status
- `GET /api/v1/documents/{document_id}` — document status/details
- `DELETE /api/v1/documents/{document_id}` — delete document and chunks

All document routes require a Phase 1 bearer access token and verify that the caller belongs to the organization owning the knowledge base.

## Processing notes

- Chat generation and embeddings are separate provider concerns. The chat model remains `GEMINI_MODEL`; vector creation uses `EMBEDDING_MODEL`.
- The database schema uses `Vector(768)`, so the embedding request explicitly asks Gemini for 768 dimensions.
- If `GEMINI_API_KEY` is missing or embedding fails, the document becomes `failed` and the reason is displayed in the UI. The worker logs contain the full diagnostic traceback.
- API and worker use the same image but have separate commands: API runs Uvicorn; worker runs Celery. Uploaded files are shared through the `document_uploads` volume.
