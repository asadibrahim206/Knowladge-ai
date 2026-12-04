
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ChangeEvent
} from "react";

import {
  BookOpen,
  BrainCircuit,
  Files,
  LayoutDashboard,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Trash2,
  RefreshCw,
  MessageSquare,
  Send,
  PlusCircle,
  ChevronRight,
  AlertCircle
} from "lucide-react";

const API = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

type Org = {
  id: string;
  name: string;
  slug: string;
  role: string;
};

type User = {
  id: string;
  email: string;
  full_name: string;
};

type KB = {
  id: string;
  organization_id: string;
  name: string;
  description?: string;
};

type Doc = {
  id: string;
  filename: string;
  status: string;
  page_count?: number | null;
  error_message?: string | null;
  created_at: string;
};

type Conversation = {
  id: string;
  knowledge_base_id: string | null;
  title: string;
  created_at: string;
};

type Citation = {
  reference: number;
  document_id: string;
  chunk_id: string;
  filename: string;
  chunk_index: number;
  page_number?: number | null;
  similarity: number;
  excerpt: string;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  created_at: string;
};

type Page = "overview" | "documents" | "knowledge-bases" | "assistant";

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("ka_access"));
  const [user, setUser] = useState<User | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [orgName, setOrgName] = useState("");

  const [register, setRegister] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const [activeOrg, setActiveOrg] = useState("");
  const [knowledgeBases, setKnowledgeBases] = useState<KB[]>([]);
  const [activeKb, setActiveKb] = useState("");
  const [documents, setDocuments] = useState<Doc[]>([]);

  const [newKbName, setNewKbName] = useState("");
  const [newKbDescription, setNewKbDescription] = useState("");

  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState("");

  // Controls sidebar navigation.
  const [activePage, setActivePage] = useState<Page>("overview");

  // AI assistant / conversation state.
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState("");

  const request = useCallback(async (path: string, options: RequestInit = {}) => {
    const headers = new Headers(options.headers);

    if (!(options.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }

    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await fetch(`${API}${path}`, {
      ...options,
      headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.detail || "Request failed");
    }

    return data;
  }, [token]);

  const loadDashboard = useCallback(async () => {
    const [me, organizations] = await Promise.all([
      request("/api/v1/auth/me"),
      request("/api/v1/organizations")
    ]);

    setUser(me);
    setOrgs(organizations);

    if (!activeOrg && organizations.length) {
      setActiveOrg(organizations[0].id);
    }
  }, [request, activeOrg]);

  useEffect(() => {
    if (token) {
      loadDashboard().catch(() => {
        localStorage.removeItem("ka_access");
        setToken(null);
      });
    }
  }, [token, loadDashboard]);

  useEffect(() => {
    if (!token || !activeOrg) return;

    request(`/api/v1/organizations/${activeOrg}/knowledge-bases`)
      .then((items: KB[]) => {
        setKnowledgeBases(items);

        setActiveKb(current =>
          items.some(k => k.id === current)
            ? current
            : items[0]?.id || ""
        );
      })
      .catch(err => setNotice(err.message));
  }, [token, activeOrg, request]);

  const loadDocuments = useCallback(async () => {
    if (!activeKb) {
      setDocuments([]);
      return;
    }

    const items = await request(
      `/api/v1/knowledge-bases/${activeKb}/documents`
    );

    setDocuments(items);
  }, [activeKb, request]);

  useEffect(() => {
    loadDocuments().catch(err => setNotice(err.message));
  }, [loadDocuments]);

  // Load conversations whenever the selected Knowledge Base changes.
  useEffect(() => {
    if (!token || !activeKb || activePage !== "assistant") return;

    let cancelled = false;
    setChatLoading(true);
    setChatError("");
    request(`/api/v1/conversations?knowledge_base_id=${activeKb}`)
      .then((items: Conversation[]) => {
        if (cancelled) return;
        setConversations(items);
        setActiveConversationId(current =>
          items.some(item => item.id === current) ? current : items[0]?.id || ""
        );
        if (!items.length) setChatMessages([]);
      })
      .catch(err => {
        if (!cancelled) setChatError(err instanceof Error ? err.message : "Could not load conversations.");
      })
      .finally(() => {
        if (!cancelled) setChatLoading(false);
      });

    return () => { cancelled = true; };
  }, [token, activeKb, activePage, request]);

  // Load the selected conversation's message history.
  useEffect(() => {
    if (!token || !activeConversationId || activePage !== "assistant") {
      if (!activeConversationId) setChatMessages([]);
      return;
    }

    let cancelled = false;
    setChatLoading(true);
    request(`/api/v1/conversations/${activeConversationId}/messages`)
      .then((items: ChatMessage[]) => {
        if (!cancelled) setChatMessages(items);
      })
      .catch(err => {
        if (!cancelled) setChatError(err instanceof Error ? err.message : "Could not load chat history.");
      })
      .finally(() => {
        if (!cancelled) setChatLoading(false);
      });

    return () => { cancelled = true; };
  }, [token, activeConversationId, activePage, request]);

  useEffect(() => {
    if (
      !activeKb ||
      !documents.some(d => ["queued", "processing"].includes(d.status))
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      loadDocuments().catch(() => undefined);
    }, 4000);

    return () => window.clearInterval(timer);
  }, [activeKb, documents, loadDocuments]);

  async function submitAuth(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");

    try {
      if (register) {
        await request("/api/v1/auth/register", {
          method: "POST",
          body: JSON.stringify({
            email,
            password,
            full_name: fullName,
            organization_name: orgName
          })
        });
      }

      const form = new URLSearchParams({ username: email, password });

      const response = await fetch(`${API}/api/v1/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: form
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Login failed");
      }

      localStorage.setItem("ka_access", data.access_token);
      setToken(data.access_token);
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : "Something went wrong"
      );
    } finally {
      setBusy(false);
    }
  }

  function logout() {
    localStorage.removeItem("ka_access");
    setToken(null);
    setUser(null);
    setOrgs([]);
    setKnowledgeBases([]);
    setDocuments([]);
    setConversations([]);
    setActiveConversationId("");
    setChatMessages([]);
    setChatInput("");
  }

  async function createKb(e: FormEvent) {
    e.preventDefault();

    if (!activeOrg || !newKbName.trim()) return;

    try {
      const kb = await request(
        `/api/v1/organizations/${activeOrg}/knowledge-bases`,
        {
          method: "POST",
          body: JSON.stringify({
            name: newKbName,
            description: newKbDescription
          })
        }
      );

      setKnowledgeBases(items => [kb, ...items]);
      setActiveKb(kb.id);
      setNewKbName("");
      setNewKbDescription("");
      setNotice("Knowledge base created successfully.");
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : "Could not create knowledge base"
      );
    }
  }

  async function startConversation() {
    if (!activeKb) {
      setChatError("Select a Knowledge Base before starting a conversation.");
      return;
    }

    setChatError("");
    setChatLoading(true);
    try {
      const created: Conversation = await request(
        `/api/v1/knowledge-bases/${activeKb}/conversations`,
        { method: "POST" }
      );
      setConversations(items => [created, ...items]);
      setActiveConversationId(created.id);
      setChatMessages([]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Could not create a conversation.");
    } finally {
      setChatLoading(false);
    }
  }

  async function sendChatMessage(e: FormEvent) {
    e.preventDefault();
    const question = chatInput.trim();
    if (!question || chatSending || !activeKb) return;

    setChatSending(true);
    setChatError("");
    setChatInput("");
    let conversationId = activeConversationId;

    try {
      if (!conversationId) {
        const created: Conversation = await request(
          `/api/v1/knowledge-bases/${activeKb}/conversations`,
          { method: "POST" }
        );
        conversationId = created.id;
        setConversations(items => [created, ...items]);
        setActiveConversationId(created.id);
      }

      const result = await request(
        `/api/v1/conversations/${conversationId}/messages`,
        {
          method: "POST",
          body: JSON.stringify({ question, top_k: 5 })
        }
      );

      setChatMessages(items => [
        ...items,
        result.user_message as ChatMessage,
        result.assistant_message as ChatMessage
      ]);
      setConversations(items =>
        items.map(item =>
          item.id === conversationId
            ? { ...item, title: item.title === "New conversation" ? question.slice(0, 80) : item.title }
            : item
        )
      );
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "The assistant could not answer. Please try again.");
      // The API saves the user's question before calling Gemini. Reload history
      // so a provider outage does not make the saved question disappear.
      if (conversationId) {
        try {
          const history = await request(`/api/v1/conversations/${conversationId}/messages`);
          setChatMessages(history);
        } catch {
          // Keep the original provider/API error visible.
        }
      }
      setChatInput(question);
    } finally {
      setChatSending(false);
    }
  }

  async function uploadFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);

    if (!activeKb || !files.length) return;

    setUploading(true);
    setNotice("");

    try {
      for (const file of files) {
        const body = new FormData();
        body.append("file", file);

        await request(
          `/api/v1/knowledge-bases/${activeKb}/documents`,
          {
            method: "POST",
            body
          }
        );
      }

      await loadDocuments();
      setNotice(`${files.length} file(s) queued for processing.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function deleteDoc(id: string) {
    if (!window.confirm("Delete this document and its processed chunks?")) {
      return;
    }

    try {
      await request(`/api/v1/documents/${id}`, {
        method: "DELETE"
      });

      await loadDocuments();
      setNotice("Document deleted.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Delete failed");
    }
  }

  if (!token) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand-mark">
            <BrainCircuit size={24} />
          </div>

          <p className="eyebrow">ENTERPRISE KNOWLEDGE PLATFORM</p>

          <h1>
            {register ? "Create your workspace" : "Welcome to KnowledgeAI"}
          </h1>

          <p className="muted">
            Bring your organization's knowledge together.
            Ask better questions and find trusted answers.
          </p>

          <form onSubmit={submitAuth}>
            {register && (
              <>
                <label>
                  Full name
                  <input
                    required
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    placeholder="Your name"
                  />
                </label>

                <label>
                  Organization
                  <input
                    required
                    value={orgName}
                    onChange={e => setOrgName(e.target.value)}
                    placeholder="Company name"
                  />
                </label>
              </>
            )}

            <label>
              Email address
              <input
                required
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </label>

            <label>
              Password
              <input
                required
                type="password"
                minLength={10}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 10 characters"
              />
            </label>

            {message && <div className="error">{message}</div>}

            <button className="primary full" disabled={busy}>
              {busy
                ? "Please wait..."
                : register
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>

          <button
            className="link-button"
            onClick={() => {
              setRegister(!register);
              setMessage("");
            }}
          >
            {register
              ? "Already have an account? Sign in"
              : "New to KnowledgeAI? Create an account"}
          </button>
        </section>

        <div className="auth-foot">
          Secure workspace · Grounded AI · Your knowledge, connected
        </div>
      </main>
    );
  }

  const pageTitles: Record<Page, string> = {
    overview: "Overview",
    documents: "Documents",
    "knowledge-bases": "Knowledge bases",
    assistant: "AI Assistant"
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <BrainCircuit size={21} />
          </div>

          <span>
            Knowledge<span className="brand-accent">AI</span>
          </span>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <button
          className={`nav-item ${activePage === "overview" ? "active" : ""}`}
          onClick={() => setActivePage("overview")}
        >
          <LayoutDashboard size={17} /> Overview
        </button>

        <button
          className={`nav-item ${activePage === "documents" ? "active" : ""}`}
          onClick={() => setActivePage("documents")}
        >
          <Files size={17} /> Documents
        </button>

        <button
          className={`nav-item ${activePage === "knowledge-bases" ? "active" : ""}`}
          onClick={() => setActivePage("knowledge-bases")}
        >
          <BookOpen size={17} /> Knowledge bases
        </button>

        <button
          className={`nav-item ${activePage === "assistant" ? "active" : ""}`}
          onClick={() => setActivePage("assistant")}
        >
          <Sparkles size={17} /> AI assistant
        </button>

        <div className="sidebar-bottom">
          <div className="secure">
            <ShieldCheck size={16} /> Workspace secured
          </div>

          <button className="nav-item" onClick={logout}>
            <LogOut size={17} /> Sign out
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <span className="muted small">Workspace /</span>{" "}
            <strong>{pageTitles[activePage]}</strong>
          </div>

          <div className="profile">
            <div className="avatar">
              {user?.full_name?.slice(0, 1).toUpperCase()}
            </div>
            <span>{user?.full_name}</span>
          </div>
        </header>

        {activePage === "overview" && (
          <>
            <section className="welcome">
              <div>
                <p className="eyebrow">WORKSPACE OVERVIEW</p>
                <h1>Your knowledge workspace.</h1>
                <p className="muted">
                  Manage your organizations, knowledge bases and documents
                  from one place.
                </p>
              </div>

              <div className="welcome-icon">
                <BrainCircuit size={44} />
              </div>
            </section>

            <section className="stats">
              <div className="stat-card">
                <span className="stat-label">ORGANIZATIONS</span>
                <strong>{orgs.length}</strong>
                <span className="stat-note">Your workspaces</span>
              </div>

              <div className="stat-card">
                <span className="stat-label">KNOWLEDGE BASES</span>
                <strong>{knowledgeBases.length}</strong>
                <span className="stat-note">In selected organization</span>
              </div>

              <div className="stat-card">
                <span className="stat-label">DOCUMENTS</span>
                <strong>{documents.length}</strong>
                <span className="stat-note">In selected knowledge base</span>
              </div>

              <div className="stat-card">
                <span className="stat-label">READY</span>
                <strong>
                  {documents.filter(d => d.status === "ready").length}
                </strong>
                <span className="stat-note">Successfully processed</span>
              </div>
            </section>

            <section className="section-head">
              <div>
                <h2>Workspace shortcuts</h2>
                <p className="muted">
                  Choose what you want to manage.
                </p>
              </div>
            </section>

            <section className="panel">
              <button
                className="secondary"
                onClick={() => setActivePage("knowledge-bases")}
              >
                <BookOpen size={17} /> Manage knowledge bases
              </button>

              <button
                className="secondary"
                onClick={() => setActivePage("documents")}
              >
                <Files size={17} /> Manage documents
              </button>
            </section>
          </>
        )}

        {activePage === "knowledge-bases" && (
          <>
            <section className="welcome">
              <div>
                <p className="eyebrow">KNOWLEDGE MANAGEMENT</p>
                <h1>Manage your knowledge bases.</h1>
                <p className="muted">
                  Create separate collections of knowledge for your documents.
                </p>
              </div>

              <div className="welcome-icon">
                <BookOpen size={44} />
              </div>
            </section>

            <section className="panel">
              <label>
                Organization
                <select
                  value={activeOrg}
                  onChange={e => setActiveOrg(e.target.value)}
                >
                  <option value="">Select organization</option>
                  {orgs.map(org => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </label>

              <form className="create-kb" onSubmit={createKb}>
                <input
                  required
                  value={newKbName}
                  onChange={e => setNewKbName(e.target.value)}
                  placeholder="Knowledge base name"
                  aria-label="Knowledge base name"
                />

                <input
                  value={newKbDescription}
                  onChange={e => setNewKbDescription(e.target.value)}
                  placeholder="Description (optional)"
                  aria-label="Knowledge base description"
                />

                <button className="secondary" disabled={!activeOrg}>
                  <Plus size={16} /> Create base
                </button>
              </form>
            </section>

            {notice && <div className="notice">{notice}</div>}

            <section className="section-head">
              <div>
                <h2>Your knowledge bases</h2>
                <p className="muted">
                  {knowledgeBases.length} knowledge base(s) in this organization.
                </p>
              </div>

              <button
                className="secondary"
                onClick={() => {
                  if (!activeOrg) return;

                  request(
                    `/api/v1/organizations/${activeOrg}/knowledge-bases`
                  )
                    .then(setKnowledgeBases)
                    .catch(err => setNotice(err.message));
                }}
              >
                <RefreshCw size={15} /> Refresh
              </button>
            </section>

            <section className="document-list">
              {knowledgeBases.map(kb => (
                <article className="document-row" key={kb.id}>
                  <div className="file-icon">
                    <BookOpen size={20} />
                  </div>

                  <div className="document-info">
                    <strong>{kb.name}</strong>
                    <span className="muted small">
                      {kb.description || "No description provided"}
                    </span>
                  </div>

                  <span className="status status-ready">
                    {activeKb === kb.id ? "SELECTED" : "AVAILABLE"}
                  </span>

                  <button
                    className="secondary"
                    onClick={() => {
                      setActiveKb(kb.id);
                      setActivePage("documents");
                      setNotice("");
                    }}
                  >
                    Open
                  </button>
                </article>
              ))}

              {!knowledgeBases.length && (
                <div className="empty">
                  <Search size={25} />
                  <h3>No knowledge bases found</h3>
                  <p className="muted">
                    Create your first knowledge base using the form above.
                  </p>
                </div>
              )}
            </section>
          </>
        )}

        {activePage === "documents" && (
          <>
            <section className="welcome">
              <div>
                <p className="eyebrow">DOCUMENT KNOWLEDGE PIPELINE</p>
                <h1>Turn files into knowledge.</h1>
                <p className="muted">
                  Upload documents, process their contents and prepare them
                  for grounded AI search.
                </p>
              </div>

              <div className="welcome-icon">
                <BrainCircuit size={44} />
              </div>
            </section>

            <section className="stats">
              <div className="stat-card">
                <span className="stat-label">WORKSPACES</span>
                <strong>{orgs.length}</strong>
                <span className="stat-note">
                  Organizations you belong to
                </span>
              </div>

              <div className="stat-card">
                <span className="stat-label">DOCUMENTS</span>
                <strong>{documents.length}</strong>
                <span className="stat-note">
                  In this knowledge base
                </span>
              </div>

              <div className="stat-card">
                <span className="stat-label">READY</span>
                <strong>
                  {documents.filter(d => d.status === "ready").length}
                </strong>
                <span className="stat-note">Successfully processed</span>
              </div>
            </section>

            <section className="section-head">
              <div>
                <h2>Knowledge workspace</h2>
                <p className="muted">
                  Choose an organization and knowledge base to manage its documents.
                </p>
              </div>

              <span className="pill">PHASE 2 · INGESTION</span>
            </section>

            <section className="panel">
              <div className="field-row">
                <label>
                  Organization
                  <select
                    value={activeOrg}
                    onChange={e => setActiveOrg(e.target.value)}
                  >
                    <option value="">Select organization</option>
                    {orgs.map(org => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Knowledge base
                  <select
                    value={activeKb}
                    onChange={e => setActiveKb(e.target.value)}
                  >
                    <option value="">Select knowledge base</option>
                    {knowledgeBases.map(kb => (
                      <option key={kb.id} value={kb.id}>
                        {kb.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <form className="create-kb" onSubmit={createKb}>
                <input
                  required
                  value={newKbName}
                  onChange={e => setNewKbName(e.target.value)}
                  placeholder="New knowledge base name"
                  aria-label="New knowledge base name"
                />

                <input
                  value={newKbDescription}
                  onChange={e => setNewKbDescription(e.target.value)}
                  placeholder="Description (optional)"
                  aria-label="Description"
                />

                <button className="secondary" disabled={!activeOrg}>
                  <Plus size={16} /> Create base
                </button>
              </form>

              <div className="upload-zone">
                <UploadCloud size={30} />
                <h3>Upload your source documents</h3>
                <p className="muted">
                  PDF, DOCX, TXT or Markdown · Up to 25 MB per file
                </p>

                <label
                  className={`primary upload-button ${
                    !activeKb || uploading ? "disabled" : ""
                  }`}
                >
                  {uploading ? "Uploading…" : "Choose files"}

                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    multiple
                    disabled={!activeKb || uploading}
                    onChange={uploadFiles}
                  />
                </label>

                <span className="muted small">
                  Files are stored in your workspace and processed in the background.
                </span>
              </div>
            </section>

            {notice && <div className="notice">{notice}</div>}

            <section className="section-head">
              <div>
                <h2>Documents</h2>
                <p className="muted">
                  Processing status updates automatically while jobs are running.
                </p>
              </div>

              <button
                className="secondary"
                onClick={() => loadDocuments().catch(err => setNotice(err.message))}
              >
                <RefreshCw size={15} /> Refresh
              </button>
            </section>

            <section className="document-list">
              {documents.map(doc => (
                <article className="document-row" key={doc.id}>
                  <div className="file-icon">
                    <Files size={20} />
                  </div>

                  <div className="document-info">
                    <strong>{doc.filename}</strong>
                    <span className="muted small">
                      {new Date(doc.created_at).toLocaleString()}
                      {doc.page_count ? ` · ${doc.page_count} pages` : ""}
                    </span>

                    {doc.error_message && (
                      <span className="doc-error">
                        {doc.error_message}
                      </span>
                    )}
                  </div>

                  <span className={`status status-${doc.status}`}>
                    {doc.status}
                  </span>

                  <button
                    className="icon-button"
                    title="Delete document"
                    onClick={() => deleteDoc(doc.id)}
                  >
                    <Trash2 size={17} />
                  </button>
                </article>
              ))}

              {!documents.length && (
                <div className="empty">
                  <Search size={25} />
                  <h3>
                    {activeKb ? "No documents yet" : "Select a knowledge base"}
                  </h3>
                  <p className="muted">
                    {activeKb
                      ? "Upload your first PDF, Word or text document to begin."
                      : "Choose an existing base or create one above."}
                  </p>
                </div>
              )}
            </section>
          </>
        )}

        {activePage === "assistant" && (
          <section className="assistant-page">
            <div className="assistant-heading">
              <div>
                <p className="eyebrow">RETRIEVAL-AUGMENTED GENERATION</p>
                <h1>Ask your knowledge.</h1>
                <p className="muted">
                  Get answers grounded in your uploaded documents, with source references.
                </p>
              </div>
              <div className="assistant-heading-icon"><Sparkles size={30} /></div>
            </div>

            <div className="assistant-toolbar panel">
              <label>
                Knowledge Base
                <select
                  value={activeKb}
                  onChange={e => {
                    setActiveKb(e.target.value);
                    setActiveConversationId("");
                    setConversations([]);
                    setChatMessages([]);
                    setChatError("");
                  }}
                >
                  <option value="">Select a Knowledge Base</option>
                  {knowledgeBases.map(kb => (
                    <option key={kb.id} value={kb.id}>{kb.name}</option>
                  ))}
                </select>
              </label>
              <button className="secondary" onClick={startConversation} disabled={!activeKb || chatLoading || chatSending}>
                <PlusCircle size={16} /> New chat
              </button>
            </div>

            {chatError && (
              <div className="chat-error"><AlertCircle size={17} /> <span>{chatError}</span></div>
            )}

            <div className="assistant-layout">
              <aside className="conversation-panel">
                <div className="conversation-panel-head">
                  <strong>Conversations</strong>
                  <span>{conversations.length}</span>
                </div>
                {conversations.map(conversation => (
                  <button
                    key={conversation.id}
                    className={`conversation-item ${activeConversationId === conversation.id ? "selected" : ""}`}
                    onClick={() => {
                      setActiveConversationId(conversation.id);
                      setChatError("");
                    }}
                  >
                    <MessageSquare size={16} />
                    <span>
                      <strong>{conversation.title || "New conversation"}</strong>
                      <small>{new Date(conversation.created_at).toLocaleDateString()}</small>
                    </span>
                    <ChevronRight size={15} />
                  </button>
                ))}
                {!conversations.length && (
                  <div className="conversation-empty">
                    <MessageSquare size={22} />
                    <p>No conversations yet.</p>
                    <small>Start a new chat to ask questions.</small>
                  </div>
                )}
              </aside>

              <div className="chat-panel">
                <div className="chat-topline">
                  <div>
                    <strong>{conversations.find(item => item.id === activeConversationId)?.title || "New conversation"}</strong>
                    <span>Answers are generated from the selected Knowledge Base</span>
                  </div>
                  <span className="grounded-pill"><ShieldCheck size={13} /> GROUNDED</span>
                </div>

                <div className="chat-messages">
                  {!activeKb ? (
                    <div className="chat-welcome">
                      <BookOpen size={34} />
                      <h3>Select a Knowledge Base</h3>
                      <p>Choose the documents you want KnowledgeAI to use when answering.</p>
                    </div>
                  ) : !chatMessages.length && !chatLoading ? (
                    <div className="chat-welcome">
                      <Sparkles size={34} />
                      <h3>What would you like to know?</h3>
                      <p>Ask a question about your uploaded documents. KnowledgeAI will retrieve relevant passages and cite its sources.</p>
                      <button className="suggestion" onClick={() => setChatInput("Summarize the key points in my documents.")}>
                        Summarize the key points in my documents <ChevronRight size={15} />
                      </button>
                      <button className="suggestion" onClick={() => setChatInput("What are the most important facts I should know?")}>
                        What are the most important facts I should know? <ChevronRight size={15} />
                      </button>
                    </div>
                  ) : (
                    chatMessages.map(message => (
                      <article className={`chat-message ${message.role}`} key={message.id}>
                        <div className="message-avatar">
                          {message.role === "assistant" ? <BrainCircuit size={17} /> : <span>{user?.full_name?.slice(0, 1).toUpperCase() || "U"}</span>}
                        </div>
                        <div className="message-body">
                          <div className="message-meta">
                            <strong>{message.role === "assistant" ? "KnowledgeAI" : "You"}</strong>
                            <time>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                          </div>
                          <div className="message-content">{message.content}</div>
                          {message.role === "assistant" && message.citations?.length > 0 && (
                            <div className="citation-list">
                              <strong className="citation-heading">Sources used</strong>
                              {message.citations.map(citation => (
                                <details className="citation-card" key={citation.chunk_id}>
                                  <summary>
                                    <span className="citation-number">[{citation.reference}]</span>
                                    <span className="citation-file">{citation.filename}</span>
                                    <span className="citation-score">{Math.round(citation.similarity * 100)}% match</span>
                                  </summary>
                                  <p>{citation.excerpt}</p>
                                  <small>
                                    Chunk {citation.chunk_index + 1}
                                    {citation.page_number ? ` · Page ${citation.page_number}` : ""}
                                  </small>
                                </details>
                              ))}
                            </div>
                          )}
                        </div>
                      </article>
                    ))
                  )}
                  {chatSending && (
                    <div className="assistant-thinking">
                      <span className="thinking-dot" /><span className="thinking-dot" /><span className="thinking-dot" />
                      <span>Searching documents and preparing an answer…</span>
                    </div>
                  )}
                  {chatLoading && !chatMessages.length && <div className="chat-loading">Loading conversation…</div>}
                </div>

                <form className="chat-composer" onSubmit={sendChatMessage}>
                  <textarea
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    placeholder={activeKb ? "Ask a question about your documents…" : "Select a Knowledge Base first"}
                    disabled={!activeKb || chatSending}
                    rows={2}
                    onKeyDown={e => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <div className="composer-bottom">
                    <span>Enter to send · Shift + Enter for a new line</span>
                    <button className="primary send-button" disabled={!activeKb || !chatInput.trim() || chatSending}>
                      {chatSending ? "Thinking…" : "Send"} <Send size={15} />
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </section>
        )}

        <footer>
          KnowledgeAI <span>·</span> Secure document ingestion
          <span>·</span> Gemini embeddings
        </footer>
      </main>
    </div>
  );
}
