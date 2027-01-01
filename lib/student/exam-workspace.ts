import type {SupabaseClient} from "@supabase/supabase-js";
import {invalidateStudentNavigation,navigationRead} from "./navigation-cache";
export type WorkspaceSubject={id:string;name:string;code:string|null};
export type WorkspacePaper={id:string;name:string;code:string;stage_id:string|null;is_compulsory:boolean;subjects:WorkspaceSubject[]};
export type WorkspaceExam={id:string;name:string;code:string;enrolled:boolean;selected_subject_id:string|null;category:string|null;qualification_goal:string|null;target_exam_cycle:string|null;is_pwd:boolean|null;categories?:string[];qualification_goals?:string[];target_cycles?:string[];stages:{id:string;name:string;display_order:number}[];papers:WorkspacePaper[]};
export type ExamWorkspace={primary_exam_id:string|null;exams:WorkspaceExam[];unavailable_enrollments:number};
export type Enrollment={exam_id:string;subject_id:string|null};
export async function readExamWorkspace(db:SupabaseClient):Promise<ExamWorkspace>{const {data,error}=await db.rpc("student_exam_workspace");if(error||!Array.isArray(data?.exams))throw Error(error?.message||"Exam preferences unavailable.");return data as ExamWorkspace}
export async function saveExamWorkspace(db:SupabaseClient,primary:string,enrollments:Enrollment[],prefs?:Record<string,unknown>):Promise<ExamWorkspace>{const {data,error}=await db.rpc("student_save_exam_workspace",{p_primary_exam_id:primary,p_enrollments:enrollments,p_primary_preferences:prefs||null});invalidateStudentNavigation(db,true);if(error||!Array.isArray(data?.exams)||data.primary_exam_id!==primary)throw Error(error?.message||"Primary exam update not confirmed.");return data as ExamWorkspace}
export function primaryExam(w:ExamWorkspace){return w.exams.find(e=>e.id===w.primary_exam_id&&e.enrolled)||null}
export function selectableSubjects(e:WorkspaceExam){return e.papers.filter(p=>e.code!=="UGC_NET"||p.code==="PAPER_2").flatMap(p=>p.subjects.map(s=>({...s,paper:p.name})))}
export function validSelection(w:ExamWorkspace,primary:string,rows:Enrollment[]){return !!primary&&rows.some(x=>x.exam_id===primary)&&rows.every(r=>{const e=w.exams.find(x=>x.id===r.exam_id);return !!e&&(e.code!=="UGC_NET"||!!r.subject_id)&&(!r.subject_id||selectableSubjects(e).some(s=>s.id===r.subject_id))})}
export function initialEnrollment(w:ExamWorkspace):Enrollment[]{return w.exams.filter(e=>e.enrolled).map(e=>({exam_id:e.id,subject_id:e.selected_subject_id}))}

export async function readPrimaryPracticeContext(db:SupabaseClient):Promise<WorkspaceExam>{const {data,error}=await db.rpc("student_primary_practice_context");if(error||!data?.id||!Array.isArray(data.papers)||!Array.isArray(data.stages))throw Error(error?.message||"Primary exam unavailable.");return data as WorkspaceExam}
export function paperLabel(exam:WorkspaceExam,p:WorkspacePaper){const stage=exam.stages.find(s=>s.id===p.stage_id);return exam.stages.length>1&&stage?stage.name+" · "+p.name:p.name}

// Read-only dashboard and practice display context. Test-start RPCs remain authoritative.
export function readNavigationPracticeContext(db:SupabaseClient,userId:string,force=false){return navigationRead(db,userId,"primary-practice-context",()=>readPrimaryPracticeContext(db),15000,force)}
