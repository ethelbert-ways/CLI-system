'use strict';
const { createMemoryStore } = require('./memory');
const { createPostgresStore } = require('./postgres');
const { pgDriverExecutor } = require('./executors');
/* DATABASE_URL set -> PostgreSQL via the "pg" driver. Otherwise the in-memory store (development only; refused in production). */
function createStore(config) {
  if (config.databaseUrl) return createPostgresStore(pgDriverExecutor(config.databaseUrl, { ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined }));
  if (config.env === 'production') throw new Error('DATABASE_URL is required in production. The in-memory store loses all data.');
  return createMemoryStore();
}
module.exports = { createStore, createMemoryStore, createPostgresStore };
