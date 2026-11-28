const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function run() {
  const link = {hidden:true};
  let data;
  const context = vm.createContext({
    document:{getElementById:()=>link,addEventListener(){}},
    window:{addEventListener(){},setInterval(){}},
    fetch:async () => ({ok:true,json:async () => data})
  });
  vm.runInContext(fs.readFileSync('app/src/main/assets/release-update.js','utf8'),context);
  const check = async (tag,name) => {
    data = { tag_name:tag,assets:[{name,state:'uploaded',size:123}] };
    context.watchSchoolReleases('3.9.0');
    await new Promise(resolve=>setImmediate(resolve));
  };
  await check('v3.9.0','app-release.apk');
  assert.equal(link.hidden,true);
  await check('v3.10.0','EduPulse-Founder-3.10.0.apk');
  assert.equal(link.hidden,true);
  await check('v3.10.0','app-release.apk');
  assert.equal(link.hidden,false);
  assert.equal(link.href,'https://github.com/themonotheistmw/edupulsedownload/releases/download/v3.10.0/app-release.apk');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
