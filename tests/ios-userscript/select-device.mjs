import fs from 'node:fs';
const input=JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const devices=Object.entries(input.devices)
 .filter(([r])=>r.includes('SimRuntime.iOS-'))
 .flatMap(([r,ds])=>ds.filter(d=>d.isAvailable && /^iPhone/.test(d.name) && d.state==='Shutdown').map(d=>({...d,r})));
devices.sort((a,b)=>b.r.localeCompare(a.r,undefined,{numeric:true}) || a.name.localeCompare(b.name,undefined,{numeric:true}));
if (!devices.length) throw new Error('No available shutdown iPhone simulator on the runner');
process.stdout.write(devices[0].udid);
