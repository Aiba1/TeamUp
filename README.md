# TeamUp
Project name: TeamUp  Problem: Athletes, team captains, and tournament organizers face fragmented communication (Telegram/WhatsApp chats), lost schedules, manual bracket generation, and difficulty finding available teammates or local sports events

Live: https://teamup-lonx.onrender.com

## What you can do in TeamUp

![The organizer saves the final score and the phone shows the champion](docs/live.gif)

**If you organize**
- Create a tournament: sport, date, place and how many teams can join.
- Press one button and the bracket is ready. No drawing on paper.
- Enter the score and the winner moves to the next round.

**If you play**
- Register a team, pick one of 10 logos and send your friends an invite link.
- Change the team until 5 hours before the start. After that everything is locked, so there are no surprises.
- No fifth player? Search by sport, level and free time, then invite someone.
- Set up your profile: choose an avatar or upload your own photo.

**If you just watch**
- Open the tournament on your phone. New scores appear by themselves, no need to refresh the page.
- Guess who wins each match and see who predicts best. For this you need an account.
- When the final is over, everybody who has the page open sees the champion and confetti.

![Predictions, MVP vote and a player card](docs/fans.gif)

**After the game**
- Players vote for the MVP, the best player of the tournament.
- Everyone gets a certificate to print or save as PDF.
- Badges for 3, 5 and 7 tournaments, and separate ones for wins.
- A player card with a rating, like in football games. Download it and show it off.

## How to run

Needs **Node 22 or newer** (the server uses the built-in `node:sqlite`, nothing to install).

```
node server.js
```

Open http://localhost:3000. The database file `teamup.db` is created on first start with 8 demo tournaments (4 upcoming, 4 finished). Their dates are counted from the day the database is created.
To start again from zero, stop the server and delete `teamup.db`.

Demo accounts, the password for all of them is `teamup123`:

| Email | What to show |
|---|---|
| `organizer@teamup.sport` | owns the demo tournaments: brackets, scores, editing, removing teams |
| `player@teamup.sport` | Abzal, captain of Spikers and North Stars, 4 finished tournaments, badges and certificates |
| `alina@teamup.sport` | a free player, can be invited to a team |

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
| Badges and team logos | `badges/`, `logos/` | icons by Lorc and Delapouite, [game-icons.net](https://game-icons.net), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), background removed and recolored |
| Avatars | `avatars/` | [Notionists](https://www.dicebear.com/styles/notionists/) by Zoish, CC0 1.0. `abzal.jpg` is a stock photo by [Kuanish Reymbaev](https://unsplash.com/photos/I8m1x6SDisw) on Unsplash, the demo name is made up |
| Test cases | `TEST_CASES.md` | manual and API test cases for every feature |
| Old prototype | `src/`, `index.html`, `vite.config.js` | early React prototype with a mock API. Not used any more, kept for history |

## API

| Method | Path | Auth | |
|---|---|---|---|
| POST | /api/register | - | name, email, password (8+ chars) |
| POST | /api/login | - | returns a token (valid 24 h), 10 wrong passwords per minute |
| POST | /api/logout | token | |
| GET | /api/me | token | current user with profile |
| PUT | /api/profile | token | sport, level, availability, role, listed |
| PUT | /api/avatar | token | avatar: /avatars/1.svg to 12.svg, or a JPEG data URL |
| PUT | /api/account | token | name, email, new_password; password (current) to change email or password |
| GET | /api/players | - | users who chose "show me in player search" |
| GET | /api/events | - | all tournaments with teams, players and bracket |
| POST | /api/events | token | create (max teams 2-64, start not in the past, time is Almaty time) |
| GET | /api/events/:id | - | one tournament |
| PUT | /api/events/:id | organizer | edit until the start |
| DELETE | /api/events/:id | organizer | delete tournament (not a finished one) |
| POST | /api/events/:id/join | token | register a team, you become the captain |
| PUT | /api/events/:id/teams/:teamId | captain | logo: 1 to 10 |
| DELETE | /api/events/:id/teams/:teamId | captain, organizer | withdraw a team, until 5 hours before the start and before the bracket |
| DELETE | /api/events/:id/teams/:teamId/members/:userId | captain, the player | remove a player or leave, until 5 hours before the start |
| POST | /api/invites | captain, organizer | `{ to, event }` invite a player |
| POST | /api/invites/accept | token | `{ event, from, code }` accept an invite, `code` comes from the invite link |
| GET | /api/notifications | token | last 50, marks them as read |
| POST | /api/events/:id/bracket | organizer | generate bracket (closes registration) |
| DELETE | /api/events/:id/bracket | organizer | reset bracket |
| POST | /api/events/:id/predict | token, not the organizer | r, i, side: a or b; until the match has a result |
| POST | /api/events/:id/mvp | player of the tournament | player; for 3 days after the start, once there is a champion |
| GET | /api/users/:id/card | | public player card: played, won, mvp, predicted |
| GET | /api/live | | event stream, sends `changed` after every update |
| POST | /api/events/:id/result | organizer | `{ r, i, sa, sb }` save a match score |
