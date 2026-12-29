import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {click,fill,select,element,openTools,hit,hasText,until} from './ui.mjs';
import {sourceVerdict,terminalExecution} from './validation-evidence.mjs';
import {hash} from './material.mjs';
import {pair} from './host.mjs';

// Identical implementation bytes on both hosts. The host-generated requirement ID
// is supplied explicitly in input and retained in the report, never fabricated.
export const workflowSource=`export async function run({page,input,reporter,steps}) {
  return steps.run({stepId:'orders',run:async ctx=>{
    await page.waitForSelector('[data-field=amount]');
    const records=await page.$$eval('[data-entity]',nodes=>nodes.map(n=>({id:n.getAttribute('data-entity'),amount:n.querySelector('[data-field=amount]').innerText})));
    if(input.variant==='wrong')records[0].amount='15.00';
    const receipt=await reporter.checkpoint('orders',{requirementIds:[input.requirementId],stepAttemptId:ctx.identity.attemptId});
    return {records,sourceRefs:input.variant==='no-source'?[]:receipt.sourceRefs};
  },commit:async(value,ctx)=>{
    const identity={executionId:ctx.identity.executionId,attemptId:ctx.identity.attemptId,datasetId:'orders'};
    await reporter.beginDataset(identity);
    await reporter.appendBatch({...identity,batchId:'displayed-orders',records:value.records,provenance:{origin:'browser',sourceRefs:value.sourceRefs}});
    await reporter.finishDataset({...identity,status:'complete',committedBatches:1,committedRecords:value.records.length});
  }})
}`;

async function assertVerdict(page,result) {
  await page.waitForFunction(({reportId,overall,selectedIdentity})=>{
    const report=document.querySelector('[aria-label="当前查看的报告"]');
    return report?.textContent.includes(reportId) && report.querySelector('[aria-label="本报告数据集范围"]')?.textContent.includes(selectedIdentity.attemptId)
      && document.querySelector('.verdict-lead')?.dataset.verdict===overall;
  },{},result);
  const summary=await page.$eval('.verdict-lead',e=>e.innerText);
  if(result.variant==='wrong'){assert(summary.includes('核验未通过'));assert(summary.includes('14.00'));assert(summary.includes('15.00'));}
  if(result.variant==='good')assert(summary.includes('已配置检查通过'));
  if(result.variant==='no-source')assert(summary.includes('证据不足'));
  assert(!summary.includes('13.00'));
}

