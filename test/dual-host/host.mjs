import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {verifyOwnedLaunch} from './launch-identity.mjs';
import {repo} from './source-manifest.mjs';
import {until,click,hit,fill,select,disclose,hasText,delay} from './ui.mjs';
import {launchWithRedactedConsole} from './launch-capture.mjs';
import {ownedProcessTree,assertNoElectronDependency,chromiumRootIn,isAlive} from './process-evidence.mjs';
import {recordingFacts,fileTreeHashes} from './source-evidence.mjs';

const require=createRequire(repo+'/package.json'),pp=require('puppeteer-core');
export const readJson=async file=>JSON.parse(await fs.readFile(file,'utf8'));
export async function readCurrent(c){const cat=await readJson(c.materialRoot+'/catalog.json');return readJson(c.materialRoot+'/drafts/'+cat.workingDraftId+'.json')}
export async function originalHashes(root){return Object.fromEntries(Object.entries(await fileTreeHashes(root)).filter(([name])=>!name.startsWith('replay-index/')&&!name.startsWith('index/')))}
export const observedState=(c,predicate=()=>true,label='owner state')=>until(()=>c.ownerState,s=>s&&predicate(s),label,60000);

async function observeBrowser(c){
  c.cb=await pp.launch({executablePath:c.chromium,headless:false,userDataDir:c.root+'/isolated-ui-profile',defaultViewport:{width:1450,height:935}});
  c.report.uiBrowserVersion=await c.cb.version();
  c.web=await c.cb.newPage();c.report.scopeInvalidations=[];
  const network=await c.web.createCDPSession();await network.send('Network.enable');const streamed=new Set(),buffers=new Map();
  const consume=(id,data)=>{let text=(buffers.get(id)??'')+Buffer.from(data,'base64').toString('utf8');const frames=text.split('\n\n');buffers.set(id,frames.pop());for(const frame of frames)if(frame.includes('event: scope-invalidated')){const line=frame.split('\n').find(x=>x.startsWith('data: '));if(line)try{const value=JSON.parse(line.slice(6));c.report.scopeInvalidations.push({projectId:value.projectId,at:Date.now()})}catch{}}};
  network.on('Network.responseReceived',async event=>{if(new URL(event.response.url).pathname!=='/workbench/events')return;try{streamed.add(event.requestId);const r=await network.send('Network.streamResourceContent',{requestId:event.requestId});if(r.bufferedData)consume(event.requestId,r.bufferedData)}catch(error){c.report.sseObservationError=String(error)}});
  network.on('Network.dataReceived',event=>{if(streamed.has(event.requestId)&&event.data)consume(event.requestId,event.data)});
  c.report.pageErrors=[];c.report.rpc=[];c.report.responses=[];c.report.unexpectedWebRequests=[];
  c.web.on('pageerror',e=>c.report.pageErrors.push({surface:'workbench',message:e.message}));
  c.web.on('request',request=>{
    const url=new URL(request.url());
    if(/^https?:$/.test(url.protocol)&&![c.launch.frontendOrigin,c.launch.backendOrigin,c.launch.replayOrigin].includes(url.origin))c.report.unexpectedWebRequests.push({url:request.url(),type:request.resourceType()});
    if(url.pathname==='/workbench/rpc')try{const q=JSON.parse(request.postData());c.report.rpc.push({method:q.method,at:Date.now(),...(['webReplayBundle','webReplaySelection'].includes(q.method)?{replayId:q.body.replayId,generation:q.body.generation,position:q.body.position,nodeId:q.body.nodeId}:{})})}catch{}
  });
  c.web.on('response',response=>{if(new URL(response.url()).pathname.startsWith('/workbench/')){let method;try{method=JSON.parse(response.request().postData()).method}catch{}c.report.responses.push({path:new URL(response.url()).pathname,method,status:response.status()})}});
  await c.web.goto(c.launch.browserUrl);assert.equal(await c.web.$eval('meta[name="workbench-instance"]',e=>e.content),c.launch.instanceId);
}

