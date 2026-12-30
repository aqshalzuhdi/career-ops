export type CronFileKey =
  | "server-control-agent"
  | "mysql-queue-worker"
  | "scheduled-jobs-runner"
  | "co-run"
  | "co-watchdog"
  | "co-u3-sync"
  | "co-sync"
  | "co-failover";

export type ViewKey =
  | "overview"
  | "services"
  | "databases"
  | "nodes"
  | "tunnel"
  | "scheduler"
  | "jobs_logs"
  | "sot"
  | "logs";

export const ALLOWED_LOG_KEYS = [
  "co",
  "cloudflared",
  "co_sync",
  "agent",
  "worker",
  "scheduler",
  "watchdog",
  "failover",
] as const;

export type LogKey = (typeof ALLOWED_LOG_KEYS)[number];

export interface ReplicationEventItem {
  id: string;
  table: string;
  op?: string;
  operation?: string;
  pk?: string;
  status: string;
  attempts: number;
  updatedAt?: string;
  createdAt?: string;
  lastError?: string;
}
