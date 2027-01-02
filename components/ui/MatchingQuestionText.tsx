import {parseMatchingQuestion,parseInlineStimulusTable} from "@/lib/questions/matching-json";
type Props={text:string;stimulusText?:string;format?:string;as?:"h1"|"h2"|"p";className?:string};
export default function MatchingQuestionText({text,stimulusText,format,as:Tag="p",className}:Props){
 const parsed=parseInlineStimulusTable(text,stimulusText,format)||parseMatchingQuestion(text,format);
 if(!parsed)return <Tag className={className} style={Tag==="p"?{whiteSpace:"pre-wrap"}:undefined}>{text}</Tag>;
 const lead=[parsed.before,parsed.heading].filter((v,i,a)=>v&&a.indexOf(v)===i).join("\n");
 const cell={padding:"8px 10px",border:"1px solid var(--mb-border, #d5d9e3)",verticalAlign:"top",whiteSpace:"pre-wrap",overflowWrap:"anywhere"} as const;
 return <div style={{maxWidth:"100%",minWidth:0}}>
  {lead&&<Tag className={className} style={{whiteSpace:"pre-wrap"}}>{lead}</Tag>}
  <div style={{overflowX:"auto",maxWidth:"100%",margin:"10px 0"}}>
   <table aria-label="Question table" style={{width:"100%",minWidth:parsed.headers.length>2?`${parsed.headers.length*85}px`:undefined,tableLayout:"fixed",borderCollapse:"collapse",fontSize:"inherit",lineHeight:1.45}}>
    <thead><tr>{parsed.headers.map((header,i)=><th key={i} scope="col" style={{...cell,textAlign:"left",background:"rgba(79,70,229,.08)"}}>{header.replace(/\\n/g,"\n")}</th>)}</tr></thead>
    <tbody>{parsed.rows.map((row,i)=><tr key={i}>{row.map((entry,j)=><td key={j} style={cell}>{entry.replace(/\\n/g,"\n")}</td>)}</tr>)}</tbody>
   </table>
  </div>
  {parsed.after&&<p style={{whiteSpace:"pre-wrap",margin:"8px 0"}}>{parsed.after}</p>}
 </div>
}
