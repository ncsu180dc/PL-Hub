# 180 Degrees Consulting NC State · Project Leader Dashboard

One place for project leaders (PLs) to track **sprint goals, weekly check-ins, attendance, mid-cycle evaluations, and final presentations**, and for the three Consulting Directors (CDs) to review all of it.

- 10 team slots: **Team 1–8** and **Discovery Team 1–2** (Discovery Consultant Program).
- **PLs** pick their team slot, enter their name, team name and client, and create a team PIN. After that they log in with their name + PIN and see only their team.
- **CDs** log in with a shared CD passcode and see every team, cross-team rollups, flags, and CSV exports. CDs can leave notes on check-ins, give feedback, score final presentations, and reset team PINs.

It is a plain static website (HTML/CSS/JS, no build step) hosted on **GitHub Pages**, with data stored in a **Google Sheet** that the CDs own, through a small Google Apps Script.

## What's in each tab

| PL tab | What it holds |
| --- | --- |
| Overview | Latest status, progress bars, next steps, and flags |
| Team & Deliverables | Team details, meeting times, roster (Consultant or DCP), client deliverables with owners and status |
| Sprint Goals | Sprints with goals, owners, due dates, status, and a retro |
| Weekly Check-ins | The CD/PL weekly check-in (Consultants / Client / Deliverables / Blockers), plus 1–5 ratings per consultant on work quality, communication and participation. CDs add a note the PL can see |
| Attendance | Sessions (team meeting, client meeting, workshop, GBM) with Present / Late / Excused / Absent per member and rates |
| Mid-Cycle | The Mid-Cycle Consultant Benchmarks (overall, Slack, speaks up, contributes, insights, timely, reliable; two are N/A for DCPs) plus a team pulse |
| Final Presentation | Date, room, deck link, presenters, dry run, client feedback, PL reflection, and CD rubric scores |
| CD Feedback | Notes and follow-ups from the CDs |

CD views: All teams (cards with flags), Check-ins grid by week, Attendance rollup, Mid-cycle rollup (lowest scores first), Final presentation schedule, and Settings & export.

## Setup (about 15 minutes, once)

### 1. Create the backend (Google Sheet + Apps Script)

1. Signed in as the CD Google account (for example ncsu@180dc.org), create a new Google Sheet named **180DC PL Dashboard Data**.
2. **Extensions → Apps Script.** Delete the sample code and paste in everything from [`apps-script/Code.gs`](apps-script/Code.gs). Save.
3. **Project Settings (gear) → Script Properties → Add property**: name `ADMIN_PASSCODE`, value = the passcode the three CDs will use. Save.
4. **Deploy → New deployment →** type **Web app**. *Execute as:* **Me**. *Who has access:* **Anyone**. Deploy, approve the permissions prompt, and copy the **Web app URL** (ends in `/exec`).
5. Open [`config.js`](config.js) and paste that URL into `API_URL`.

"Anyone" access is required so PLs don't need to sign in to Google. The data is still protected: each team's data needs its PIN, all-team data needs the CD passcode, and PINs are stored hashed.

When you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

### 2. Host it on GitHub Pages

1. Push this folder to a GitHub repository (GitHub Desktop: *File → Add local repository*, then *Publish repository*).
2. On GitHub: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root**.
3. After a minute the site is live at `https://<account>.github.io/<repo>/`. Share that link with PLs.

If the repo is private, GitHub Pages needs a paid plan (or GitHub Education/Team). A public repo is fine: it contains only code, not data.

### 3. Start a cycle

1. A CD logs in → **Settings & export** → set the cycle name, the **cycle start date** (Monday of week 1, used to number weeks and flag missing check-ins), and the final presentations date.
2. Send PLs the link. Each PL picks their team slot, enters their name, team name and client, and creates a PIN.

### End of a cycle

**Settings & export** has CSV downloads (check-ins, attendance, mid-cycle, sprint goals, finals) and a full JSON backup. Then, for each team, **Team & Deliverables → CD tools → Erase all team data** to start fresh. In the Sheet, **CD Dashboard → Build readable tabs** also writes spreadsheet-friendly tabs.

## Demo mode

With `API_URL` empty, the site runs entirely in your browser (localStorage) so you can try it out. The demo CD passcode is `180dc-admin`. Nothing is shared between browsers in demo mode.

## Files

- `index.html`, `styles.css`, `app.js`: the dashboard
- `store.js`: data layer (remote Apps Script or local demo)
- `config.js`: the backend URL
- `apps-script/Code.gs`: the Google Apps Script backend
