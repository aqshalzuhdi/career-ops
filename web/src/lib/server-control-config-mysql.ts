import type { RowDataPacket } from "mysql2/promise";
import { recordErrorLog } from "@/lib/error-logger";
import { getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import type { ServerControlConfig } from "@/lib/server-control-store";

const CREATE_CONFIG_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS co_server_control_config (
  id VARCHAR(32) PRIMARY KEY,
  config_json LONGTEXT NOT NULL,
  updated_by VARCHAR(120) NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`.trim();

let tableReady = false;

async function ensureConfigTable(): Promise<void> {
  if (tableReady || !isMysqlEnabled()) return;
  const pool = getMysqlPool();
  await pool.query(CREATE_CONFIG_TABLE_SQL);
  tableReady = true;
}

export async function saveServerControlConfigToMysqlAsync(cfg: ServerControlConfig): Promise<boolean> {
  if (!isMysqlEnabled()) return false;
  try {
    await ensureConfigTable();
    const pool = getMysqlPool();
    await pool.query(
      "INSERT INTO co_server_control_config (id, config_json, updated_by, updated_at) VALUES ('main', ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE config_json = VALUES(config_json), updated_by = VALUES(updated_by), updated_at = UTC_TIMESTAMP()",
      [JSON.stringify(cfg), String(cfg.updatedBy || "system").slice(0, 120)],
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "server-control-config-mysql",
      username: cfg.updatedBy || "system",
      error: err,
      context: { operation: "save_server_control_config_mysql" },
    });
    return false;
  }
}

export async function readServerControlConfigFromMysqlAsync(): Promise<ServerControlConfig | null> {
  if (!isMysqlEnabled()) return null;
  try {
    await ensureConfigTable();
    const pool = getMysqlPool();
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT config_json FROM co_server_control_config WHERE id = 'main' LIMIT 1",
    );
    const raw = Array.isArray(rows) && rows[0]?.config_json ? String(rows[0].config_json) : "";
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ServerControlConfig;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err) {
    void recordErrorLog({
      source: "server-control-config-mysql",
      username: "system",
      error: err,
      context: { operation: "read_server_control_config_mysql" },
    });
    return null;
  }
}
