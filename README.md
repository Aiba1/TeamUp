# TeamUp
Project name: TeamUp  Problem: Athletes, team captains, and tournament organizers face fragmented communication (Telegram/WhatsApp chats), lost schedules, manual bracket generation, and difficulty finding available teammates or local sports events

## How to run

Needs **Node 22 or newer** (the server uses the built-in `node:sqlite`, nothing to install).

```
node server.js
```

Open http://localhost:3000. The database file `teamup.db` is created on first start with 4 demo tournaments.
To start again from zero, stop the server and delete `teamup.db`.

Demo organizer account (owns the demo tournaments, can generate brackets and enter scores):

- email: `organizer@teamup.sport`
- password: `teamup123`

## Deploy (Render, free)

1. On render.com: **New → Web Service → Public Git Repository**, paste `https://github.com/Aiba1/TeamUp`, branch `main`.
2. Runtime **Node**, Build Command `true`, Start Command `node server.js`, instance type **Free**.
3. Add the environment variable `NODE_VERSION` = `22.13.0` and deploy.

The settings are also in `render.yaml`. A free instance sleeps after 15 minutes without visitors (the first request takes about a minute) and has no persistent disk, so `teamup.db` starts again from the demo data after every restart or deploy.

## What is in the repo

| Part | File | |
|---|---|---|
| Backend | `server.js` | REST API + SQLite |
| Frontend | `teamup.html`, `teamup.css` | the app served by the server. Plain HTML, JS and CSS, no build step |
| Test cases | `TEST_CASES.md` | manual and API test cases for every feature |
| Old prototype | `src/`, `index.html`, `vite.config.js` | early React prototype with a mock API. Not used any more, kept for history |

## API

| Method | Path | Auth | |
|---|---|---|---|
| POST | /api/register | - | name, email, password (8+ chars) |
| POST | /api/login | - | returns a token (valid 24 h) |
| POST | /api/logout | token | |
| GET | /api/me | token | current user with profile |
| PUT | /api/profile | token | sport, level, availability, role, listed |
| GET | /api/players | - | users who chose "show me in player search" |
| GET | /api/events | - | all tournaments with teams and bracket |
| POST | /api/events | token | create (max teams 2-64, date not in the past) |
| GET | /api/events/:id | - | one tournament |
| DELETE | /api/events/:id | organizer | delete tournament |
| POST | /api/events/:id/join | token | register a team |
| POST | /api/events/:id/bracket | organizer | generate bracket (closes registration) |
| DELETE | /api/events/:id/bracket | organizer | reset bracket |
| POST | /api/events/:id/result | organizer | `{ r, i, sa, sb }` save a match score |
