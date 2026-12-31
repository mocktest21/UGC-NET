// Approved public roadmap. Read live availability separately, never create or activate exams here.
export type ExamItem={slug:string;name:string;category:string;logo?:string;authority:string;aliases:string[];description:string;available:boolean;verified:boolean;code?:string};
const logos={
 nta:"https://upload.wikimedia.org/wikipedia/commons/8/89/NTA_logo.png",
 ssc:"https://static-bestcolleges.tosshub.com/2025/News/MR9O8cbyjr0zXFDyprsO5qdjBYxEw0BNMBgCTM3F.jpg",
 ibps:"https://verandarace-blog.s3.ap-south-1.amazonaws.com/blogimage/Bank/ibps-logo.webp",
 csir:"https://www.iict.res.in/sp/Images/CSIR-LOGO.png"
};
const normalize=(v:string)=>v.toUpperCase().replace(/[^A-Z0-9]/g,"");
export const roadmap:ExamItem[]=[
 {slug:"ugc-net",name:"UGC NET",category:"Eligibility",logo:logos.nta,authority:"NTA",aliases:["UGC_NET"],description:"National Eligibility Test",available:false,verified:false},
 {slug:"ssc-chsl",name:"SSC CHSL",category:"SSC",logo:logos.ssc,authority:"SSC",aliases:["SSC_CHSL"],description:"Combined Higher Secondary Level",available:false,verified:false},
 {slug:"ssc-cgl",name:"SSC CGL",category:"SSC",logo:logos.ssc,authority:"SSC",aliases:["SSC_CGL"],description:"Combined Graduate Level",available:false,verified:false},
 {slug:"ssc-mts",name:"SSC MTS",category:"SSC",logo:logos.ssc,authority:"SSC",aliases:["SSC_MTS"],description:"Multi-Tasking Staff",available:false,verified:false},
 {slug:"bank-po",name:"Bank PO",category:"Banking",logo:logos.ibps,authority:"IBPS",aliases:["BANK_PO","BANKING_PO","IBPS_PO"],description:"Probationary Officer preparation",available:false,verified:false},
 {slug:"jee-main",name:"JEE Main",category:"Entrance",logo:logos.nta,authority:"NTA",aliases:["JEE_MAIN"],description:"Joint Entrance Examination (Main)",available:false,verified:false},
 {slug:"neet-ug",name:"NEET UG",category:"Entrance",logo:logos.nta,authority:"NTA",aliases:["NEET_UG"],description:"National Eligibility cum Entrance Test (UG)",available:false,verified:false},
 {slug:"csir-ugc-net",name:"Joint CSIR UGC NET",category:"Eligibility",logo:logos.csir,authority:"CSIR",aliases:["CSIR_UGC_NET","JOINT_CSIR_UGC_NET","CSIR_NET"],description:"Joint CSIR-UGC National Eligibility Test",available:false,verified:false}
];
export type LiveExam={id:string;code:string;name:string};
export function mergeExams(live:LiveExam[]):ExamItem[]{
 const known=roadmap.map(e=>{const match=live.find(x=>e.aliases.some(a=>normalize(a)===normalize(x.code)||normalize(a)===normalize(x.name)));return {...e,available:!!match,verified:true,code:match?.code}});
 const extra=live.filter(x=>!known.some(e=>e.code===x.code)).map(x=>({slug:"exam-"+x.id,name:x.name,category:"Other",authority:"Exam",aliases:[],description:"Competitive exam preparation",available:true,verified:true,code:x.code}));
 return [...known,...extra].sort((a,b)=>Number(b.available)-Number(a.available));
}
export function availabilityLabel(e:ExamItem){return e.available?"Available now":e.verified?"Coming soon":e.slug==="ugc-net"?"Check availability":"Planned";}
