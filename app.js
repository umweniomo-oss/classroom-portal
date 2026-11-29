// STEP: paste your two Supabase values below
const SUPABASE_URL = 'https://loftkfkbeoismlcmcgfn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_gIPvZXEcfqBPiFB-W3wfIQ_q82qU774';

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
let me = null, signupMode = false, lastRows = [];
const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = d => d ? new Date(d).toLocaleString('en-GB', {dateStyle:'medium', timeStyle:'short'}) : 'No deadline';
const normClass = v => v.trim().toUpperCase().replace(/\s+/g, '');
function toast(m){ const t=$('#toast'); t.textContent=m; t.className='show'; setTimeout(()=>t.className='',3000); }
function loading(){ $('#view').innerHTML='<p class="muted">Loading...</p>'; }

/* ---------- AUTH ---------- */
function showAuth(){
  $('#tabs').classList.add('hidden'); $('#logout').classList.add('hidden');
  $('#view').innerHTML = `<div class="card"><h2>${signupMode?'Student sign up':'Log in'}</h2>
  ${signupMode?'<input id="fn" placeholder="Full name"><input id="cl" placeholder="Class (e.g. SSS1)">':''}
  <input id="em" type="email" placeholder="Email"><input id="pw" type="password" placeholder="Password (min 6 characters)">
  <button onclick="submitAuth()">${signupMode?'Sign up':'Log in'}</button>
  <p class="muted link" onclick="signupMode=!signupMode;showAuth()">${signupMode?'Have an account? Log in':'New student? Sign up'}</p></div>`;
}
async function submitAuth(){
  const email=$('#em').value.trim(), password=$('#pw').value;
  if(!email||!password) return toast('Enter email and password');
  let r;
  if(signupMode){
    const full_name=$('#fn').value.trim(), class_name=normClass($('#cl').value);
    if(!full_name||!class_name) return toast('Enter your name and class');
    r = await sb.auth.signUp({email, password, options:{data:{full_name, class_name}}});
    if(!r.error && !r.data.session){ toast('Account created. Confirm your email, then log in.'); signupMode=false; return showAuth(); }
  } else {
    r = await sb.auth.signInWithPassword({email, password});
  }
  if(r.error) return toast(r.error.message);
  start();
}
async function start(){
  const {data:{session}} = await sb.auth.getSession();
  if(!session) return showAuth();
  const {data, error} = await sb.from('profiles').select('*').eq('id', session.user.id).single();
  if(error||!data){ toast('Profile not found. Log in again.'); await sb.auth.signOut(); return showAuth(); }
  me = data;
  $('#logout').classList.remove('hidden'); $('#tabs').classList.remove('hidden');
  $('#tabs').innerHTML = `<button id="t-assignments" onclick="go('assignments')">Assignments</button><button id="t-results" onclick="go('results')">Results</button>`;
  go('assignments');
}
async function logout(){ await sb.auth.signOut(); me=null; signupMode=false; showAuth(); }
function go(t){
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on', b.id==='t-'+t));
  if(me.role==='teacher') (t==='assignments'?tAssignments:tResults)();
  else (t==='assignments'?sAssignments:sResults)();
}

