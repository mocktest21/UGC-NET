"use client";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
export async function mentorRpc(name:string,args:Record<string,unknown>={}){const r=await createSupabaseBrowserClient().rpc(name,args);if(r.error)throw Error(r.error.message);return r.data;}
export async function mentorPhoto(path:string|null){if(!path)return undefined;try{const r=await createSupabaseBrowserClient().storage.from("mentor-photos").createSignedUrl(path,180);return r.data?.signedUrl;}catch{return undefined;}}
export const istDate=(s:string|Date)=>new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Asia/Kolkata"}).format(new Date(s));
export const istTime=(s:string)=>new Intl.DateTimeFormat("en-IN",{hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Kolkata"}).format(new Date(s));
export function addDays(date:string,n:number){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export type Slot={starts_at:string;ends_at:string;booking_enabled:boolean};
