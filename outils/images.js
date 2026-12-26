// Dessine les autocollants puis photographie le modele. Usage : node images.js <dossier de travail avec three.module.js>
const {chromium}=require('playwright'),fs=require('fs'),http=require('http'),path=require('path');
(async()=>{const D=path.resolve(process.argv[2]);
 fs.copyFileSync(path.join(__dirname,'apercu.html'),path.join(D,'apercu.html'));
 fs.copyFileSync(path.join(__dirname,'../FS25_HerseRotative6m/herseRotative6m.i3d'),path.join(D,'herseRotative6m.i3d'));
 const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
 let p=await b.newPage({viewport:{width:1024,height:512}});
 await p.setContent(`<body style="margin:0;background:transparent"><canvas id=c width=1024 height=512></canvas><script>
 const x=c.getContext('2d');x.fillStyle='#fff';x.textBaseline='middle';x.font='bold 150px sans-serif';x.fillText('KUHN',30,102);
 x.fillRect(560,30,6,136);x.font='bold 96px sans-serif';x.fillText('6 m',600,104,390);
 x.save();x.beginPath();x.rect(512,256,512,256);x.clip();x.fillRect(512,256,512,256);x.fillStyle='#d8131b';
 for(let i=-4;i<8;i++){x.beginPath();x.moveTo(512+i*170,512);x.lineTo(597+i*170,512);x.lineTo(597+i*170+512,256);x.lineTo(512+i*170+512,256);x.fill();}x.restore();
 </script>`);
 await p.screenshot({path:path.join(D,'autocollants.png'),omitBackground:true});await p.close();
 const srv=http.createServer((q,r)=>{const f=path.join(D,path.basename(q.url.split('?')[0]));if(!fs.existsSync(f)){r.writeHead(404);return r.end();}
  r.writeHead(200,{'content-type':f.endsWith('js')?'text/javascript':f.endsWith('html')?'text/html':'application/octet-stream'});fs.createReadStream(f).pipe(r);}).listen(0);
 p=await b.newPage({viewport:{width:1600,height:900}});p.on('console',m=>console.log(m.text()));p.on('pageerror',e=>console.log('ERREUR',e.message));
 await p.goto(`http://localhost:${srv.address().port}/apercu.html`);await p.waitForFunction('window.pret===true');
 const photos={
  travail_arriere:[{bras:-21.3},{pos:[-4.6,2.5,-5.2],cible:[.15,.45,-.3],fov:36}],
  travail_avant:[{bras:-21.3},{pos:[4.2,2.6,5.4],cible:[0,.5,0],fov:36,soleil:[4,7,5]}],
  route:[{pli:1,bras:13},{pos:[4.4,2.6,-6],cible:[0,1.7,0],fov:38,soleil:[4,8,-6]}],
  sans_option:[{option:false,pieds:1,pli:1},{pos:[-4,2.2,5.6],cible:[0,1.6,0],fov:38,soleil:[-3,8,6]}],
  detail_relevage:[{bras:-21.3},{pos:[-2.1,1.9,-3.2],cible:[0,.75,-.6],fov:36}],
  store:[{bras:-5},{pos:[-5.6,3.5,-5.8],cible:[-.25,.45,-.2],fov:47,w:1024,h:1024,fond:null,sol:false}]};
 for(const[n,[po,v]]of Object.entries(photos)){const u=await p.evaluate(([a,c])=>{pose(a);vue(c);return document.querySelector('canvas').toDataURL('image/png')},[po,v]);
  fs.writeFileSync(path.join(D,n+'.png'),Buffer.from(u.split(',')[1],'base64'));}
 await b.close();srv.close();})();
