/** Parse recognized matching-table JSON for display only; never mutate the stored stem or answers. */
export function parseMatchingQuestion(input, format="") {
  const raw=typeof input==="string"?input:"";
  if(!raw.trim()||raw.length>50000)return null;
  const norm=k=>String(k).toLowerCase().replace(/[^a-z0-9]/g,"");
  const matching=/^(matching|matchthecolumns?|matchthefollowing)$/.test(norm(format))||/\bmatch(?:ing)?\b|\blist\s*[-–]?\s*(?:ii|2)\b/i.test(raw);
  const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  const value=(x,keys)=>{if(!obj(x))return undefined;const k=Object.keys(x).find(k=>keys.includes(norm(k)));return k===undefined?undefined:x[k]};
  const scalar=x=>typeof x==="string"?x.trim():typeof x==="number"&&Number.isFinite(x)?String(x):null;
  const item=x=>{
    const simple=scalar(x);if(simple!==null)return simple;
    if(!obj(x))return null;
    const label=scalar(value(x,["label","id","key","letter","number","code"]));
    const desc=scalar(value(x,["text","value","content","description","name","item"]));
    if(desc!==null&&Object.keys(x).every(k=>["label","id","key","letter","number","code","text","value","content","description","name","item"].includes(norm(k))))return label?`${label}. ${desc}`:desc;
    const keys=Object.keys(x);if(keys.length===1&&/^[A-Za-z0-9ivxlcdm]+$/i.test(keys[0])&&scalar(x[keys[0]])!==null)return `${keys[0]}. ${scalar(x[keys[0]])}`;
    return null;
  };
  const list=x=>{
    if(Array.isArray(x)){if(!x.length||x.length>100)return null;const out=x.map(item);return out.every(y=>y!==null)?out:null}
    if(obj(x)){const keys=Object.keys(x);if(!keys.length||keys.length>100||!keys.every(k=>/^[A-Za-z0-9ivxlcdm]+$/i.test(k)&&scalar(x[k])!==null))return null;return keys.map(k=>`${k}. ${scalar(x[k])}`)}
    return null;
  };
  const leftKeys=["listi","list1","column1","columni","leftlist","left"];
  const rightKeys=["listii","list2","column2","columnii","rightlist","right"];
  const headingKeys=["question","instruction","instructions","stem","title","caption"];
  const headerKeys=["headers","columns","headings"];
  const rowKeys=["rows","data","body"];
  const permitted=[...leftKeys,...rightKeys,...headingKeys,...headerKeys,...rowKeys,"type","format","table","listititle","list1title","listiititle","list2title"];
  const table=x=>{
    if(obj(x)){
      if(Object.keys(x).some(k=>!permitted.includes(norm(k))))return null;
      const a=list(value(x,leftKeys)),b=list(value(x,rightKeys));
      if(a&&b){
        const headers=[scalar(value(x,["listititle","list1title"]))||"List I",scalar(value(x,["listiititle","list2title"]))||"List II"];
        return {headers,rows:Array.from({length:Math.max(a.length,b.length)},(_,i)=>[a[i]??"",b[i]??""]),heading:scalar(value(x,headingKeys))||""};
      }
      const nested=value(x,["table"]);
      if(nested!==undefined){const t=table(nested);return t?{...t,heading:scalar(value(x,headingKeys))||t.heading}:null}
      const h=value(x,headerKeys),rr=value(x,rowKeys);
      const explicit=norm(value(x,["type","format"]))==="table";
      // Explicit table JSON may have separate label/value columns or other tabular data.
      // Never infer column pairings or remove blank headers/cells.
      if(!Array.isArray(h)||h.length<1||h.length>12||(!explicit&&h.length!==2)||!Array.isArray(rr)||!rr.length||rr.length>100)return null;
      const headers=h.map(scalar);if(headers.some(y=>y===null))return null;
      if(!explicit&&!matching&&!headers.every(y=>/\b(?:list|column)\b/i.test(y)))return null;
      const rows=rr.map(row=>Array.isArray(row)&&row.length===headers.length?row.map(item):obj(row)&&Object.keys(row).length===headers.length&&new Set(headers).size===headers.length&&headers.every(k=>Object.prototype.hasOwnProperty.call(row,k))?headers.map(k=>item(row[k])):null);
      if(rows.some(row=>!row||row.some(y=>y===null)))return null;
      return {headers,rows,heading:scalar(value(x,headingKeys))||""};
    }
    if(Array.isArray(x)&&matching&&x.length&&x.length<=100){
      const rows=x.map(row=>Array.isArray(row)&&row.length===2?row.map(item):null);
      if(rows.some(row=>!row||row.some(y=>y===null)))return null;
      let headers=["List I","List II"];
      if(rows.length>1&&rows[0].every(y=>/^\s*(list|column)\b/i.test(y))){headers=rows.shift()}
      return {headers,rows,heading:""};
    }
    return null;
  };
  // Try only valid, recognized JSON, never eval source or infer answer pairings.
  for(let start=0,tries=0;start<raw.length&&tries<40;start++){
    if(raw[start]!=="{"&&raw[start]!=="[")continue;
    tries++;
    let stack=[],quoted=false,esc=false,end=-1;
    for(let i=start;i<raw.length;i++){
      const c=raw[i];
      if(quoted){if(esc)esc=false;else if(c==="\\")esc=true;else if(c==='"')quoted=false;continue}
      if(c==='"'){quoted=true;continue}
      if(c==="{"||c==="[")stack.push(c);
      else if(c==="}"||c==="]"){const open=stack.pop();if((c==="}"&&open!=="{")||(c==="]"&&open!=="["))break;if(!stack.length){end=i+1;break}}
    }
    if(end<0)continue;
    try{
      const candidate=JSON.parse(raw.slice(start,end));
      const t=table(candidate);
      if(!t) {start=end-1;continue}
      let before=raw.slice(0,start).replace(/```(?:json)?\s*$/i,"").trim(),after=raw.slice(end).replace(/^\s*```/,"").trim();
      return {...t,before,after};
    }catch{continue}
  }
  return null;
}

// Existing Excel exports store the table separately in stimulus and mark its
// original position with [Table]. Only replace that marker for a verified table.
export function parseInlineStimulusTable(stem, stimulus, format="") {
  if(typeof stem!=="string"||typeof stimulus!=="string")return null;
  const marker=/\[\s*table\s*\]/i.exec(stem);
  if(!marker)return null;
  const table=parseMatchingQuestion(stimulus,format);
  if(!table||table.before||table.after)return null;
  // A display-only conversion of literal escaped newlines used by the exporter.
  return {...table,before:stem.slice(0,marker.index).trim(),after:stem.slice(marker.index+marker[0].length).trim()};
}
