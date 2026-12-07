import { owner, database, bucket, json, fail, HttpError, writeGuard } from "@/lib/server";
const types = ["image/jpeg","image/png","image/webp","image/gif","audio/webm","audio/mp4","audio/mpeg","audio/ogg"];
export async function POST(req:Request) { try {
  writeGuard(req); const user=await owner(); const form=await req.formData(); const file=form.get("file");
  if(!(file instanceof File)||!types.includes(file.type)) throw new HttpError(400,"请选择 JPG、PNG、WebP 图片或录音文件。");
  if(file.size>10*1024*1024 || file.size===0) throw new HttpError(400,"每个文件需要在 10 MB 以内且不能为空。");
  const bytes=new Uint8Array(await file.arrayBuffer());
  const isImage = file.type.startsWith("image/");
  const validImage = file.type === "image/jpeg" ? bytes[0]===255&&bytes[1]===216 : file.type === "image/png" ? bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71 : file.type === "image/webp" ? String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP" : file.type === "image/gif" ? String.fromCharCode(...bytes.slice(0,3))==="GIF" : false;
  if(isImage&&!validImage) throw new HttpError(400,"图片内容与格式不一致，请重新导出图片。");
  const id=crypto.randomUUID(); const key=`${user}/${id}`; await bucket().put(key,bytes,{httpMetadata:{contentType:file.type}});
  try { await database().prepare("INSERT INTO files(id,owner,key,name,type) VALUES(?,?,?,?,?)").bind(id,user,key,file.name.slice(0,200),file.type).run(); } catch(e) { await bucket().delete(key); throw e; }
  return json({id,name:file.name.slice(0,200),type:file.type,role:"整体"},201);
} catch(e){return fail(e);} }
