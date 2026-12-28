"use client";
import {createContext,useContext,useEffect,useState,type ReactNode} from "react";
import {usePathname} from "next/navigation";
import {Download,WifiOff,Share,CheckCircle2} from "lucide-react";
type InstallEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:"accepted"|"dismissed";platform:string}>};
type PwaState={ready:boolean;standalone:boolean;ios:boolean;online:boolean;prompt:InstallEvent|null;install:()=>Promise<void>};
const Context=createContext<PwaState|null>(null);
export default function PwaProvider({children}:{children:ReactNode}){
 const [ready,setReady]=useState(false),[standalone,setStandalone]=useState(false),[ios,setIos]=useState(false),[online,setOnline]=useState(true),[prompt,setPrompt]=useState<InstallEvent|null>(null);
 const pathname=usePathname();
 useEffect(()=>{
  const media=window.matchMedia("(display-mode: standalone)");
  const updateMode=()=>setStandalone(media.matches||Boolean((navigator as Navigator&{standalone?:boolean}).standalone));
  const updateConnection=()=>setOnline(navigator.onLine);
  const onPrompt=(event:Event)=>{event.preventDefault();setPrompt(event as InstallEvent);};
  const installed=()=>{setPrompt(null);setStandalone(true);};
  updateMode();updateConnection();
  setIos(/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1));
  window.addEventListener("beforeinstallprompt",onPrompt);window.addEventListener("appinstalled",installed);
  window.addEventListener("online",updateConnection);window.addEventListener("offline",updateConnection);
  media.addEventListener("change",updateMode);setReady(true);
  if(process.env.NODE_ENV==="production"&&window.isSecureContext&&"serviceWorker" in navigator){
   void navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"}).catch(error=>console.warn("Mock Buddy PWA registration failed",error));
  }
  return()=>{window.removeEventListener("beforeinstallprompt",onPrompt);window.removeEventListener("appinstalled",installed);window.removeEventListener("online",updateConnection);window.removeEventListener("offline",updateConnection);media.removeEventListener("change",updateMode);};
 },[]);
 async function install(){if(!prompt)return;const event=prompt;setPrompt(null);try{await event.prompt();const choice=await event.userChoice;if(choice.outcome==="accepted")setStandalone(true);}catch{/* Browser menu installation remains available. */}}
 const isAdmin=pathname==="/admin"||pathname.startsWith("/admin/");
 return <Context.Provider value={{ready,standalone,ios,online,prompt,install}}>{children}{ready&&!online&&!isAdmin&&<div className="mb-pwa-network" role="status" aria-live="polite"><WifiOff size={16} aria-hidden="true"/><span>Connection lost. Reconnect to continue; unsent answers may not be saved.</span></div>}</Context.Provider>;
}
export function InstallAppCard(){
 const state=useContext(Context),[expanded,setExpanded]=useState(false),[busy,setBusy]=useState(false);
 if(!state?.ready||state.standalone)return null;
 const {ios,online,prompt,install}=state;
 return <section className="mb-pwa-card" aria-label="Install Mock Buddy"><div className="mb-pwa-card-row"><img src="/pwa-icons/icon-192.png" width={48} height={48} alt="" className="mb-pwa-icon"/><div className="mb-pwa-copy"><strong>Mock Buddy App</strong><small>A Buddy for Every Attempt.</small><span>Install for quicker access. Internet required.</span></div><button type="button" className="mb-pwa-install" disabled={busy||!online} aria-expanded={expanded} onClick={async()=>{if(!prompt){setExpanded(v=>!v);return;}setBusy(true);try{await install();}finally{setBusy(false);}}}><Download size={16} aria-hidden="true"/>{busy?"Opening…":"Install app"}</button></div>{expanded&&<div className="mb-pwa-instructions">{ios?<><Share size={17} aria-hidden="true"/><span>In Safari, tap Share, then Add to Home Screen and Add.</span></>:<><CheckCircle2 size={17} aria-hidden="true"/><span>Open your browser menu and choose Install app or Add to Home Screen, if available. On desktop, look for the install icon in the address bar. If unavailable, open Mock Buddy in Chrome or Edge.</span></>}</div>}</section>;
}
