import { useCallback, useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import { BookOpen, BrainCircuit, Files, LayoutDashboard, LogOut, Plus, Search, ShieldCheck, Sparkles, UploadCloud, Trash2, RefreshCw } from "lucide-react";

const API = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
type Org = { id: string; name: string; slug: string; role: string };
type User = { id: string; email: string; full_name: string };
type KB = { id: string; organization_id: string; name: string; description?: string };
type Doc = { id: string; filename: string; status: string; page_count?: number | null; error_message?: string | null; created_at: string };

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("ka_access"));
  const [user, setUser] = useState<User | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState(""); const [orgName, setOrgName] = useState("");
  const [register, setRegister] = useState(false); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const [activeOrg, setActiveOrg] = useState(""); const [knowledgeBases, setKnowledgeBases] = useState<KB[]>([]);
  const [activeKb, setActiveKb] = useState(""); const [documents, setDocuments] = useState<Doc[]>([]);
  const [newKbName, setNewKbName] = useState(""); const [newKbDescription, setNewKbDescription] = useState("");
  const [uploading, setUploading] = useState(false); const [notice, setNotice] = useState("");

  const request = useCallback(async (path: string, options: RequestInit = {}) => {
    const headers = new Headers(options.headers);
    if (!(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const response = await fetch(`${API}${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || "Request failed");
    return data;
  }, [token]);

  const loadDashboard = useCallback(async () => {
    const [me, organizations] = await Promise.all([request("/api/v1/auth/me"), request("/api/v1/organizations")]);
    setUser(me); setOrgs(organizations);
    if (!activeOrg && organizations.length) setActiveOrg(organizations[0].id);
  }, [request, activeOrg]);

  useEffect(() => { if (token) loadDashboard().catch(() => { localStorage.removeItem("ka_access"); setToken(null); }); }, [token, loadDashboard]);
  useEffect(() => {
    if (!token || !activeOrg) return;
    request(`/api/v1/organizations/${activeOrg}/knowledge-bases`).then((items: KB[]) => {
      setKnowledgeBases(items); setActiveKb(current => items.some(k => k.id === current) ? current : items[0]?.id || "");
    }).catch(err => setNotice(err.message));
  }, [token, activeOrg, request]);
  const loadDocuments = useCallback(async () => {
    if (!activeKb) { setDocuments([]); return; }
    const items = await request(`/api/v1/knowledge-bases/${activeKb}/documents`);
    setDocuments(items);
  }, [activeKb, request]);
  useEffect(() => { loadDocuments().catch(err => setNotice(err.message)); }, [loadDocuments]);
  useEffect(() => {
    if (!activeKb || !documents.some(d => ["queued", "processing"].includes(d.status))) return;
    const timer = window.setInterval(() => loadDocuments().catch(() => undefined), 4000);
    return () => window.clearInterval(timer);
  }, [activeKb, documents, loadDocuments]);

  async function submitAuth(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMessage("");
    try {
      if (register) await request("/api/v1/auth/register", { method: "POST", body: JSON.stringify({ email, password, full_name: fullName, organization_name: orgName }) });
      const form = new URLSearchParams({ username: email, password });
      const response = await fetch(`${API}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
      const data = await response.json(); if (!response.ok) throw new Error(data.detail || "Login failed");
      localStorage.setItem("ka_access", data.access_token); setToken(data.access_token);
    } catch (err) { setMessage(err instanceof Error ? err.message : "Something went wrong"); }
    finally { setBusy(false); }
  }
  function logout() { localStorage.removeItem("ka_access"); setToken(null); setUser(null); setOrgs([]); setKnowledgeBases([]); setDocuments([]); }
  async function createKb(e: FormEvent) {
    e.preventDefault(); if (!activeOrg || !newKbName.trim()) return;
    try {
      const kb = await request(`/api/v1/organizations/${activeOrg}/knowledge-bases`, { method: "POST", body: JSON.stringify({ name: newKbName, description: newKbDescription }) });
      setKnowledgeBases(items => [kb, ...items]); setActiveKb(kb.id); setNewKbName(""); setNewKbDescription(""); setNotice("Knowledge base created.");
    } catch (err) { setNotice(err instanceof Error ? err.message : "Could not create knowledge base"); }
  }
  async function uploadFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []); if (!activeKb || !files.length) return;
    setUploading(true); setNotice("");
    try {
      for (const file of files) {
        const body = new FormData(); body.append("file", file);
        await request(`/api/v1/knowledge-bases/${activeKb}/documents`, { method: "POST", body });
      }
      await loadDocuments(); setNotice(`${files.length} file(s) queued for processing.`);
    } catch (err) { setNotice(err instanceof Error ? err.message : "Upload failed"); }
    finally { setUploading(false); e.target.value = ""; }
  }
  async function deleteDoc(id: string) {
    if (!window.confirm("Delete this document and its processed chunks?")) return;
    try { await request(`/api/v1/documents/${id}`, { method: "DELETE" }); await loadDocuments(); }
    catch (err) { setNotice(err instanceof Error ? err.message : "Delete failed"); }
  }

  if (!token) return <main className="auth-shell"><section className="auth-card"><div className="brand-mark"><BrainCircuit size={24} /></div><p className="eyebrow">ENTERPRISE KNOWLEDGE PLATFORM</p><h1>{register ? "Create your workspace" : "Welcome to KnowledgeAI"}</h1><p className="muted">Bring your organization's knowledge together. Ask better questions and find trusted answers.</p><form onSubmit={submitAuth}>{register && <><label>Full name<input required value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your name" /></label><label>Organization<input required value={orgName} onChange={e => setOrgName(e.target.value)} placeholder="Company name" /></label></>}<label>Email address<input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" /></label><label>Password<input required type="password" minLength={10} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 10 characters" /></label>{message && <div className="error">{message}</div>}<button className="primary full" disabled={busy}>{busy ? "Please wait..." : register ? "Create account" : "Sign in"}</button></form><button className="link-button" onClick={() => { setRegister(!register); setMessage(""); }}>{register ? "Already have an account? Sign in" : "New to KnowledgeAI? Create an account"}</button></section><div className="auth-foot">Secure workspace · Grounded AI · Your knowledge, connected</div></main>;

  return <div className="app-shell"><aside className="sidebar"><div className="brand"><div className="brand-mark"><BrainCircuit size={21}/></div><span>Knowledge<span className="brand-accent">AI</span></span></div><div className="workspace-label">WORKSPACE</div><button className="nav-item active"><LayoutDashboard size={17}/> Overview</button><button className="nav-item active"><Files size={17}/> Documents</button><button className="nav-item"><BookOpen size={17}/> Knowledge bases</button><button className="nav-item"><Sparkles size={17}/> AI assistant <span className="soon">PHASE 3</span></button><div className="sidebar-bottom"><div className="secure"><ShieldCheck size={16}/> Workspace secured</div><button className="nav-item" onClick={logout}><LogOut size={17}/> Sign out</button></div></aside>
    <main className="main"><header className="topbar"><div><span className="muted small">Workspace /</span> <strong>Documents</strong></div><div className="profile"><div className="avatar">{user?.full_name?.slice(0,1).toUpperCase()}</div><span>{user?.full_name}</span></div></header>
      <section className="welcome"><div><p className="eyebrow">DOCUMENT KNOWLEDGE PIPELINE</p><h1>Turn files into knowledge.</h1><p className="muted">Upload documents, process their contents and prepare them for grounded AI search.</p></div><div className="welcome-icon"><BrainCircuit size={44}/></div></section>
      <section className="stats"><div className="stat-card"><span className="stat-label">WORKSPACES</span><strong>{orgs.length}</strong><span className="stat-note">Organizations you belong to</span></div><div className="stat-card"><span className="stat-label">DOCUMENTS</span><strong>{documents.length}</strong><span className="stat-note">In this knowledge base</span></div><div className="stat-card"><span className="stat-label">READY</span><strong>{documents.filter(d => d.status === "ready").length}</strong><span className="stat-note">Successfully processed</span></div></section>
      <section className="section-head"><div><h2>Knowledge workspace</h2><p className="muted">Choose an organization and knowledge base to manage its documents.</p></div><span className="pill">PHASE 2 · INGESTION</span></section>
      <section className="panel"><div className="field-row"><label>Organization<select value={activeOrg} onChange={e => setActiveOrg(e.target.value)}><option value="">Select organization</option>{orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label><label>Knowledge base<select value={activeKb} onChange={e => setActiveKb(e.target.value)}><option value="">Select knowledge base</option>{knowledgeBases.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label></div>
        <form className="create-kb" onSubmit={createKb}><input aria-label="Knowledge base name" required value={newKbName} onChange={e => setNewKbName(e.target.value)} placeholder="New knowledge base name"/><input aria-label="Description" value={newKbDescription} onChange={e => setNewKbDescription(e.target.value)} placeholder="Description (optional)"/><button className="secondary" disabled={!activeOrg}><Plus size={16}/> Create base</button></form>
        <div className="upload-zone"><UploadCloud size={30}/><h3>Upload your source documents</h3><p className="muted">PDF, DOCX, TXT or Markdown · Up to 25 MB per file</p><label className={`primary upload-button ${(!activeKb || uploading) ? "disabled" : ""}`}>{uploading ? "Uploading…" : "Choose files"}<input type="file" accept=".pdf,.docx,.txt,.md" multiple disabled={!activeKb || uploading} onChange={uploadFiles}/></label><span className="muted small">Files are stored in your workspace and processed in the background.</span></div>
      </section>
      {notice && <div className="notice">{notice}</div>}
      <section className="section-head"><div><h2>Documents</h2><p className="muted">Processing status updates automatically while jobs are running.</p></div><button className="secondary" onClick={() => loadDocuments()}><RefreshCw size={15}/> Refresh</button></section>
      <section className="document-list">{documents.map(doc => <article className="document-row" key={doc.id}><div className="file-icon"><Files size={20}/></div><div className="document-info"><strong>{doc.filename}</strong><span className="muted small">{new Date(doc.created_at).toLocaleString()} {doc.page_count ? `· ${doc.page_count} pages` : ""}</span>{doc.error_message && <span className="doc-error">{doc.error_message}</span>}</div><span className={`status status-${doc.status}`}>{doc.status}</span><button className="icon-button" title="Delete document" onClick={() => deleteDoc(doc.id)}><Trash2 size={17}/></button></article>)}{!documents.length && <div className="empty"><Search size={25}/><h3>{activeKb ? "No documents yet" : "Select a knowledge base"}</h3><p className="muted">{activeKb ? "Upload your first PDF, Word or text document to begin." : "Choose an existing base or create one above."}</p></div>}</section>
      <footer>KnowledgeAI <span>·</span> Secure document ingestion <span>·</span> Gemini embeddings</footer>
    </main></div>;
}
