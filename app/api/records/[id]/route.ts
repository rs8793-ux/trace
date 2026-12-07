import { owner, database, json, fail, body, HttpError, writeGuard } from "@/lib/server";
import { recordSchema } from "@/lib/domain";
export async function PUT(req: Request, { params }: {params:Promise<{id:string}>}) { try {
  const user = await owner(); const {id} = await params; const r = recordSchema.parse(await body(req)); if (id !== r.id) throw new HttpError(400,"记录编号不一致。");
  const db=database(); const old=await db.prepare("SELECT data,version FROM records WHERE id = ? AND owner = ?").bind(id,user).first<{data:string;version:number}>(); if(!old) throw new HttpError(404,"未找到这份档案。");
  if(old.version !== r.version) throw new HttpError(409,"这份档案已在另一个窗口更新，请刷新后再修改。");
  for (const f of r.assets) if (!await db.prepare("SELECT id FROM files WHERE id = ? AND owner = ?").bind(f.id,user).first()) throw new HttpError(400,"图片不存在或不属于当前账号。");
  const expected=r.version; r.version++; r.updatedAt=new Date().toISOString(); r.createdAt=JSON.parse(old.data).createdAt;
  const res=await db.prepare("UPDATE records SET data=?,version=?,updated_at=? WHERE id=? AND owner=? AND version=?").bind(JSON.stringify(r),r.version,r.updatedAt,id,user,expected).run(); if(!res.meta.changes) throw new HttpError(409,"保存冲突，请刷新后重试。"); return json({record:r});
} catch(e) { return fail(e); } }
export async function DELETE(req: Request,{params}:{params:Promise<{id:string}>}) { try { writeGuard(req); const user=await owner(); const {id}=await params; await database().prepare("DELETE FROM records WHERE id=? AND owner=?").bind(id,user).run(); return json({ok:true}); } catch(e){return fail(e);} }
