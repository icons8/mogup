()=>{const s=cur.s,o=s.items[0];o.ink=0;o.logo='M';o.caption='50 ml';s.items[1].hidden=true;
const box=blankItem('boxTuck');Object.assign(box,{color:'#de7040',ink:4,logo:'M',caption:'',art:false,glass:false,gloss:32,metal:0,x:1.04,z:-1.30,y:-.33,scale:.89,height:.92,roll:0,yaw:-19,pitch:0});
s.items.push(box);Object.assign(s,{ground:'#87bcc5',floating:false,elev:8,zoom:.99,focusY:1.70});redraw()}
