# E-Hospital Portal

Full-stack React and Express hospital portal with SQLite persistence.

## Features

- Responsive patient portal
- Patient dashboard with appointment history, rescheduling, prescriptions,
  visit notes, records and notifications
- Registration, login, email verification and password reset
- JWT-protected patient appointments
- Patient queue joining and live server-sent updates
- Medical records with secure file attachments
- Notifications/outbox
- SMTP-ready email delivery with queued/outbox fallback
- Hospital analytics for appointments, departments, queue wait time,
  registrations and clinical activity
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

Copy `.env.example` to `.env`, set a strong `JWT_SECRET`, and configure SMTP
variables when real email delivery is required.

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
- Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and
  `SMTP_FROM` for real email delivery. Without SMTP settings, notifications
  remain in the local outbox.
- For a multi-instance production deployment, replace SQLite with a managed
  PostgreSQL database and use shared object storage for uploaded files.
- Healthcare deployments require a formal security, privacy, audit, retention,
  consent, backup and regulatory review before use with real patient data.
