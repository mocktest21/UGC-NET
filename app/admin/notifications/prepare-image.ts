const LIMIT=2*1024*1024;
export async function prepareAnnouncementImage(file:File):Promise<File>{
 if(file.size<=LIMIT)return file;
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=url;await image.decode();
  if(!image.naturalWidth||!image.naturalHeight)throw Error("Image could not be opened.");
  let scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement("canvas");const ctx=canvas.getContext("2d");if(!ctx)throw Error("Image compression unavailable. Choose a smaller file.");
  for(let i=0;i<6;i++){
   canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
   ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
   const quality=Math.max(.48,.88-i*.08);const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
   if(blob&&blob.size<=LIMIT&&blob.size>0)return new File([blob],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg"});
   scale*=.75;
  }
  throw Error("Image is still too large. Choose a smaller image.");
 }catch(e){throw Error(e instanceof Error&&e.message?e.message:"Could not prepare this image. Try a smaller JPG or PNG.");}finally{URL.revokeObjectURL(url);}
}
