# CampusDrive

## 1. Project overview

- **Name:** Aryan Sharma
- **Roll number:** `2500320100314`
- **Problem chosen:** 3, CampusDrive
- **Summary:** Multi-tenant file vault with quotas, expiring share links and activity logs.

## 2. System parameters

All set in `backend/config.js`.

| Parameter | Value |
|---|---|
| Quota per tenant | 15 MB |
| Share-link expiry | 10 minutes |
| Allowed file types | PDF, PNG, JPG/JPEG, DOCX |

## 3. Technical architecture

```mermaid
flowchart LR
  U[Browser] --> F[React + Vite on Render]
  F -->|REST + token| B[Node + Express on Render]
  B --> A[Supabase Auth]
  B --> D[(Supabase Postgres)]
  B --> S[(Supabase Storage)]
```

| Layer | Runs on | Service model | Why |
|---|---|---|---|
| Frontend | Render | PaaS | Builds and hosts the site without managing servers |
| Backend | Render | PaaS | Runs the API from the GitHub repository |
| Database and login | Supabase | Managed cloud service (PaaS/BaaS) | Hosted Postgres and authentication |
| File storage | Supabase Storage | Managed object storage | Files survive restarts and redeploys |

CampusDrive itself is **SaaS**: one deployment shared by many clubs.

**How it works**

- The backend checks the login token, then the user's membership of the workspace, before returning any data.
- File bytes go to a private storage bucket. The database holds only their details.
- The quota check and the file record are saved in one database transaction, with the workspace row locked, so parallel uploads cannot both slip past 15 MB.
- Share tokens are random and only their SHA-256 hash is stored. Expired or revoked links return HTTP 410.
- Uploaded files and records are never kept on the server's disk.

**Roles:** owner and member (required), plus admin and viewer.

## 4. Proof of zero cost

Services used: GitHub (public repository), Render Free (frontend and backend), Supabase Free.
No credit or debit card was entered and no paid plan was started.

## 5. Scaling to 800 users

The single free Render instance would likely slow down first, since uploads are held in memory. Supabase free storage (1 GB) and bandwidth (5 GB) are the next limits: 1 GB holds about 68 workspaces at a full 15 MB each. The API keeps no session data of its own, so more instances can run behind a load balancer. Uploading directly to storage with signed URLs would reduce backend load. These are estimates and have not been load tested.

## 6. Setup and API

1. Run `backend/database.sql` in the Supabase SQL Editor (the base tables must already exist).
2. Create a private storage bucket named `campusdrive-files`.
3. Copy `backend/.env.example` to `backend/.env` and fill it in.
4. Backend: `cd backend`, `npm install`, `npm start`
5. Frontend: `cd frontend`, `npm install`, `npm run dev`

**Backend variables:** `PORT`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `CLIENT_URL`, `ROLL_NO`

**Frontend variable:** `VITE_API_URL`

| Method and route | Purpose |
|---|---|
| `GET /` | API status |
| `GET /health` | Roll number, problem and commit |
| `POST /api/auth/register` | Create account |
| `POST /api/auth/login` | Sign in |
| `POST /api/auth/forgot-password` | Email a reset link |
| `POST /api/auth/reset-password` | Set a new password |
| `POST /api/organizations` | Create a workspace |
| `GET /api/organizations` | List my workspaces |
| `POST /api/organizations/join` | Join with an invite code |
| `GET /api/organizations/:organizationId` | Workspace details |
| `GET /api/organizations/:organizationId/members` | List members |
| `PATCH /api/organizations/:organizationId/members/:memberUserId/role` | Change a role |
| `DELETE /api/organizations/:organizationId/members/:memberUserId` | Remove a member |
| `POST /api/organizations/:organizationId/folders` | Create a folder |
| `GET /api/organizations/:organizationId/folders` | List folders |
| `GET /api/organizations/:organizationId/files` | List files |
| `POST /api/organizations/:organizationId/files/upload` | Upload a file |
| `GET /api/organizations/:organizationId/files/:fileId/download` | Download a file |
| `DELETE /api/organizations/:organizationId/files/:fileId` | Delete a file |
| `POST /api/files/:fileId/share` | Create a share link |
| `GET /api/organizations/:organizationId/shares` | List active links |
| `DELETE /api/organizations/:organizationId/shares/:shareId` | Revoke a link |
| `GET /s/:token` | Public download |
| `GET /api/organizations/:organizationId/activity` | Activity log |
| `GET /api/tenants/:organizationId/usage` | Storage usage |

## 7. Important links

- **Frontend (live):** `https://campusdrive-frontend-asic.onrender.com`
- **Backend (live):** `https://backend-campusdrive.onrender.com/`
- **Health check:** `https://backend-campusdrive.onrender.com/health`
- **GitHub repository:** `https://github.com/ARYANCSE15/campusdrive-cloudproject.git`
- **Demo video:** `https://drive.google.com/file/d/1gDE8q6eD4NtF_WDYvcDWJiDmY944fglB/view?usp=sharing`

## 8. Declaration and AI tools

This is my individual work, and I used AI tools as follows.

| Tool | Used for |
|---|---|
| Antigravity | Building the frontend (React screens) |
| ChatGPT | Understanding concepts, planning and debugging |
| Claude | Planning, backend features (sharing, quota, activity log, invite codes, password reset), database SQL, and frontend changes (dashboard panel, login and first-page design) |

I ran the project myself and I am responsible for understanding and explaining the submitted code.