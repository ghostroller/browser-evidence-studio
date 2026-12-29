import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { type WebContents } from 'electron';
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Studio } from '@/main/services/studio';
import { verifyDeliveryReview } from './delivery-review-journey';
import { verifyDailyArchive } from './daily-archive-journey';
import { openWorkbenchTools } from './ui-layout';
import { startProductSite } from '../fixtures/product-site';
import { recordNativeWindow } from './native-window-evidence';
import { implementExportedProductTask } from './product-implementer';

/** Task/environment/material writes originate in visible UI. Execution uses
 * the UI and its publicly authorized HTTP API; no hidden business prefill.
 * Test diagnostics only read service state. The named implementer writes code,
 * never task data, and its proposal is confirmed through the normal editor. */
export async function runProductJourney(studio:Studio,reopen=false){
  assert.equal(process.env.BES_TEST,'1','Native journey input requires this task’s synthetic process');
  assert.equal(path.resolve(studio.root),path.resolve(process.env.BES_DATA??''),'Journey must own the launched synthetic data root');
  const numeric=process.env.BES_TEST_NUMERIC==='1';
  const authoringFault=process.env.BES_TEST_AUTHORING_CUT==='1';
  if(!reopen){assert.equal(studio.projects.length,0);assert.equal(studio.runs.length,0);}
  studio.window.window.show();studio.window.window.focus();
  const site=await startProductSite(),ui=studio.window.window.webContents;
  const directory=path.join(studio.root,reopen?'journey-reopen-evidence':'journey-evidence');await mkdir(directory);
  const evidence=await recordNativeWindow(studio.window.window,directory),frames=evidence.frames;
  const report:any={passed:false,journeys:{},inputOrigin:'empty BES_DATA; visible production UI',implementation:'explicit demonstration implementer; proposal confirmed in UI'};
  const mark=(action:string)=>{evidence.mark(action);console.log('JOURNEY '+action);};
  const read=<T>(expression:string,wc=ui):Promise<T>=>wc.executeJavaScript(expression);
  async function wait<T>(fn:()=>Promise<T>,check:(v:T)=>boolean,name:string,timeoutMs=20000):Promise<T>{const end=Date.now()+timeoutMs;while(Date.now()<end){const value=await fn();if(check(value))return value;await delay(150);}throw new Error('Journey timeout: '+name+'; '+await read('document.body.innerText.slice(-3500)'));}
  const visible="el.getClientRects().length&&!el.closest('[hidden]')&&!el.closest('[inert]')";
  async function target(expression:string,wc=ui){return wait<any>(()=>read<any>(`(()=>{const el=${expression};if(!el||el.disabled||!(${visible}))return null;el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`,wc),Boolean,expression);}
  async function clickExpression(expression:string,wc=ui){const point=await target(expression,wc);assert(await read<boolean>(`(()=>{const el=${expression},hit=document.elementFromPoint(${point.x},${point.y});return !!el&&!!hit&&(el===hit||el.contains(hit));})()`,wc),'Visible target must receive the native click: '+expression);wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});await delay(350);}
  async function click(name:string,scope='document'){if(name==='编辑保存点')await returnToSummary();mark('点击 '+name);await clickExpression(`[...${scope}.querySelectorAll('button')].find(el=>(el.textContent.trim()===${JSON.stringify(name)}||el.getAttribute('aria-label')===${JSON.stringify(name)})&&${visible})`);}
  async function openMaterials(){
    await openWorkbenchTools(studio,click);
    await click('保存点工作区');
    await wait(()=>read<boolean>("!!document.querySelector('.material-workbench[data-view=checkpoints]')?.getClientRects().length"),Boolean,'visible checkpoint workspace');
  }
  async function expectTask(name:string){
    await wait(()=>read<string>("document.querySelector('.task-nav [aria-pressed=true]')?.textContent.trim()||''"),value=>value===name,'primary action '+name);
    assert.equal(await read("document.querySelector('.task-nav [aria-expanded]')?.getAttribute('aria-expanded')"),'false');
    assert(await read<boolean>("!document.querySelector('.material-workbench,.panel-tabs,select[aria-label=固定任务资料版本]')"),'Default task flow leaves advanced tools unopened');
  }
  async function fill(label:string,value:string,scope='document'){mark('填写 '+label);const expression=`[...${scope}.querySelectorAll('label')].find(el=>el.firstChild?.textContent.trim()===${JSON.stringify(label)}&&${visible})?.querySelector('input,textarea')`;await clickExpression(expression);ui.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control']});ui.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control']});await delay(120);await ui.insertText(value);await delay(220);if(await read<string>(`(${expression}).value`)!==value){ui.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control']});ui.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control']});await delay(120);await ui.insertText(value);await delay(220);}assert.equal(await read<string>(`(${expression}).value`),value,'Visible input committed: '+label);}
  async function choose(label:string,text:string){mark('选择 '+label+' / '+text);const expression=`(document.querySelector('select[aria-label=${JSON.stringify(label)}]')||[...document.querySelectorAll('label')].find(el=>el.firstChild?.textContent.trim()===${JSON.stringify(label)})?.querySelector('select'))`;await clickExpression(expression);const index=await read<number>(`[...(${expression}).options].findIndex(el=>el.textContent.includes(${JSON.stringify(text)}))`);assert(index>=0);ui.sendInputEvent({type:'keyDown',keyCode:'HOME'});for(let i=0;i<index;i++)ui.sendInputEvent({type:'keyDown',keyCode:'DOWN'});ui.sendInputEvent({type:'keyDown',keyCode:'ENTER'});await delay(250);}
  async function disclose(name:string){if(name==='更多操作')await returnToSummary();const expression=`[...document.querySelectorAll('summary')].find(el=>el.textContent.trim()===${JSON.stringify(name)}&&${visible})`;await wait(()=>read<boolean>(`!!(${expression})`),Boolean,'disclosure '+name);if(!await read<boolean>(`(${expression}).parentElement.open`))await clickExpression(expression);}
  async function selectCard(name:string){if(!await read<boolean>("document.querySelector('.material-card-navigation').open"))await clickExpression("document.querySelector('.material-card-navigation > summary')");await clickExpression(`[...document.querySelector('.material-card-list').querySelectorAll('button')].find(el=>el.textContent.startsWith(${JSON.stringify(name)}))`);}
  async function returnToSummary(){if(await read<boolean>("!!document.querySelector('.material-focused-editor')"))await click('返回摘要');}
  async function openField(){await returnToSummary();await clickExpression("[...document.querySelector('[aria-label=保存点摘要]').querySelectorAll('button')].find(el=>el.textContent.startsWith('实付金额 ·'))");}
  async function manageRequirement(){await disclose('任务目标与共享需求');await click('管理共享需求');await choose('需求','两条订单');}
  async function archiveVersion(){await click('存档');await click('资料版本');await click('保存存档版本');await wait(()=>read<boolean>("!!document.querySelector('[aria-label=确认存档范围]')"),Boolean,'reviewable archive scope');await click('确认保存存档版本');}
  async function popupCycle(stage:string){
    if(await read<boolean>("!!document.querySelector('.replay-timeline')"))await click('返回实时页面');
    await wait(async()=>studio.current().view.getVisible(),Boolean,'visible live view before popup input');
    mark(stage+'：打开弹窗、切回父页、切回弹窗并关闭');const parent=studio.current().pageId;
    await clickExpression("document.querySelector('#details')",studio.current().view.webContents);
    await wait(async()=>studio.state().session?.pages.length,n=>n===2,'managed popup');await delay(1000);
    await clickExpression("[...document.querySelectorAll('[data-browser-toolbar] [role=tab]')].find(el=>el.textContent.includes('合成订单后台'))");assert.equal(studio.current().pageId,parent);
    await clickExpression("[...document.querySelectorAll('[data-browser-toolbar] [role=tab]')].find(el=>el.textContent.includes('合成订单详情'))");await clickExpression("[...document.querySelectorAll('[data-browser-toolbar] button')].find(el=>el.getAttribute('aria-label')?.startsWith('关闭标签')&&el.parentElement.querySelector('[aria-selected=true]'))");
    await wait(async()=>studio.state().session?.pages.length,n=>n===1,'popup closed');assert.equal(studio.current().pageId,parent);assert(studio.current().view.getVisible());assert.equal(studio.active,undefined);
  }
  let knownDraftId='';
  async function pickHistory(selector:string){
    await wait(async()=>(studio.replayHost as any).active?.state?.selecting,Boolean,'historical native selection');
    const wc=(studio.replayHost as any).active.view.webContents as WebContents;
    const point=await read<{x:number;y:number}>(`(()=>{const frame=document.querySelector('#replay iframe'),el=frame?.contentDocument?.querySelector(${JSON.stringify(selector)});if(!el)throw new Error('Visible history element missing');el.scrollIntoView({block:'center'});const a=frame.getBoundingClientRect(),b=el.getBoundingClientRect();return{x:Math.round(a.x+(b.x+b.width/2)*a.width/frame.contentWindow.innerWidth),y:Math.round(a.y+(b.y+b.height/2)*a.height/frame.contentWindow.innerHeight)};})()`,wc);
    wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
    await wait(()=>read<boolean>("!document.querySelector('.replay-cancel-selection')"),Boolean,'history receipt');
  }
  const draft=async()=>{if(knownDraftId)return studio.materials.service.getDraft(studio.projects[0].id,knownDraftId);const project=studio.projects[0];const page=await studio.materials.service.listDrafts(project.id,{limit:100,maxBytes:28672});assert(page.items.length===1);knownDraftId=page.items[0].draftId;return studio.materials.service.getDraft(project.id,page.items[0].draftId);};
  try{
    await wait(async()=>frames.length,n=>n>0,'visible native-window capture');
    if(reopen&&process.env.BES_TEST_PHASE==='product-daily-reopen'){
      const [failed,...rows]=studio.state().validations;
      assert.equal(failed.status,'failed');
      assert.equal(failed.daily,undefined);
      const before=studio.projects[0];
      const previous=before.previousScript;
      assert(previous?.delivery&&before.delivery);
      assert.equal(previous.completedValidationId,rows[0].id);
      assert.equal(failed.directory,before.scriptDirectory);
      assert.equal(previous.directory,rows[0].directory);
      assert.notEqual(previous.delivery.id,before.delivery.id);
      assert.deepEqual(rows.map(v=>v.status),['completed','cancelled','completed']);
      assert.equal(rows[1].daily,undefined);
      assert.notEqual(rows[0].daily?.file,rows[2].daily?.file);
      for(const [index,year] of [2025,2026,2024].entries()){
        const record=await studio.validation(rows[index].id);
        assert.equal(record.result?.parameters?.input.year,year);
        assert.equal(record.result?.inputSha256,createHash('sha256').update(JSON.stringify({year})).digest('hex'));
      }
      await expectTask('运行已有任务');
      await wait(()=>read<boolean>("document.querySelector('[aria-label=日常运行]')?.innerText.includes('4 次')"),Boolean,'recovered history');
      await disclose('恢复上一版脚本 · 合成日常记录');
      const restoreText=await read<string>("document.querySelector('.local-script[open]').innerText");
      assert(restoreText.includes(previous.delivery.sha256)&&restoreText.includes(rows[0].id));
      await click('确认恢复此版本');
      await wait(()=>read<string>("document.querySelector('[aria-label=采集任务概览]')?.innerText||''"),s=>s.includes(previous.delivery!.sha256.slice(0,8))&&s.includes('其他脚本或环境'),'restored entry, latest failure kept separate');
      await wait(()=>read<string>("document.querySelector('[aria-label=运行参数] strong')?.textContent||''"),s=>s==='合成日常记录','restored schema');
      assert.deepEqual(studio.projects[0].delivery,previous.delivery);
      assert.equal(studio.projects[0].scriptDirectory,previous.directory);
      assert.deepEqual(studio.state().validations.map(v=>v.id),[failed,...rows].map(v=>v.id));
      for(const version of [before.delivery,previous.delivery]){
        const bytes=await readFile(path.join(studio.root,'script-'+version.id,'collect.mjs'));
        assert.equal(createHash('sha256').update(bytes).digest('hex'),version.sha256);
      }
      report.restored={failed:failed.id,completed:rows[0].id,sha256:previous.delivery.sha256,history:4};
      const success="document.querySelectorAll('#daily-history > details')[1]";
      await clickExpression(success+".querySelector('summary')");
      await click('查看本次结果',success);
      await wait(()=>read<boolean>("document.querySelector('[role=dialog] [aria-label=运行参数] pre')?.innerText.includes('2025')"),Boolean,'recovered input');
      const summary=await read<{run:string; labels:string[]; source:string}>(`(()=>{const outcome=document.querySelector('[aria-label="本次结果摘要"]');return {run:outcome.querySelector('small span').textContent,labels:[...outcome.querySelectorAll('dt')].map(el=>el.textContent),source:outcome.innerText}})()`);
      assert.equal(summary.run,rows[0].runId);
      assert.deepEqual(summary.labels,['脚本执行','数据归档','随跑检查','来源核验','人工判定']);
      assert(summary.source.includes('未绑定固定资料'));
      report.dailySummary=summary;
      report.dailyArchive=await verifyDailyArchive(studio,click);
      report.passed=true;
      return report;
    }
    if(reopen&&authoringFault){
      await openMaterials();
      await wait(()=>read<boolean>("!!document.querySelector('.material-card-list button')"),Boolean,'restored interrupted editor');
      const text=await read<string>('document.body.innerText');
      if(text.includes('查询采集操作状态'))await click('查询采集操作状态');
      await wait(()=>read<boolean>("!!document.querySelector('[data-capture-stage=interrupted],[data-capture-stage=source-expired]')?.getClientRects().length"),Boolean,'orphan operation recovered to terminal');
      await click('保留记录并继续编辑');
      if((await read<string>('document.body.innerText')).includes('并处理冲突'))await clickExpression("[...document.querySelectorAll('button')].find(el=>el.textContent.includes('并处理冲突'))");
      if(!await read<boolean>("document.querySelector('.material-card-navigation').open"))await clickExpression("document.querySelector('.material-card-navigation > summary')");await clickExpression("document.querySelector('.material-card-list button')");await click('编辑保存点');
      await fill('说明','进程中断后仍可编辑，旧操作和原件保留');await click('完成保存点编辑');
      assert.equal((await draft()).content.checkpoints[0].notes,'进程中断后仍可编辑，旧操作和原件保留');
      report.interruptedRecovery={visible:true,oldOperationRetained:true,unrelatedEditSaved:true};report.passed=true;
      await wait(async()=>frames.length,n=>n>12,'recovery visible evidence',120000);
    }else if(reopen){
      const saved=JSON.parse(await readFile(path.join(studio.root,'journey-state.json'),'utf8'));
      assert.notEqual(saved.processId,process.pid);knownDraftId=saved.draftId;
      await openMaterials();
      await wait(()=>read<boolean>("!!document.querySelector('.material-card-list button')"),Boolean,'restored working draft');
      await selectCard('字段现场示例');await openField();await disclose('查看绑定来源');
      await click('查看来源');await wait(()=>read<boolean>("!!document.querySelector('.replay-timeline')"),Boolean,'reopened source');
      await wait(()=>read<string>("document.querySelector('[aria-label=编辑字段] .source-target')?.innerText||''"),value=>value.includes('12.00'),'historical node details');
      const content=(await draft()).content;assert.deepEqual(content.fields[0].target,saved.target);
      assert.equal((await studio.materials.service.revision(studio.projects[0].id,saved.revisionId)).contentHash,saved.contentHash);
      report.journeys.U03={passed:true,restartedProcess:true,restoredBinding:content.fields[0].target};report.passed=true;
      // Windows capture may supply a frame every ~6 seconds after a WGC timeout.
      // Keep the 13-frame and <10-second gap requirements; allow their collection.
      await wait(async()=>frames.length,value=>value>12,'continuous reopened-window evidence',120000);
    }else{
    await click('新建项目');await fill('项目名称','订单金额检查');await fill('目录简介','取得当前合成账户的两条订单实付金额，单位元，按页面显示保留。');await click('创建项目');
    await wait(async()=>studio.projects.length,n=>n===1,'UI-created project');
    await expectTask('制作新任务');
    await click('添加环境');await fill('环境名称','合成账户环境');await fill('登录入口',site.url+'/orders');await fill('登录说明','点击登录合成账户一');await disclose('高级登录检查（可选）');await fill('登录完成标记（CSS）','#logged-in');await click('创建登录环境');
    await click('打开环境');await wait(async()=>studio.state().session,Boolean,'environment page');assert.equal(studio.runs.length,0);assert.equal(studio.active,undefined);await wait(()=>read<boolean>("!document.querySelector('.statusbar').textContent.includes('正在处理')"),Boolean,'environment navigation ready');
    if(process.env.BES_TEST_PHASE==='product-daily'){
      const script=path.join(studio.root,'daily-script');
      await mkdir(script);
      const file=path.join(script,'collect.mjs');
      const fixture=(await readFile('test/fixtures/daily-collect.txt','utf8')).replace(/\r\n/g,'\n');
      const source=fixture+'\n// '+('long_line_'.repeat(36))+'\n'+Array.from({length:360},(_,i)=>'// 合成审阅行 '+(i+1)).join('\n');
      await writeFile(file,source);
      await click('开始录制');
      await wait(async()=>studio.active?.capture,v=>v==='recording','demo ready');
      const demo=studio.active!.id;
      await click('结束并封存');
      await wait(()=>read<boolean>("document.body.innerText.includes('示范已封存')"), Boolean,'sealed demonstration');
      const deliver=async (button:string,scriptFile:string)=>{
        const before=studio.state().validations.length;
        await click(button);
        await wait(()=>read<string>("document.querySelector('[aria-label=脚本交付授权]')?.innerText||''"),t=>t.includes(demo),'exact delivery scope');
        await click('确认授权交付并登记');
        const authorization=await wait(()=>read<string>("[...document.querySelectorAll('.task-grant:has(button)')].find(el=>el.innerText.includes('剩余 1 / 1 次'))?.querySelector('code')?.textContent||''"),Boolean,'single use grant');
        const result=await promisify(execFile)('node',['skills/browser-evidence-studio/scripts/deliver.mjs','--connection',path.join(studio.root,'connection','agent-connection.json'),'--script',scriptFile,'--project',studio.projects[0].id,'--profile',studio.profiles[0].id,'--run',demo,'--authorization',authorization],{windowsHide:true});
        const receipt=JSON.parse(result.stdout) as {status:string;id:string;sha256:string};
        assert.equal(receipt.status,'succeeded');
        assert.equal(receipt.sha256,createHash('sha256').update(await readFile(scriptFile)).digest('hex'));
        await wait(()=>read<string>("document.querySelector('[aria-label=脚本交付授权]')?.innerText||''"),t=>t.includes('当前已登记'),'delivery displayed');
        await click('返回工作台');
        await click('运行已有任务');
        await expectTask('运行已有任务');
        await wait(()=>read<string>("document.querySelector('[aria-label=采集任务概览]')?.innerText||''"),t=>t.includes(receipt.sha256.slice(0,8)),'registered script hash');
        const review=await verifyDeliveryReview(studio,click,await readFile(scriptFile,'utf8'),frames,directory,scriptFile===file);
        if(scriptFile===file)report.review=review;
        assert.equal(studio.state().validations.length,before);
        return receipt;
      };
      report.delivery=await deliver('授权交付脚本',file);
      for(const year of [2024,2026,2025]){
        if(year!==2024)await click('核对参数后重试');
        await fill('采集年度',String(year));
        const before=studio.state().validations.length;
        await click('运行脚本');
        await wait(async()=>studio.state().validations.length,n=>n===before+1,'new daily execution');
        const id=studio.state().validations[0].id;
        if(year===2026){
          await wait(async()=>{
            const state=studio.state(),record=state.validations.find(v=>v.id===id);
            if(!record||state.validationStarting||state.active?.execution!=='running')return false;
            const events=await studio.reader(record.runId).events({types:['validation-running'],fields:['data'],limit:10,maxBytes:8192});
            return events.items.some(e=>!!e&&typeof e==='object'&&'data' in e&&!!e.data&&typeof e.data==='object'&&'id' in e.data&&e.data.id===id);
          },Boolean,'worker started with this attempt');
          await click('停止并接管');
          await wait(async()=>studio.active?.execution,v=>v==='cancelled','cancelled');
        }else{
          const item=await wait(async()=>studio.state().validations.find(v=>v.id===id),v=>!!v?.daily,'archive');
          assert.equal(item?.daily?.records,1);assert.equal(item?.daily?.images,1);
          assert(item?.daily);
          const {DatabaseSync}=process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
          const db=new DatabaseSync(path.join(studio.root,'daily-results',item.daily.file),{readOnly:true});
          try{
            const row=db.prepare('SELECT content,length(png) bytes,input_hash FROM records JOIN images ON image=sha256 CROSS JOIN run').get();
            assert(row&&Number(row.bytes)>8);
            assert.equal(JSON.parse(String(row.content)).year,year);
            assert.equal(row.input_hash,item.daily.inputHash);
          }finally{db.close();}
          await wait(()=>read<boolean>("document.querySelector('[aria-label=日常运行]')?.innerText.includes('截图关联 1')"),Boolean,'visible daily summary');
        }
        await click('结束并封存');
        await wait(async()=>studio.active,v=>!v,'sealed');
        await click('运行已有任务');
      }
      const update=path.join(studio.root,'daily-update');
      await mkdir(update);
      const candidate=path.join(update,'collect.mjs');
      await writeFile(candidate,fixture.replace('合成日常记录','合成新版候选').replace('const id=String(year);',"throw new Error('合成更新失败'); const id=String(year);"));
      report.update=await deliver('授权更新脚本',candidate);
      assert.notEqual(report.delivery.id,report.update.id);
      await fill('采集年度','2025');
      await click('运行脚本');
      const failure=await wait(async()=>studio.state().validations[0],v=>v?.status==='failed','updated script failed');
      assert.match((await studio.validation(failure.id)).result?.error??'',/合成更新失败/);
      await click('结束并封存');
      await wait(async()=>studio.active,v=>!v,'failed attempt sealed');
      report.passed=true;
      return report;
    }
    if(numeric){
      await clickExpression("[...document.querySelectorAll('button')].find(el=>el.textContent==='尝试错误的合成凭据')",studio.current().view.webContents);
      await click('检查登录状态');assert.notEqual(studio.profiles[0].loginStatus,'verified');
      await clickExpression("document.querySelector('a')",studio.current().view.webContents);
    }
    await clickExpression("[...document.querySelectorAll('button')].find(el=>el.textContent==='登录合成账户一')",studio.current().view.webContents);
    await wait(()=>read<boolean>("!!document.querySelector('#logged-in')",studio.current().view.webContents),Boolean,'logged in');
    await click('检查登录状态');assert.equal(studio.profiles[0].loginStatus,'verified');assert.equal(await read<number>("[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='保存登录状态'&&b.getClientRects().length).length"),1);await click('保存登录状态');await click('关闭浏览器会话');await click('打开环境');
    await wait(()=>read<boolean>("!!document.querySelector('#logged-in')",studio.current().view.webContents),Boolean,'persistent login');await click('检查登录状态');assert.equal(studio.runs.length,0);
    if(process.env.BES_TEST_PHASE==='product-login'){
      const script=path.join(studio.root,'bound-script');
      const original=studio.profiles[0].storageRef;
      await mkdir(script);
      await writeFile(path.join(script,'collect.mjs'),await readFile('test/fixtures/daily-collect.txt','utf8')+
        '\nexport async function checkLogin(page){return page.evaluate(()=>{const id=document.querySelector("#logged-in")?.textContent;return id?{status:"verified",account:id}:{status:"expired"}})}');
      await click('运行已有任务');await disclose('手动登记本地脚本');await fill('脚本目录',script);await click('登记脚本目录');
      await clickExpression("[...document.querySelectorAll('summary')].find(el=>el.textContent.startsWith('脚本登录绑定'))");
      const bind=async(account:string)=>{
        await fill('业务入口',site.url+'/orders');
        await fill('账号提示（可选，稳定标识，勿填密码或令牌）',account);
        await click('绑定所选环境');
        await wait(async()=>studio.projects[0].loginBinding?.account,v=>v===account,'binding persisted');
      };
      const run=async(expected:string)=>{
        const parent=studio.current().pageId,before=studio.state().validations.length;
        await fill('采集年度','2025');await click('运行脚本');
        await wait(async()=>studio.state().validations.length,n=>n===before+1,'bound launch');
        const row=await wait(async()=>studio.state().validations[0],v=>['failed','completed'].includes(v.status),'bound terminal');
        assert.notEqual(studio.current().pageId,parent);
        if(expected){
          assert.equal(row.status,'failed');assert.equal(row.daily,undefined);
          assert.ok(row.loginNotice?.includes(expected),row.loginNotice??row.error);
          await wait(()=>read<string>('document.body.innerText'),s=>s.includes(expected),'visible login failure');
        }else{
          assert.equal(row.status,'completed');assert.equal(row.daily?.images,1);
          assert.equal((await studio.validation(row.id)).result?.parameters?.input.year,2025);
        }
        await click('结束并封存');await wait(async()=>studio.active,v=>!v,'bound seal');await click('运行已有任务');
      };
      await bind('合成账户二已登录');await run('账号不符');
      await bind('合成账户一已登录');
      await clickExpression("[...document.querySelectorAll('button')].find(el=>el.textContent==='模拟登录过期')",studio.current().view.webContents);
      await wait(()=>read<boolean>("!!document.querySelector('form')",studio.current().view.webContents),Boolean,'expired login');
      await run('登录已过期');
      await clickExpression("[...document.querySelectorAll('button')].find(el=>el.textContent==='登录合成账户一')",studio.current().view.webContents);
      await wait(()=>read<boolean>("!!document.querySelector('#logged-in')",studio.current().view.webContents),Boolean,'recovered login');
      await run('');
      assert.equal(studio.profiles[0].storageRef,original);
      await click('关闭浏览器会话');
      await wait(async()=>studio.state().session,v=>!v,'environment released');
      await click('添加环境');await fill('环境名称','另一合成环境');await fill('登录入口',site.url+'/orders');await click('创建登录环境');
      await wait(async()=>studio.profiles.length,n=>n===2,'second environment created');
      await choose('登录环境','另一合成环境');await click('运行已有任务');
      await wait(()=>read<boolean>("[...document.querySelectorAll('button')].some(el=>el.textContent==='运行脚本'&&el.disabled&&el.title.includes('绑定的登录环境'))"),Boolean,'wrong environment disabled');
      assert.equal(studio.state().validations.length,3);
      await choose('登录环境','合成账户环境');
      await click('解除绑定并取消运行时登录核对');
      await wait(async()=>studio.projects[0].loginBinding,v=>!v,'unbound');
      report.passed=true;return report;
    }
    if(numeric){
      const storageRef=studio.profiles[0].storageRef;
      await clickExpression("[...document.querySelectorAll('button')].find(el=>el.textContent==='模拟登录过期')",studio.current().view.webContents);
      await wait(()=>read<boolean>("!document.querySelector('#logged-in')",studio.current().view.webContents),Boolean,'expired login');
      await click('检查登录状态');assert.notEqual(studio.profiles[0].loginStatus,'verified');
      await clickExpression("[...document.querySelectorAll('button')].find(el=>el.textContent==='登录合成账户一')",studio.current().view.webContents);
      await click('检查登录状态');assert.equal(studio.profiles[0].loginStatus,'verified');assert.equal(studio.profiles[0].storageRef,storageRef);
      report.loginNegative={failedCredentials:true,expired:true,reprepared:true,partitionUnchanged:true};
    }
    await popupCycle('未录制环境');assert.equal(studio.runs.length,0);
    report.journeys.U01={passed:true,storageRef:studio.profiles[0].storageRef,recordingsBeforeDemonstration:0};
    await click('开始录制');await wait(async()=>studio.active?.capture,value=>value==='recording','recording ready');
    await openMaterials();
    if(!authoringFault&&!numeric){
      // Only hold the synthetic screenshot. The visible editor still creates the
      // intent, cancels it and issues the next request through normal commands.
      const run=studio.required(),contents=studio.current().view.webContents;
      const original=contents.capturePage;
      let release!:()=>void;
      const held=new Promise<void>(resolve=>{release=resolve;});
      let started=false;
      try{
        contents.capturePage=async(...args:Parameters<typeof original>)=>{
          const image=await original.apply(contents,args);started=true;await held;return image;
        };
        await click('新增保存点');
        await wait(async()=>started&&run.checkpointTask?.phase==='capturing',Boolean,'held synthetic screenshot');
        await wait(()=>read<boolean>("!!document.querySelector('.checkpoint-progress button:not(:disabled)')"),Boolean,'visible acquisition cancellation');
        await writeFile(path.join(directory,'checkpoint-cancel.renderer.png'),(await ui.capturePage()).toPNG());
        await click('取消采集');
        await wait(()=>read<boolean>("document.querySelector('[data-capture-stage=interrupted]')?.textContent.includes('采集已中断')&&!document.querySelector('.checkpoint-progress')"),Boolean,'interrupted savepoint intent');
        assert.equal((await draft()).content.checkpoints.length,0);
        assert.equal(run.controller,'human');assert.equal(run.locked,false);
      }finally{contents.capturePage=original;release();}
    }
    await click('新增保存点');await wait(async()=>(await draft()).content.checkpoints.length,n=>n===1,'unified savepoint');await click('编辑保存点');
    if(!authoringFault&&!numeric){
      const receipts=await studio.reader(studio.required().id).checkpoints({limit:10,maxBytes:16384,fields:['/metadata/captureOutcome','/metadata/authoring/operationId']});
      assert.equal(receipts.items.length,2);
      const [cancelled,completed]=receipts.items as Array<Record<string,unknown>>;
      assert.equal(cancelled['/metadata/captureOutcome'],'cancelled');
      assert.equal(completed['/metadata/captureOutcome'],'completed');
      assert.equal(typeof cancelled['/metadata/authoring/operationId'],'string');
      assert.equal(typeof completed['/metadata/authoring/operationId'],'string');
      assert.notEqual(cancelled['/metadata/authoring/operationId'],completed['/metadata/authoring/operationId']);
      assert.equal((await draft()).content.checkpoints[0].sourceReceiptRef,completed.id);
      report.cancelledCapture={partialRetained:true,newOperation:true,onlyCompletedAssociated:true};
    }
    await fill('标题','订单列表');await fill('说明','这两条订单的实付金额需要保留元单位。');await click('存档');await click('保存点工作区');
    assert.equal(await read(`document.querySelector('[aria-label=编辑保存点] textarea')?.value`),'这两条订单的实付金额需要保留元单位。');await click('保存修改');
    const first=(await draft()).content.checkpoints[0];assert(first.sourceReceiptRef);report.journeys.U02={passed:true,cardId:first.id,receiptId:first.sourceReceiptRef};
    if(authoringFault){
      // Fault injection only: UI still creates the request and durable acquiring journal.
      studio.checkpoint=async()=>{
        await writeFile(path.join(studio.root,'recovery-cut.json'),JSON.stringify({processId:process.pid,stage:'authoring-acquiring',firstCardId:first.id,draftId:knownDraftId}));
        console.log('BES_RECOVERY_READY');return new Promise(()=>{});
      };
      await click('新增保存点');await new Promise(()=>{});
    }
    await disclose('类型与共享需求');await fill('新需求含义','两条订单的实付金额');await click('完成保存点编辑');
    await click('添加字段');await choose('所属需求','两条订单的实付金额');
    await click('新增实时例证');await click('取消实时选择（Esc）');
    if(numeric){await click('编辑保存点');await fill('说明','采集前未保存的旧卡片说明必须保留');await click('添加字段');}
    let associationFailures=0;
    const authorReceipt=studio.materials.authorReceipt.bind(studio.materials);
    if(numeric)studio.materials.authorReceipt=async(...args)=>{if(associationFailures++===0)throw new Error('Synthetic one-shot material association failure');return authorReceipt(...args);};
    await click('新增实时例证');await wait(async()=>studio.current().capture?.inspecting,Boolean,'live selection');
    await wait(()=>read<string>("document.querySelector('.workspace-panel')?.getAttribute('data-selection-label')||''"),value=>value.includes('实时页'),'live selection mask describes the actual source');
    await clickExpression("document.querySelector('[data-field=amount]')",studio.current().view.webContents);
    if(numeric){await click('重试关联已保存原件');studio.materials.authorReceipt=authorReceipt;report.partialAssociation={visibleRetry:true,associationFailures:1};}
    await wait(async()=>(await draft()).content.checkpoints.length,n=>n===2,'durable live example');
    if(numeric){assert.equal((await draft()).content.checkpoints[0].notes,'采集前未保存的旧卡片说明必须保留');report.dirtyBeforeCapture={preserved:true,savedWhenLeavingCardEditor:true};await choose('值类型','number');}
    await disclose('高级实现信息');await fill('数据集','orders');await fill('字段名','实付金额');await choose('来源要求','必须按页面显示值');await fill('明确含义','订单实际支付的金额，单位元，保持页面显示。');await click('保存字段');
    await wait(async()=>(await draft()).content.fields.length,n=>n===1,'UI field persisted');
    if(numeric){
      await manageRequirement();await fill('期望记录数（可选）','2');await fill('不重复的输出标识字段（可选）','id');await click('保存需求');
      // The focused editor replaces the old always-expanded forms. Expand its
      // real source and advanced detail before testing the same bounded wheel path.
      await openField();await disclose('查看绑定来源');await disclose('高级实现信息');
      const before=await read<any>("(()=>{const el=document.querySelector('.material-workbench'),r=el.getBoundingClientRect();return{scrollTop:el.scrollTop,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
      assert(before.scrollHeight>before.clientHeight,'Long form must have a bounded scrolling container');
      ui.sendInputEvent({type:'mouseWheel',x:before.x,y:before.y,deltaY:before.scrollTop>50?400:-400,deltaX:0,canScroll:true});
      const after=await wait(()=>read<number>("document.querySelector('.material-workbench').scrollTop"),value=>value!==before.scrollTop,'mouse wheel scrolls long editor');
      report.longFormScroll={before,after,mouseWheel:true};
    }else await openField();
    let content=(await draft()).content;assert.equal(content.requirements[0].dataset,'orders');assert(content.fields[0].target);assert.equal(content.fields[0].annotationId,undefined);assert.equal(content.checkpoints[0].anchor.eventSeq,first.anchor.eventSeq);
    assert.equal(await read("document.querySelector('[data-field=amount]').getAttribute('style')",studio.current().view.webContents),'outline:1px dotted red');
    report.journeys.U03={passed:true,fieldId:content.fields[0].id,target:content.fields[0].target};
    await fill('明确含义','订单实际支付金额，单位元；保留两位小数。');await click('存档');await click('保存点工作区');
    await selectCard('订单列表');await openField();await click('保存字段');
    content=(await draft()).content;assert.deepEqual(content.fields[0].target,report.journeys.U03.target);
    await click('添加注释');await click('选择历史元素（可选）');await pickHistory('[data-entity="order-two"] [data-field="amount"]');
    await fill('注释','另一条订单的金额示例');await click('保存注释');
    await wait(async()=>(await draft()).content.annotations.length,n=>n===1,'ordinary annotation');
    await openField();await click('选择当前保存点的元素');await click('取消选择（Esc）');await click('保存字段');
    assert.deepEqual((await draft()).content.fields[0].target,report.journeys.U03.target);
    await openField();await click('解除绑定');await click('确认解除绑定');await click('保存字段');
    await wait(async()=>(await draft()).content.fields[0].target,value=>value===undefined,'explicit clear');
    await selectCard('字段现场示例');await openField();
    await click('选择当前保存点的元素');await pickHistory('[data-entity="order-one"] [data-field="amount"]');await click('保存字段');
    await wait(async()=>(await draft()).content.fields[0].target,Boolean,'explicit rebind');
    report.journeys.U04={passed:true,retainedBindingAfterCardAndTabSwitch:true,ordinaryAnnotation:true,cancelledSelectionPreserved:true,explicitClear:true};
    await click('结束并封存');assert(studio.state().session);
    const recordingRoot=path.join(studio.root,'runs',report.journeys.U03.target.position.recordingId);
    async function originalHashes(){const result:Record<string,string>={};async function walk(relative:string){for(const entry of await readdir(path.join(recordingRoot,relative),{withFileTypes:true})){const child=path.join(relative,entry.name);if(entry.isDirectory())await walk(child);else result[child]=createHash('sha256').update(await readFile(path.join(recordingRoot,child))).digest('hex');}}await walk('raw');await walk('blobs');for(const file of ['checkpoints.jsonl','artifacts.jsonl'])result[file]=createHash('sha256').update(await readFile(path.join(recordingRoot,file))).digest('hex');return result;}
    const beforeOriginals=await originalHashes();await popupCycle('已封存会话');assert.deepEqual(await originalHashes(),beforeOriginals);await click('查看来源');
    await wait(()=>read<boolean>("!!document.querySelector('.replay-timeline')"),Boolean,'historical workspace');
    await click('编辑保存点');await fill('说明','历史补充：金额为订单实付，不含退款。');await click('完成保存点编辑');await click('新增保存点');await fill('标题','历史补充保存点');await fill('说明','从停止录制后的可靠历史位置补充，金额仍按页面显示。');await click('保存修改');
    // E01 now follows the single-editor contract: leave each dirty editor via
    // its visible transition, then archive while the final field remains dirty.
    await disclose('类型与共享需求');await choose('类型','需求');await clickExpression("[...document.querySelectorAll('[aria-label=编辑保存点] label')].find(el=>el.textContent.trim()==='两条订单的实付金额')?.querySelector('input[type=checkbox]')");
    await click('添加注释');await click('选择历史元素（可选）');await pickHistory('[data-entity="order-two"] [data-field="amount"]');await fill('注释','发布时统一保存的历史注释');
    await manageRequirement();await fill('需求说明','两条订单实付金额，保留页面元单位');await openField();await fill('明确含义','订单实际支付金额，单位元；直接发布也应保存本次说明。');
    mark('E01：单编辑器切换保存卡片关联、普通注释、需求；最后字段 dirty 进入存档');await archiveVersion();
    let revisions=await wait(()=>studio.materials.service.listRevisions(studio.projects[0].id,{limit:100,maxBytes:28672}),value=>value.items.length===1,'first published revision');assert.equal(revisions.items.length,1);
    const revision=await studio.materials.service.revision(studio.projects[0].id,revisions.items[0].revisionId);
    assert.equal(revision.content.fields[0].description,'订单实际支付金额，单位元；直接发布也应保存本次说明。');assert.deepEqual(revision.content.fields[0].target,report.journeys.U03.target);assert.deepEqual(revision.content.requirements[0].fieldIds,[revision.content.fields[0].id]);assert.equal(revision.content.requirements[0].dataset,'orders');assert.equal(revision.content.checkpoints[2].kind,'requirement');assert.deepEqual(revision.content.checkpoints[2].requirementIds,[revision.content.requirements[0].id]);assert(revision.content.annotations.some(item=>item.text==='发布时统一保存的历史注释'));
    report.regressions={E01:{visible:true,focusedEditorTransitions:true,archiveFlushesDirtyField:true,kind:true,association:true,ordinaryAnnotation:true,fieldAndRequirement:true},session:{visible:true,noRecordingPopupAndSwitch:true,sealedPopupAndSwitch:true,auditFailure:'module-only'},E02:{visible:'live cancellation and fresh selection',partialAndStaleFaults:'renderer/service injection only'},E03:{lateResponses:'renderer/service injection only'}};
    report.journeys.U05={passed:true,revisionId:revision.revisionId,contentHash:revision.contentHash};
    await click('保存点工作区');await disclose('更多操作');await click('复制保存点');
    await wait(async()=>(await draft()).content.checkpoints.length,n=>n===4,'copied card');
    // Copy must already own focus; don't repair a broken focus receipt by picking it.
    await wait(()=>read<string>("document.querySelector('[aria-label=编辑保存点] input')?.value||''"),value=>value.includes('副本'),'copy automatically focused');await fill('标题','订单列表副本');await click('完成保存点编辑');
    const copy=(await draft()).content.checkpoints.at(-1)!;assert(copy.derivedFrom);await archiveVersion();
    assert.equal((await studio.materials.service.revision(studio.projects[0].id,revision.revisionId)).contentHash,revision.contentHash);
    assert.equal(copy.title,'订单列表副本');assert.equal((await studio.materials.service.revision(studio.projects[0].id,revision.revisionId)).content.checkpoints.length,3);
    assert.deepEqual(await originalHashes(),beforeOriginals);
    const second=await wait(draft,value=>!!value.baseRevisionId&&value.baseRevisionId!==revision.revisionId,'second published revision');const implementationRevision=await studio.materials.service.revision(studio.projects[0].id,second.baseRevisionId!);
    report.journeys.U05={...report.journeys.U05,copyId:copy.id,derivedFrom:copy.derivedFrom,secondRevisionId:implementationRevision.revisionId,firstUnchanged:true,originalFilesUnchanged:Object.keys(beforeOriginals).length};
    for(const [index,fixed] of [revision,implementationRevision].entries()){
      if(index)await click('返回版本列表');
      const number='V'+(index+1)+' ';
      await clickExpression(`[...document.querySelectorAll('[aria-label=资料版本目录] .archive-list-entry')].find(el=>el.querySelector('strong')?.innerText.startsWith(${JSON.stringify(number)}))?.querySelector('button')`);
      await disclose('版本标识与目录管理');
      await wait(()=>read<string>("document.querySelector('[aria-label=固定版本只读] .archive-identity')?.innerText||''"),value=>value.includes(fixed.revisionId)&&value.includes(fixed.contentHash),'fixed version identity and hash');
      const text=await read<string>("document.querySelector('[aria-label=固定版本只读]').innerText");assert.equal(text.includes('订单列表副本'),fixed.revisionId===implementationRevision.revisionId);
      assert.equal(await read<boolean>("!!document.querySelector('[aria-label=编辑保存点],[aria-label=编辑字段],[aria-label=编辑注释]')"),false,'Fixed archive must not expose another working editor');
    }
    await click('返回当前工作副本');
    const implementation=path.join(studio.root,'implementation');
    await click('任务授权');await clickExpression("[...document.querySelectorAll('.task-capabilities label')].find(el=>el.textContent.trim()==='导出交接包')?.querySelector('input')");
    await fill('有效分钟数','10');await fill('最多操作数','100');await click('授予这次任务');await choose('交接资料版本',implementationRevision.revisionId.slice(0,16));await click('准备交给 Agent');
    const handoffNotice=await wait(()=>read<string>("document.querySelector('.task-authorizations .notice')?.textContent||''"),value=>value.includes('固定交接已保存'),'implementation handoff export');
    const taskFile=handoffNotice.split('固定交接已保存到 ')[1].split('。将 task.md')[0];
    const consumed=await implementExportedProductTask(path.dirname(taskFile),implementation,site.url+'/orders');assert.equal(consumed.revisionId,implementationRevision.revisionId);
    await click('撤销此授权');await click('返回工作台');
    await click('实现与结果');await fill('脚本目录',implementation);await click('登记脚本目录');await click('读取实现器映射');await click('确认映射并保存工作副本');await archiveVersion();
    revisions=await wait(()=>studio.materials.service.listRevisions(studio.projects[0].id,{limit:100,maxBytes:28672}),value=>value.items.length===3,'mapped published revision');assert.equal(revisions.items.length,3);
    await click('返回实时页面');await click('实现与结果');await choose('运行方式','当前页面试跑');
    const boundId=await read<string>("document.querySelector('select[aria-label=\"固定任务资料版本\"]').value");assert(boundId);
    const fixed=await studio.materials.service.revision(studio.projects[0].id,boundId);
    assert.equal(studio.active,undefined);
    await click('任务授权');
    for(const label of ['运行登记脚本','导出交接包','读取当前页面','操作当前页面','创建页面'])await clickExpression(`[...document.querySelectorAll('.task-capabilities label')].find(el=>el.textContent.trim()===${JSON.stringify(label)})?.querySelector('input')`);
    await fill('有效分钟数','10');await fill('最多操作数','100');await click('授予这次任务');
    await choose('交接资料版本',boundId.slice(0,16));await click('准备交给 Agent');
    await wait(()=>read<string>("document.querySelector('.task-authorizations .notice')?.textContent||''"),value=>value.includes('固定交接已保存'),'fixed handoff export');
    let authorizationId=await read<string>("[...document.querySelectorAll('.task-grant')].find(el=>[...el.querySelectorAll('button')].some(button=>button.textContent==='撤销此授权')).querySelector('code').textContent");
    const connection=JSON.parse(await readFile(path.join(studio.root,'connection','agent-connection.json'),'utf8'));
    const discoveryResponse=await fetch(connection.address+'/v1/state?authorizationId='+authorizationId,{headers:{Authorization:`Bearer ${connection.token}`}});assert.equal(discoveryResponse.status,200);const discovery:any=await discoveryResponse.json();assert.equal(discovery.active,null);const session=discovery.session,page=session.pages.find((page:any)=>page.pageId===session.selectedPageId);assert(page);assert.equal(session.controller,'agent');
    mark('在已授权的合成会话中核对 MCP 工具、任务与目标身份');
    const expected=JSON.stringify({instanceId:connection.instanceId,projectId:session.projectId,profileId:session.profileId,sessionId:session.sessionId,leaseEpoch:session.leaseEpoch,selectedPageId:page.pageId,targetId:page.targetId,generation:page.generation});
    await promisify(execFile)('node',['test/desktop/mcp-readonly.ts'],{windowsHide:true,env:{...process.env,BES_AUTHORIZATION_ID:authorizationId,BES_EXPECTED_SESSION:expected}});
    report.regressions.mcpReadOnly={officialClient:true,tools:27,diagnosis:true,task:true,livePage:true,lease:true,pages:true,snapshot:true,staleLeaseRefused:true};
    await click('返回工作台');const runsBefore=studio.runs.length,frontPageId=studio.current().pageId;
    const headers={Authorization:`Bearer ${connection.token}`,'Content-Type':'application/json'};
    const sessionQuery=(p:any)=>new URLSearchParams({authorizationId,pageId:p.pageId,generation:String(p.generation)});
    const currentRead=await fetch(connection.address+'/v1/sessions/'+session.sessionId+'/snapshot?'+sessionQuery(page),{headers});assert.equal(currentRead.status,200);assert.equal((await currentRead.json() as any).pageId,page.pageId);
    const requestPage=async(operation:string,extra:any)=>{const response=await fetch(connection.address+'/v1/sessions/'+session.sessionId+'/'+operation,{method:'POST',headers:{...headers,'Idempotency-Key':randomUUID()},body:JSON.stringify({authorizationId,projectId:session.projectId,profileId:session.profileId,sessionId:session.sessionId,leaseEpoch:session.leaseEpoch,pageId:page.pageId,generation:page.generation,...extra})});assert.equal(response.status,202);const accepted:any=await response.json();const job=await wait<any>(async()=>{const response=await fetch(connection.address+'/v1/jobs/'+accepted.jobId+'?authorizationId='+authorizationId,{headers});return response.json();},value=>['succeeded','failed','cancelled'].includes(value.status),'session API '+operation);assert.equal(job.status,'succeeded',JSON.stringify(job.error));return job.result;};
    mark('E04：无录制，正式 session API 读取和点击当前页面');await requestPage('actions',{type:'click',selector:'#redraw'});await wait(()=>read<string>("document.querySelector('#redraw-count').textContent",studio.current().view.webContents),value=>value==='1','visible authorized click');
    const created=await requestPage('pages',{startUrl:site.url+'/orders'});assert.equal(created.runId,undefined);const backgroundRead=await fetch(connection.address+'/v1/sessions/'+session.sessionId+'/snapshot?'+sessionQuery(created),{headers});assert.equal(backgroundRead.status,200);assert.equal((await backgroundRead.json() as any).pageId,created.pageId);assert.equal(studio.current().pageId,frontPageId);assert.equal(studio.runs.length,runsBefore);assert.equal(studio.active,undefined);report.regressions.E04={visible:true,authorizedCurrentRead:true,authorizedClick:true,createdBackgroundRead:true,foregroundUnchanged:true,newRecordings:0};

    mark('授权 Agent 经正式 POST /v1/validations 执行 UI 固定资料；当前无录制');
    const launchBody={authorizationId,projectId:session.projectId,profileId:session.profileId,sessionId:session.sessionId,leaseEpoch:session.leaseEpoch,pageId:page.pageId,generation:page.generation,executionMode:'current-page-test',materialRevisionId:boundId,materialContentHash:fixed.contentHash,input:{variant:'good'}};
    for(const wrongRun of [report.journeys.U03.target.position.recordingId,randomUUID()]){
      const deniedResponse=await fetch(connection.address+'/v1/runs/'+wrongRun+'/validations',{method:'POST',headers:{Authorization:`Bearer ${connection.token}`,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(launchBody)});
      const denied:any=await deniedResponse.json();if(deniedResponse.status===202){const terminal=await wait<any>(async()=>{const response=await fetch(connection.address+'/v1/jobs/'+denied.jobId+'?authorizationId='+authorizationId,{headers:{Authorization:`Bearer ${connection.token}`}});return response.json();},value=>['succeeded','failed','cancelled'].includes(value.status),'stopped run target rejected');assert.equal(terminal.status,'failed');}else assert.equal(deniedResponse.status,409);
      assert.equal(studio.active,undefined);
    }
    if(numeric){
      await click('全局停止自动化');await wait(async()=>studio.state().session?.controller,value=>value==='human','unrecorded global stop returns human ownership');
      assert.equal(studio.active,undefined);assert.equal((studio as any).browser.runtime.operation,undefined);assert.equal((studio as any).browserAuthorizationId,undefined);
      report.unrecordedStop={passed:true,sessionId:session.sessionId,oldLease:session.leaseEpoch,newLease:studio.state().session!.leaseEpoch};
      await click('任务授权');await click('撤销此授权');
      for(const label of ['运行登记脚本','导出交接包','读取当前页面','操作当前页面','创建页面']){
        const expression=`[...document.querySelectorAll('.task-capabilities label')].find(el=>el.textContent.trim()===${JSON.stringify(label)})?.querySelector('input')`;
        if(!await read<boolean>(`(${expression}).checked`))await clickExpression(expression);
      }
      await fill('有效分钟数','10');await fill('最多操作数','100');await click('授予这次任务');
      authorizationId=await read<string>("[...document.querySelectorAll('.task-grant')].find(el=>[...el.querySelectorAll('button')].some(button=>button.textContent==='撤销此授权')).querySelector('code').textContent");
      Object.assign(session,studio.state().session);await click('返回工作台');
    }
    const response=await fetch(connection.address+'/v1/validations',{method:'POST',headers:{Authorization:`Bearer ${connection.token}`,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({authorizationId,projectId:session.projectId,profileId:session.profileId,sessionId:session.sessionId,leaseEpoch:session.leaseEpoch,pageId:page.pageId,generation:page.generation,executionMode:'current-page-test',materialRevisionId:boundId,materialContentHash:fixed.contentHash,input:{variant:'good'}})});
    const submitted:any=await response.json();assert.equal(response.status,202,JSON.stringify(submitted));
    const job=await wait<any>(async()=>{const response=await fetch(connection.address+'/v1/jobs/'+submitted.jobId+'?authorizationId='+authorizationId,{headers:{Authorization:`Bearer ${connection.token}`}});return response.json();},value=>['succeeded','failed','cancelled'].includes(value.status),'authorized execution start');assert.equal(job.status,'succeeded',JSON.stringify(job.error));
    await wait(async()=>studio.state().validations.find(item=>item.id===job.result.id)?.status,value=>value==='completed','authorized execution completion');
    await click('任务授权');await click('撤销此授权');await click('返回工作台');
    const revokedRead=await fetch(connection.address+'/v1/sessions/'+session.sessionId+'/snapshot?'+sessionQuery(page),{headers});assert.equal(revokedRead.status,403);report.regressions.E04.revokedReadRejected=true;
    const results=[],implementationHash=createHash('sha256').update(await readFile(path.join(implementation,'run.mjs'))).digest('hex');
    for(const variant of numeric?['good','wrong','unverified','missing','duplicate']:['good','wrong','unverified']){
      await fill('输入 JSON',JSON.stringify({variant}));const before=studio.state().validations.length;
      await click('运行脚本');
      await wait(async()=>studio.state().validations.length,n=>n===before+1,'new UI execution');
      const execution=studio.state().validations[0];
      await wait(async()=>studio.state().validations.find(item=>item.id===execution.id)?.status,value=>value==='completed','execution completion');
      await click('用于验收');await click('查看数据');await clickExpression("document.querySelector('.result-data button')");
      await click('核验所选数据');
      const displayedId=await wait(()=>read<string>("document.querySelector('.result-center [aria-label=人工判定目标] code')?.innerText||''"),Boolean,'saved visible report');
      const reports=await studio.executions.reports(studio.projects[0].id,execution.id,{limit:10,maxBytes:24576});
      const saved=reports.items[0] as any;assert(saved);assert.equal(displayedId,saved.reportId);
      const expected=variant==='good'?'pass':variant==='unverified'?'inconclusive':'fail';assert.equal(saved.overall,expected);
      results.push({variant,executionId:execution.id,materialRevisionId:boundId,reportId:saved.reportId,overall:saved.overall});
      if(variant==='missing'||variant==='duplicate'){
        const details:any=await studio.executions.reportItems(studio.projects[0].id,execution.id,saved.reportId,'requirements',{limit:10,maxBytes:24576});
        const name=variant==='missing'?'row-count':'unique:id';assert(details.items[0].checks.some((check:any)=>check.name===name&&check.verdict==='fail'),`Expected ${name} failure`);
      }
      assert.equal(createHash('sha256').update(await readFile(path.join(implementation,'run.mjs'))).digest('hex'),implementationHash,'All variants run the same registered code');
      if(numeric&&variant==='wrong'){
        const details:any=await studio.executions.reportItems(studio.projects[0].id,execution.id,saved.reportId,'requirements',{limit:10,maxBytes:24576});
        const req=details.items[0],diagnostic=req.fieldDiagnostics.find((item:any)=>item.code==='value-mismatch');assert(diagnostic);assert.equal(diagnostic.interpretation,'plain-decimal-v1');
        await clickExpression("[...document.querySelectorAll('.result-center button')].find(el=>el.textContent.startsWith('需求示例：'))");
        await wait(()=>read<string>("document.querySelector('.result-source-location')?.textContent||''"),value=>value.includes('需求示例'),'requirement example navigation');
        await click('返回执行结果');
        await wait(()=>read<string>("document.querySelector('[aria-label=人工判定目标]')?.textContent||''"),value=>value.includes(saved.reportId),'return to the same report without reselecting');
        await click('本次验证来源');
        await wait(()=>read<string>("document.querySelector('.result-source-location')?.textContent||''"),value=>value.includes('本次验证来源'),'actual source navigation');
        await wait(async()=>(studio.replayHost as any).active?.state?.position,value=>value?.recordingId===execution.runId&&value?.eventSeq===diagnostic.target.position.eventSeq,'actual source exact boundary');
        report.resultNavigation={exampleRecording:req.materialContext.fields[0].example.anchor.recordingId,actualSource:diagnostic};
        await click('返回执行结果');
      }
      await click('返回工作台');
      if(numeric&&variant==='wrong')await click('返回实时页面');
    }
    if(numeric){
      await fill('输入 JSON',JSON.stringify({variant:'wait'}));await click('运行脚本');
      await wait(async()=>studio.active?.execution,value=>value==='running','actual worker running before modal stop');
      const stoppingRun=studio.active!.id,stoppingValidation=studio.state().validations[0].id;
      await click('返回工作台');await click('项目与环境管理');
      await clickExpression("[...document.querySelectorAll('.overlay-heading button')].find(el=>el.textContent==='全局停止自动化')");
      await wait(async()=>studio.active?.execution,value=>value==='cancelled','worker quiescent before human takeover');
      assert.equal(studio.active!.id,stoppingRun);assert.equal(studio.active!.controller,'human');assert.equal(studio.active!.locked,false);assert.equal((studio as any).workflow,undefined);
      await click('返回工作台');report.modalStop={activeWorker:true,runId:stoppingRun,validationId:stoppingValidation,quiescent:true,humanTakeover:true};
    }
    if(!numeric){
      mark('核对空白页身份、后台建页和独立执行页');
      await click('新标签','document.querySelector("[data-browser-toolbar]")');
      const before=await wait(async()=>studio.state().session,value=>!!value?.pages.some(item=>item.pageId===value.selectedPageId&&item.url==='about:blank'),'selected blank page');
      assert(before?.selectedPageId);
      const blank=before.selectedPageId;
      await click('任务授权');
      for(const label of ['运行登记脚本','读取当前页面','创建页面']){
        const expression=`[...document.querySelectorAll('.task-capabilities label')].find(el=>el.textContent.trim()===${JSON.stringify(label)})?.querySelector('input')`;
        if(!await read<boolean>(`(${expression}).checked`))await clickExpression(expression);
      }
      await fill('允许的精确来源（每行一个）',site.url);
      await fill('最多操作数','100');
      await click('授予这次任务');
      const grant=await wait(()=>read<string>("[...document.querySelectorAll('.task-grant')].find(el=>[...el.querySelectorAll('button')].some(button=>button.textContent==='撤销此授权'))?.querySelector('code')?.textContent||''"),Boolean,'blank page grant');
      assert.notEqual(grant,authorizationId);
      await click('返回工作台');
      const scope={instanceId:connection.instanceId,projectId:before.projectId,profileId:before.profileId,sessionId:before.sessionId,pageId:blank,runId:studio.state().active?.id,startUrl:site.url+'/orders',materialRevisionId:boundId,materialContentHash:fixed.contentHash};
      const {stdout}=await promisify(execFile)('node',['test/desktop/mcp-blank.ts'],{windowsHide:true,env:{...process.env,BES_AUTHORIZATION_ID:grant,BES_BLANK_SCOPE:JSON.stringify(scope)}});
      const launched:{executionId:string;runId:string;background:string}=JSON.parse(stdout);
      const completed=await wait(async()=>studio.state().validations.find(item=>item.id===launched.executionId),v=>v?.status==='completed','execution from blank anchor');
      assert.equal(completed?.runId,launched.runId);
      const executionPage=studio.state().session?.selectedPageId;
      assert(executionPage&&executionPage!==blank&&executionPage!==launched.background);
      assert.equal(studio.state().active?.id,launched.runId);
      report.regressions.mcpBlank={blank,executionPage,...launched,completed:true};
      await click('任务授权');await click('撤销此授权');await click('返回工作台');
    }
    report.journeys.U06={passed:true,results,implementationHash,authorizedExecutionWithoutActiveRecording:job.result.id,exportedFixedVersion:boundId};report.passed=true;
    await writeFile(path.join(studio.root,'journey-state.json'),JSON.stringify({processId:process.pid,draftId:knownDraftId,target:(await draft()).content.fields[0].target,revisionId:fixed.revisionId,contentHash:fixed.contentHash},null,2));
    }

  }catch(error){report.error=String(error);throw error;}
  finally{await evidence.stop(report);await site.close();}
  assert(report.passed,'Product journey did not complete');assert(frames.length>10,'Continuous window capture has too few frames');assert.equal(report.continuousVideo.exitCode,0,'Continuous video capture failed');assert(report.continuousVideo.maxGapMs<10000,'Continuous frame gap exceeds 10 seconds');return report;
}
