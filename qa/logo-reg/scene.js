()=>{
 viewQuality='eco'; setRT('simple');
 const art=surface(1200,840); art.fillStyle='#fffaf1';art.fillRect(0,0,1200,840);art.clearRect(1140,0,60,60);
 art.lineWidth=4;art.strokeStyle='#2b3941';for(let x=80;x<1200;x+=80){art.beginPath();art.moveTo(x,0);art.lineTo(x,840);art.stroke()}for(let y=80;y<840;y+=80){art.beginPath();art.moveTo(0,y);art.lineTo(1200,y);art.stroke()}
 art.fillStyle='#fffaf1';art.fillRect(120,210,960,440);art.strokeStyle='#29363d';art.lineWidth=8;art.beginPath();art.arc(350,425,140,0,2*Math.PI);art.stroke();
 art.fillStyle='#202e39';art.font='bold 68px sans-serif';art.fillText('MOGUP',560,380);art.font='26px sans-serif';art.fillText('REGISTER   01 / 08',555,425);
 for(let j=0;j<3;j++){const k=2**j;for(let x=0;x<120;x+=k*2)art.fillRect(540+j*175+x,465,k,90)}
 for(const [x,y,c] of [[75,115,'#f00085'],[1125,115,'#18b850'],[75,730,'#f06906'],[1125,730,'#143df0']]){art.fillStyle=c;art.fillRect(x-42,y-42,84,84)}
 uploads.set('qa-mark',art.canvas);window.qaMark=art.canvas.toDataURL();
 window.makeQA=(kind)=>{let s=startScene(kind,null,620,640),o=s.items[0];Object.assign(o,{art:false,caption:'',logo:'qa-mark',color:'#e5d4ae',pitch:0,yaw:0,roll:0,x:0,y:0,z:0,scale:1,height:1,backLabel:null});for(const k of extraKeys(o)){delete o[k];delete o.layers[k]}
 Object.assign(o.layers.logo,{x:0,y:576,angle:0,sx:1.45,sy:1.45});Object.assign(s,{angle:0,elev:0,zoom:1.18,px:0,py:0,floating:false,mode:'studio',ground:'#cdd6d1',bg:6});beginProject(s);draw(false,false);return kind};
 window.frameQA=([angle,seam,spin])=>{let s=cur.s,o=s.items[0];s.angle=angle;o.layers.logo.angle=spin;o.layers.logo.x=seam?984/printScale(o.kind):0;draw(false,false);let t=print(o,false);if(!models[0].gpu.tracing||models[0].gpu.preview)throw Error('no live RT');return {img:photo.toDataURL(),atlas:t.canvas.toDataURL(),size:[photo.width,photo.height],atlasSize:[t.canvas.width,t.canvas.height],scale:printScale(o.kind),glass:o.glass,uv: [o.layers.logo.x,o.layers.logo.y],p:[0,75,-75].map(x=>surfacePoint(models[0],o.layers.logo.x+x,576))}}
}
