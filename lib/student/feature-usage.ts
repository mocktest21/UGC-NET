import {createSupabaseBrowserClient} from "@/lib/supabase/client";
type Feature="smart_quiz"|"build_test"|"mock_test"|"pyq"|"live_test"|"mentorship";
// Best effort; never block student actions, collect personal content, or replay past activity.
// Existing server RPC validates the primary exam, academic scope and one daily record per scope.
export async function recordFeature(feature:Feature,examId?:string,paperId?:string|null,subjectId?:string|null):Promise<void>{
 try{const db=createSupabaseBrowserClient();let eid=examId;if(!eid){const {data,error}=await db.rpc("student_exam_workspace");if(error)return;eid=data?.primary_exam_id;}if(!eid)return;await db.rpc("student_record_feature_day",{p_feature:feature,p_exam_id:eid,p_paper_id:paperId||null,p_subject_id:subjectId||null});}catch{/* Analytics is nonessential. */}
}
