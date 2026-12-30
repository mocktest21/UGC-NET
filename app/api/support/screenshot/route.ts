import {NextResponse,type NextRequest} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export const runtime="nodejs";
const LIMIT=2097152;
const fail=(message:string,status:number)=>NextResponse.json({message},{status,headers:{"Cache-Control":"no-store"}});
function actualMime(bytes:Uint8Array):string|null{
 if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))return "image/png";
 if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP")return "image/webp";
 return null;
}
export async function POST(req:NextRequest){
 try{
  if(req.headers.get("origin")!==req.nextUrl.origin)return fail("Invalid upload origin. Refresh the admin page.",403);
  const declared=req.headers.get("content-type")||"";
  if(!["image/jpeg","image/png","image/webp"].includes(declared))return fail("Choose a JPG, PNG or WebP image.",415);
  const length=Number(req.headers.get("content-length")||0);
  if(length>LIMIT)return fail("Image exceeds 2 MB after compression.",413);
  const db=await createSupabaseServerClient();const {data,error}=await db.auth.getUser();
  if(error||!data.user)return fail("Student session expired. Sign in again.",401);
  if(data.user.app_metadata?.role==="admin")return fail("Student account required.",403);
  const kind=req.nextUrl.searchParams.get("kind");if(kind!=="ticket"&&kind!=="feedback")return fail("Invalid screenshot type.",400);
  const reader=req.body?.getReader();if(!reader)return fail("No image received.",400);
  const chunks:Uint8Array[]=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>LIMIT){await reader.cancel();return fail("Image exceeds 2 MB after compression.",413);}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  const mime=actualMime(bytes);if(!mime||mime!==declared)return fail("Image format is invalid. Try exporting as JPG or PNG.",415);
  const ext=mime==="image/png"?"png":mime==="image/webp"?"webp":"jpg";
  const reservation=await db.rpc("student_support_prepare_attachment",{p_kind:kind,p_extension:ext});if(reservation.error||!reservation.data?.id||!reservation.data?.path)return fail(reservation.error?.message||"Screenshot reservation unavailable.",400);const path=reservation.data.path;
  // Uses the caller's cookie-backed session, not a service role. Storage RLS checks ownership and reservation.
  const result=await db.storage.from("support-screenshots").upload(path,bytes.buffer,{contentType:mime,upsert:false});
  if(result.error){const message=result.error.message.toLowerCase();console.warn("Support screenshot upload rejected",result.error.name,result.error.message);if(message.includes("row-level")||message.includes("permission")||message.includes("unauthorized"))return fail("Image upload permission denied. Sign out and sign in again.",403);if(message.includes("size"))return fail("Image exceeds the storage limit.",413);return fail("Storage rejected the upload. Please retry. If it persists, contact the administrator.",502);}
  return NextResponse.json({id:reservation.data.id,path},{headers:{"Cache-Control":"no-store"}});
 }catch(e){console.warn("Support screenshot upload failed",e instanceof Error?e.name:"unknown");return fail("Upload could not be completed. Check your connection and retry.",500);}
}