/* ---------- STUDENT ---------- */
async function sAssignments(){
  loading();
  const [a,s] = await Promise.all([
    sb.from('assignments').select('*').order('created_at',{ascending:false}),
    sb.from('submissions').select('*').eq('student_id', me.id)
  ]);
  if(a.error||s.error) return toast((a.error||s.error).message);
  const mine = Object.fromEntries(s.data.map(x=>[x.assignment_id,x]));
  const list = a.data.filter(x=>!x.class_name || x.class_name===me.class_name);
  $('#view').innerHTML = '<h2>Assignments</h2>' + (list.map(x=>{
    const sub=mine[x.id];
    const st = sub ? (sub.score!=null ? `Graded: ${sub.score}/100` : 'Submitted') : (x.is_open ? 'Not submitted' : 'Closed');
    return `<div class="card tap" onclick="sDetail('${x.id}')"><b>${esc(x.title)}</b><span class="tag">${esc(x.subject)}</span><p class="muted">Deadline: ${fmt(x.deadline)}</p><p>${st}</p></div>`;
  }).join('') || '<p class="muted">No assignments yet.</p>');
}
async function sDetail(id){
  loading();
  const {data:x, error} = await sb.from('assignments').select('*').eq('id',id).single();
  if(error) return toast(error.message);
  const {data:sub} = await sb.from('submissions').select('*').eq('assignment_id',id).eq('student_id',me.id).maybeSingle();
  const late = x.deadline && new Date(x.deadline) < new Date();
  let box;
  if(sub) box = `<p>Submitted: ${fmt(sub.submitted_at)}</p>` + (sub.score!=null ? `<p><b>Score: ${sub.score}/100</b></p><p>Remark: ${esc(sub.remark||'-')}</p>` : '<p class="muted">Waiting for your teacher to grade.</p>');
  else if(!x.is_open || late) box = '<p class="muted">Submission is closed.</p>';
  else box = `<input type="file" id="file"><button onclick="submitWork('${id}')">Submit work</button>`;
  $('#view').innerHTML = `<button class="ghost" onclick="go('assignments')">Back</button><div class="card"><h2>${esc(x.title)}</h2><span class="tag">${esc(x.subject)}</span><p>${esc(x.instructions||'')}</p><p class="muted">Deadline: ${fmt(x.deadline)}</p>${box}</div>`;
}
async function submitWork(id){
  const f = $('#file').files[0];
  if(!f) return toast('Choose a file first');
  if(f.size > 10*1024*1024) return toast('File must be under 10MB');
  const path = `${me.id}/${id}-${Date.now()}-${f.name.replace(/[^\w.-]/g,'_')}`;
  toast('Uploading...');
  const up = await sb.storage.from('submissions').upload(path, f);
  if(up.error) return toast(up.error.message);
  const ins = await sb.from('submissions').insert({assignment_id:id, student_id:me.id, file_path:path});
  if(ins.error){ await sb.storage.from('submissions').remove([path]); return toast(ins.error.message); }
  toast('Submitted'); sDetail(id);
}
async function sResults(){
  loading();
  const {data, error} = await sb.from('submissions').select('*, assignments(title,subject)').eq('student_id', me.id).order('submitted_at',{ascending:false});
  if(error) return toast(error.message);
  const rows = data.filter(x=>x.score!=null);
  $('#view').innerHTML = '<h2>My Results</h2>' + ['Mathematics','Physics'].map(sub=>{
    const r = rows.filter(x=>x.assignments.subject===sub);
    return `<h3>${sub}</h3>` + (r.map(x=>`<div class="card"><b>${esc(x.assignments.title)}</b><p>Score: ${x.score}/100</p><p class="muted">${esc(x.remark||'')}</p></div>`).join('') || '<p class="muted">No graded work yet.</p>');
  }).join('');
}

