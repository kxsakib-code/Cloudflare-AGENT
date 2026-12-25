const SHARED_STYLES = `
:root{
  --bg:#f4f6f9;--surface:#ffffff;--surface-2:#f8fafc;--border:#e2e8f0;--border-strong:#cbd5e1;
  --text:#0f172a;--text-2:#475569;--text-muted:#64748b;
  --accent:#0f766e;--accent-hover:#0d5f59;--accent-soft:#f0fdfa;--accent-border:#99f6e4;
  --danger:#be123c;--danger-hover:#9f1239;--danger-soft:#fff1f2;
  --shadow:0 1px 2px rgba(15,23,42,.05),0 4px 16px rgba(15,23,42,.04);
  --shadow-lg:0 12px 40px rgba(15,23,42,.08);
  --radius:12px;--radius-sm:8px;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;min-height:100%;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);line-height:1.5;-webkit-font-smoothing:antialiased}
button{font:inherit;cursor:pointer;border:0;border-radius:var(--radius-sm);padding:9px 15px;font-size:13.5px;font-weight:600;background:var(--accent);color:#fff;transition:background .15s,opacity .15s,transform .08s;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}
button:hover{background:var(--accent-hover)}
button:active{transform:translateY(1px)}
button:disabled{opacity:.55;cursor:not-allowed}
button.secondary{background:var(--surface);color:var(--text);border:1px solid var(--border-strong)}
button.secondary:hover{background:var(--surface-2)}
button.danger{background:var(--danger);color:#fff}
button.danger:hover{background:var(--danger-hover)}
button.ghost{background:transparent;color:var(--text-2);padding:7px 11px}
button.ghost:hover{background:#e2e8f066;color:var(--text)}
input,textarea,select{font:inherit;font-size:13.5px;width:100%;padding:9px 12px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--text);transition:border-color .15s,box-shadow .15s;outline:none}
input:focus,textarea:focus,select:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(15,118,110,.12)}
textarea{min-height:108px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;line-height:1.55}
textarea.prose{font-family:inherit;font-size:13.5px}
label{display:block;font-size:12.5px;font-weight:600;color:var(--text-2);margin:0 0 5px}
label.check{display:inline-flex;align-items:center;gap:8px;font-weight:500;color:var(--text);cursor:pointer;margin:4px 0}
label.check input{width:auto;margin:0}
pre{margin:12px 0 0;white-space:pre-wrap;word-break:break-word;background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:var(--radius-sm);font-size:12px;line-height:1.55;max-height:360px;overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
pre:empty{display:none}
pre.error{background:#4c0519;color:#ffe4e6}
.muted{color:var(--text-muted);font-size:13px;margin:0}
.field{margin-bottom:13px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.divider{height:1px;background:var(--border);margin:18px 0}
a.btn-link{display:inline-flex;align-items:center;gap:6px;padding:9px 15px;border-radius:var(--radius-sm);background:var(--surface);border:1px solid var(--border-strong);color:var(--text);font-size:13.5px;font-weight:600;text-decoration:none}
a.btn-link:hover{background:var(--surface-2)}

/* Login gate */
.login-shell{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:radial-gradient(circle at 20% 20%,#e6f4f1 0%,transparent 48%),var(--bg)}
.login-card{width:100%;max-width:410px;background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:34px 30px;box-shadow:var(--shadow-lg)}
.brand-mark{width:38px;height:38px;border-radius:10px;background:#0f172a;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;letter-spacing:-.02em;flex-shrink:0}
.login-head{display:flex;align-items:center;gap:12px;margin-bottom:18px}
.login-head h1{font-size:19px;margin:0;letter-spacing:-.02em}
.login-head p{font-size:13px;color:var(--text-muted);margin:1px 0 0}
.pw-wrap{position:relative}
.pw-wrap input{padding-right:64px}
.pw-toggle{position:absolute;right:6px;top:50%;transform:translateY(-50%);background:transparent;color:var(--text-muted);padding:5px 8px;font-size:12px;font-weight:600}
.pw-toggle:hover{background:var(--surface-2);color:var(--text)}
.pw-toggle:active{transform:translateY(-50%)}
.login-btn{width:100%;padding:11px 16px;font-size:14px;margin-top:6px}
.login-msg{margin-top:12px;font-size:13px;color:var(--danger);min-height:20px}
.login-msg.ok{color:var(--accent)}
.login-foot{margin-top:18px;padding-top:14px;border-top:1px solid var(--border);font-size:12px;color:var(--text-muted);text-align:center}

/* Authenticated workspace */
.topbar{position:sticky;top:0;z-index:20;height:60px;background:rgba(255,255,255,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;padding:0 20px}
.topbar-left{display:flex;align-items:center;gap:11px}
.topbar-title{font-size:15px;font-weight:700;letter-spacing:-.015em}
.topbar-sub{font-size:12px;color:var(--text-muted)}
.topbar-right{display:flex;align-items:center;gap:10px}
.badge{font-size:11.5px;font-weight:600;padding:4px 9px;border-radius:999px;background:var(--accent-soft);color:var(--accent);border:1px solid var(--accent-border)}
.layout{display:grid;grid-template-columns:236px minmax(0,1fr);max-width:1280px;margin:0 auto;min-height:calc(100vh - 60px)}
.sidebar{padding:20px 14px;border-right:1px solid var(--border);background:rgba(255,255,255,.55)}
.nav-label{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted);padding:0 10px 8px}
.nav-btn{width:100%;justify-content:flex-start;background:transparent;color:var(--text-2);font-weight:500;padding:9px 12px;margin-bottom:3px;border-radius:var(--radius-sm);text-align:left}
.nav-btn:hover{background:#e2e8f066;color:var(--text)}
.nav-btn.active{background:var(--surface);color:var(--accent);font-weight:600;box-shadow:var(--shadow);border:1px solid var(--border)}
.content{padding:26px 28px 48px;min-width:0}
.page-head{margin-bottom:18px}
.page-head h2{margin:0;font-size:21px;letter-spacing:-.02em}
.page-head p{margin:4px 0 0;font-size:13.5px;color:var(--text-muted)}
.panel{display:none}
.panel.active{display:block}
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:20px 22px;box-shadow:var(--shadow);margin-bottom:16px}
.card h3{margin:0 0 6px;font-size:15.5px;letter-spacing:-.01em}
.card .card-desc{margin:0 0 14px;font-size:13px;color:var(--text-muted)}
.toast{position:fixed;bottom:20px;right:20px;z-index:50;background:#0f172a;color:#fff;padding:11px 16px;border-radius:10px;font-size:13px;font-weight:500;box-shadow:var(--shadow-lg);opacity:0;pointer-events:none;transform:translateY(8px);transition:opacity .2s,transform .2s;max-width:340px}
.toast.show{opacity:1;transform:translateY(0)}
.toast.err{background:var(--danger)}
.danger-zone{border-color:#fecdd3;background:#fffafb}

@media (max-width:860px){
  .layout{grid-template-columns:1fr}
  .sidebar{display:flex;overflow-x:auto;gap:6px;padding:10px 14px;border-right:0;border-bottom:1px solid var(--border);background:var(--surface)}
  .nav-label{display:none}
  .nav-btn{width:auto;margin:0;flex-shrink:0}
  .content{padding:18px 16px 40px}
  .grid-2,.grid-3{grid-template-columns:1fr}
  .topbar-sub,.badge{display:none}
}
`;

function loginGateHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in — Sakib Personal Agent</title>
<style>${SHARED_STYLES}</style>
</head>
<body>
<div class="login-shell">
  <form class="login-card" id="loginForm" autocomplete="on">
    <div class="login-head">
      <div class="brand-mark">SA</div>
      <div>
        <h1>Sakib Personal Agent</h1>
        <p>Private owner workspace</p>
      </div>
    </div>
    <div class="field">
      <label for="token">Admin Token</label>
      <div class="pw-wrap">
        <input id="token" type="password" autocomplete="current-password" placeholder="Enter your ADMIN_TOKEN" required>
        <button type="button" class="pw-toggle" id="pwToggle">Show</button>
      </div>
    </div>
    <button type="submit" class="login-btn" id="signInBtn">Sign in</button>
    <div class="login-msg" id="loginMsg" role="alert"></div>
    <div class="login-foot">Protected by HttpOnly signed session cookie. Access requires your Worker admin token.</div>
  </form>
</div>
<script>
const $=id=>document.getElementById(id);
$('pwToggle').addEventListener('click',()=>{
  const input=$('token');
  const show=input.type==='password';
  input.type=show?'text':'password';
  $('pwToggle').textContent=show?'Hide':'Show';
});
$('loginForm').addEventListener('submit',async(e)=>{
  e.preventDefault();
  const btn=$('signInBtn');
  const msg=$('loginMsg');
  const token=$('token').value.trim();
  if(!token){msg.className='login-msg';msg.textContent='Please enter your admin token.';return;}
  btn.disabled=true;btn.textContent='Signing in...';msg.className='login-msg';msg.textContent='';
  try{
    const r=await fetch('/api/session',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(d.error||('Sign-in failed ('+r.status+')'));
    $('token').value='';
    msg.className='login-msg ok';msg.textContent='Signed in. Loading workspace...';
    window.location.reload();
  }catch(err){
    msg.className='login-msg';msg.textContent=err&&err.message?err.message:'Sign-in failed.';
    btn.disabled=false;btn.textContent='Sign in';
  }
});
</script>
</body>
</html>`;
}

function workspaceHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sakib Personal Agent</title>
<style>${SHARED_STYLES}</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-left">
    <div class="brand-mark">SA</div>
    <div>
      <div class="topbar-title">Sakib Personal Agent</div>
      <div class="topbar-sub">Career, AI-solutions &amp; outsourcing workspace</div>
    </div>
  </div>
  <div class="topbar-right">
    <span class="badge">Session active</span>
    <button type="button" class="secondary" id="logoutBtn">Sign out</button>
  </div>
</header>

<div class="layout">
  <nav class="sidebar" aria-label="Workspace navigation">
    <div class="nav-label">Workspace</div>
    <button type="button" class="nav-btn active" data-tab="agent">Overview &amp; Agent</button>
    <button type="button" class="nav-btn" data-tab="profile">Profile &amp; Memory</button>
    <button type="button" class="nav-btn" data-tab="documents">Documents (Drive)</button>
    <button type="button" class="nav-btn" data-tab="opportunities">Opportunities</button>
    <button type="button" class="nav-btn" data-tab="applications">Applications &amp; Drafts</button>
    <button type="button" class="nav-btn" data-tab="communications">Communications</button>
    <button type="button" class="nav-btn" data-tab="system">System &amp; Privacy</button>
  </nav>

  <main class="content">
    <section class="panel active" id="tab-agent">
      <div class="page-head">
        <h2>Overview &amp; Agent</h2>
        <p>Run owner-directed career, outsourcing, or portfolio workflows and review past runs.</p>
      </div>
      <div class="card">
        <h3>Run agent</h3>
        <p class="card-desc">Uses your approved profile, approved memory, and pending opportunities. Never sends messages or applies automatically.</p>
        <div class="field">
          <label for="mode">Mode</label>
          <select id="mode">
            <option value="career">Career</option>
            <option value="outsourcing">Outsourcing</option>
            <option value="portfolio">Portfolio</option>
          </select>
        </div>
        <div class="field">
          <label for="instruction">Instruction</label>
          <textarea class="prose" id="instruction" placeholder="What should the agent prepare or review?"></textarea>
        </div>
        <div class="row">
          <button type="button" id="runAgentBtn">Run agent</button>
        </div>
        <pre id="run"></pre>
      </div>
      <div class="card">
        <h3>Run history</h3>
        <p class="card-desc">Recent executions, provider used, status, and fallback summary.</p>
        <div class="row"><button type="button" class="secondary" id="loadRunsBtn">Refresh runs</button></div>
        <pre id="runs"></pre>
      </div>
    </section>

    <section class="panel" id="tab-profile">
      <div class="page-head">
        <h2>Profile &amp; Memory</h2>
        <p>Manage verified facts and explicitly approve memories before the agent uses them.</p>
      </div>
      <div class="card">
        <h3>Profile JSON</h3>
        <p class="card-desc">Core identity, skills, preferences, salary floors, and verified projects.</p>
        <div class="row" style="margin-bottom:10px">
          <button type="button" class="secondary" id="loadProfileBtn">Load profile</button>
          <button type="button" id="saveProfileBtn">Validate and save profile</button>
        </div>
        <textarea id="profileJson" placeholder="Click Load profile to inspect and edit JSON"></textarea>
        <pre id="profileStatus"></pre>
      </div>
      <div class="card">
        <h3>Suggest profile facts from CV text</h3>
        <p class="card-desc">Extracted text from the Documents tab appears here. Review before running analysis.</p>
        <div class="field"><textarea class="prose" id="profileText" placeholder="Paste or extract CV text here..."></textarea></div>
        <button type="button" id="analyzeProfileBtn">Suggest profile facts</button>
        <pre id="profileProposal"></pre>
      </div>
      <div class="card">
        <h3>Memory</h3>
        <p class="card-desc">Only approved memory entries are included in AI context.</p>
        <div class="grid-2">
          <div class="field">
            <label for="memoryCategory">Category</label>
            <input id="memoryCategory" placeholder="career_preferences">
          </div>
          <div class="field">
            <label for="memoryScope">Scope</label>
            <select id="memoryScope">
              <option value="">Infer scope</option>
              <option>career</option><option>clients</option><option>services</option>
              <option>applications</option><option>projects</option><option>profile</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="memoryContent">Fact to remember</label>
          <textarea class="prose" id="memoryContent" placeholder="A verified fact the agent may remember after approval"></textarea>
        </div>
        <div class="row">
          <button type="button" id="addMemoryBtn">Add pending memory</button>
          <button type="button" class="secondary" id="loadMemoryBtn">Load memories</button>
        </div>
        <div class="divider"></div>
        <div class="grid-2">
          <div class="field">
            <label for="memoryId">Memory ID</label>
            <input id="memoryId" placeholder="Paste ID from memory list">
          </div>
          <div class="field" style="display:flex;align-items:flex-end;gap:8px">
            <button type="button" id="approveMemBtn">Approve</button>
            <button type="button" class="secondary" id="revokeMemBtn">Revoke</button>
          </div>
        </div>
        <pre id="memory"></pre>
      </div>
      <div class="card">
        <h3>Short-term working memory &amp; evolving persona</h3>
        <p class="card-desc">Shared recent turns across Telegram and Dashboard (up to 30 turns), plus direct inline editing and auto-evolution of your persona summary.</p>
        <div class="row" style="margin-bottom:12px">
          <button type="button" class="secondary" id="loadShortMemBtn">Load short-term memory</button>
          <button type="button" class="secondary" id="clearShortMemBtn">Clear short-term</button>
          <button type="button" class="secondary" id="loadPersonaBtn">Load learned persona</button>
          <button type="button" class="secondary" id="evolvePersonaBtn">Reflect &amp; evolve persona</button>
        </div>
        <div class="field">
          <label for="personaSummaryText">Persona summary</label>
          <textarea class="prose" id="personaSummaryText" placeholder="Click Load learned persona, or write your core behavioral summary directly..."></textarea>
        </div>
        <div class="field">
          <label for="personaStyle">Communication style</label>
          <input id="personaStyle" placeholder="Concise, direct, technical, transparent on scope and pricing">
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="personaTraits">Strengths &amp; traits (one per line)</label>
            <textarea class="prose" id="personaTraits" placeholder="Enterprise CCTV &amp; ELV architecture&#10;Cloudflare Workers automation"></textarea>
          </div>
          <div class="field">
            <label for="personaBoundaries">Priorities &amp; boundaries (one per line)</label>
            <textarea class="prose" id="personaBoundaries" placeholder="Respect 50,000 BDT minimum floor&#10;Require owner approval before commitments"></textarea>
          </div>
        </div>
        <div class="row">
          <button type="button" id="savePersonaBtn">Save persona</button>
        </div>
        <pre id="personaOut"></pre>
      </div>
    </section>

    <section class="panel" id="tab-documents">
      <div class="page-head">
        <h2>Private Documents</h2>
        <p>Upload, list, extract text from, and delete PDF, DOCX, text (TXT/CSV/MD/JSON), images, audio, or video stored in Google Drive (max 10 MB).</p>
      </div>
      <div class="card">
        <h3>Upload document</h3>
        <div class="grid-2">
          <div class="field">
            <label for="category">Category</label>
            <select id="category">
              <option value="resume">resume (01 - Resumes &amp; CVs)</option>
              <option value="certificate">certificate (02 - Credentials)</option>
              <option value="portfolio">portfolio (03 - Case Studies)</option>
              <option value="contract">contract (05 - Active Contracts)</option>
              <option value="other">other (04 - Working &amp; Misc)</option>
            </select>
          </div>
          <div class="field">
            <label for="file">File (PDF, DOCX, TXT/CSV/MD/JSON, image, audio, video)</label>
            <input id="file" type="file" accept=".pdf,.docx,.txt,.csv,.md,.json,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,.ogg,.mp3,.m4a,.wav,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv,text/markdown,application/json,image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm,audio/ogg,audio/mpeg,audio/mp4,audio/wav">
          </div>
        </div>
        <div class="row">
          <button type="button" id="uploadBtn">Upload to Google Drive</button>
          <button type="button" class="secondary" id="loadDocsBtn">List documents</button>
          <button type="button" class="secondary" id="organizeDriveBtn">Organize Drive folders</button>
        </div>
        <div class="divider"></div>
        <div class="grid-2">
          <div class="field">
            <label for="documentId">Selected Document ID</label>
            <input id="documentId" placeholder="Paste ID from list">
          </div>
          <div class="field" style="display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap">
            <button type="button" class="secondary" id="extractDocBtn">Extract text</button>
            <button type="button" class="danger" id="deleteDocBtn">Delete</button>
          </div>
        </div>
        <pre id="docs"></pre>
      </div>
      <div class="card">
        <h3>Vision &amp; screenshot analyzer</h3>
        <p class="card-desc">Analyze screenshots of job posts, handwritten notes, or technical diagrams using a vision-capable model (max 4 MB PNG/JPEG/WebP).</p>
        <div class="grid-2">
          <div class="field"><label for="visionFile">Image / screenshot</label><input id="visionFile" type="file" accept="image/png,image/jpeg,image/webp"></div>
          <div class="field"><label for="visionPrompt">Question / extraction focus</label><input id="visionPrompt" value="Extract title, client/company, requirements, budget/salary, and deadline accurately." placeholder="What should vision extract?"></div>
        </div>
        <div class="row">
          <button type="button" id="analyzeVisionBtn">Analyze image</button>
          <button type="button" class="secondary" id="visionToOppBtn">Send text to Opportunities</button>
        </div>
        <pre id="visionOut"></pre>
      </div>
    </section>

    <section class="panel" id="tab-opportunities">
      <div class="page-head">
        <h2>Opportunities</h2>
        <p>Record jobs or client listings manually. Never scrapes gated portals or contacts anyone.</p>
      </div>
      <div class="card">
        <h3>Add opportunity</h3>
        <div class="grid-2">
          <div class="field"><label for="manualTitle">Title</label><input id="manualTitle" placeholder="Job or project title"></div>
          <div class="field"><label for="manualOrganization">Organization / client</label><input id="manualOrganization" placeholder="Company or client name"></div>
          <div class="field"><label for="manualUrl">Listing URL</label><input id="manualUrl" type="url" placeholder="https://..."></div>
          <div class="field">
            <label for="manualKind">Kind</label>
            <select id="manualKind"><option value="employment">Employment</option><option value="contract">Contract</option><option value="client">Client</option><option value="outsourcing">Outsourcing</option></select>
          </div>
          <div class="field"><label for="manualLocation">Location / remote</label><input id="manualLocation" placeholder="Remote / Dhaka"></div>
          <div class="field"><label for="manualValue">Project value (BDT, optional)</label><input id="manualValue" type="number" min="0" placeholder="50000"></div>
        </div>
        <div class="field"><label for="manualDays">Duration in days (optional)</label><input id="manualDays" type="number" min="1" placeholder="14"></div>
        <div class="field"><label for="manualDescription">Details</label><textarea class="prose" id="manualDescription" placeholder="Listing summary and requirements"></textarea></div>
        <div class="row">
          <button type="button" id="addOppBtn">Save opportunity</button>
          <button type="button" class="secondary" id="loadOppBtn">Refresh list</button>
        </div>
        <div class="divider"></div>
        <div class="grid-3">
          <div class="field"><label for="updateOpportunityId">Opportunity ID</label><input id="updateOpportunityId" placeholder="Paste ID from list"></div>
          <div class="field">
            <label for="opportunityStatus">Status</label>
            <select id="opportunityStatus"><option>new</option><option>shortlisted</option><option>contacted</option><option>applied</option><option>interview</option><option>won</option><option>rejected</option><option>archived</option></select>
          </div>
          <div class="field" style="display:flex;align-items:flex-end"><button type="button" class="secondary" id="updateOppBtn">Update status</button></div>
        </div>
        <pre id="opportunities"></pre>
      </div>
    </section>

    <section class="panel" id="tab-applications">
      <div class="page-head">
        <h2>Applications &amp; Drafts</h2>
        <p>Track applications, draft emails/cover letters/proposals, and export reviewed DOCX files.</p>
      </div>
      <div class="card">
        <h3>Applications &amp; proposals</h3>
        <div class="field"><label for="opportunityId">Opportunity ID</label><input id="opportunityId" placeholder="Paste opportunity ID"></div>
        <div class="row" style="margin-bottom:10px">
          <button type="button" id="createAppBtn">Track opportunity</button>
          <button type="button" class="secondary" id="draftAppBtn">Draft email &amp; cover letter</button>
          <button type="button" class="secondary" id="exportAppBtn">Export draft DOCX</button>
          <button type="button" class="secondary" id="exportAppPdfBtn">Export draft PDF</button>
          <button type="button" class="secondary" id="draftPropBtn">Draft proposal / SOW</button>
          <button type="button" class="secondary" id="exportPropBtn">Export proposal DOCX</button>
          <button type="button" class="secondary" id="exportPropPdfBtn">Export proposal PDF</button>
          <button type="button" class="secondary" id="loadAppsBtn">Refresh</button>
        </div>
        <div class="divider"></div>
        <div class="grid-3">
          <div class="field"><label for="applicationId">Application ID</label><input id="applicationId" placeholder="Paste ID from list"></div>
          <div class="field">
            <label for="applicationStage">Stage</label>
            <select id="applicationStage"><option>review</option><option>shortlisted</option><option>drafted</option><option>contacted</option><option>applied</option><option>interview</option><option>negotiation</option><option>offer</option><option>accepted</option><option>rejected</option><option>withdrawn</option></select>
          </div>
          <div class="field" style="display:flex;align-items:flex-end"><button type="button" class="secondary" id="updateAppStageBtn">Save stage</button></div>
        </div>
        <pre id="applications"></pre>
        <pre id="proposal"></pre>
      </div>
      <div class="card">
        <h3>Portfolio case study</h3>
        <div class="field"><label for="portfolioProject">Project name from profile</label><input id="portfolioProject" placeholder="Exact project name"></div>
        <div class="row">
          <button type="button" id="draftPortBtn">Draft case study</button>
          <button type="button" class="secondary" id="exportPortBtn">Export case study DOCX</button>
          <button type="button" class="secondary" id="exportPortPdfBtn">Export case study PDF</button>
        </div>
        <pre id="portfolioDraft"></pre>
      </div>
    </section>

    <section class="panel" id="tab-communications">
      <div class="page-head">
        <h2>Communications &amp; Policy</h2>
        <p>Draft and explicitly approve outbound messages. Nothing is sent automatically.</p>
      </div>
      <div class="card">
        <h3>Communication drafts</h3>
        <div class="grid-2">
          <div class="field">
            <label for="channel">Channel</label>
            <select id="channel"><option>telegram</option><option>whatsapp</option><option>email</option></select>
          </div>
          <div class="field"><label for="recipient">Recipient ID, phone, or email</label><input id="recipient" placeholder="name@example.com"></div>
        </div>
        <div class="field"><label for="subject">Subject (required for email)</label><input id="subject" placeholder="Email subject"></div>
        <div class="field"><label for="message">Message body</label><textarea class="prose" id="message" placeholder="Draft message..."></textarea></div>
        <div class="field"><label for="attachmentIds">Email attachment document IDs (optional, comma-separated, max 3)</label><input id="attachmentIds" placeholder="doc-id-1, doc-id-2"></div>
        <div class="row">
          <button type="button" id="saveCommBtn">Save draft</button>
          <button type="button" class="secondary" id="loadCommBtn">Refresh records</button>
        </div>
        <div class="divider"></div>
        <div class="grid-2">
          <div class="field"><label for="communicationId">Communication ID to send</label><input id="communicationId" placeholder="Paste ID from list"></div>
          <div class="field" style="display:flex;align-items:flex-end"><button type="button" class="danger" id="sendCommBtn">Approve and send</button></div>
        </div>
        <pre id="communications"></pre>
      </div>
      <div class="card">
        <h3>Gmail inbox check</h3>
        <p class="card-desc">Read recent messages or run two-way tracked-thread &amp; job-alert sync when GMAIL_ENABLED is turned on.</p>
        <div class="grid-2">
          <div class="field"><label for="gmailQuery">Search query</label><input id="gmailQuery" value="newer_than:7d" placeholder="newer_than:7d or subject:interview"></div>
          <div class="field" style="display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap">
            <button type="button" class="secondary" id="loadInboxBtn">Check Gmail inbox</button>
            <button type="button" id="syncInboxBtn">Sync replies &amp; alerts</button>
          </div>
        </div>
        <pre id="inbox"></pre>
      </div>
      <div class="card">
        <h3>Negotiation policy check</h3>
        <div class="grid-3">
          <div class="field"><label for="topic">Topic</label><input id="topic" placeholder="salary, scope, timeline"></div>
          <div class="field">
            <label for="valueKind">Value kind</label>
            <select id="valueKind"><option value="">Infer value type</option><option value="monthly_salary">Monthly salary</option><option value="project_value">Project value</option></select>
          </div>
          <div class="field"><label for="value">Proposed BDT value</label><input id="value" type="number" placeholder="50000"></div>
        </div>
        <div class="field"><label class="check"><input id="binding" type="checkbox"> Binding commitment</label></div>
        <button type="button" id="evalNegBtn">Evaluate policy</button>
        <pre id="policy"></pre>
      </div>
    </section>

    <section class="panel" id="tab-system">
      <div class="page-head">
        <h2>System &amp; Privacy</h2>
        <p>Inspect provider health, usage, privacy-safe audit events, export state, or reset data.</p>
      </div>
      <div class="card">
        <h3>Provider &amp; budget diagnostics</h3>
        <div class="row">
          <button type="button" class="secondary" id="checkHealthBtn">Check system readiness</button>
          <button type="button" class="secondary" id="loadDiagBtn">Refresh diagnostics</button>
        </div>
        <pre id="diagnostics"></pre>
      </div>
      <div class="card">
        <h3>Encrypted backup &amp; restore (AES-256-GCM)</h3>
        <p class="card-desc">Export or restore your profile, memories, persona, opportunities, applications, drafts, and policies protected with a 12+ character passphrase.</p>
        <div class="grid-2">
          <div class="field">
            <label for="backupPassphrase">Backup passphrase (12+ characters)</label>
            <input id="backupPassphrase" type="password" minlength="12" autocomplete="off" placeholder="Enter strong passphrase">
          </div>
          <div class="field">
            <label for="backupFile">Encrypted backup file (.json, for restore)</label>
            <input id="backupFile" type="file" accept=".json,application/json">
          </div>
        </div>
        <div class="row">
          <button type="button" id="exportBackupBtn">Download encrypted backup</button>
          <button type="button" class="secondary" id="restoreBackupBtn">Restore encrypted backup</button>
        </div>
        <pre id="backupOut"></pre>
      </div>
      <div class="card">
        <h3>Privacy-safe audit events</h3>
        <p class="card-desc">Stores method, action path, status, and timestamp only (max 500 events / 90 days).</p>
        <div class="row"><button type="button" class="secondary" id="loadAuditBtn">Refresh audit</button></div>
        <pre id="audit"></pre>
      </div>
      <div class="card danger-zone">
        <h3>Data export &amp; deletion</h3>
        <p class="card-desc">Export your Durable Object state before making destructive changes. Google Drive document bytes are stored separately.</p>
        <div class="row">
          <a class="btn-link" href="/api/data/export">Download plain JSON export</a>
          <button type="button" class="danger" id="deleteDataBtn">Delete all agent data &amp; documents</button>
        </div>
        <pre id="privacy"></pre>
      </div>
    </section>
  </main>
</div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>

<script>
const $=id=>document.getElementById(id);
let toastTimer;
function toast(msg,isErr=false){
  const el=$('toast');
  el.textContent=msg;
  el.className='toast show'+(isErr?' err':'');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{el.className='toast';},3400);
}
function showOut(id,data,isErr=false){
  const el=$(id);
  el.textContent=typeof data==='string'?data:JSON.stringify(data,null,2);
  el.className=isErr?'error':'';
}
async function api(path,options={}){
  const r=await fetch(path,{...options,credentials:'same-origin'});
  if(r.status===401){
    toast('Session expired. Redirecting to sign in...',true);
    setTimeout(()=>window.location.reload(),900);
    throw Error('Unauthorized');
  }
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(d.error||('Request failed ('+r.status+')'));
  return d;
}
function switchTab(name){
  document.querySelectorAll('.nav-btn').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));
  document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('active',p.id==='tab-'+name));
}
document.querySelectorAll('.nav-btn').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));

$('logoutBtn').addEventListener('click',async()=>{
  try{await fetch('/api/session',{method:'DELETE',credentials:'same-origin'});window.location.reload();}
  catch(e){toast(e.message||'Sign out failed',true);}
});

$('runAgentBtn').addEventListener('click',async()=>{
  const btn=$('runAgentBtn');btn.disabled=true;btn.textContent='Running...';
  try{
    const res=await api('/api/agent/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:$('mode').value,instruction:$('instruction').value||'Prepare a safe work plan.'})});
    showOut('run',res);toast('Agent run complete');
  }catch(e){showOut('run',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Run agent';}
});
$('loadRunsBtn').addEventListener('click',async()=>{try{showOut('runs',await api('/api/runs'))}catch(e){showOut('runs',e.message,true)}});

$('loadProfileBtn').addEventListener('click',async()=>{try{$('profileJson').value=JSON.stringify(await api('/api/profile'),null,2);showOut('profileStatus','Profile loaded');toast('Profile loaded')}catch(e){showOut('profileStatus',e.message,true)}});
$('saveProfileBtn').addEventListener('click',async()=>{try{const profile=JSON.parse($('profileJson').value);showOut('profileStatus',await api('/api/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(profile)}));toast('Profile saved')}catch(e){showOut('profileStatus',e.message,true);toast(e.message,true)}});
$('analyzeProfileBtn').addEventListener('click',async()=>{try{showOut('profileProposal',await api('/api/profile/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:$('profileText').value})}));toast('Suggestions ready')}catch(e){showOut('profileProposal',e.message,true)}});

$('addMemoryBtn').addEventListener('click',async()=>{try{showOut('memory',await api('/api/memory',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({category:$('memoryCategory').value,scope:$('memoryScope').value||undefined,content:$('memoryContent').value,source:'dashboard'})}));toast('Pending memory added')}catch(e){showOut('memory',e.message,true)}});
$('loadMemoryBtn').addEventListener('click',async()=>{try{showOut('memory',await api('/api/memory'))}catch(e){showOut('memory',e.message,true)}});
async function setMemoryApproval(approved){try{showOut('memory',await api('/api/memory',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:$('memoryId').value,approved})}));showOut('memory',await api('/api/memory'));toast(approved?'Memory approved':'Approval revoked')}catch(e){showOut('memory',e.message,true)}}
$('approveMemBtn').addEventListener('click',()=>setMemoryApproval(true));
$('revokeMemBtn').addEventListener('click',()=>setMemoryApproval(false));
$('loadShortMemBtn').addEventListener('click',async()=>{try{showOut('personaOut',await api('/api/memory/short-term'))}catch(e){showOut('personaOut',e.message,true)}});
$('clearShortMemBtn').addEventListener('click',async()=>{if(!confirm('Clear shared short-term conversation turns? Permanent memories and persona remain safe.'))return;try{showOut('personaOut',await api('/api/memory/short-term',{method:'DELETE'}));toast('Short-term memory cleared')}catch(e){showOut('personaOut',e.message,true)}});
function populatePersonaForm(p){
  if(!p||typeof p!=='object')return;
  $('personaSummaryText').value=p.summary||'';
  $('personaStyle').value=p.communicationStyle||'';
  $('personaTraits').value=Array.isArray(p.strengthsAndTraits)?p.strengthsAndTraits.join('\\n'):'';
  $('personaBoundaries').value=Array.isArray(p.prioritiesAndBoundaries)?p.prioritiesAndBoundaries.join('\\n'):'';
}
$('loadPersonaBtn').addEventListener('click',async()=>{try{const p=await api('/api/persona');populatePersonaForm(p);showOut('personaOut',p);toast('Persona loaded')}catch(e){showOut('personaOut',e.message,true)}});
$('savePersonaBtn').addEventListener('click',async()=>{
  const btn=$('savePersonaBtn');btn.disabled=true;btn.textContent='Saving...';
  try{
    const lines=id=>$(id).value.split(/\\r?\\n/).map(s=>s.trim()).filter(Boolean).slice(0,12);
    const payload={
      summary:$('personaSummaryText').value.trim(),
      communicationStyle:$('personaStyle').value.trim(),
      strengthsAndTraits:lines('personaTraits'),
      prioritiesAndBoundaries:lines('personaBoundaries')
    };
    const saved=await api('/api/persona',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    populatePersonaForm(saved);showOut('personaOut',saved);toast('Persona saved (v'+saved.version+')');
  }catch(e){showOut('personaOut',e.message,true);toast(e.message,true)}
  finally{btn.disabled=false;btn.textContent='Save persona';}
});
$('evolvePersonaBtn').addEventListener('click',async()=>{
  const btn=$('evolvePersonaBtn');btn.disabled=true;btn.textContent='Reflecting...';
  try{const res=await api('/api/persona/consolidate',{method:'POST'});if(res&&res.persona)populatePersonaForm(res.persona);showOut('personaOut',res);toast('Persona reflection finished')}
  catch(e){showOut('personaOut',e.message,true);toast(e.message,true)}
  finally{btn.disabled=false;btn.textContent='Reflect & evolve persona';}
});

$('uploadBtn').addEventListener('click',async()=>{
  const btn=$('uploadBtn');btn.disabled=true;btn.textContent='Uploading...';
  try{
    const f=$('file').files[0];if(!f)throw Error('Choose a file first');
    const b=new FormData();b.append('category',$('category').value);b.append('file',f);
    const res=await api('/api/documents',{method:'POST',body:b});
    showOut('docs',res);if(res&&res.id)$('documentId').value=res.id;toast('Uploaded to Google Drive');
  }catch(e){showOut('docs',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Upload to Google Drive';}
});
$('loadDocsBtn').addEventListener('click',async()=>{try{showOut('docs',await api('/api/documents'))}catch(e){showOut('docs',e.message,true)}});
$('organizeDriveBtn').addEventListener('click',async()=>{
  const btn=$('organizeDriveBtn');btn.disabled=true;btn.textContent='Organizing...';
  try{showOut('docs',await api('/api/documents/organize',{method:'POST'}));toast('Drive folders organized');}
  catch(e){showOut('docs',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Organize Drive folders';}
});
$('extractDocBtn').addEventListener('click',async()=>{
  try{
    const result=await api('/api/documents/'+encodeURIComponent($('documentId').value)+'/extract',{method:'POST'});
    $('profileText').value=result.text||'';
    showOut('docs',{...result,text:undefined});
    toast('Text extracted into Profile & Memory tab');
  }catch(e){showOut('docs',e.message,true);toast(e.message,true)}
});
$('deleteDocBtn').addEventListener('click',async()=>{
  if(!confirm('Permanently delete the selected private document from Google Drive?'))return;
  try{showOut('docs',await api('/api/documents/'+encodeURIComponent($('documentId').value),{method:'DELETE'}));toast('Document deleted')}catch(e){showOut('docs',e.message,true)}
});
let lastVisionText='';
$('analyzeVisionBtn').addEventListener('click',async()=>{
  const btn=$('analyzeVisionBtn');btn.disabled=true;btn.textContent='Analyzing...';
  try{
    const f=$('visionFile').files[0];if(!f)throw Error('Choose an image first');
    const b=new FormData();b.append('file',f);b.append('prompt',$('visionPrompt').value||'');
    const res=await api('/api/vision/analyze',{method:'POST',body:b});
    lastVisionText=res.text||'';
    showOut('visionOut',res);toast('Vision analysis complete');
  }catch(e){showOut('visionOut',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Analyze image';}
});
$('visionToOppBtn').addEventListener('click',()=>{
  if(!lastVisionText){toast('Analyze an image first',true);return;}
  $('manualDescription').value=lastVisionText;
  switchTab('opportunities');
  toast('Copied extracted text to Opportunity details');
});

$('addOppBtn').addEventListener('click',async()=>{
  try{
    const value=Number($('manualValue').value),days=Number($('manualDays').value);
    const item={id:'manual:'+crypto.randomUUID(),title:$('manualTitle').value,organization:$('manualOrganization').value||undefined,url:$('manualUrl').value||undefined,source:'manual-user-assisted',kind:$('manualKind').value,location:$('manualLocation').value||undefined,description:$('manualDescription').value,remote:/remote/i.test($('manualLocation').value),status:'new',discoveredAt:new Date().toISOString(),projectValueBDT:value||undefined,durationDays:days||undefined};
    await api('/api/opportunities',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(item)});
    showOut('opportunities',await api('/api/opportunities'));toast('Opportunity saved');
  }catch(e){showOut('opportunities',e.message,true)}
});
$('loadOppBtn').addEventListener('click',async()=>{try{showOut('opportunities',await api('/api/opportunities'))}catch(e){showOut('opportunities',e.message,true)}});
$('updateOppBtn').addEventListener('click',async()=>{try{await api('/api/opportunities',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:$('updateOpportunityId').value,status:$('opportunityStatus').value})});showOut('opportunities',await api('/api/opportunities'));toast('Status updated')}catch(e){showOut('opportunities',e.message,true)}});

$('createAppBtn').addEventListener('click',async()=>{try{showOut('applications',await api('/api/applications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({opportunityId:$('opportunityId').value})}));toast('Application created')}catch(e){showOut('applications',e.message,true)}});
$('draftAppBtn').addEventListener('click',async()=>{try{showOut('applications',await api('/api/applications/draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({opportunityId:$('opportunityId').value})}));toast('Draft ready')}catch(e){showOut('applications',e.message,true)}});
$('loadAppsBtn').addEventListener('click',async()=>{try{showOut('applications',await api('/api/applications'))}catch(e){showOut('applications',e.message,true)}});
$('updateAppStageBtn').addEventListener('click',async()=>{try{await api('/api/applications',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:$('applicationId').value,stage:$('applicationStage').value})});showOut('applications',await api('/api/applications'));toast('Stage updated')}catch(e){showOut('applications',e.message,true)}});
$('draftPropBtn').addEventListener('click',async()=>{try{showOut('proposal',await api('/api/proposals/draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({opportunityId:$('opportunityId').value})}));toast('Proposal ready')}catch(e){showOut('proposal',e.message,true)}});
$('draftPortBtn').addEventListener('click',async()=>{try{showOut('portfolioDraft',await api('/api/portfolio/draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectName:$('portfolioProject').value})}));toast('Case study ready')}catch(e){showOut('portfolioDraft',e.message,true)}});

async function exportDocument(format,title,sections,filename){
  const endpoint=format==='pdf'?'/api/documents/export-pdf':'/api/documents/export-docx';
  const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,sections})});
  if(!r.ok)throw Error(format.toUpperCase()+' export failed: '+r.status);
  const blob=await r.blob();
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;a.click();URL.revokeObjectURL(a.href);
}
function buildApplicationSections(draft){
  return [
    {heading:'Email subject',text:draft.subject},
    {heading:'Application email',text:draft.emailBody},
    {heading:'Cover letter',text:draft.coverLetter},
    {heading:'Recommended CV changes',text:(draft.recommendedCvChanges||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Facts used - verify before sending',text:(draft.factsUsed||[]).map(x=>'• '+x).join('\\n')}
  ];
}
function buildProposalSections(draft){
  return [
    {heading:'Executive summary',text:draft.executiveSummary},
    {heading:'Scope',text:(draft.scope||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Deliverables',text:(draft.deliverables||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Milestones',text:(draft.milestones||[]).map(x=>x.name+' — '+x.duration+' — '+x.acceptance).join('\\n')},
    {heading:'Assumptions',text:(draft.assumptions||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Exclusions',text:(draft.exclusions||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Pricing note',text:draft.pricingNote},
    {heading:'Questions for client',text:(draft.clientQuestions||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Owner review warnings',text:(draft.reviewWarnings||[]).map(x=>'• '+x).join('\\n')}
  ];
}
function buildPortfolioSections(draft){
  return [
    {heading:'Summary',text:draft.summary},
    {heading:'Problem',text:draft.problem},
    {heading:'Role',text:draft.role},
    {heading:'Solution',text:(draft.solution||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Verified outcomes',text:(draft.verifiedOutcomes||[]).map(x=>'• '+x).join('\\n')},
    {heading:'Technologies',text:(draft.technologies||[]).join(', ')},
    {heading:'Unknowns to confirm',text:(draft.unknownsToConfirm||[]).map(x=>'• '+x).join('\\n')}
  ];
}
async function handleAppExport(format){
  if(!confirm('Confirm you reviewed the email, cover letter, facts used, and recommended CV changes before using them?'))return;
  try{
    const draft=JSON.parse($('applications').textContent);
    await exportDocument(format,'Application materials - owner review draft',buildApplicationSections(draft),'personal-agent-application-materials-draft.'+format);
    toast(format.toUpperCase()+' downloaded');
  }catch(e){showOut('applications','Generate and review valid application materials first. '+e.message,true)}
}
async function handlePropExport(format){
  if(!confirm('Confirm that you reviewed this draft and will verify every claim, scope, price, date, and assumption before sharing it?'))return;
  try{
    const draft=JSON.parse($('proposal').textContent);
    await exportDocument(format,draft.title,buildProposalSections(draft),'personal-agent-proposal-draft.'+format);
    toast('Proposal '+format.toUpperCase()+' downloaded');
  }catch(e){showOut('proposal','Generate and review a valid proposal first. '+e.message,true)}
}
async function handlePortExport(format){
  if(!confirm('Confirm you reviewed the case study and verified every factual claim before publication?'))return;
  try{
    const draft=JSON.parse($('portfolioDraft').textContent);
    await exportDocument(format,draft.projectName+' - Case Study',buildPortfolioSections(draft),'personal-agent-case-study-draft.'+format);
    toast('Case study '+format.toUpperCase()+' downloaded');
  }catch(e){showOut('portfolioDraft','Generate and review a valid case study first. '+e.message,true)}
}
$('exportAppBtn').addEventListener('click',()=>handleAppExport('docx'));
$('exportAppPdfBtn').addEventListener('click',()=>handleAppExport('pdf'));
$('exportPropBtn').addEventListener('click',()=>handlePropExport('docx'));
$('exportPropPdfBtn').addEventListener('click',()=>handlePropExport('pdf'));
$('exportPortBtn').addEventListener('click',()=>handlePortExport('docx'));
$('exportPortPdfBtn').addEventListener('click',()=>handlePortExport('pdf'));

$('saveCommBtn').addEventListener('click',async()=>{try{const attachmentDocumentIds=$('attachmentIds').value.split(',').map(x=>x.trim()).filter(Boolean);showOut('communications',await api('/api/communications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({channel:$('channel').value,recipient:$('recipient').value,subject:$('subject').value,body:$('message').value,attachmentDocumentIds})}));toast('Draft saved')}catch(e){showOut('communications',e.message,true)}});
$('loadCommBtn').addEventListener('click',async()=>{try{showOut('communications',await api('/api/communications'))}catch(e){showOut('communications',e.message,true)}});
$('sendCommBtn').addEventListener('click',async()=>{if(!confirm('Send this saved draft now? This cannot be recalled.'))return;try{showOut('communications',await api('/api/communications/'+encodeURIComponent($('communicationId').value)+'/send',{method:'POST'}));toast('Message processed')}catch(e){showOut('communications',e.message,true)}});
$('loadInboxBtn').addEventListener('click',async()=>{
  const btn=$('loadInboxBtn');btn.disabled=true;btn.textContent='Checking...';
  try{
    const q=encodeURIComponent($('gmailQuery').value.trim()||'newer_than:7d');
    showOut('inbox',await api('/api/gmail/messages?q='+q+'&max=10'));
    toast('Gmail inbox loaded');
  }catch(e){showOut('inbox',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Check Gmail inbox';}
});
$('syncInboxBtn').addEventListener('click',async()=>{
  const btn=$('syncInboxBtn');btn.disabled=true;btn.textContent='Syncing...';
  try{
    const res=await api('/api/gmail/sync',{method:'POST'});
    showOut('inbox',res);
    toast('Gmail sync finished: '+res.trackedReplies+' reply(ies), '+res.alertsIngested+' alert(s)');
  }catch(e){showOut('inbox',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Sync replies & alerts';}
});
$('evalNegBtn').addEventListener('click',async()=>{try{showOut('policy',await api('/api/negotiation/evaluate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic:$('topic').value,proposedValueBDT:Number($('value').value)||undefined,valueKind:$('valueKind').value||undefined,binding:$('binding').checked})}));toast('Policy evaluated')}catch(e){showOut('policy',e.message,true)}});

$('checkHealthBtn').addEventListener('click',async()=>{
  try{
    const r=await fetch('/health',{credentials:'same-origin'});
    const d=await r.json().catch(()=>({}));
    showOut('diagnostics',d,!r.ok);
    toast(r.ok?'System checks passed':'Check component flags below',!r.ok);
  }catch(e){showOut('diagnostics',e.message,true);}
});
$('loadDiagBtn').addEventListener('click',async()=>{try{showOut('diagnostics',await api('/api/diagnostics'))}catch(e){showOut('diagnostics',e.message,true)}});
$('exportBackupBtn').addEventListener('click',async()=>{
  const btn=$('exportBackupBtn');btn.disabled=true;btn.textContent='Encrypting...';
  try{
    const passphrase=$('backupPassphrase').value;
    if(!passphrase||passphrase.length<12)throw Error('Passphrase must be at least 12 characters');
    const r=await fetch('/api/backup/export',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({passphrase})});
    if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.error||('Backup export failed ('+r.status+')'));}
    const blob=await r.blob();
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='personal-agent-encrypted-backup.json';a.click();URL.revokeObjectURL(a.href);
    showOut('backupOut','Encrypted backup downloaded. Keep your passphrase safe — it cannot be recovered.');
    toast('Encrypted backup downloaded');
  }catch(e){showOut('backupOut',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Download encrypted backup';}
});
$('restoreBackupBtn').addEventListener('click',async()=>{
  if(!confirm('Restore state from this encrypted backup? Current profile, memories, persona, opportunities, applications, drafts, and policy will be overwritten.'))return;
  const btn=$('restoreBackupBtn');btn.disabled=true;btn.textContent='Restoring...';
  try{
    const f=$('backupFile').files[0];if(!f)throw Error('Choose an encrypted backup JSON file first');
    const passphrase=$('backupPassphrase').value;
    if(!passphrase||passphrase.length<12)throw Error('Enter the 12+ character passphrase used to encrypt this backup');
    const envelope=JSON.parse(await f.text());
    const res=await api('/api/backup/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({envelope,passphrase})});
    showOut('backupOut',res);
    $('backupPassphrase').value='';
    toast('Backup restored cleanly');
  }catch(e){showOut('backupOut',e.message,true);toast(e.message,true);}
  finally{btn.disabled=false;btn.textContent='Restore encrypted backup';}
});
$('loadAuditBtn').addEventListener('click',async()=>{try{showOut('audit',await api('/api/audit'))}catch(e){showOut('audit',e.message,true)}});
$('deleteDataBtn').addEventListener('click',async()=>{if(!confirm('Permanently delete all stored profile, memories, opportunities, applications, communication records, and uploaded documents? This cannot be undone.'))return;try{showOut('privacy',await api('/api/data',{method:'DELETE'}));toast('All data deleted')}catch(e){showOut('privacy',e.message,true)}});
</script>
</body>
</html>`;
}

export function dashboardHtml(authenticated = false): string {
  return authenticated ? workspaceHtml() : loginGateHtml();
}
