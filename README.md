# E-Hospital Portal

Full-stack React and Express hospital portal with SQLite persistence.

## Features

- Responsive patient portal
- Registration, login, email verification and password reset
- JWT-protected patient appointments
- Patient queue joining and live server-sent updates
- Medical records with secure file attachments
- Notifications/outbox
- Admin and doctor dashboard
- Appointment, queue and record management
- Audit logs
- API integration tests and Playwright browser test
- Docker deployment

## Local development

```bash
npm install
npm run dev:full
```

- Frontend: `http://localhost:5173`
- API: `http://localhost:3001`

Copy `.env.example` to `.env` and set a strong `JWT_SECRET`.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Patient | `demo@ehospital.local` | `demo123` |
| Doctor | `doctor@ehospital.local` | `doctor123` |
| Admin | `admin@ehospital.local` | `admin123` |

## Commands

```bash
npm run build       # Production frontend build
npm run test        # API integration tests
npm run test:e2e    # Playwright browser test
npm run test:all    # API + browser tests
npm start           # Run production server
```

## Docker

```bash
docker compose up --build
```

The application is available at `http://localhost:3001`. SQLite data and uploaded
files are stored in named Docker volumes.

## Production notes

- Set a long, unique `JWT_SECRET`.
- Place the application behind HTTPS.
- Replace the local notification outbox with SMTP/SMS delivery.
- For a multi-instance production deployment, replace SQLite with a managed
  PostgreSQL database and use shared object storage for uploaded files.
- Healthcare deployments require a formal security, privacy, audit, retention,
  consent, backup and regulatory review before use with real patient data.