/* ---------- TEACHER ---------- */
async function tAssignments(){
  loading();
  const {data, error} = await sb.from('assignments').select('*, submissions(count)').order('created_at',{ascending:false});
  if(error) return toast(error.message);
  $('#view').innerHTML = `<div class="card"><h2>New assignment</h2>
    <input id="at" placeholder="Title"><select id="as"><option>Mathematics</option><option>Physics</option></select>
    <input id="ac" placeholder="Class (e.g. SSS1). Leave empty for all classes">
    <textarea id="ai" placeholder="Instructions"></textarea>
    <label class="muted">Deadline (optional)</label><input id="ad" type="datetime-local">
    <button onclick="addAssignment()">Post assignment</button></div><h2>Assignments</h2>` +
    (data.map(x=>`<div class="card tap" onclick="tSubs('${x.id}')"><b>${esc(x.title)}</b><span class="tag">${esc(x.subject)}</span>
      <p class="muted">${esc(x.class_name||'All classes')} | ${fmt(x.deadline)}</p><p>${x.submissions[0].count} submitted | ${x.is_open?'Open':'Closed'}</p></div>`).join('') || '<p class="muted">No assignments yet.</p>');
}
async function addAssignment(){
  const title = $('#at').value.trim();
  if(!title) return toast('Enter a title');
  const d = $('#ad').value;
  const {error} = await sb.from('assignments').insert({
    title, subject:$('#as').value, class_name:normClass($('#ac').value)||null,
    instructions:$('#ai').value.trim(), deadline:d?new Date(d).toISOString():null
  });
  if(error) return toast(error.message);
  toast('Posted'); tAssignments();
}
async function tSubs(id){
  loading();
  const {data:a, error} = await sb.from('assignments').select('*').eq('id',id).single();
  if(error) return toast(error.message);
  let q = sb.from('profiles').select('id,full_name,class_name').eq('role','student').order('full_name');
  if(a.class_name) q = q.eq('class_name', a.class_name);
  const [st, sub] = await Promise.all([q, sb.from('submissions').select('*').eq('assignment_id',id)]);
  if(st.error||sub.error) return toast((st.error||sub.error).message);
  const m = Object.fromEntries(sub.data.map(x=>[x.student_id,x]));
  const done = st.data.filter(s=>m[s.id]), miss = st.data.filter(s=>!m[s.id]);
  $('#view').innerHTML = `<button class="ghost" onclick="go('assignments')">Back</button><h2>${esc(a.title)}</h2>
  <div class="row"><button class="ghost" onclick="toggleOpen('${id}',${!a.is_open})">${a.is_open?'Close submissions':'Reopen submissions'}</button><button class="danger" onclick="delAssignment('${id}')">Delete</button></div>
  <h3>Submitted (${done.length})</h3>` +
  (done.map(s=>{ const x=m[s.id]; return `<div class="card"><b>${esc(s.full_name)}</b> <span class="muted">${esc(s.class_name||'')}</span>
    <button class="ghost" onclick="download('${esc(x.file_path)}')">Download work</button>
    <input id="sc-${x.id}" type="number" min="0" max="100" placeholder="Score out of 100" value="${x.score??''}">
    <input id="rm-${x.id}" placeholder="Remark" value="${esc(x.remark||'')}">
    <button onclick="saveGrade('${x.id}')">Save grade</button></div>`; }).join('') || '<p class="muted">No submissions yet.</p>') +
  `<h3>Not submitted (${miss.length})</h3>` +
  (miss.map(s=>`<p>${esc(s.full_name)} <span class="muted">${esc(s.class_name||'')}</span></p>`).join('') || '<p class="muted">Everyone has submitted.</p>');
}
async function download(p){
  const {data, error} = await sb.storage.from('submissions').createSignedUrl(p, 120);
  if(error) return toast(error.message);
  const B = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
  if(B) B.open({url: data.signedUrl}); else window.open(data.signedUrl, '_blank');
}
async function saveGrade(sid){
  const v = $('#sc-'+sid).value, score = v===''?null:Number(v);
  if(score!==null && (isNaN(score)||score<0||score>100)) return toast('Score must be 0 to 100');
  const {error} = await sb.from('submissions').update({score, remark:$('#rm-'+sid).value.trim(), graded_at:score===null?null:new Date().toISOString()}).eq('id',sid);
  toast(error ? error.message : 'Saved');
}
async function toggleOpen(id, v){
  const {error} = await sb.from('assignments').update({is_open:v}).eq('id',id);
  if(error) return toast(error.message);
  tSubs(id);
}
async function delAssignment(id){
  if(!confirm('Delete this assignment and all its submissions?')) return;
  const {data:s} = await sb.from('submissions').select('file_path').eq('assignment_id',id);
  if(s && s.length) await sb.storage.from('submissions').remove(s.map(x=>x.file_path));
  const {error} = await sb.from('assignments').delete().eq('id',id);
  if(error) return toast(error.message);
  go('assignments');
}
async function tResults(){
  loading();
  const {data, error} = await sb.from('submissions').select('score,remark,profiles(full_name,class_name),assignments(title,subject)').not('score','is',null).order('submitted_at',{ascending:false});
  if(error) return toast(error.message);
  lastRows = data;
  $('#view').innerHTML = `<h2>Results</h2><button onclick="exportCsv()">Export CSV</button>` +
    (data.map(x=>`<div class="card"><b>${esc(x.profiles.full_name)}</b> <span class="muted">${esc(x.profiles.class_name||'')}</span>
      <p>${esc(x.assignments.subject)}: ${esc(x.assignments.title)}</p><p>Score: ${x.score}/100 <span class="muted">${esc(x.remark||'')}</span></p></div>`).join('') || '<p class="muted">No graded work yet.</p>');
}
function exportCsv(){
  const q = v => '"' + String(v ?? '').replace(/"/g,'""') + '"';
  const rows = [['Name','Class','Subject','Assignment','Score','Remark'], ...lastRows.map(x=>[x.profiles.full_name,x.profiles.class_name,x.assignments.subject,x.assignments.title,x.score,x.remark])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.map(r=>r.map(q).join(',')).join('\n')], {type:'text/csv'}));
  a.download = 'results.csv'; a.click();
}

/* ---------- START ---------- */
start();
if('serviceWorker' in navigator && !window.Capacitor) navigator.serviceWorker.register('sw.js');
