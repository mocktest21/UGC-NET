-- Private question image bucket access for MockMaster.
-- Admins can upload, replace, and delete question images.
-- Authenticated students can read assets through signed URLs.
begin;

create policy "Question images: admin upload"
on storage.objects for insert to authenticated
with check (bucket_id = 'Question Image' and public.is_mockmaster_admin());

create policy "Question images: admin update"
on storage.objects for update to authenticated
using (bucket_id = 'Question Image' and public.is_mockmaster_admin())
with check (bucket_id = 'Question Image' and public.is_mockmaster_admin());

create policy "Question images: admin delete"
on storage.objects for delete to authenticated
using (bucket_id = 'Question Image' and public.is_mockmaster_admin());

create policy "Question images: authenticated read"
on storage.objects for select to authenticated
using (bucket_id = 'Question Image');

commit;
