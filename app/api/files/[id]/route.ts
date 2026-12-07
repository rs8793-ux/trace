import {owner,database,bucket,fail,HttpError,json,writeGuard} from "@/lib/server";
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}) { try { const user=await owner(); const {id}=await params; const f=await database().prepare("SELECT key,type FROM files WHERE id=? AND owner=?").bind(id,user).first<{key:string;type:string}>(); if(!f)throw new HttpError(404,"文件不存在。"); const o=await bucket().get(f.key); if(!o)throw new HttpError(404,"文件不存在。"); return new Response(o.body,{headers:{"Content-Type":f.type,"X-Content-Type-Options":"nosniff","Cache-Control":"private, max-age=300"}}); } catch(e){return fail(e);} }
export async function DELETE(req:Request,{params}:{params:Promise<{id:string}>}) { try {
  writeGuard(req); const user=await owner();const{id}=await params;const db=database();
  const f=await db.prepare("SELECT key FROM files WHERE id=? AND owner=?").bind(id,user).first<{key:string}>();if(!f)throw new HttpError(404,"文件不存在。");
  const used=await db.prepare("SELECT id FROM records WHERE owner=? AND EXISTS (SELECT 1 FROM json_each(records.data, '$.assets') WHERE json_extract(value, '$.id')=?) LIMIT 1").bind(user,id).first();
  if(used)throw new HttpError(409,"该文件仍在学习档案中使用。");
  await bucket().delete(f.key);await db.prepare("DELETE FROM files WHERE id=? AND owner=?").bind(id,user).run();return json({ok:true});
}catch(e){return fail(e);}}
