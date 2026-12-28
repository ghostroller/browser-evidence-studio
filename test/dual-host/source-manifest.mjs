import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileTreeHashes} from './source-evidence.mjs';
import {fileURLToPath} from 'node:url';
import {verifyBuildManifest} from '../../scripts/toolchain-state.mjs';

export const repo=fileURLToPath(new URL('../../',import.meta.url)).replace(/[\\/]$/,'');
export async function verifyAcceptanceBuilds(host){
  const manifests={};
  for(const target of host==='both'?['electron','node']:[host])manifests[target]=await verifyBuildManifest(repo,{target});
  return manifests;
}
export async function sourceBuildManifest(){
  const result={head:execFileSync('git',['-c','safe.directory='+repo,'rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim(),status:execFileSync('git',['-c','safe.directory='+repo,'status','--porcelain'],{cwd:repo,encoding:'utf8'}).trim(),files:{}};
  for(const dir of ['src','test','scripts','.vite']){
    try{for(const[name,hash]of Object.entries(await fileTreeHashes(repo+'/'+dir)))result.files[dir+'/'+name]=hash}
    catch(error){if(error.code!=='ENOENT')throw error}
  }
  const rootFiles=(await fs.readdir(repo)).filter(f=>/^vite.*\.ts$|^vitest.*\.ts$|^package\.json$|^pnpm-(?:lock|workspace)\.yaml$|^tsconfig.*\.json$|^forge\.config\.ts$|^\.node-version$|^\.npmrc$/.test(f)).sort();
  for(const file of rootFiles)result.files[file]=createHash('sha256').update(await fs.readFile(repo+'/'+file)).digest('hex');
  return result;
}
export const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
