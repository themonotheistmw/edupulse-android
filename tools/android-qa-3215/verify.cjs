const fs=require('fs'),vm=require('vm'),path=require('path');
for(const dir of ['School','Founder']){
 const folder='assets/'+dir,src=fs.readFileSync(folder+'/index.html','utf8');
 let n=0;
 for(const m of src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
 const f=m[1].match(/src="([^"]+)"/);
 new vm.Script(f?fs.readFileSync(path.resolve(folder,f[1]),'utf8'):m[2]);n++;
 }
 console.log(dir,n,'valid scripts');
}
