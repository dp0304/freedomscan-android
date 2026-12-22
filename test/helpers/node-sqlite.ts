/** SqlDb adapter over node:sqlite so the SQLite repository runs the same queries as on device. */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SqlDb, SqlValue } from "../../src/lib/library/sqlite.ts";

export function openNodeSqlite(): SqlDb & { close(): void } {
  const db = new DatabaseSync(":memory:");
  const bind = (params: SqlValue[]): SQLInputValue[] => params;
  return {
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, params) {
      return db.prepare(sql).run(...bind(params));
    },
    async getAllAsync<T>(sql: string, params: SqlValue[]) {
      return db.prepare(sql).all(...bind(params)) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlValue[]) {
      return (db.prepare(sql).get(...bind(params)) ?? null) as T | null;
    },
    close() {
      db.close();
    },
  };
}
