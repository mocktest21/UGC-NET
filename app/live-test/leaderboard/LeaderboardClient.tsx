"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {ArrowLeft,Trophy,Medal,Search,X,ChevronLeft,ChevronRight,Clock3} from "lucide-react";
import StudentWorkspaceHeader from "@/components/navigation/StudentWorkspaceHeader";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import "./rankings.css";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";

type Row={rank:number;name:string;score:number;max_score:number;accuracy:number|null;time_taken_seconds:number|null;is_me:boolean};
type Board={status:"pending"|"ready";title:string;total?:number;highest?:number|null;average?:number|null;percentile?:number|null;mine?:Row|null;top?:Row[];rows?:Row[];filtered_total?:number};
type Filter="top"|"me"|"all";
const number=(n:number|null|undefined)=>n==null?"—":Number(n).toLocaleString("en-IN",{maximumFractionDigits:2});
const elapsed=(n:number|null)=>n==null?"—":Math.floor(n/60)+"m "+n%60+"s";
export function LiveRankings({testId,compact=false}:{testId:string;compact?:boolean}){
 const [db]=useState(()=>createSupabaseBrowserClient());
 const [board,setBoard]=useState<Board|null>(null),[query,setQuery]=useState(""),[filter,setFilter]=useState<Filter>("top"),[page,setPage]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError("");const timer=window.setTimeout(()=>{void(async()=>{
  const {data,error}=await db.rpc("student_get_live_rankings",{p_test_id:testId,p_filter:filter,p_search:query.trim(),p_page:page});
  if(!active)return;if(error){setError(error.message);setBoard(null);}else setBoard(data as Board);setLoading(false);
 })().catch(()=>{if(active){setError("Unable to load rankings.");setLoading(false);}});},query?250:0);
 return()=>{active=false;window.clearTimeout(timer);};},[db,testId,filter,query,page,retry]);
 const mine=board?.mine;const total=board?.filtered_total??0;const pages=Math.max(1,Math.ceil(total/20));
 const search=(value:string)=>{setQuery(value);setPage(0);};
 const change=(value:Filter)=>{setFilter(value);setQuery("");setPage(0);};
 return <section className="mb-rankings">
  {!compact&&<div className="mb-rank-heading"><Link href="/live-test" aria-label="Back to Live Tests"><ArrowLeft size={19}/></Link><div><h1>Leaderboard</h1><p>{board?.title||"Live test"}</p></div>{board?.status==="ready"&&<small>Final rankings</small>}</div>}
  {error&&<div role="alert" className="mb-rank-panel">{error} <button onClick={()=>setRetry(x=>x+1)}>Retry</button></div>}
  {!board&&!error&&<MockMasterLoading variant="table" title="Loading rankings…"/>}
  {board?.status==="pending"&&<div className="mb-rank-panel mb-rank-pending"><Clock3 size={25}/><h2>Rankings awaited</h2><p>Rankings are available after the test window closes and competitive results are published.</p><button onClick={()=>setRetry(x=>x+1)} disabled={loading}>Refresh</button></div>}
  {board?.status==="ready"&&<>
   <div className="mb-rank-summary"><div className="mb-rank-summary-top"><span className="mb-rank-trophy"><Trophy size={24}/></span><div><small>Your rank</small><strong>{mine?"#"+mine.rank:"Unranked"} <em>{mine?" / "+board.total+" ranked":""}</em></strong></div><div className="mb-rank-score"><small>Your score</small><strong>{mine?number(mine.score)+"/"+number(mine.max_score):"—"}</strong></div></div>
    <div className="mb-rank-metrics">{[[number(board.percentile),"Percentile"],[number(board.highest),"Highest score"],[number(board.average),"Average score"]].map(([v,l])=><div key={l}><strong>{v}</strong><small>{l}</small></div>)}</div>
   </div>
   {!!board.top?.length&&<div className="mb-rank-panel"><h2>Top performers <Trophy size={16}/></h2>{board.top.map((s,i)=><div className="mb-rank-top" key={i}><span data-rank={s.rank}><Medal size={20}/></span><div><b>{s.is_me?"You":s.name}</b><small>Rank #{s.rank}</small></div><b>{number(s.score)}/{number(s.max_score)}</b></div>)}</div>}
   <div className="mb-rank-panel"><h2>Student rankings <small>{board.total} ranked</small></h2>
    <div className="mb-rank-search"><Search size={17}/><input aria-label="Search name or rank" placeholder="Search name or rank..." value={query} onChange={e=>search(e.target.value)}/>{query&&<button aria-label="Clear search" onClick={()=>search("")}><X size={16}/></button>}</div>
    <div className="mb-rank-filters" role="group" aria-label="Ranking filters">{([["top","Top ranks"],["me","Around me"],["all","All"]] as const).map(([id,label])=><button key={id} aria-pressed={filter===id&&!query} disabled={id==="me"&&!mine} onClick={()=>change(id)}>{label}</button>)}</div>
    <div aria-busy={loading} className="mb-rank-table"><table><thead><tr><th>Rank</th><th>Student</th><th>Score</th><th>Accuracy</th><th className="mb-rank-desktop">Time</th></tr></thead><tbody>{(board.rows||[]).map((s,i)=><tr key={i} data-me={s.is_me}><td>#{s.rank}</td><td>{s.is_me?"You":s.name}<small className="mb-rank-mobile">{elapsed(s.time_taken_seconds)}</small></td><td><b>{number(s.score)}</b></td><td>{s.accuracy==null?"—":number(s.accuracy)+"%"}</td><td className="mb-rank-desktop">{elapsed(s.time_taken_seconds)}</td></tr>)}</tbody></table>
    {!board.rows?.length&&<p>{loading?"Loading…":query?"No matching students.":"No ranked students yet."}</p>}</div>
    <div className="mb-rank-pagination"><small>{total?Math.min(page*20+1,total)+"–"+Math.min((page+1)*20,total)+" of "+total:"0 results"}</small><button disabled={loading||page===0} aria-label="Previous page" onClick={()=>setPage(p=>p-1)}><ChevronLeft size={18}/></button><span>{page+1}/{pages}</span><button disabled={loading||page+1>=pages} aria-label="Next page" onClick={()=>setPage(p=>p+1)}><ChevronRight size={18}/></button></div>
   </div>
   {mine&&<div className="mb-rank-sticky"><strong>#{mine.rank}</strong><div><b>Your position</b><small>{mine.accuracy==null?"—":number(mine.accuracy)+"% accuracy"} · {elapsed(mine.time_taken_seconds)}</small></div><strong>{number(mine.score)}</strong></div>}
  </>}
 </section>;
}
export default function LeaderboardClient(){
 const router=useRouter();const [testId,setTestId]=useState(""),[name,setName]=useState("Student"),[ready,setReady]=useState(false);
 useEffect(()=>{let active=true;setTestId(new URLSearchParams(window.location.search).get("test")||"");void createSupabaseBrowserClient().auth.getUser().then(({data})=>{if(!active)return;if(!data.user){router.replace("/login");return;}setName(String(data.user.user_metadata?.full_name||"Student").split(/\\s+/)[0]);setReady(true);});return()=>{active=false;};},[router]);
 return <main className="mm-workspace-page"><StudentWorkspaceHeader name={name}/><section className="mm-workspace-content">{ready?(testId?<LiveRankings testId={testId}/>:<p>Test reference missing.</p>):<MockMasterLoading variant="table" title="Loading leaderboard…"/>}</section></main>;
}
