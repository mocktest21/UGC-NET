"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import MockMasterLoading from "@/app/components/ui/MockMasterLoading";
import AdminNavigation from "../AdminNavigation";
import "./image-library.css";

type MapRow = {
  batch_id: string;
  question_key: string;
  question_number: number;
  role: string;
  option_id: string;
  filename: string;
  source_label: string;
  width: number;
  height: number;
  storage_bucket: string;
  storage_path: string;
};

const REQUIRED_MAP_COLUMNS = ["batch_id", "question_key", "question_number", "role", "filename"];

export default function AdminImageLibraryPage() {
  const router = useRouter();
  const [supabase] = useState(() => typeof window === "undefined" ? null : createSupabaseBrowserClient());
  const [checking, setChecking] = useState(true);
  const [admin, setAdmin] = useState(false);
  const [workbookName, setWorkbookName] = useState("");
  const [batchId, setBatchId] = useState("");
  const [mapRows, setMapRows] = useState<MapRow[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!supabase) return () => { alive = false; };
    void (async () => {
      const { data, error } = await supabase.auth.getUser();
      if (!alive) return;
      if (error || !data.user) { router.replace("/admin/login"); return; }
      if (data.user.app_metadata?.role !== "admin") { setChecking(false); return; }
      setAdmin(true);
      setChecking(false);
    })();
    return () => { alive = false; };
  }, [router, supabase]);

  async function readMapWorkbook(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setWorkbookName(file.name);
    setMessage("");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheetName = workbook.SheetNames.find(name => name.trim().toLowerCase() === "image_map");
      if (!sheetName) throw new Error("Workbook mein Image_Map worksheet nahi mili.");
      const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: "" });
      if (!raw.length) throw new Error("Image_Map worksheet empty hai.");
      const headers = Object.keys(raw[0]).map(key => key.trim().toLowerCase());
      const missing = REQUIRED_MAP_COLUMNS.filter(column => !headers.includes(column));
      if (missing.length) throw new Error("Image_Map mein required columns missing hain: " + missing.join(", "));
      const rows = raw.map((row, index) => {
        const normalized = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.trim().toLowerCase(), value])) as Record<string, unknown>;
        return {
          batch_id: String(normalized.batch_id || "").trim(),
          question_key: String(normalized.question_key || "").trim(),
          question_number: Number(normalized.question_number || 0),
          role: String(normalized.role || "").trim().toLowerCase(),
          option_id: String(normalized.option_id || "").trim(),
          filename: String(normalized.filename || "").trim(),
          source_label: String(normalized.source_label || "").trim(),
          width: Number(normalized.width || 0),
          height: Number(normalized.height || 0),
          storage_bucket: "Question Image",
          storage_path: ""
        } satisfies MapRow;
      }).filter(row => row.filename);
      if (!rows.length) throw new Error("Image_Map mein koi image filename nahi mila.");
      const batchIds = [...new Set(rows.map(row => row.batch_id).filter(Boolean))];
      if (batchIds.length !== 1) throw new Error("Ek workbook mein exactly one non-empty batch_id hona chahiye.");
      const invalid = rows.find(row => !row.question_key || !row.question_number || !["question","stimulus","option_a","option_b","option_c","option_d","explanation"].includes(row.role));
      if (invalid) throw new Error("Image_Map mein invalid question key, question number ya role mila: " + invalid.filename);
      const duplicates = rows.filter((row, index) => rows.findIndex(other => other.filename === row.filename) !== index);
      if (duplicates.length) throw new Error("Image_Map mein duplicate filenames hain: " + duplicates.map(row => row.filename).slice(0, 5).join(", "));
      setBatchId(batchIds[0]);
      setMapRows(rows);
      setMessage("Image_Map loaded. Ab isi export ki matching image files select karein.");
    } catch (error: any) {
      setBatchId(""); setMapRows([]);
      setMessage(error?.message || "Workbook read nahi ho payi.");
    }
    event.target.value = "";
  }

  const normalizeDownloadedName = (name: string) => name.replace(/ \(\d+\)(?=\.[^.]+$)/, "");
  const selectedByName = useMemo(() => new Map(files.map(file => [normalizeDownloadedName(file.name), file])), [files]);
  const missingFiles = useMemo(() => mapRows.filter(row => !selectedByName.has(row.filename)), [mapRows, selectedByName]);
  const extraFiles = useMemo(() => files.filter(file => !mapRows.some(row => row.filename === normalizeDownloadedName(file.name))), [files, mapRows]);

  async function uploadMappedImages() {
    if (!supabase || !admin || !batchId || !mapRows.length || busy) return;
    if (missingFiles.length) {
      setMessage("Upload se pehle missing images select karein. Missing: " + missingFiles.slice(0, 8).map(row => row.filename).join(", "));
      return;
    }
    setBusy(true); setMessage("Images upload ho rahi hain…");
    const uploadedPaths: string[] = [];
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("Admin session expire ho gaya. Dobara login karein.");
      const records = [];
      for (const row of mapRows) {
        const file = selectedByName.get(row.filename);
        if (!file) continue;
        const safeFilename = row.filename.replace(/[\\/:*?"<>|]/g, "_");
        const storagePath = "imports/" + encodeURIComponent(batchId) + "/" + safeFilename;
        const { error: uploadError } = await supabase.storage.from("Question Image").upload(storagePath, file, {
          contentType: file.type || "image/png",
          upsert: true
        });
        if (uploadError) throw new Error(row.filename + ": " + uploadError.message);
        uploadedPaths.push(storagePath);
        records.push({
          batch_id: row.batch_id,
          question_key: row.question_key,
          question_number: row.question_number,
          role: row.role,
          option_id: row.option_id || null,
          filename: row.filename,
          source_label: row.source_label || null,
          storage_bucket: "Question Image",
          storage_path: storagePath,
          width: row.width || null,
          height: row.height || null,
          content_type: file.type || "image/png",
          uploaded_by: userData.user.id
        });
      }
      const { error: mappingError } = await supabase.from("question_image_assets").upsert(records, { onConflict: "batch_id,filename" });
      if (mappingError) throw new Error("Images Storage mein pahunch gayi, lekin mapping save nahi hui: " + mappingError.message);
      setMessage("Success! " + records.length + " images upload aur map ho gayi. Batch ID: " + batchId + ". Ab edited Excel baad mein import ki ja sakti hai.");
    } catch (error: any) {
      setMessage(error?.message || "Image upload fail ho gaya.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) return <MockMasterLoading variant="table" title="Verifying administrator access" />;
  if (!admin) return <main className="il-shell"><div className="il-card"><h1>Administrator access required</h1><p>This area is restricted to authorised MockMaster administrators.</p><button onClick={() => router.replace("/admin/login")}>Go to admin login</button></div></main>;

  return <main className="il-shell">
    <AdminNavigation onSignOut={async () => { if (supabase) await supabase.auth.signOut(); router.replace("/admin/login"); }} />
    <div className="il-content">
      <header className="il-header"><div><span>CONTENT MANAGEMENT</span><h1>Image Library</h1><p>Upload extracted images once and preserve their question-level mapping for later Excel imports.</p></div></header>
      <section className="il-card">
        <div className="il-step"><b>1. Select the exported Excel workbook</b><p>Exporter ki Excel file select karein. System hidden Image_Map worksheet read karega.</p><label className="il-file">Choose Excel workbook<input type="file" accept=".xlsx,.xls" onChange={readMapWorkbook} /></label>{workbookName && <small>{workbookName}</small>}</div>
        <div className="il-step"><b>2. Select all image files from the same export</b><p>Images ko ek saath select karein. Filename ke basis par har image ka question aur role identify hoga.</p><label className="il-file">Choose images<input type="file" accept="image/*" multiple onChange={event => setFiles(Array.from(event.target.files || []))} /></label><small>{files.length} image file(s) selected</small></div>
        {mapRows.length > 0 && <div className="il-summary"><div><span>Batch ID</span><b>{batchId}</b></div><div><span>Mapped images</span><b>{mapRows.length}</b></div><div><span>Files missing</span><b className={missingFiles.length ? "il-warning" : ""}>{missingFiles.length}</b></div><div><span>Extra files</span><b>{extraFiles.length}</b></div></div>}
        {missingFiles.length > 0 && <div className="il-warning-box"><b>Missing image files</b><p>{missingFiles.slice(0, 10).map(row => row.filename).join(" · ")}{missingFiles.length > 10 ? " …" : ""}</p></div>}
        {extraFiles.length > 0 && <div className="il-note"><b>Extra files ignored:</b> {extraFiles.slice(0, 8).map(file => file.name).join(", ")}</div>}
        {message && <div className="il-message" role="status">{message}</div>}
        <div className="il-actions"><button className="il-primary" disabled={!mapRows.length || !files.length || !!missingFiles.length || busy} onClick={() => void uploadMappedImages()}>{busy ? "Uploading images…" : "Upload and save image mapping"}</button></div>
      </section>
      {mapRows.length > 0 && <section className="il-card"><h2>Image mapping preview</h2><div className="il-table-wrap"><table><thead><tr><th>Question</th><th>Role</th><th>Filename</th><th>Selected</th></tr></thead><tbody>{mapRows.slice(0, 30).map(row => <tr key={row.filename}><td>Q{String(row.question_number).padStart(3, "0")}</td><td>{row.role}</td><td><code>{row.filename}</code></td><td>{selectedByName.has(row.filename) ? "Ready" : "Missing"}</td></tr>)}</tbody></table></div>{mapRows.length > 30 && <small>Showing first 30 of {mapRows.length} mappings.</small>}</section>}
    </div>
  </main>;
}
