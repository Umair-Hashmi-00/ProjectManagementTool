# Orbit — Collaborative Project Management Tool

Full-stack Trello/Asana-style tool built with **Express.js + SQLite + WebSockets** and a vanilla HTML/CSS/JS front-end.

## Run
1. Install Node.js LTS (https://nodejs.org)
2. `npm install`
3. `npm start`
4. Open http://localhost:3000

Demo users (password `demo1234`): sara, omar, zain, hina, bilal.
Tip: log in as `sara` in one browser and `omar` in an incognito window to see real-time sync.

## Features
- Auth system: register / login / logout (bcrypt + sessions)
- Group projects with owner/member roles, invite or remove members
- Project boards with columns (add / rename / delete) and drag-and-drop task cards
- Task cards: description, priority, due date, multiple assignees, status
- Comments on tasks with @mentions
- Notifications (assignments, comments, mentions, moves, invites) with unread badge
- Real-time updates over WebSockets: live board sync, toasts, online presence
- Dashboard with stats, "My tasks" view and project activity log

## Database (SQLite, auto-created: orbit.db)
users, projects, project_members, columns, cards, card_assignees, comments, activity, notifications

## Structure
server.js (REST API + WebSocket server) · db.js (schema + seed) · public/ (index.html, style.css, app.js)
