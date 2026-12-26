// Shared by the route fallback and the client-side question loader.
export default function TestSessionLoading(){
 return <main className="ps2-loading" aria-busy="true" aria-label="Preparing your test" style={{position:"fixed",inset:0,zIndex:1000,display:"grid",placeItems:"center",background:"#f6f8fc",color:"#17213b",fontFamily:"Inter,system-ui,sans-serif",padding:24}}>
  <div role="status" style={{display:"grid",justifyItems:"center",gap:15,textAlign:"center"}}>
   <div aria-hidden="true" style={{width:48,height:48,borderRadius:13,background:"#3046b8",color:"#fff",display:"grid",placeItems:"center",fontSize:29,fontWeight:750}}>M</div>
   <span style={{fontWeight:700,fontSize:19}}>Mock Buddy</span>
   <span className="ps2-loader-ring" aria-hidden="true" style={{width:28,height:28,border:"3px solid #dce3ff",borderTopColor:"#3046b8",borderRadius:"50%"}}/>
   <div style={{display:"grid",gap:5}}><strong style={{fontSize:16}}>Preparing your test…</strong><span style={{fontSize:13,color:"#64748b"}}>Loading questions</span></div>
  </div>
 </main>;
}
