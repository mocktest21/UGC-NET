// Public UI smoke tests against the locally built app. No production credentials or writes.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base=process.env.SMOKE_BASE_URL||"http://127.0.0.1:3000";
const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
const failed=[];let passed=0;
const devices=[{name:"phone",width:390,height:844},{name:"tablet",width:768,height:1024},{name:"desktop",width:1440,height:900}];
async function run(name,fn){try{await fn();passed++;console.log("PASS "+name)}catch(e){failed.push(name);console.error("FAIL "+name+": "+e.message)}}
try{
 for(const device of devices){
  const context=await browser.newContext({viewport:{width:device.width,height:device.height},reducedMotion:"reduce",serviceWorkers:"block"});
  // Explicitly prevent traffic to real Supabase, email providers and all external endpoints.
  await context.route("**/*",r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
  const page=await context.newPage();page.setDefaultTimeout(12000);
  let errors=[];page.on("pageerror",e=>errors.push(e.message));
  async function go(path){errors=[];const res=await page.goto(base+path,{waitUntil:"domcontentloaded"});assert.ok(res&&res.status()<400,"route HTTP status "+res?.status());await page.locator("body").waitFor({state:"visible"});}
  async function layout(){await page.evaluate(()=>document.fonts.ready);const x=await page.evaluate(()=>({w:document.documentElement.scrollWidth,v:window.innerWidth}));assert.ok(x.w<=x.v+3,"horizontal overflow "+x.w+" > "+x.v);assert.deepEqual(errors,[],"uncaught page errors");}
  await run(device.name+" homepage + sample quiz",async()=>{
   await go("/");const quiz=page.locator("main #sample");await quiz.getByRole("heading",{name:"Which approach best supports active learning?"}).waitFor();
   const check=quiz.getByRole("button",{name:"Check answer",exact:true});assert.ok(await check.isDisabled());
   await page.locator("main #sample fieldset label").filter({hasText:"Discussing and applying concepts"}).click();await check.click();
   await quiz.getByText("That's correct.",{exact:true}).waitFor();
   await quiz.getByRole("button",{name:"Save",exact:true}).click();assert.equal(await quiz.getByRole("button",{name:"Saved",exact:true}).getAttribute("aria-pressed"),"true");
   await quiz.getByRole("button",{name:"Next question"}).click();
   await page.locator("main #sample fieldset label").filter({hasText:"Convenience sampling"}).click();await check.click();await quiz.getByText("A useful learning moment.",{exact:true}).waitFor();
   await quiz.getByRole("button",{name:"Next question"}).click();await page.locator("main #sample fieldset label").filter({hasText:"To confirm how a message was understood"}).click();await check.click();await quiz.getByRole("button",{name:"See result"}).click();
   await quiz.getByText("You answered 2 of 3 correctly.",{exact:true}).waitFor();await quiz.getByRole("button",{name:"Try again"}).click();await quiz.getByRole("heading",{name:"Which approach best supports active learning?"}).waitFor();await layout();
  });
  await run(device.name+" login form",async()=>{await go("/login");await page.locator("#auth-email").waitFor();assert.equal(await page.locator("#auth-password").getAttribute("type"),"password");await page.getByRole("button",{name:"Show password"}).click();assert.equal(await page.locator("#auth-password").getAttribute("type"),"text");await page.getByRole("button",{name:"Hide password"}).click();assert.equal(await page.locator("#auth-password").getAttribute("type"),"password");assert.equal(await page.locator("form").evaluate(f=>f.checkValidity()),false);if(device.width>900){const panel=page.getByRole("complementary",{name:"Explore Mock Buddy"});await panel.waitFor();const left=await panel.boundingBox(),right=await page.getByTestId("login-form-side").boundingBox();assert.ok(left&&right&&left.x+left.width<=right.x+1,"showcase must be left of login");await panel.getByRole("button",{name:"Next feature"}).click();await panel.getByText("Make practice a habit.",{exact:true}).waitFor();await panel.getByRole("button",{name:"Personal Notebook"}).click();await panel.getByText("Turn mistakes into strengths.",{exact:true}).waitFor();await panel.getByRole("button",{name:"Previous feature"}).click();await panel.getByText("Prepare your way.",{exact:true}).waitFor();}else{assert.equal(await page.getByRole("complementary",{name:"Explore Mock Buddy"}).count(),0);await page.getByText("takes you closer.",{exact:true}).waitFor();}await layout();});
  await run(device.name+" signup form",async()=>{await go("/signup");await page.locator("#auth-name").waitFor();assert.equal(await page.locator("#auth-password").getAttribute("minlength"),"8");assert.equal(await page.locator("form").evaluate(f=>f.checkValidity()),false);await layout();});
  for(const path of ["/about","/contact","/privacy","/terms","/forgot-password","/reset-password"])await run(device.name+" "+path,async()=>{await go(path);await layout();});
  for(const path of ["/dashboard","/practice","/practice/build-test","/analytics","/personal-notebook","/live-test","/profile","/mentorship","/practice/session","/practice/result","/profile/support","/profile/notifications","/profile/question-reports"])await run(device.name+" unauthenticated "+path,async()=>{await go(path);await page.waitForURL(u=>u.pathname==="/login",{timeout:15000});await page.locator("#auth-email").waitFor();});
  await run(device.name+" admin middleware guard",async()=>{await go("/admin");await page.waitForURL(u=>u.pathname==="/admin/login");assert.equal(new URL(page.url()).searchParams.get("next"),"/admin");await page.getByPlaceholder("Enter admin password").waitFor();await layout();});
  for(const path of ["/admin/analytics","/admin/exams","/admin/exams/cycles","/admin/exams/structure","/admin/full-length","/admin/mentorship","/admin/notifications","/admin/question-reports","/admin/questions","/admin/students","/admin/support","/admin/syllabus","/admin/tests","/admin/upload"])await run(device.name+" admin guard "+path,async()=>{await go(path);await page.waitForURL(u=>u.pathname==="/admin/login");assert.equal(new URL(page.url()).searchParams.get("next"),path);await page.getByPlaceholder("Enter admin password").waitFor();});
  await run(device.name+" admin login controls",async()=>{await go("/admin/login");const password=page.getByPlaceholder("Enter admin password");await password.waitFor();assert.equal(await password.getAttribute("type"),"password");await page.getByRole("button",{name:"Show",exact:true}).click();assert.equal(await password.getAttribute("type"),"text");await page.getByRole("button",{name:"Hide",exact:true}).click();assert.equal(await password.getAttribute("type"),"password");assert.equal(await page.locator("form").evaluate(f=>f.checkValidity()),false);await layout();});
  await context.close();
 }
}finally{await browser.close();}
console.log("SMOKE SUMMARY "+passed+" passed, "+failed.length+" failed");if(failed.length){console.error(failed.join("\n"));process.exitCode=1;}
