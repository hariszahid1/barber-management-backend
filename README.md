# Barber Appointment Booking & Management System — Backend

Node.js / Express.js REST API with MongoDB for appointment booking between customers and barbers.

## Stack

- Node.js + Express.js
- MongoDB + Mongoose
- JWT authentication
- Role-based access: `customer`, `barber`, `admin`

## Setup (local)

```bash
# Requires MongoDB running locally
npm install
cp .env.example .env
npm run seed
npm run dev
```

API base URL: `http://localhost:5000/api`

## Demo accounts

After seeding (`npm run seed`), password for all accounts is `password123`:

| Role | Email |
|---|---|
| Admin | admin@barber.com |
| Customer | customer@barber.com |
| Barber | hassan@barber.com |
| Barber | usman@barber.com |

## Main endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/register` | Register customer or barber |
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/me` | Current user |
| GET | `/api/barbers` | List barbers |
| GET | `/api/barbers/:id` | Barber details |
| GET | `/api/barbers/:id/availability?date=YYYY-MM-DD&serviceId=` | Available slots |
| POST | `/api/appointments` | Book appointment (customer) |
| GET | `/api/appointments/mine` | My appointments |
| PATCH | `/api/appointments/:id/status` | Cancel / confirm / complete |
| PATCH | `/api/appointments/:id/reschedule` | Reschedule |
| GET/POST/PUT/DELETE | `/api/services` | Barber services |
| GET | `/api/admin/dashboard` | Admin stats |

## Related repository

- Frontend: https://github.com/hariszahid1/barber-management-frontend
