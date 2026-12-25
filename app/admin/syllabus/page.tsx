"use client";

import dynamic from "next/dynamic";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";

// This admin module initializes the Supabase browser client. Disable SSR so
// that initialization happens only in the browser, not during static prerender.
const AdminSyllabusClient = dynamic(() => import("./AdminSyllabusClient"), {
  ssr: false,
  loading: () => <MockMasterLoading variant="admin" title="Loading syllabus manager" />,
});

export default function AdminSyllabusPage() {
  return <AdminSyllabusClient />;
}
