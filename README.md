# Inventory API

Inventory management API for a small shop. The project is currently a skeleton: it has no business logic yet.

## Requirements

- Node.js 22.12 or newer
- npm

## Getting started

```sh
npm install
npm run dev
```

Then check that the server works:

```sh
curl -i http://localhost:3000/health
```

`GET /health` responds `200 {"status":"ok"}` when the server and the database work, and `503 {"status":"error"}` when the database is unavailable.

## Configuration

All variables are optional. To change them, copy `.env.example` to `.env`.

| Variable        | Default               | Meaning                                                        |
| --------------- | --------------------- | -------------------------------------------------------------- |
| `PORT`          | `3000`                | HTTP port                                                      |
| `DATABASE_PATH` | `./data/inventory.db` | SQLite database file                                           |
| `LOG_LEVEL`     | `info`                | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |

## Commands

| Command               | What it does                                 |
| --------------------- | -------------------------------------------- |
| `npm run dev`         | Run the server with reload and readable logs |
| `npm run build`       | Compile TypeScript to `dist/`                |
| `npm start`           | Run the compiled server                      |
| `npm test`            | Run the tests                                |
| `npm run typecheck`   | Check types                                  |
| `npm run lint`        | Check code style                             |
| `npm run format`      | Fix code style                               |
| `npm run db:generate` | Generate a migration from the schema         |
| `npm run db:migrate`  | Apply migrations to the database             |

## Structure

```
src/
  app.ts        builds the Express application
  server.ts     starts and stops the server
  features/     one folder per domain
  shared/       code used by all domains: config, database, HTTP errors
drizzle/        generated migrations
```

Each domain keeps its routes, tables and tests in its own folder. Re-export its tables from `src/shared/db/schema.ts` so that `drizzle-kit` can see them.

Tests use SQLite files in `data/test/`. The folder is cleared before each run, so you can inspect a database after a failure.
