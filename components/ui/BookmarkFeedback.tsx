"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Check,Minus,AlertCircle} from "lucide-react";

const DURATION=1500;
type Change={id:string;next:boolean;persist:(saved:boolean)=>Promise<void>;commit:(saved:boolean)=>void;haptic?:()=>void};
type Notice={key:number;id:string;tone:"add"|"remove"|"error";undo?:Change;expires:number};

const styles=`
[data-mb-bookmark]{transition:background-color 180ms ease,border-color 180ms ease,color 180ms ease}
[data-mb-bookmark] svg.lucide-bookmark{color:#4f46e5;stroke:#4f46e5;fill:transparent;transition:fill 180ms ease}
[data-mb-bookmark][aria-pressed=true] svg.lucide-bookmark{fill:#4f46e5}
[data-mb-bookmark][aria-pressed=true][data-mb-pop=true] svg.lucide-bookmark{animation:mb-bookmark-pop 280ms ease-out both}
@keyframes mb-bookmark-pop{0%{transform:scale(.75)}55%{transform:scale(1.12)}100%{transform:scale(1)}}
.mb-bookmark-toast{position:fixed;right:24px;bottom:24px;z-index:90;display:flex;align-items:center;gap:9px;max-width:min(355px,calc(100vw - 24px));width:max-content;padding:8px 11px 10px;border:1px solid var(--edge);background:var(--bg);color:var(--ink);border-radius:10px;box-shadow:0 4px 18px #17203315;font-family:var(--font-poppins),Arial,sans-serif;overflow:hidden;animation:mb-bookmark-toast-in 180ms ease-out both,mb-bookmark-toast-out 120ms 1380ms ease-in forwards}
.mb-bookmark-toast[data-tone=add]{--bg:#e9f8ef;--ink:#166534;--edge:#bbdfc7;--tone:#16a34a}
.mb-bookmark-toast[data-tone=remove]{--bg:#fff4e5;--ink:#92400e;--edge:#efd6ac;--tone:#d97706}
.mb-bookmark-toast[data-tone=error]{--bg:#fef2f2;--ink:#991b1b;--edge:#fecaca;--tone:#dc2626}
.mb-bookmark-toast-icon{display:grid;place-items:center;background:var(--tone);color:white;flex:0 0 26px;width:26px;height:26px;border-radius:50%}
.mb-bookmark-toast-copy{display:grid;gap:2px;min-width:0;line-height:1.35}
.mb-bookmark-toast-copy strong{font-size:12px;font-weight:650}
.mb-bookmark-toast-copy small{font-size:10px;color:inherit}
.mb-bookmark-toast button{min-height:44px;padding:0 6px;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:700;cursor:pointer;flex:none}
.mb-bookmark-toast button:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:5px}
.mb-bookmark-toast-progress{height:3px;background:var(--tone);position:absolute;bottom:0;left:0;width:100%;transform-origin:left;animation:mb-bookmark-toast-progress 1500ms linear forwards}
.mb-bookmark-toast[data-exam=true]{bottom:calc(82px + env(safe-area-inset-bottom));z-index:35;padding-block:4px 6px}
.mb-bookmark-toast[data-exam=true] .mb-bookmark-toast-copy small{display:none}
@media(max-width:760px){.mb-bookmark-toast{right:12px;bottom:calc(82px + env(safe-area-inset-bottom))}.mb-bookmark-toast[data-exam=true]{bottom:calc(82px + env(safe-area-inset-bottom))}}
@keyframes mb-bookmark-toast-in{from{transform:translateY(8px);opacity:0}to{transform:translateY(0);opacity:1}}
@keyframes mb-bookmark-toast-out{to{opacity:0}}
@keyframes mb-bookmark-toast-progress{to{transform:scaleX(0)}}
@media(prefers-reduced-motion:reduce){[data-mb-bookmark],[data-mb-bookmark] svg.lucide-bookmark{transition:none}[data-mb-bookmark][aria-pressed=true][data-mb-pop=true] svg.lucide-bookmark,.mb-bookmark-toast,.mb-bookmark-toast-progress{animation:none}}
`;

// Existing authenticated persistence stays in the page. Only confirmed mutations
// change the saved state. Undo writes the inverse, not a stale state toggle.
export function useBookmarkFeedback(scope:string,exam=false){
 const [pending,setPending]=useState<string|null>(null),[pop,setPop]=useState<string|null>(null),[notice,setNotice]=useState<Notice|null>(null);
 const lock=useRef(false),generation=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|null>(null),serial=useRef(0),activeNotice=useRef<Notice|null>(null);
 useEffect(()=>{
  generation.current++;activeNotice.current=null;setNotice(null);setPop(null);setPending(null);
  return()=>{generation.current++;activeNotice.current=null;if(timer.current)clearTimeout(timer.current)};
 },[scope]);
 const dismiss=()=>{if(timer.current)clearTimeout(timer.current);activeNotice.current=null;setNotice(null);setPop(null)};
 const show=(n:Notice)=>{
  activeNotice.current=n;setNotice(n);timer.current=setTimeout(()=>{if(activeNotice.current?.key===n.key)dismiss()},DURATION);
 };
 const run=async(change:Change)=>{
  if(lock.current||!scope)return;
  lock.current=true;const version=generation.current;dismiss();setPending(change.id);
  try{
   await change.persist(change.next);
   if(generation.current!==version)return;
   change.commit(change.next);
   if(change.next)setPop(change.id);
   try{if(change.haptic)change.haptic();else if(localStorage.getItem("mb-countdown-haptics")!=="off"&&navigator.maxTouchPoints>0&&typeof navigator.vibrate==="function"&&document.visibilityState==="visible")navigator.vibrate(15)}catch{}
   show({key:++serial.current,id:change.id,tone:change.next?"add":"remove",undo:{...change,next:!change.next},expires:performance.now()+DURATION});
  }catch{
   if(generation.current===version)show({key:++serial.current,id:change.id,tone:"error",expires:performance.now()+DURATION});
  }finally{lock.current=false;if(generation.current===version)setPending(null)}
 };
 const view=<><style>{styles}</style>{notice&&typeof document!=="undefined"&&createPortal(
  <div key={notice.key} className="mb-bookmark-toast" data-tone={notice.tone} data-exam={exam} role={notice.tone==="error"?"alert":"status"}>
   <span className="mb-bookmark-toast-icon" aria-hidden="true">{notice.tone==="add"?<Check size={16}/>:notice.tone==="remove"?<Minus size={16}/>:<AlertCircle size={16}/>}</span>
   <span className="mb-bookmark-toast-copy"><strong>{notice.tone==="add"?"Added to Notebook":notice.tone==="remove"?"Removed from Notebook":"Couldn't update bookmark"}</strong><small>{notice.tone==="add"?"Saved for future revision":notice.tone==="remove"?"Question removed from saved list":"Tap the bookmark to retry"}</small></span>
   {notice.undo&&<button type="button" disabled={!!pending} onClick={()=>{if(activeNotice.current?.key===notice.key&&performance.now()<=notice.expires&&notice.undo)void run(notice.undo)}}>Undo</button>}
   <span className="mb-bookmark-toast-progress" aria-hidden="true"/>
  </div>,document.body)}</>;
 return {run,pending,pop,view};
}
