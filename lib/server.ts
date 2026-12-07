import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { z } from "zod";
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export async function owner() { const u = await getChatGPTUser(); if (!u) throw new HttpError(401, "请先登录，再使用个人档案。"); return u.userId; }
export function database() { if (!env.DB) throw new HttpError(503, "档案数据库尚未就绪，请稍后重试。"); return env.DB; }
export function bucket() { if (!env.BUCKET) throw new HttpError(503, "图片存储尚未就绪，请稍后重试。"); return env.BUCKET; }
export function writeGuard(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) throw new HttpError(403, "不允许跨站修改个人档案。");
  if (Number(req.headers.get("content-length") || 0) > 26 * 1024 * 1024) throw new HttpError(413, "文件过大，请压缩后重试。");
}
export async function body(req: Request) { writeGuard(req); const raw = await req.text(); if (raw.length > 700000) throw new HttpError(413, "记录内容过长。"); try { return JSON.parse(raw); } catch { throw new HttpError(400, "请求格式不正确。"); } }
export function json(data: unknown, status = 200) { return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } }); }
export function fail(e: unknown) { if (e instanceof HttpError) return json({ error: e.message }, e.status); if (e instanceof z.ZodError) return json({ error: "内容格式不正确或超过长度限制。", fields: e.issues.map(i => i.path.join(".")) }, 400); console.error("Request failed", e instanceof Error ? e.message : "unknown"); return json({ error: "暂时无法完成，请重试。已保存的档案不受影响。" }, 500); }
export async function fetchJson(url: string, timeout = 10000): Promise<any> {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "ArtStudyArchive/0.1 educational collection browser" }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`上游返回 ${r.status}`); return r.json();
}