export async function executeVariants(c,mark){
  const directory=c.root+'/synthetic-workflow';await fs.mkdir(directory,{recursive:true});await fs.writeFile(directory+'/pnpm-lock.yaml',"lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
  const manifest={schemaVersion:1,workflowId:'b4-same-input-source-field',driver:'puppeteer',entry:'./run.mjs',exportName:'run',requirements:[{id:c.requirement.id,checkpointKey:'orders',description:c.requirement.description,dataset:'orders'}]};
  await fs.writeFile(directory+'/workflow.json',JSON.stringify(manifest));await fs.writeFile(directory+'/run.mjs',workflowSource);c.report.workflow={directory,sha256:hash(workflowSource),manifest};c.report.threeState=[];
  const{ui}=c;
  if(c.host==='node'){await fill(ui,'工作流目录',directory);await click(ui,'登记工作流目录');await fill(ui,'固定版本 ID',c.fixed.revisionId);await fill(ui,'固定版本内容 Hash',c.fixed.contentHash);await select(ui,'执行模式','current-page-test')}
  else{await openTools(ui);await click(ui,'实现与结果');await fill(ui,'脚本目录',directory);await click(ui,'登记脚本目录');await select(ui,'运行方式','当前页面试跑');await select(ui,'固定任务资料版本',c.fixed.revisionId)}
  if(c.host==='node')await click(ui,'刷新脚本参数');
  await hasText(ui,'清单脚本 ·');
  c.report.workflow.entryHint='workflow';
  for(const variant of ['good','wrong','no-source']){
    const input={variant,requirementId:c.requirement.id};await fill(ui,c.host==='node'?'执行输入 JSON':'输入 JSON',JSON.stringify(input));const before=new Set(await fs.readdir(c.launch.dataRoot+'/executions').catch(()=>[]));await click(ui,c.host==='node'?'启动固定版本执行':'运行脚本');
    const executionId=await until(async()=>(await fs.readdir(c.launch.dataRoot+'/executions').catch(()=>[])).find(id=>!before.has(id)),Boolean,'actual '+variant+' execution');const execution=await terminalExecution(c.launch.dataRoot,executionId);assert.equal(execution.host.status,'completed');
    if(c.host==='node'){await fill(ui,'执行 ID',executionId);await click(ui,'读取执行数据集');const control=await element(ui,'label','用于验收 orders '+execution.host.datasets[0].attemptId);await hit(ui,control);assert(await control.evaluate(e=>e.checked));await click(ui,'生成执行核验报告')}
    else{
      await hasText(ui,'执行结果中心');
      await ui.waitForFunction(id=>document.querySelector('.execution-details > code')?.textContent===id,{},executionId);
      await ui.waitForFunction(runId=>document.querySelector('[aria-label="本次结果摘要"]')?.innerText.includes(runId),{},execution.host.runId);
      await ui.waitForFunction(()=>document.querySelector('.result-row button[aria-pressed=true]'));
      await click(ui,'核验所选数据');
    }
    const result=await sourceVerdict(execution,c.fixed,c.field,c.requirement,variant);assert.equal(result.overall,result.expected,'Overall verdict matches actual source-proof verdict');result.input=input;c.report.threeState.push(result);
    assert.equal(hash(await fs.readFile(directory+'/run.mjs')),c.report.workflow.sha256);assert.equal(await c.live.evaluate(()=>window.b4ReadDocumentToken()),c.report.documentToken,'same actual live document retained');
    if(c.host==='electron'){
      await assertVerdict(ui,result);
      assert(await ui.$eval('.verdict-lead',e=>{
        const rect=e.getBoundingClientRect();
        return rect.top>=0&&rect.bottom<=innerHeight&&e.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      }),'Current report verdict visible without scrolling');
      if(variant==='wrong'){
        await select(ui,'需求',c.requirement.id);
        await fill(ui,'理由','核对实付金额');
        await click(ui,'查看本次原文');
        await hasText(ui,'本次验证来源');
        await ui.waitForSelector('.replay-workspace');
        await ui.screenshot({path:c.root+'/report-source.png'});
        await click(ui,'返回执行结果');
        await assertVerdict(ui,result);
        assert.equal(await (await element(ui,'label','理由')).evaluate(e=>e.value),'核对实付金额');
        await ui.waitForFunction(()=>document.activeElement?.textContent?.trim()==='查看本次原文');
        await mark('actual-source-return-retains-report-attempt-focus-and-review');
      }
    }
    await ui.screenshot({path:c.root+'/validation-'+variant+'.png',fullPage:true});
    if(c.host==='electron'){await click(ui,'返回工作台');await openTools(ui);await click(ui,'实现与结果')}
  }
  await mark('three-real-dataset-attempts-with-pass-fail-inconclusive');
  const web=c.web;
  // Closing the native pairing panel for execution invalidates its previous grant.
  await web.reload();
  if(c.host==='electron')await click(ui,'浏览器配对');
  await pair(c,{readResults:true});
  await click(web,'打开只读结果');
  for(const result of c.report.threeState){
    await select(web,'选择项目执行',result.executionId);
    await click(web,result.reportId.slice(0,16)+' · '+result.overall);
    await assertVerdict(web,result);
    assert(await web.$eval('.browser-results',e=>![...e.querySelectorAll('button')].some(b=>['保存人工判定','核验所选数据','用于验收','查看本次原文'].includes(b.textContent))));
    await click(web,'查看数据');
    const batch=await web.waitForFunction(()=>[...document.querySelectorAll('.result-data button')].find(b=>b.textContent.includes('displayed-order')));
    await hit(web,batch);
    await web.waitForFunction(amount=>[...document.querySelectorAll('.committed-preview tbody tr')].some(row=>row.textContent.includes('order-one')&&row.textContent.includes(amount)),{},result.records[0].amount);
    if(result.variant==='wrong')await web.screenshot({path:c.root+'/paired-record-preview.png',fullPage:true});
  }
  await mark('paired-readonly-three-verdict-and-record-previews');
}

export async function developmentTrial(c,site,chromium,mark){
 const {ui}=c,node=c.host==='node',dir=c.root+'/single-script';
 await fs.mkdir(dir);
 const source=`export async function collect(page,input){
  await page.goto(input.baseUrl+'/api/orders?page=1');
  const value=JSON.parse(await page.evaluate(()=>document.body.innerText));
  return {collectedCents:value.items[0].amountCents};
 }
 if(import.meta.main){
  const {default:puppeteer}=await import('puppeteer-core');
  const browser=await puppeteer.launch({executablePath:process.argv[2],headless:true});
  try{console.log(JSON.stringify(await collect(await browser.newPage(),{baseUrl:process.argv[3]})))}
  finally{await browser.close()}
 }`;
 await fs.writeFile(dir+'/collect.mjs',source);
 const {stdout}=await promisify(execFile)(process.execPath,[dir+'/collect.mjs',chromium,site.url],{windowsHide:true});
 assert.equal(JSON.parse(stdout).collectedCents,2799);
 await fs.writeFile(dir+'/result.json',stdout);
 if(!node){
   await click(ui,'返回工作台');
   await openTools(ui);await click(ui,'实现与结果');
   await select(ui,'固定任务资料版本','');
 }else{
   await fill(ui,'固定版本 ID','');await fill(ui,'固定版本内容 Hash','');
 }
 await fill(ui,node?'工作流目录':'脚本目录',dir);
 await click(ui,node?'登记工作流目录':'登记脚本目录');
 if(node)await click(ui,'刷新脚本参数');
 await hasText(ui,'普通脚本 ·');
 await select(ui,node?'执行模式':'运行方式','from-start-validation');
 await fill(ui,node?'执行输入 JSON':'输入 JSON',JSON.stringify({baseUrl:site.url}));
 await click(ui,node?'开发试跑':'运行脚本');
 if(node)await click(ui,'查看开发结果');
 else{
   await ui.waitForFunction(()=>document.body.innerText.includes('/api/orders?page=1')&&document.querySelector('.validation-result')?.innerText.includes('执行完成')&&!document.querySelector('.statusbar').innerText.includes('正在处理'));
   await click(ui,'查看需求、数据与验收');
 }
 await hasText(ui,'collectedCents');await hasText(ui,'2799');
 const shown=await ui.$$eval('pre',elements=>elements.find(e=>e.innerText.includes('collectedCents'))?.innerText);
 const managed=JSON.parse(shown).collectedCents;
 assert.equal(managed,JSON.parse(stdout).collectedCents);
 c.report.development={sha256:hash(source),fromStart:true,standalone:JSON.parse(stdout).collectedCents,managed,entryHint:'standalone'};
 await mark('same-single-script-fresh-site-development-trial');
}