export async function startHost({host,root,chromium,buildManifestSha256},report){
  const c={host,root,chromium,report};await fs.mkdir(root,{recursive:true});
  const launchId=randomUUID(),manifestPath=path.join(root,'launch.json');
  const args=host==='node'?[repo+'/.vite/node/node-studio.js','--dev-cooperative-input','--chromium',chromium]:[repo+'/scripts/start-workbench.mjs'];
  c.launcher=await launchWithRedactedConsole({args,cwd:repo,env:{...process.env,BES_LAUNCH_ID:launchId,BES_LAUNCH_MANIFEST_PATH:manifestPath},logPath:root+'/launcher.log',ticketPattern:host==='node'?/(?:owner|bootstrap|启动器|票据).*?([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/i:undefined});
  try{
    c.launch=await until(async()=>{
      if(c.launcher.child.exitCode!==null||c.launcher.child.signalCode!==null)throw Error('Host launcher exited before readiness');
      let launch;
      try{launch=await readJson(manifestPath)}catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return;throw error}
      return verifyOwnedLaunch(launch,{host,launchId,launcherProcessId:c.launcher.child.pid,buildManifestSha256});
    },Boolean,'owned '+host+' launch manifest',90000);
    report.identity=c.launch;report.launcherPid=c.launcher.child.pid;
    await observeBrowser(c);
    if(host==='electron'){
      const[port,endpoint]=(await fs.readFile(c.launch.dataRoot+'/DevToolsActivePort','utf8')).trim().split(/\r?\n/);
      c.eb=await pp.connect({browserWSEndpoint:`ws://127.0.0.1:${port}${endpoint}`,defaultViewport:null});
      c.ui=await c.eb.waitForTarget(t=>t.url().includes('/main_window/index.html')).then(t=>t.page());await c.ui.waitForSelector('.task-nav');
      assert.equal(c.launch.runtimeProvider,'electron');c.providerPid=c.launch.companionProcessId;
    }else{
      assert.equal(c.launch.runtimeProvider,'chromium');assertNoElectronDependency(ownedProcessTree([c.launcher.child.pid]));
      assert.deepEqual(c.launch.executionPolicy,{executionMode:'cooperative-dev-test',inputIsolation:'none',physicalInputExclusive:false,interferenceDetection:'partial',humanHandoff:'unsupported'});
      c.ui=await c.cb.newPage();report.ownerCalls=[];
      c.ui.on('pageerror',e=>report.pageErrors.push({surface:'owner',message:e.message}));
      c.ui.on('response',async response=>{if(new URL(response.url()).pathname!=='/owner/rpc')return;try{const request=JSON.parse(response.request().postData()),call={method:request.method,status:response.status()};report.ownerCalls.push(call);if(!response.ok()){call.error=await response.json();c.lastOwnerFailure=call}if(request.method==='state'&&response.ok()){const state=await response.json();assert.equal(state.instanceId,c.launch.instanceId);c.ownerState=state}}catch(error){report.observerErrors??=[];report.observerErrors.push(String(error))}});
      await c.ui.goto(c.launch.ownerUrl);let ticket=await c.launcher.readTicket();await fill(c.ui,'启动器一次性票据',ticket);ticket='';c.launcher.clearTicket();await click(c.ui,'连接 Node 实例');await observedState(c);await hasText(c.ui,'开发／测试模式 · 人工输入不会被拦截');
    }
    if(host==='electron'){
      await click(c.ui,'连接信息');await disclose(c.ui,'如何注册 BES Skill');
      await hasText(c.ui,path.join(repo,'skills','browser-evidence-studio'));
    }
    const capability=await c.ui.$('[aria-label="宿主能力"]');assert(capability);report.hostCapabilityText=await capability.evaluate(e=>e.innerText);assert(report.hostCapabilityText.includes(host==='node'?'人工输入不被拦截':'Electron 原生工作台'));await capability.screenshot({path:root+'/host-capabilities.png'});if(host==='electron')await c.ui.keyboard.press('Escape');
    return c;
  }catch(error){await closeHost(c);throw error}
}

async function connectNodeTarget(c){
  const registered=c.ownerState.session.pages.find(p=>p.pageId===c.ownerState.session.selectedPageId);
  assert.equal(registered.provider,'chromium');assert(!('webContentsId'in registered));assert(registered.browserInstanceId);
  const tree=ownedProcessTree([c.launcher.child.pid]);assertNoElectronDependency(tree);
  assert.match(c.profileId,/^[a-zA-Z0-9_-]+$/);
  const storage=path.join(c.launch.dataRoot,'chromium-profiles',c.profileId);
  const provider=chromiumRootIn(tree,storage);
  c.providerPid=provider.pid;
  c.report.runtime={registered,storage,processTree:tree,providerPid:c.providerPid};
  const[port,endpoint]=(await fs.readFile(storage+'/DevToolsActivePort','utf8')).trim().split(/\r?\n/);
  c.runtimeBrowser=await pp.connect({browserWSEndpoint:`ws://127.0.0.1:${port}${endpoint}`,defaultViewport:null});
  c.live=await until(async()=>{for(const page of await c.runtimeBrowser.pages()){const session=await page.createCDPSession();const{targetInfo}=await session.send('Target.getTargetInfo');await session.detach();if(targetInfo.targetId===registered.targetId)return page}},Boolean,'registered Chromium target');
}

async function checkLongTab(c,fixture){
  const {ui}=c;
  await c.live.goto(fixture.url+'/long-title');
  const title=await c.live.title();
  const selector='[data-browser-toolbar] [role="tablist"]';
  // The title can arrive before navigation commits. Wait for the visible address
  // and completion of the selected page's load before sending the next command.
  await ui.waitForFunction((selector,title,url)=>
    document.querySelector(selector+' [role="tab"][aria-selected="true"]')?.textContent===title &&
    document.querySelector('[aria-label="网页地址"]')?.value===url &&
    !!document.querySelector('[data-browser-toolbar] button[aria-label="刷新"]:not(:disabled)'),
  {},selector,title,c.live.url());
  const layout=async()=>ui.evaluate((selector,title)=>{
    const row=document.querySelector(selector);
    const tab=row.querySelector('[role="tab"]'), text=tab.querySelector('span');
    const buttons=[...row.querySelectorAll('button')].filter(b=>!b.disabled);
    const rects=buttons.map(b=>b.getBoundingClientRect());
    const visible=buttons.every((b,i)=>{
      const r=rects[i], hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return r.width>0&&r.height>0&&b.contains(hit)&&r.left>=0&&r.right<=innerWidth&&
        rects.every((p,j)=>i===j||Math.min(p.right,r.right)-Math.max(p.left,r.left)<0.001||Math.min(p.bottom,r.bottom)-Math.max(p.top,r.top)<0.001);
    });
    return {bounds:rects.map(r=>[r.left,r.top,r.right,r.bottom,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.tagName]),viewport:innerWidth,width:row.clientWidth,tabs:row.querySelectorAll('[role="tab"]').length,visible,
      clipped:!!text&&text.clientWidth>0&&text.scrollWidth>text.clientWidth&&getComputedStyle(text).textOverflow==='ellipsis'&&
      getComputedStyle(text).overflow==='hidden'&&tab.title.includes(title)};
  },selector,title);
  const normal=await layout();
  assert(normal.visible&&normal.clipped,JSON.stringify(normal));
  await click(ui,'新标签');
  await ui.waitForFunction(s=>document.querySelectorAll(s+' [role="tab"]').length===2,{},selector);
  const probe=await ui.createCDPSession();
  try{
    await probe.send('Emulation.setDeviceMetricsOverride',{width:850,height:800,deviceScaleFactor:1,mobile:false});
    await ui.waitForFunction((s,w)=>document.querySelector(s).clientWidth<w,{},selector,normal.width);
    const narrow=await layout();
    assert(narrow.tabs===2&&narrow.visible&&narrow.clipped,JSON.stringify(narrow));
    c.report.tabLayout={normal,narrow};
    await hit(ui,await ui.$(selector+' [role="tab"][aria-selected="true"] + button'));
    await ui.waitForFunction(s=>document.querySelectorAll(s+' [role="tab"]').length===1,{},selector);
  }finally{
    await probe.send('Emulation.clearDeviceMetricsOverride');
    await probe.detach();
  }
}

export async function recordFixture(c,fixture){
  const{ui,report}=c;c.fixture=fixture;c.sourceUrl=fixture.url;report.fixture={url:fixture.url,label:fixture.label};
  if(c.host==='electron'){
    report.initialLayout=await ui.evaluate(()=>[innerWidth,...[...document.querySelectorAll('#workspace > [data-panel]')].map(el=>[el.clientWidth,el.style.flexGrow,getComputedStyle(el).flexGrow])]);await ui.screenshot({path:c.root+'/start.png'});await click(ui,'新建项目');await fill(ui,'项目名称','B4 同输入双宿主验收');await fill(ui,'目录简介','精确历史金额与运行时采样分离');await click(ui,'创建项目');
    await ui.waitForSelector('[aria-label="制作任务"]',{visible:true});
    assert.equal(await ui.$eval('.task-nav [aria-pressed=true]',e=>e.textContent.trim()),'制作新任务');
    assert.equal(await ui.$eval('.task-nav [aria-expanded]',e=>e.getAttribute('aria-expanded')),'false');
    assert.equal(await ui.$('.material-workbench'),null);
    await click(ui,'添加环境');await fill(ui,'环境名称','B4 无账号合成来源');await fill(ui,'登录入口',fixture.url);await click(ui,'创建登录环境');await click(ui,'打开环境');
    c.live=await c.eb.waitForTarget(t=>t.url().startsWith(fixture.url)).then(t=>t.page());await c.live.waitForSelector('#amount');
    await checkLongTab(c,fixture);
    const address=async suffix=>ui.waitForFunction(expected=>document.querySelector('[aria-label="网页地址"]')?.value===expected,{},fixture.url+suffix);
    await ui.focus('[aria-label="网页地址"]');await c.live.goto(fixture.url+'/jump');await address('/second');
    await c.live.evaluate(()=>history.pushState({},'', '#route'));await address('/second#route');
    await click(ui,'后退');await address('/second');await click(ui,'前进');await address('/second#route');
    await c.live.goto(fixture.url);await address('/');await c.live.waitForSelector('#amount');report.addressSync=true;
    await ui.waitForFunction(()=>!document.querySelector('.statusbar').textContent.includes('正在处理'));await click(ui,'开始录制');await hasText(ui,'录制讲解');await ui.waitForFunction(()=>/离线转写文件已就绪|可先录音，稍后补转/.test(document.body.innerText));
    await ui.screenshot({path:c.root+'/record.png'});await click(ui,'暂停录制');await hasText(ui,'实时 · 录制已暂停');
    await click(ui,'恢复录制');await hasText(ui,'实时 · 录制中');report.capturePauseResume=true;
    const workspace=await readJson(c.launch.dataRoot+'/workspace.json');assert.equal(workspace.projects.length,1);assert.equal(workspace.profiles.length,1);c.projectId=workspace.projects[0].id;c.profileId=workspace.profiles[0].id;report.profile=workspace.profiles[0];
  }else{
    assert.equal(c.ownerState.projects.length,0);await disclose(ui,'新建项目');await fill(ui,'项目名称','B4 同输入双宿主验收');await fill(ui,'项目说明','精确历史金额与运行时采样分离');await click(ui,'创建项目');await observedState(c,s=>s.projects.length===1);c.projectId=c.ownerState.projects[0].id;
    await fill(ui,'目标网址',fixture.url);await disclose(ui,'新建 Chromium 环境');await fill(ui,'环境名称','B4 无账号合成来源');await click(ui,'创建 Chromium 环境');await observedState(c,s=>s.profiles.length===1);c.profileId=c.ownerState.profiles[0].id;report.profile=c.ownerState.profiles[0];
    await click(ui,'开始录制并导航');await observedState(c,s=>{if(c.lastOwnerFailure?.method==='startRun')throw Error(JSON.stringify(c.lastOwnerFailure));return s.active&&s.session?.pages.some(p=>p.url===fixture.url+'/')});await connectNodeTarget(c);
  }
  c.materialRoot=path.join(c.launch.dataRoot,'projects',c.projectId,'materials');
  await c.live.waitForFunction(()=>document.querySelector('#archived-image').naturalWidth===1&&getComputedStyle(document.querySelector('.source-banner')).color==='rgb(12, 67, 89)');await delay(450);
  const session=await c.live.createCDPSession();const{targetInfo}=await session.send('Target.getTargetInfo');await session.detach();report.liveTarget=targetInfo;report.documentToken=await c.live.evaluate(()=>window.b4ReadDocumentToken());
  await click(c.live,'更新金额到 13.00');await c.live.waitForFunction(()=>document.querySelector('#amount').textContent==='13.00');await delay(650);
  await click(c.live,'更新金额到 14.00');await c.live.waitForFunction(()=>document.querySelector('#amount').textContent==='14.00');await delay(250);
  await click(c.live,'加载已知缺失资源');await c.live.waitForSelector('#known-missing');await delay(300);
  await click(ui,c.host==='node'?'停止录制并封存':'结束并封存');if(c.host==='node')await observedState(c,s=>!s.active&&s.session);
  else await hasText(ui,'示范已封存');
  const runs=await fs.readdir(c.launch.dataRoot+'/runs');assert.equal(runs.length,1);c.recordingId=runs[0];c.runRoot=c.launch.dataRoot+'/runs/'+c.recordingId;
  const manifest=await until(()=>readJson(c.runRoot+'/manifest.json'),m=>m.status==='sealed','sealed original');assert.equal(manifest.projectId,c.projectId);assert.equal(manifest.profileId,c.profileId);assert.equal(!!manifest.versions.electron,c.host==='electron');
  if(c.host==='electron'){
    const refs=await fs.readdir(path.join(c.runRoot,'resources'));
    let longInlineImages=0;
    for(const name of refs){
      const ref=await readJson(path.join(c.runRoot,'resources',name));
      if(ref.status==='captured'&&ref.originalUrl?.value?.startsWith('data:image/png;base64,')&&ref.originalUrl.value.length>16384)longInlineImages++;
    }
    assert(longInlineImages>0,'expected a sealed long inline image');
    report.longInlineImages=longInlineImages;
    // Read via the client-issued authorization before any preview or material publication.
    assert.equal(await ui.$eval('[aria-label="制作任务"] .task-source code',e=>e.textContent.trim()),c.recordingId);
    await click(ui,'交给 Agent');
    await ui.waitForSelector('[aria-label="示范只读授权"]',{visible:true});
    assert(await ui.$eval('[aria-label="示范只读授权"]', (e,id)=>e.innerText.includes(id),c.recordingId));
    assert.equal(await ui.$('.task-capabilities'),null,'Tutorial handoff exposes no browser or execution grants');
    await click(ui,'授权 Agent 读取最近一次已封存示范');
    await hasText(ui,'tutorial-read');
    const connection=path.join(c.launch.dataRoot,'connection','agent-connection.json');
    const agentOutput=path.join(c.root,'agent-tutorial.json');
    const agentRead=out=>promisify(execFile)(process.execPath,[path.join(repo,'skills/browser-evidence-studio/scripts/tutorial.mjs'),
      '--connection',connection,'--project',c.projectId,'--run',c.recordingId,'--output',out],{windowsHide:true});
    await agentRead(agentOutput);
    const agentTutorial=await readJson(agentOutput);
    assert.equal(agentTutorial.runId,c.recordingId);
    await click(ui,'撤销此授权');
    await ui.waitForFunction(()=>![...document.querySelectorAll('.task-grant button')].some(b=>b.textContent==='撤销此授权'));
    const denied=path.join(c.root,'revoked-tutorial.json');
    await assert.rejects(agentRead(denied));
    await assert.rejects(fs.access(denied),{code:'ENOENT'});
    await ui.click('[aria-label="返回工作台"]');
    await ui.waitForSelector('[aria-label="返回工作台"]',{hidden:true});
    await ui.screenshot({path:c.root+'/sealed.png'});await click(ui,'导出示范教程');
    await ui.waitForFunction(id=>document.querySelector('.tutorial-editor')?.innerText.includes(id),{},c.recordingId);
    await click(ui,'补转未完成的讲解');await hasText(ui,'未找到已保存的讲解片段');await click(ui,'预览教程');
    await hasText(ui,'下载已预览的教程 JSON');await ui.waitForSelector('.tutorial-output pre',{visible:true});
    const folder=path.join(c.root,'tutorial-download');await fs.mkdir(folder);
    const devtools=await ui.createCDPSession();
    try{
      await devtools.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
      await click(ui,'下载已预览的教程 JSON');
      const tutorial=await until(()=>readJson(path.join(folder,'tutorial-'+c.recordingId+'.json')).catch(()=>null),v=>!!v,'downloaded tutorial');
      assert.equal(tutorial.runId,c.recordingId);assert.equal(tutorial.schema,'bes-tutorial/1');
      assert(tutorial.steps.some(step=>step.kind==='点击'&&step.label.includes('13.00')));
      assert(tutorial.steps.some(step=>step.kind==='请求'));
      assert.equal(tutorial.transcriptIncluded,true);
      assert.deepEqual(agentTutorial,tutorial);
      report.tutorial={steps:tutorial.steps.length,agentBeforePreview:true,identical:true,revoked:true};
    }finally{await devtools.send('Browser.setDownloadBehavior',{behavior:'default'});await devtools.detach();}
    const originalWidth=await ui.evaluate(()=>innerWidth);
    const metrics=await ui.createCDPSession();
    try{
      for(const width of [0,680]){
        if(width)await metrics.send('Emulation.setDeviceMetricsOverride',{width,height:620,deviceScaleFactor:0,mobile:false});
        await ui.waitForFunction(n=>{
          const editor=document.querySelector('.tutorial-editor'),output=document.querySelector('.tutorial-output'),options=document.querySelector('.tutorial-options');
          return editor && output && options && (!n || (innerWidth===n&&output.getBoundingClientRect().top>=options.getBoundingClientRect().bottom)) &&
            editor.scrollWidth<=editor.clientWidth+1 && output.scrollWidth<=output.clientWidth+1;
        },{},width);
        await ui.screenshot({path:c.root+(width?'/preview-narrow.png':'/preview.png')});
      }
    }finally{
      await metrics.send('Emulation.clearDeviceMetricsOverride');
      await metrics.detach();
      await ui.waitForFunction(w=>innerWidth===w && document.querySelector(".tutorial-output").getBoundingClientRect().left>document.querySelector(".tutorial-options").getBoundingClientRect().left,{},originalWidth);
      await ui.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    }
    await ui.keyboard.press('Escape');
    await ui.waitForSelector('[aria-label="返回工作台"]',{hidden:true});
    await click(ui,'审阅并登记脚本');
    await ui.waitForSelector('[aria-label="日常运行"]',{visible:true});
    assert.equal(await ui.$eval('.task-nav [aria-pressed=true]',e=>e.textContent.trim()),'运行已有任务');
    assert.equal(await ui.$('.material-workbench'),null);
    report.tutorial.handoffFromSealedRecording=true;
  }
  c.source=await recordingFacts(c.runRoot);assert(c.source.metadata?.metadataComplete);report.source={recordingId:c.recordingId,projectId:c.projectId,baseline:c.source.baseline,thirteen:c.source.thirteen,fourteen:c.source.fourteen,missing:c.source.missing,nodeId:c.source.sourceNodeId,frameId:c.source.metadata.frameId,mirrorScopeId:c.source.metadata.mirrorScopeId,manifest};
  report.sourceHashes=await originalHashes(c.runRoot);await c.live.screenshot({path:c.root+'/actual-source.png'});await fixture.close();c.fixture=undefined;report.sourceServerClosedAt=new Date().toISOString();report.sourceRequests=fixture.requests;
  if(c.host==='electron')await click(ui,'浏览器配对');
}

export async function pair(c,{readResults=false}={}){
  const node=c.host==='node';
  if(!node)await select(c.ui,'配对权限范围','project-replay');
  const selector=node?'[aria-label="工作台一次性票据"]':'code[aria-label="一次性票据"]';
  const readTicket=()=>c.ui.evaluate(selector=>{
    const element=document.querySelector(selector);
    return element?.value??element?.textContent??'';
  },selector);
  let previous=await readTicket();
  await click(c.ui,node?'生成工作台配对票据':'生成一次性配对票据');
  let ticket=await until(readTicket,t=>t!==previous&&/^[A-Za-z0-9_-]{43}$/.test(t),'new pairing ticket displayed');
  previous='';
  assert(/^[A-Za-z0-9_-]{43}$/.test(ticket));await fill(c.web,'一次性配对票据',ticket);ticket='';await click(c.web,'连接合成项目');await hasText(c.web,'已连接');const capability=await c.web.$('[aria-label="宿主能力"]');assert(capability);c.report.browserCapabilityText=await capability.evaluate(e=>e.innerText);assert(c.report.browserCapabilityText.includes('当前网页不嵌入实时浏览器'));assert(c.report.browserCapabilityText.includes(c.host==='node'?'Node · 独立 Chromium':'Electron 伴随服务'));if(readResults)return;
  await capability.screenshot({path:c.root+'/browser-capabilities.png'});
  // Drive the paired metadata form through the real transport on both hosts.
  // Keep the source fixture's original name after proving durable readback.
  const originalName=await until(()=>c.web.evaluate(()=>document.querySelector('[aria-label="项目名称"]')?.value),Boolean,'paired project name loaded'), renamed=originalName+' · 浏览器输入核对';
  await fill(c.web,'项目名称',renamed);await click(c.web,'保存项目修改');await hasText(c.web,'项目名称和简介已保存。');
  const changed=await until(async()=>(await readJson(c.launch.dataRoot+'/workspace.json')).projects.find(p=>p.id===c.projectId),p=>p?.name===renamed,'paired UI metadata persisted');
  await fill(c.web,'项目名称',originalName);await click(c.web,'保存项目修改');
  const restored=await until(async()=>(await readJson(c.launch.dataRoot+'/workspace.json')).projects.find(p=>p.id===c.projectId),p=>p?.name===originalName&&p.revision>changed.revision,'paired UI metadata original name restored');
  c.report.browserMetadataReadback={projectId:c.projectId,renamed,restored:restored.name,revisions:[changed.revision,restored.revision],uiOnlyWrites:true};
}

export async function closeHost(c){
  await c.runtimeBrowser?.disconnect();
  // SIGTERM forcibly terminates a Node process on Windows. Let the owned
  // runtime drain the provider and release both leases through normal exit.
  const child=c.launcher?.child;
  if(child?.exitCode===null&&child.signalCode===null){
    if(c.host==='node'){
      if(c.ownerState&&c.ui&&!c.ui.isClosed()){
        try {
          await click(c.ui,'退出此后端');
          await until(()=>c.report.ownerCalls.some(call=>call.method==='shutdown'&&call.status===200),Boolean,'owner acknowledged exit');
          c.report.shutdownRequested='owner-ui';
        }
        catch (error) { c.report.shutdownError=String(error); }
      }
    }else if(c.ui&&!c.ui.isClosed()){
      try { await c.ui.close(); c.report.shutdownRequested='electron-window'; }
      catch(error){ c.report.shutdownError=String(error); }
    }
    if(!c.report.shutdownRequested&&child.stdin.writable)child.stdin.end('exit\n');
  }
  await c.cb?.close().catch(()=>{});
  await c.eb?.disconnect();
  if(c.launcher){
    let deadline;
    try {
      const result=await Promise.race([c.launcher.done,new Promise(resolve=>{deadline=setTimeout(()=>resolve({timeout:true}),25000)})]);
      c.report.cleanup={launcherPid:c.launcher.child.pid,result,providerPid:c.providerPid,providerAlive:c.providerPid?isAlive(c.providerPid):undefined};
    } finally { clearTimeout(deadline); await c.launcher.closeLog(); }
  }
  await c.fixture?.close();
}
