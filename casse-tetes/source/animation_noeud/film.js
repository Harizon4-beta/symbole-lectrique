// node film.js partie total : rend une tranche d'images et l'encode
const {chromium}=require('playwright'),{spawn}=require('child_process');(async()=>{const [k,K]=process.argv.slice(2).map(Number),FPS=24,V=.85;
const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-webgl','--ignore-gpu-blocklist']});const p=await b.newPage();p.on('pageerror',e=>console.log('ERR',e.message));await p.goto('file://'+__dirname+'/film_b.html');
await p.evaluate(()=>Promise.all(['400 33px Rubik','500 30px Rubik','700 54px Rubik'].map(f=>document.fonts.load(f,'Aé’'))));
const S=await p.evaluate(()=>steps),F=[];S.forEach((d,n)=>{const c=Math.round(d/V*FPS);for(let i=0;i<c;i++)F.push([n,i/c*d])});const a=Math.floor(F.length*k/K),z=Math.floor(F.length*(k+1)/K);
const ff=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-c:v','mjpeg','-framerate',FPS,'-i','-','-c:v','libx264','-preset','veryfast','-crf','20','-threads','2','-pix_fmt','yuv420p',__dirname+`/part${k}.mp4`]);ff.stderr.on('data',d=>console.log(''+d));
const t0=Date.now(),lim=+process.env.LIM||1e9;for(let i=a;i<Math.min(z,a+lim);i++){const u=await p.evaluate(([n,t])=>shot(n,t),F[i]);if(!ff.stdin.write(Buffer.from(u.split(',')[1],'base64')))await new Promise(r=>ff.stdin.once('drain',r))}
ff.stdin.end();await new Promise(r=>ff.on('close',r));console.log('tranche',k,'images',a,z,'/',F.length,((Date.now()-t0)/1000).toFixed(1)+'s');await b.close()})()
