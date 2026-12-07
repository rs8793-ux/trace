import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
export const profiles = sqliteTable("profiles", { owner: text("owner").primaryKey(), data: text("data").notNull() });
export const records = sqliteTable("records", { id: text("id").primaryKey(), owner: text("owner").notNull(), data: text("data").notNull(), version: integer("version").notNull().default(1), updatedAt: text("updated_at").notNull() });
export const files = sqliteTable("files", { id: text("id").primaryKey(), owner: text("owner").notNull(), key: text("key").notNull(), name: text("name").notNull(), type: text("type").notNull() });
export const catalog = sqliteTable("catalog", { id: text("id").primaryKey(), data: text("data").notNull(), updatedAt: text("updated_at").notNull() });
