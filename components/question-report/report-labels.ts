export const reportReasons=[["answer_key","Incorrect answer"],["question","Incorrect question"],["options","Incorrect options"],["explanation","Incorrect explanation"],["image","Image issue"],["translation","Language issue"],["syllabus","Outside syllabus"],["duplicate","Duplicate question"],["other","Other"]] as const;
export const reasonLabel=(v:string)=>reportReasons.find(r=>r[0]===v)?.[1]||v;
export const statusLabel=(v:string)=>v==="reviewing"?"In review":v==="resolved"?"Resolved":v==="rejected"?"Closed without change":"Pending";
