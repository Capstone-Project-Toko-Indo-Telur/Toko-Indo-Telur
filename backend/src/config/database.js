import pg from "pg";

const { Pool } = pg;

const config = {
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
};

export const pool = new Pool(config);
// Keep deadlines and the long-lived auth lock out of the cashier/migration pool.
export const baileysPool = new Pool({
  ...config, max: 6, allowExitOnIdle: true,
  connectionTimeoutMillis: 5000, statement_timeout: 30000, query_timeout: 35000,
});
baileysPool.on("error", () => console.error("[Baileys] Database connection lost."));

pool.on("error", (err) => {
  console.error("Unexpected database error:", err);
});