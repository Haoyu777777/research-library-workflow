// The plugin build, source archive and release assets use the same checks.
// Report filenames only. Never echo the content that triggered a rejection.
const patterns=[
  /\0/,
  /\/(?:Users|home)\/[^/\s]+\/|[A-Z]:[\\/]+Users[\\/]+|GoogleDrive-[^/\s]+@/i,
  /[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_.-]+\.[a-z]{2,}/iu,
  /-----BEGIN [A-Z ]*PRIVATE KEY|(?:github_pat_|gh[pousr]_|sk-)[a-z0-9_-]{20,}/i,
  /\b(?:refresh_token|access_token|api_key)["']?\s*[:=]\s*["'][^"']{12,}/i,
  /dynamic[_]agent_client|chatgpt-host\.json|refresh[T]oken|Library records\/|research-library-[a-z-]+\/naming-journal\.json/i,
];
function checkPublic(files){
  for(const [name,text] of Object.entries(files)){
    if(typeof text!=='string'||patterns.some(rule=>rule.test(text)))
      throw Error('Check for private or binary content in '+name);
  }
}
if(require.main===module){
  const files=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  try{checkPublic(files);}
  catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports=checkPublic;
