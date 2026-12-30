export const ticketCategories=[["technical","Technical issue"],["account","Account & Login"],["test","Test & Results"],["mentorship","Mentorship"],["payment","Payment"],["other","Other"]] as const;
export const feedbackCategories=[["general","Overall experience"],["suggestion","Suggestion"],["content","Questions & content"],["usability","Website & usability"],["other","Other"]] as const;
export const ticketStatuses=["open","in_progress","resolved"];
export const feedbackStatuses=["new","reviewed","planned","implemented","archived"];
export const label=(v:string)=>[...ticketCategories,...feedbackCategories].find(([k])=>k===v)?.[1]||v.replace(/_/g," ").replace(/^./,s=>s.toUpperCase());
export const dateLabel=(v:string)=>new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(v));
export type Ticket={id:string;ticket_number:string;category:string;subject:string;description:string;status:string;resolution:string|null;resolved_at:string|null;created_at:string;updated_at:string;attachment_path:string|null};
export type Feedback={id:string;category:string;rating:number;body:string|null;status:string;created_at:string;updated_at:string;attachment_path:string|null};
