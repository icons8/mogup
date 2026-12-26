if(globalThis.__starCase&&models.length===1&&models[0].name==='starPolyTest'){
 const q=globalThis.__starCase,ctx=window.__ssgpu||={};
 if(!ctx.mat){ctx.mat=engine.createMaterial(Uint8Array.from(atob(globalThis.__starData),x=>x.charCodeAt(0))).createInstance();ctx.point=entities.create();F.LightManager.Builder(F.LightManager$Type.POINT).color([1,1,1]).intensity(0).falloff(4).position([.2,2.15,-.4]).build(engine,ctx.point);scene.addEntity(ctx.point);ctx.li=lights.getInstance(ctx.point)}
 const m=ctx.mat;m.setFloat3Parameter('pigment',new T.Color(q.hex).toArray());m.setFloatParameter('scatter',q.amount);m.setFloatParameter('reach',q.reach);m.setFloatParameter('wall',q.wall);
 const rm=engine.getRenderableManager(), inst=rm.getInstance(models[0].gpu.entity);rm.setMaterialInstanceAt(inst,0,m);inst.delete();
 lights.setPosition(ctx.li,q.position);lights.setIntensity(ctx.li,q.energy)
}
