"use client";
import {useId,useRef,useState,type FormEvent,type FocusEvent} from "react";
import {CheckCircle2,CircleAlert,Loader2} from "lucide-react";

type Field=HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement;
type State={kind:"idle"|"invalid"|"valid";message:string};
const idle:State={kind:"idle",message:""};
export function useSmartField(options:{requiredMessage?:string;invalidMessage?:string;validMessage?:string;trimRequired?:boolean;minTrim?:number;describedBy?:string;quietValid?:boolean}={}){
 const id=useId(),touched=useRef(false);
 const [state,setState]=useState<State>(idle);
 const check=(field:Field)=>{
  if(field.disabled||field instanceof HTMLInputElement&&field.readOnly)return;
  const text=field.value,trimmed=text.trim();
  const empty=options.trimRequired?!trimmed:!text;
  let message="";
  if((field.required&&empty)||(options.trimRequired&&!trimmed))message=options.requiredMessage||"This field is required.";
  else if(options.minTrim&&trimmed.length<options.minTrim)message=options.invalidMessage||"Enter a complete value.";
  else if(field.validity.valueMissing)message=options.requiredMessage||"This field is required.";
  else if(!field.validity.valid)message=options.invalidMessage||field.validationMessage||"Check this value and try again.";
  setState(message?{kind:"invalid",message}:empty||options.quietValid?idle:{kind:"valid",message:options.validMessage||"Looks good"});
 };
 const touch=(event:FormEvent<Field>|FocusEvent<Field>)=>{touched.current=true;check(event.currentTarget)};
 const reset=()=>{touched.current=false;setState(idle)};
 return {state,reset,props:{
  "data-mb-field-state":state.kind,
  "aria-invalid":state.kind==="invalid"?true:undefined,
  "aria-describedby":[options.describedBy,state.kind!=="idle"?id:null].filter(Boolean).join(" ")||undefined,
  onBlur:touch,onInvalid:touch,onInput:(event:FormEvent<Field>)=>{if(touched.current)check(event.currentTarget)}
 },feedback:<span id={id} className="mb-smart-field-feedback" data-state={state.kind} aria-live="polite">{state.kind==="invalid"?<><CircleAlert size={13} aria-hidden="true"/>{state.message}</>:state.kind==="valid"?<><CheckCircle2 size={13} aria-hidden="true"/>{state.message}</>:null}</span>};
}
export function passwordGuide(value:string){
 // Local heuristic, not a strength guarantee or a new server-side rule.
 const n=value.length;
 const variety=[/[a-z]/.test(value),/[A-Z]/.test(value),/[0-9]/.test(value),/[^a-zA-Z0-9]/.test(value)].filter(Boolean).length;
 const repeated=n>0&&new Set(value).size<=2;
 const level=n===0?0:n<8?1:n<12||repeated?2:n<16&&variety<3?3:4;
 return {length:n,level};
}
export function PasswordGuide({summary,id}:{summary:{length:number;level:number};id:string}){
 const {length,level}=summary;
 return <div className="mb-smart-password" id={id}><div className="mb-smart-password-meter" data-level={level} aria-hidden="true">{[1,2,3,4].map(n=><span key={n} data-active={n<=level}/>)}</div><p aria-live="polite">{length===0?"At least 8 characters. Choose a long, unique password.":length<8?"Use at least 8 characters.":level<=2?"Minimum length met. A longer, less predictable password is better.":level===3?"Consider a longer, unique password.":"Length and variety look good. Avoid reused or common passwords."}</p></div>;
}
export function FormSpinner(){return <Loader2 className="mb-smart-spinner" size={16} aria-hidden="true"/>}
