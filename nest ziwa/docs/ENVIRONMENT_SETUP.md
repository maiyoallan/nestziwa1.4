# Environment Setup

## Development

```powershell
cd nest-ziwa-school-management
docker compose up -d db
cd server
npm install
npm run prisma:generate
npm run migrate:deploy
npm run seed
npm run dev
```

In a second terminal:

```powershell
cd nest-ziwa-school-management/client
npm install
npm run dev
```

## Required API variables

- `DATABASE_URL`
- `DATABASE_URL_UNPOOLED`
- `JWT_SECRET` of at least 32 unpredictable characters
- `CLIENT_ORIGIN`
- `NODE_ENV`

Optional owner-only seed variables:

- `SEED_OWNER_EMAIL`
- `SEED_OWNER_PASSWORD` of at least 12 characters

Owner seed values are rejected in production. Production mode refuses mock payment gateways, weak JWT secrets and missing database URLs.
