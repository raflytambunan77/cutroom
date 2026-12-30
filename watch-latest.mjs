import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmdirSync} from 'node:fs'
const cwd=fileURLToPath(new URL('.',import.meta.url))
const repo='https://github.com/raflytambunan77/cutroom.git'
const git=(...args)=>execFileSync('git',args,{
 cwd,encoding:'utf8',timeout:45000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}
}).trim()
function clean(){
 return git('branch','--show-current')==='latest'&&!git('status','--porcelain','--untracked-files=normal')
}
function update(){
 if(resolve(git('rev-parse','--show-toplevel'))!==resolve(cwd)||
    ![repo,repo.slice(0,-4),'git@github.com:raflytambunan77/cutroom.git'].includes(git('remote','get-url','origin')))
  throw Error('Use a clone of the official Cutroom repository.')
 if(!clean())return 'Paused. Switch to latest and save local changes first.'
 const head=git('rev-parse','HEAD')
 const target=git('ls-remote','--exit-code',repo,'refs/heads/latest').split(/\s/)[0]
 if(head===target)return 'Up to date.'
 if(!/^[a-f0-9]{40}$/.test(target))throw Error('Invalid remote commit.')
 git('fetch','--no-tags','--no-recurse-submodules','--no-write-fetch-head',repo,'refs/heads/latest')
 git('merge-base','--is-ancestor',head,target)
 const {version}=JSON.parse(git('show',target+':dist/client/version.json'))
 if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Invalid version.')
 const refs=['refs/heads/latest','refs/heads/cutroom-v'+version,'refs/tags/v'+version+'^{}']
 const remote=new Map(git('ls-remote',repo,...refs).split('\n').map(s=>s.split('\t').reverse()))
 if(!refs.every(ref=>remote.get(ref)===target))throw Error('Waiting for matching release refs.')
 if(!clean()||git('rev-parse','HEAD')!==head)return 'Checkout changed. Skipping.'
 const empty=mkdtempSync(resolve(tmpdir(),'cutroom-hooks-'))
 try{
  git('-c','core.hooksPath='+empty,'merge','--ff-only','--no-autostash','--no-overwrite-ignore',target)
 }finally{rmdirSync(empty)}
 return 'Updated to Cutroom '+version+'.'
}
function check(){
 try{console.log(update())}catch(e){console.error(e.message);if(process.argv.includes('--once'))process.exitCode=1}
}
check()
if(!process.argv.includes('--once'))setInterval(check,60000)
