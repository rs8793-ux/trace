import { owner, database, json, fail, body, HttpError } from "@/lib/server";
import { recordSchema } from "@/lib/domain";
export async function POST(req: Request) { try {
  const user = await owner(); const r = recordSchema.parse(await body(req)); const db = database();
  for (const f of r.assets) if (!await db.prepare("SELECT id FROM files WHERE id = ? AND owner = ?").bind(f.id,user).first()) throw new HttpError(400,"图片不存在或不属于当前账号。");
  r.version = 1; r.createdAt = new Date().toISOString(); r.updatedAt = r.createdAt;
  await db.prepare("INSERT INTO records(id,owner,data,version,updated_at) VALUES(?,?,?,?,?)").bind(r.id,user,JSON.stringify(r),r.version,r.updatedAt).run(); return json({ record:r },201);
} catch(e) { return fail(e); } }
