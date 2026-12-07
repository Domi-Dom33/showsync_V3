const express=require('express');const path=require('path');const app=express();const PORT=3000;
app.use(express.json());
const PUBLIC_DIR=path.join(__dirname,'..','public');
let state={show:"SHOWSYNC",sections:["Introduction","Présentation","Live","Questions","Outro"],section:"Introduction",index:0,total:5,playing:false,auto:false,top:false,topAt:null,elapsedBase:0,startedAt:null,updatedAt:Date.now(),tops:[{id:1,title:"Introduction",time:"20:00",poste:"Régie",standby:false},{id:2,title:"Présentation",time:"20:05",poste:"Éclairage",standby:false},{id:3,title:"Live",time:"20:20",poste:"Pyro",standby:false},{id:4,title:"Questions",time:"20:45",poste:"Scène-Son",standby:false},{id:5,title:"Outro",time:"21:00",poste:"Coordination",standby:false}],standby:{Régie:false,Éclairage:false,Pyro:false,"Scène-Son":false,Coordination:false}};
app.get('/api/state',(req,res)=>res.json({state,serverTime:Date.now(),clients:0}));
app.post('/api/state',(req,res)=>{Object.assign(state,req.body||{});state.updatedAt=Date.now();res.json({state});});
app.get(['/', '/chef','/operateur'],(req,res)=>res.sendFile(path.join(PUBLIC_DIR,'index.html')));
app.use(express.static(PUBLIC_DIR));
app.listen(3000,'127.0.0.1',()=>console.log('ShowSync on 3000'));
