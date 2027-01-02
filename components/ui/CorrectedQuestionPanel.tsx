import type {ReactNode} from "react";
import MatchingQuestionText from "@/components/ui/MatchingQuestionText";
import {parseInlineStimulusTable} from "@/lib/questions/matching-json";

export type CorrectedQuestion={version_id:string;version_number:number;previous_version_number:number;prompt:any;stimulus:any;options:any[];explanation:any;answer_key:any;question_type:string;approved_at?:string};
const textOf=(v:any):string=>typeof v==="string"?v:typeof v?.stem?.text==="string"?v.stem.text:typeof v?.text==="string"?v.text:typeof v?.content==="string"?v.content:typeof v?.label==="string"?v.label:"";
const answerOf=(key:any)=>key?.correct_option_id??key?.correct_option_ids??key?.correct_answer??key?.answer??key;
const optionId=(o:any,i:number)=>String(o?.id??o?.value??i);
export const correctionAssets=(c?:CorrectedQuestion|null):any[]=>c?[...(c.prompt?.assets||[]),...(c.stimulus?.assets||[]),...(c.explanation?.assets||[]),...(Array.isArray(c.options)?c.options:[]).flatMap(o=>o?.assets||[])]:[];
export default function CorrectedQuestionPanel({correction,renderAssets}:{correction:CorrectedQuestion;renderAssets:(assets:any)=>ReactNode}){
 const c=correction,opts=Array.isArray(c.options)?c.options:[],key=answerOf(c.answer_key);
 const keys=(Array.isArray(key)?key:[key]).filter(v=>v!==undefined&&v!==null).map(String);
 const prompt=textOf(c.prompt),stimulus=textOf(c.stimulus);
 const inline=!!parseInlineStimulusTable(prompt,stimulus,c.prompt?.studio_format);
 return <section aria-label="Latest approved correction" style={{border:"1px solid var(--mb-border,#cbd5e1)",borderRadius:10,padding:12,margin:"12px 0",minWidth:0,overflowWrap:"anywhere"}}>
  <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:8,justifyContent:"space-between"}}>
   <strong>Latest approved correction</strong><small>Version {c.previous_version_number} → {c.version_number}</small>
  </div>
  <p style={{fontSize:13,margin:"6px 0 10px"}}>Use this version for revision and future attempts. Your original response, grading and marks remain unchanged.</p>
  {stimulus&&!inline&&<MatchingQuestionText text={stimulus} format={c.prompt?.studio_format}/>}
  {renderAssets(c.stimulus?.assets)}
  <MatchingQuestionText text={prompt||"Question text unavailable"} stimulusText={stimulus} format={c.prompt?.studio_format} as="h2"/>
  {renderAssets(c.prompt?.assets)}
  {opts.length>0&&<div style={{display:"grid",gap:6,marginTop:10}}>{opts.map((o,i)=>{const correct=keys.includes(optionId(o,i));return <div key={optionId(o,i)+"-"+i} style={{border:"1px solid "+(correct?"#16a34a":"var(--mb-border,#cbd5e1)"),borderRadius:7,padding:"8px 10px",background:correct?"rgba(22,163,74,.07)":undefined}}><div style={{whiteSpace:"pre-wrap"}}><b>{String.fromCharCode(65+i)}. </b>{textOf(o)||String(o?.value??"")}{correct&&<small style={{marginLeft:8,color:"#15803d",fontWeight:600}}>Correct answer</small>}</div>{renderAssets(o?.assets)}</div>})}</div>}
  {opts.length===0&&key!==null&&key!==undefined&&<p><b>Correct answer:</b> {typeof key==="object"?JSON.stringify(key):String(key)}</p>}
  {(textOf(c.explanation)||c.explanation?.assets?.length>0)&&<div style={{marginTop:12}}><b>Updated explanation</b><MatchingQuestionText text={textOf(c.explanation)}/>{renderAssets(c.explanation?.assets)}</div>}
 </section>;
}
