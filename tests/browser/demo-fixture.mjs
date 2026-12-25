// RX_CONTEST=1 enables the optional review tools. No persistent data.
import express from '../../server/node_modules/express/index.js';
import {resolve} from 'node:path';

const web = resolve(import.meta.dirname, '../../web');
const app = express();
const enabled = process.env.RX_CONTEST === '1';
const size = {width:760, height:764};
function makeCase(index, grade, counts, reviewed=false) {
  const classes = ['MA','HE','EX','SE','IRMA','NV'].map((key,k)=>{
    const count = counts[key] || 0;
    const polygons = Array.from({length:count},(_,i)=>{
      const angle = (i%4 + .12 + ((i*37+k*11)%71)/94)*Math.PI/2;
      const distance = 64 + (i*97+k*31)%247;
      const x = 380+Math.cos(angle)*distance, y = 382+Math.sin(angle)*distance;
      const radius = [4,8,6,9,11,21][k];
      return Array.from({length:9},(_,j)=>{
        const a = j*2*Math.PI/9, r = radius*(1+.18*Math.sin(j*4+i));
        return [Math.round(x+r*Math.cos(a)),Math.round(y+.8*r*Math.sin(a))];
      });
    });
    return {key,count,polygons,confidence:.86,state:count?'found':key==='NV' && grade===4?'not_assessed':'none'};
  });
  return {id:String(index),patientCode:'DEMO-'+(1048-index),eye:index%2?'OD':'OS',birthYear:1960+index,
    patientSex:index%2?'F':'M',createdAt:new Date(Date.UTC(2026,11,23,12-index)),imageSize:size,
    grade,status:reviewed?'REVIEWED':grade==null?'FAILED':'GRADED',agreement:reviewed?'AGREE':null,
    lesions:grade==null?null:{classes,assessed:true},reviews:[],otherEyes:0};
}
const rows = [
  makeCase(1,4,{MA:110,HE:62,EX:15,SE:6,IRMA:4,NV:2}),
  makeCase(2,4,{MA:20,HE:18,SE:4,IRMA:3,EX:5}),
  makeCase(3,3,{HE:91,MA:19}),makeCase(4,3,{HE:32,MA:12}),
  makeCase(5,2,{HE:13,MA:34,EX:10,SE:5}),makeCase(6,1,{MA:8}),
  makeCase(7,0,{},true),makeCase(8,null,{}),makeCase(9,3,{IRMA:2,HE:8}),
];
app.use(express.json());
app.get('/api/me',(_,res)=>res.json({id:'demo',fullName:'Dr. An Nguyen'}));
app.get('/api/contest/config',(_,res)=>res.json({enabled,admin:false}));
app.get('/api/model-status',(_,res)=>res.json({model:'ready'}));
app.post('/api/model/start',(_,res)=>res.json({model:'ready'}));
app.get('/api/cases',(_,res)=>res.json(rows));
let nextId=10;
app.post('/api/cases',express.raw({type:'multipart/form-data',limit:'13mb'}),async(req,res)=>{
  try {
    const data=await new Response(req.body,{headers:{'Content-Type':req.get('Content-Type')}}).formData();
    const row=makeCase(nextId++,2,{HE:8,EX:2,MA:7});
    Object.assign(row,{eye:data.get('eyePosition'),patientCode:'DEMO-'+data.get('patientCode'),
      patientSex:data.get('patientSex'),birthYear:Number(data.get('birthYear')),createdAt:new Date()});
    rows.unshift(row);
    res.json(row);
  } catch {res.sendStatus(400);}
});
app.param('id',(req,res,next,id)=>{
  req.row=rows.find(r=>r.id===id);
  if(req.row) next(); else res.sendStatus(404);
});
app.get('/api/cases/:id',(req,res)=>res.json(req.row));
app.get('/api/cases/:id/image',(_,res)=>res.sendFile(resolve(web,'public/assets/demo-fundus.jpg')));
app.post('/api/cases/:id/details',(req,res)=>{
  for(const key of ['patientCode','patientSex','birthYear']) if(key in req.body) req.row[key]=req.body[key];
  res.json(req.row);
});
app.post('/api/cases/:id/mark',(req,res)=>{
  const {agreement,correctedGrade,reason}=req.body;
  req.row.reviews.push({agreement,correctedGrade,reason,at:new Date()});
  res.json(Object.assign(req.row,{agreement,correctedGrade,reason,status:'REVIEWED'}));
});
app.delete('/api/cases/:id',(req,res)=>{
  if(req.row.status==='REVIEWED' && req.body?.confirm!=='DELETE-REVIEWED') return res.sendStatus(409);
  rows.splice(rows.indexOf(req.row),1);
  res.sendStatus(204);
});
app.post('/api/cases/:id/regrade',(req,res)=>res.json(Object.assign(req.row,{grade:0,status:'GRADED'})));
const feedback = new Map();
app.get('/api/cases/:id/feedback',(req,res)=>res.json(feedback.get(req.row.id) || []));
app.post('/api/cases/:id/feedback',(req,res)=>{
  const items = feedback.get(req.row.id) || [];
  const item = {feedback_id:String(items.length+1),status:'queued'};
  feedback.set(req.row.id,[item,...items]);
  res.json(item);
});
app.post('/api/cases/:id/feedback/:item/validate',(req,res)=>{
  const item = feedback.get(req.row.id)?.find(i=>i.feedback_id===req.params.item);
  if (!item) return res.sendStatus(404);
  item.status='validated';
  res.json(item);
});
app.post('/api/cases/:id/uncertainty',(_,res)=>res.json({
  fake_model:true, method:'Demo', model_version:'demo-v1',
  per_class:{MA:{regions:[{id:'demo',kind:'uncertain',polygon:[[310,390],[330,360],[340,390]]}]}},
}));
app.use('/api',(_,res)=>res.sendStatus(404));
app.use(express.static(resolve(web,'dist')));
app.get('*',(_,res)=>res.sendFile(resolve(web,'dist/index.html')));
app.listen(Number(process.env.RX_PORT || 4802),'127.0.0.1');
