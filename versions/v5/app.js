const STORE_KEY = 'goose-curator-v5';
const OLD_KEYS = ['goose-curator-v1','goose-curator-v2','goose-curator-v3','goose-curator-v4'];
let state = loadState();
let charts = {};

function loadState(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if(raw) return JSON.parse(raw);
    OLD_KEYS.forEach(k=>localStorage.removeItem(k));
  }catch(e){}
  return {
    scripts: window.SEED_SCRIPTS.slice(),
    hits: window.SEED_HITS.slice(),
    insights: window.SEED_INSIGHTS.slice()
  };
}
function saveState(){ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
function nextId(arr){ return arr.length ? Math.max(...arr.map(x=>x.id))+1 : 1; }
function showToast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('hidden');
  setTimeout(()=>t.classList.add('hidden'), 2200);
}
function fmtNum(n){
  if(n==null || n===undefined || n==='') return '-';
  n = Number(n);
  if(isNaN(n)) return '-';
  if(n>=10000) return (n/10000).toFixed(1)+'万';
  return n.toLocaleString();
}

function populateSelect(id, options, defaultEmpty){
  const sel = document.getElementById(id);
  if(!sel) return;
  let html = '';
  if(defaultEmpty) html += `<option value="">${defaultEmpty}</option>`;
  if(id.startsWith('gen-')) html = sel.innerHTML;
  options.forEach(o=>{ html += `<option value="${o}">${o}</option>`; });
  sel.innerHTML = html;
}

document.querySelectorAll('.nav-item').forEach(item=>{
  item.addEventListener('click', ()=>{
    document.querySelectorAll('.nav-item').forEach(i=>i.classList.remove('active'));
    item.classList.add('active');
    const page = item.dataset.page;
    document.querySelectorAll('.page').forEach(p=>p.classList.add('hidden'));
    document.getElementById('page-'+page).classList.remove('hidden');
    if(page==='dashboard') renderDashboard();
    if(page==='scripts') renderScripts();
    if(page==='hits') renderHits();
    if(page==='analytics') renderAnalytics();
    if(page==='insights') renderInsights();
  });
});

function countByDim(arr, key){
  const m = {};
  arr.forEach(x => {
    const v = x[key];
    if(Array.isArray(v)) v.forEach(vi=>{ m[vi] = (m[vi]||0)+1; });
    else if(v) m[v] = (m[v]||0)+1;
  });
  return m;
}

function calcCompositeScore(s, allOnline){
  if(!s.uvTotal) return null;
  const maxUV = Math.max(...allOnline.map(x=>x.uvTotal||0)) || 1;
  let totalWeight = 0;
  let totalScore = 0;

  const uvScore = (s.uvTotal/maxUV)*100;
  totalScore += uvScore * 0.50;
  totalWeight += 0.50;

  if(s.skipRate != null && s.skipRate !== ''){
    const skipScore = Math.max(0, 100 - Number(s.skipRate));
    totalScore += skipScore * 0.20;
    totalWeight += 0.20;
  }
  if(s.funnelHierarchy && s.funnelHierarchy[0] && s.funnelHierarchy[1]){
    const fhScore = (s.funnelHierarchy[1]/s.funnelHierarchy[0])*100;
    totalScore += Math.min(100, fhScore) * 0.15;
    totalWeight += 0.15;
  }
  if(s.funnelChapter && s.funnelChapter[0] && s.funnelChapter[2]){
    const fcScore = (s.funnelChapter[2]/s.funnelChapter[0])*100;
    totalScore += Math.min(100, fcScore) * 0.15;
    totalWeight += 0.15;
  }
  if(totalWeight === 0) return null;
  return Math.round(totalScore / totalWeight);
}

function renderDashboard(){
  document.getElementById('kpi-total').textContent = state.scripts.length;
  const onlineScripts = state.scripts.filter(s=>s.status==='已上线');
  document.getElementById('kpi-online').textContent = onlineScripts.length;
  const totalUV = onlineScripts.reduce((a,s)=>a+(s.uvTotal||0),0);
  document.getElementById('kpi-uv').textContent = fmtNum(totalUV);
  const linked = state.scripts.filter(s=>s.linkStatus==='已联动').length;
  document.getElementById('kpi-iplink').textContent = linked;

  const dims = ['genre','knowledge','emotion','value'];
  let blueCount = 0;
  dims.forEach(d=>{
    const counts = countByDim(state.scripts, d);
    window.DIM_OPTIONS[d].forEach(opt=>{
      if((counts[opt]||0)===0) blueCount++;
    });
  });
  document.getElementById('kpi-blue').textContent = blueCount;

  drawDistChart('chart-genre', countByDim(state.scripts,'genre'), window.DIM_OPTIONS.genre, '#185FA5');
  drawDistChart('chart-knowledge', countByDim(state.scripts,'knowledge'), window.DIM_OPTIONS.knowledge, '#534AB7');
  drawDistChart('chart-emotion', countByDim(state.scripts,'emotion'), window.DIM_OPTIONS.emotion, '#BA7517');
  drawDistChart('chart-value', countByDim(state.scripts,'value'), window.DIM_OPTIONS.value, '#D4537E');

  renderRedBlue();
  renderTopRanking();
  renderIPBoard();
}

function drawDistChart(id, dataMap, allKeys, color){
  const ctx = document.getElementById(id);
  if(!ctx) return;
  if(charts[id]) charts[id].destroy();
  const data = allKeys.map(k => dataMap[k] || 0);
  charts[id] = new Chart(ctx, {
    type:'bar',
    data:{ labels:allKeys, datasets:[{ label:'剧本数', data, backgroundColor:color, borderRadius:6, maxBarThickness:32 }] },
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{display:false}, tooltip:{backgroundColor:'#1F1E1B'} },
      scales:{
        x:{ grid:{display:false}, ticks:{font:{size:11},color:'#5F5E5A',maxRotation:30,minRotation:30} },
        y:{ beginAtZero:true, ticks:{precision:0,font:{size:11},color:'#888780'}, grid:{color:'rgba(0,0,0,0.05)'} }
      }
    }
  });
  ctx.parentElement.style.height = '230px';
  ctx.style.maxHeight = '230px';
}

function renderRedBlue(){
  const dims = [
    {key:'genre',name:'题材'},
    {key:'knowledge',name:'知识点'},
    {key:'emotion',name:'情感'},
    {key:'value',name:'价值观'}
  ];
  const total = state.scripts.length || 1;
  let redItems = [], blueItems = [];
  dims.forEach(d=>{
    const counts = countByDim(state.scripts, d.key);
    window.DIM_OPTIONS[d.key].forEach(opt=>{
      const c = counts[opt] || 0;
      const ratio = c/total;
      if(ratio > 0.3) redItems.push(`${d.name}·${opt}(${(ratio*100).toFixed(0)}%)`);
      else if(c === 0) blueItems.push(`${d.name}·${opt}`);
    });
  });
  let html = '<div class="redblue-col"><h4><span class="dot red"></span>红海（占比>30%，建议避让）</h4><div class="tag-list">';
  html += redItems.map(x=>`<span class="tag red">${x}</span>`).join('') || '<span class="tag">暂无</span>';
  html += '</div></div><div class="redblue-col"><h4><span class="dot blue"></span>蓝海（空白可补）</h4><div class="tag-list">';
  html += blueItems.map(x=>`<span class="tag blue">${x}</span>`).join('') || '<span class="tag">暂无</span>';
  html += '</div></div>';
  document.getElementById('redblue-container').innerHTML = html;
}

function renderTopRanking(){
  const onlineScripts = state.scripts.filter(s=>s.status==='已上线' && s.uvTotal);
  const ranked = onlineScripts.slice().sort((a,b)=>b.uvTotal-a.uvTotal).slice(0,5);
  const wrap = document.getElementById('topRanking');
  wrap.innerHTML = ranked.map((s,i)=>{
    const score = calcCompositeScore(s, onlineScripts);
    return `
      <div class="rank-row">
        <div class="rank-num">${i+1}</div>
        <div>
          <div class="rank-name">《${s.name}》</div>
          <div class="rank-name-sub">${s.genre} · ${s.knowledge} · ${(s.ips||[]).filter(x=>x!=='原创无IP').join('、')||'原创'}</div>
        </div>
        <div class="rank-stat"><b>${fmtNum(s.uvTotal)}</b>累计UV</div>
        <div class="rank-stat"><b>${fmtNum(s.uvHQHM)}</b>高华小</div>
        <div class="rank-stat"><b>${fmtNum(s.uvRtos)}</b>Rtos</div>
        <div class="rank-score">${score!=null?score:'-'}</div>
      </div>
    `;
  }).join('') || '<div style="color:var(--text-3);padding:30px;text-align:center">还没有上线剧本数据</div>';
}

function renderIPBoard(){
  const total = state.scripts.length || 1;
  const linked = state.scripts.filter(s=>s.linkStatus==='已联动');
  const planning = state.scripts.filter(s=>s.linkStatus==='规划中');
  const eval_ = state.scripts.filter(s=>s.linkStatus==='待评估');
  const no = state.scripts.filter(s=>s.linkStatus==='未联动' || !s.linkStatus);
  const linkedIPs = [...new Set(linked.flatMap(s=>(s.ips||[]).filter(x=>x!=='原创无IP')))];

  const wrap = document.getElementById('ipBoard');
  wrap.innerHTML = `
    <div class="ip-stat">
      <div class="ip-stat-label">已联动</div>
      <div class="ip-stat-num linked">${linked.length}</div>
      <div class="ip-stat-detail">${linkedIPs.join('、')||'-'}</div>
    </div>
    <div class="ip-stat">
      <div class="ip-stat-label">规划中</div>
      <div class="ip-stat-num planning">${planning.length}</div>
      <div class="ip-stat-detail">${planning.map(s=>'《'+s.name+'》').join('、')||'-'}</div>
    </div>
    <div class="ip-stat">
      <div class="ip-stat-label">待评估</div>
      <div class="ip-stat-num eval">${eval_.length}</div>
      <div class="ip-stat-detail">${eval_.map(s=>'《'+s.name+'》').slice(0,3).join('、')||'-'}</div>
    </div>
    <div class="ip-stat">
      <div class="ip-stat-label">联动率</div>
      <div class="ip-stat-num linked">${((linked.length/total)*100).toFixed(0)}%</div>
      <div class="ip-stat-detail">${linked.length}/${total} 部已联动</div>
    </div>
  `;
}

function renderScripts(){
  const fg = document.getElementById('filterGenre');
  if(fg.children.length<=1){
    window.DIM_OPTIONS.genre.forEach(g=>{ const o=document.createElement('option');o.value=g;o.textContent=g;fg.appendChild(o); });
  }
  const fk = document.getElementById('filterKnowledge');
  if(fk.children.length<=1){
    window.DIM_OPTIONS.knowledge.forEach(g=>{ const o=document.createElement('option');o.value=g;o.textContent=g;fk.appendChild(o); });
  }
  const fl = document.getElementById('filterIPLink');
  if(fl.children.length<=1){
    window.LINK_STATUS.forEach(g=>{ const o=document.createElement('option');o.value=g;o.textContent=g;fl.appendChild(o); });
  }
  const q = (document.getElementById('searchInput').value||'').toLowerCase();
  const fs = document.getElementById('filterStatus').value;
  const fgv = document.getElementById('filterGenre').value;
  const fkv = document.getElementById('filterKnowledge').value;
  const flv = document.getElementById('filterIPLink').value;

  const onlineScripts = state.scripts.filter(s=>s.status==='已上线' && s.uvTotal);
  const list = state.scripts.filter(s=>{
    if(fs && s.status!==fs) return false;
    if(fgv && s.genre!==fgv) return false;
    if(fkv && s.knowledge!==fkv) return false;
    if(flv && s.linkStatus!==flv) return false;
    if(q && !(s.name.toLowerCase().includes(q) || (s.summary||'').toLowerCase().includes(q))) return false;
    return true;
  });
  document.getElementById('resultCount').textContent = `共 ${list.length} 部`;

  document.getElementById('scriptList').innerHTML = list.map(s=>{
    const score = calcCompositeScore(s, onlineScripts);
    const tier = score==null?'':score>=75?'tier-A':score>=60?'tier-B':score>=45?'tier-C':'tier-D';
    const ipBadge = s.linkStatus==='已联动' ? '<span class="ip-badge linked">已联动</span>' :
                    s.linkStatus==='规划中' ? '<span class="ip-badge planning">规划中</span>' :
                    s.linkStatus==='待评估' ? '<span class="ip-badge eval">待评估</span>' : '';
    return `
      <div class="script-card" onclick="openScriptModal(${s.id})">
        <div class="script-status status-${s.status}">${s.status}</div>
        <div class="script-name">《${s.name}》${s.level==='S级'?'<span class="level-S">★S</span>':s.level==='A级'?'<span class="level-A">★A</span>':''}</div>
        <div class="script-summary">${s.summary||'暂无梗概'}</div>
        <div class="script-tags">
          <span class="tag tag-genre">${s.genre||'-'}</span>
          <span class="tag tag-value">${s.value||'-'}</span>
          ${(s.emotion||[]).map(e=>`<span class="tag tag-emotion">${e}</span>`).join('')}
          <span class="tag tag-sport">${s.knowledge||'-'}</span>
          ${(s.ips||[]).filter(x=>x!=='原创无IP').map(ip=>`<span class="tag tag-ip">${ip}</span>`).join('')}
          ${ipBadge}
        </div>
        ${s.uvTotal?`<div class="card-data-row"><span>累计UV ${fmtNum(s.uvTotal)}${s.skipRate?' · 跳过率 '+s.skipRate+'%':''}</span><span class="${tier}" style="font-weight:500">综合分 ${score}</span></div>`:''}
      </div>
    `;
  }).join('') || '<div style="color:var(--text-3);padding:40px;text-align:center;grid-column:1/-1">暂无剧本</div>';
}

['searchInput','filterStatus','filterGenre','filterKnowledge','filterIPLink'].forEach(id=>{
  const el = document.getElementById(id);
  if(el){ el.addEventListener('input', renderScripts); el.addEventListener('change', renderScripts); }
});

function buildCheckboxGroup(containerId, options, name){
  const wrap = document.getElementById(containerId);
  wrap.innerHTML = options.map(o=>`
    <label data-val="${o}"><input type="checkbox" name="${name}" value="${o}">${o}</label>
  `).join('');
  wrap.querySelectorAll('label').forEach(lb=>{
    lb.addEventListener('click', ()=>{
      const cb = lb.querySelector('input');
      const isChecked = !cb.checked;
      if(name==='emotion' && isChecked){
        const checkedCount = wrap.querySelectorAll('input:checked').length;
        if(checkedCount>=3){ showToast('情感基调最多选3个'); return; }
      }
      cb.checked = isChecked;
      lb.classList.toggle('checked', cb.checked);
    });
  });
}

function getCheckboxGroup(containerId){
  const wrap = document.getElementById(containerId);
  return [...wrap.querySelectorAll('input:checked')].map(c=>c.value);
}
function setCheckboxGroup(containerId, values){
  const wrap = document.getElementById(containerId);
  wrap.querySelectorAll('input').forEach(c=>{
    c.checked = (values||[]).includes(c.value);
    c.parentElement.classList.toggle('checked', c.checked);
  });
}

function openScriptModal(id){
  const m = document.getElementById('scriptModal');
  m.classList.remove('hidden');

  if(!document.getElementById('script-genre').children.length){
    populateSelect('script-genre', window.DIM_OPTIONS.genre);
    populateSelect('script-knowledge', window.DIM_OPTIONS.knowledge);
    populateSelect('script-value', window.DIM_OPTIONS.value);
    populateSelect('script-linkStatus', window.LINK_STATUS);
    buildCheckboxGroup('script-emotion-group', window.DIM_OPTIONS.emotion, 'emotion');
    buildCheckboxGroup('script-ips-group', window.IP_OPTIONS, 'ips');
  }

  const s = id ? state.scripts.find(x=>x.id===id) : null;
  document.getElementById('scriptModalTitle').textContent = id ? '编辑剧本' : '新增剧本';
  document.getElementById('script-id').value = id || '';
  document.getElementById('script-name').value = s?.name || '';
  document.getElementById('script-summary').value = s?.summary || '';
  document.getElementById('script-status').value = s?.status || '构思';
  document.getElementById('script-level').value = s?.level || '普通';
  document.getElementById('script-genre').value = s?.genre || window.DIM_OPTIONS.genre[0];
  document.getElementById('script-knowledge').value = s?.knowledge || window.DIM_OPTIONS.knowledge[0];
  document.getElementById('script-knowledgeSub').value = s?.knowledgeSub || '';
  document.getElementById('script-value').value = s?.value || window.DIM_OPTIONS.value[0];
  document.getElementById('script-linkStatus').value = s?.linkStatus || '未联动';
  setCheckboxGroup('script-emotion-group', s?.emotion || []);
  setCheckboxGroup('script-ips-group', s?.ips || ['原创无IP']);

  document.getElementById('script-uvHQHM').value = s?.uvHQHM || '';
  document.getElementById('script-uvRtos').value = s?.uvRtos || '';
  document.getElementById('script-skipRate').value = s?.skipRate || '';
  document.getElementById('script-passRate').value = s?.passRate || '';
  document.getElementById('script-onlineDate').value = s?.onlineDate || '';
  const fh = s?.funnelHierarchy || [];
  ['1','2','3','4'].forEach((n,i)=>document.getElementById('script-fh-'+n).value = fh[i]||'');
  const fc = s?.funnelChapter || [];
  ['1','2','3'].forEach((n,i)=>document.getElementById('script-fc-'+n).value = fc[i]||'');

  toggleDataFields();
  document.getElementById('script-status').onchange = toggleDataFields;
}

function toggleDataFields(){
  const status = document.getElementById('script-status').value;
  const show = status === '已上线';
  document.getElementById('dataFieldsDivider').style.display = show ? 'flex' : 'none';
  document.getElementById('dataFieldsBlock').style.display = show ? 'block' : 'none';
}

function saveScript(){
  const name = document.getElementById('script-name').value.trim();
  if(!name){ showToast('请填写剧本名'); return; }
  const emotion = getCheckboxGroup('script-emotion-group');
  if(!emotion.length){ showToast('请至少选择 1 个情感基调'); return; }
  const ips = getCheckboxGroup('script-ips-group');

  const status = document.getElementById('script-status').value;
  const data = {
    name,
    summary: document.getElementById('script-summary').value.trim(),
    status,
    level: document.getElementById('script-level').value,
    genre: document.getElementById('script-genre').value,
    knowledge: document.getElementById('script-knowledge').value,
    knowledgeSub: document.getElementById('script-knowledgeSub').value.trim(),
    emotion,
    value: document.getElementById('script-value').value,
    linkStatus: document.getElementById('script-linkStatus').value,
    ips: ips.length ? ips : ['原创无IP']
  };

  if(status === '已上线'){
    const num = id => {
      const v = document.getElementById(id).value;
      return v === '' ? null : Number(v);
    };
    data.uvHQHM = num('script-uvHQHM');
    data.uvRtos = num('script-uvRtos');
    data.uvTotal = (data.uvHQHM||0) + (data.uvRtos||0);
    if(data.uvTotal === 0) data.uvTotal = null;
    data.skipRate = num('script-skipRate');
    data.passRate = num('script-passRate');
    data.onlineDate = document.getElementById('script-onlineDate').value;
    const fh = ['script-fh-1','script-fh-2','script-fh-3','script-fh-4'].map(num);
    data.funnelHierarchy = fh.some(x=>x!=null) ? fh : null;
    const fc = ['script-fc-1','script-fc-2','script-fc-3'].map(num);
    data.funnelChapter = fc.some(x=>x!=null) ? fc : null;
  }

  const id = document.getElementById('script-id').value;
  if(id){
    const idx = state.scripts.findIndex(x=>x.id==id);
    state.scripts[idx] = {id:Number(id), ...data};
    showToast('已更新');
  } else {
    state.scripts.push({id:nextId(state.scripts), ...data});
    showToast('已添加');
  }
  saveState(); closeModal('scriptModal'); renderScripts();
}

function renderHits(){
  document.getElementById('hitList').innerHTML = state.hits.map(h=>`
    <div class="hit-card" onclick="openHitModal(${h.id})">
      <div class="hit-name">${h.name}</div>
      <div class="hit-meta">${h.genre || ''} · ${h.age || ''}</div>
      <div class="hit-row"><b>核心冲突</b>${h.conflict||'-'}</div>
      <div class="hit-row"><b>情感钩子</b>${h.hook||'-'}</div>
      <div class="hit-row"><b>价值观</b>${h.value||'-'}</div>
      <div class="hit-transfer"><b>可迁移要素：</b>${h.transfer||'-'}</div>
    </div>
  `).join('') || '<div style="color:var(--text-3);padding:40px;text-align:center;grid-column:1/-1">点击右上角新增爆款拆解</div>';
}
function openHitModal(id){
  const m = document.getElementById('hitModal');
  m.classList.remove('hidden');
  const fields = ['name','genre','age','conflict','hook','value','arc','visual','quote','reason','transfer'];
  const h = id ? state.hits.find(x=>x.id===id) : null;
  document.getElementById('hitModalTitle').textContent = id ? '编辑拆解' : '新增爆款拆解';
  document.getElementById('hit-id').value = id || '';
  fields.forEach(k=>{ document.getElementById('hit-'+k).value = h?.[k] || ''; });
}
function saveHit(){
  const name = document.getElementById('hit-name').value.trim();
  if(!name){ showToast('请填写作品名'); return; }
  const fields = ['name','genre','age','conflict','hook','value','arc','visual','quote','reason','transfer'];
  const data = {};
  fields.forEach(k=>{ data[k] = document.getElementById('hit-'+k).value.trim(); });
  const id = document.getElementById('hit-id').value;
  if(id){
    const idx = state.hits.findIndex(x=>x.id==id);
    state.hits[idx] = {id:Number(id), ...data};
    showToast('已更新');
  } else {
    state.hits.push({id:nextId(state.hits), ...data});
    showToast('已添加');
  }
  saveState(); closeModal('hitModal'); renderHits();
}

function generateProposals(){
  if(!document.getElementById('gen-genre').children.length){
    populateSelect('gen-genre', window.DIM_OPTIONS.genre);
    populateSelect('gen-knowledge', window.DIM_OPTIONS.knowledge);
    populateSelect('gen-value', window.DIM_OPTIONS.value);
    populateSelect('gen-emotion', window.DIM_OPTIONS.emotion);
    return generateProposals();
  }
  const cfg = {
    genre: document.getElementById('gen-genre').value,
    knowledge: document.getElementById('gen-knowledge').value,
    value: document.getElementById('gen-value').value,
    emotion: document.getElementById('gen-emotion').value,
    iplink: document.getElementById('gen-iplink').value,
    count: parseInt(document.getElementById('gen-count').value)
  };

  const blueOf = (key)=>{
    const counts = countByDim(state.scripts, key);
    return window.DIM_OPTIONS[key].filter(opt => (counts[opt]||0)===0);
  };
  const pickBlue = (key)=>{
    const blue = blueOf(key);
    if(blue.length) return blue[Math.floor(Math.random()*blue.length)];
    const counts = countByDim(state.scripts, key);
    const sorted = window.DIM_OPTIONS[key].slice().sort((a,b)=>(counts[a]||0)-(counts[b]||0));
    return sorted[0];
  };

  const onlineScripts = state.scripts.filter(s=>s.status==='已上线' && s.uvTotal);
  const dimAvgUV = {};
  ['genre','knowledge','emotion','value'].forEach(d=>{
    dimAvgUV[d] = {};
    window.DIM_OPTIONS[d].forEach(opt=>{
      const matches = onlineScripts.filter(s=>{
        if(d==='emotion') return (s.emotion||[]).includes(opt);
        return s[d]===opt;
      });
      if(matches.length>0){
        dimAvgUV[d][opt] = matches.reduce((a,s)=>a+s.uvTotal,0)/matches.length;
      }
    });
  });
  const topDim = (d)=>{
    const e = Object.entries(dimAvgUV[d]).sort((a,b)=>b[1]-a[1]);
    return e.slice(0,3).map(x=>x[0]);
  };

  const proposals = [];
  const usedSig = new Set();
  state.scripts.forEach(s=>usedSig.add(`${s.genre}|${s.knowledge}|${s.value}|${(s.emotion||[])[0]||''}`));

  const ipSuggestion = (genre, knowledge, value)=>{
    const map = {
      '体育竞技_篮球':'NBA2KOL2', '体育竞技_足球':'FC足球世界',
      '冒险闯关':'和平精英', '魔法奇幻':'我叫MT4',
      '科幻未来':'天天爱消除', '神话传说':'王者荣耀',
      '古风武侠':'王者荣耀'
    };
    if(genre==='体育竞技' && knowledge==='体育类'){
      return Math.random()>0.5 ? 'NBA2KOL2' : 'FC足球世界';
    }
    return map[genre] || null;
  };

  for(let i=0;i<cfg.count;i++){
    const genre = cfg.genre==='auto' ? pickBlue('genre') : cfg.genre;
    const knowledge = cfg.knowledge==='auto' ? pickBlue('knowledge') : cfg.knowledge;
    const value = cfg.value==='auto' ? pickBlue('value') : cfg.value;
    const emotion = cfg.emotion==='auto' ? pickBlue('emotion') : cfg.emotion;

    const sig = `${genre}|${knowledge}|${value}|${emotion}`;
    const collision = usedSig.has(sig);
    let collisionWith = null;
    if(collision){
      collisionWith = state.scripts.find(s => s.genre===genre && s.knowledge===knowledge && s.value===value && (s.emotion||[]).includes(emotion));
    }

    const hit = state.hits.length ? state.hits[Math.floor(Math.random()*state.hits.length)] : null;
    const ipSugg = ipSuggestion(genre, knowledge, value);

    const titleSeeds = ['神域','奇遇','梦想','传说','少年','英雄','秘境','冒险','宝藏','征途'];
    const knowledgeSeeds = {'体育类':'冠军','历史类':'风云','自然类':'秘境','人文类':'传奇','成长教育类':'之路','科技类':'未来','生活技能类':'达人'};
    const title = `《${titleSeeds[i % titleSeeds.length]}${knowledgeSeeds[knowledge]||'记'}》`;

    const summary = `${value}主题×${emotion}基调，主角在【${genre}】世界里通过【${knowledge}】知识展开成长。${hit?`借鉴《${hit.name}》的"${hit.transfer.split(/[；;]/)[0]}"`:''}${ipSugg && cfg.iplink!=='原创'?`，建议联动【${ipSugg}】放大商业价值`:''}。`;

    let score = 70;
    const reasonParts = [];
    if(blueOf('genre').includes(genre)){ score += 5; reasonParts.push('题材蓝海(+5)'); }
    if(blueOf('knowledge').includes(knowledge)){ score += 5; reasonParts.push('知识点蓝海(+5)'); }
    if(blueOf('value').includes(value)){ score += 4; reasonParts.push('价值观蓝海(+4)'); }
    if(blueOf('emotion').includes(emotion)){ score += 3; reasonParts.push('情感蓝海(+3)'); }

    const dataBoosts = [], dataWarns = [];
    [['genre',genre],['knowledge',knowledge],['emotion',emotion],['value',value]].forEach(([k,v])=>{
      if(topDim(k).includes(v)){ score += 6; dataBoosts.push(`${v}历史UV优秀`); }
    });
    if(dataBoosts.length) reasonParts.push(`数据加分 ${dataBoosts.slice(0,2).join('、')}`);

    if(collision){ score -= 15; reasonParts.push(`与《${collisionWith?.name}》四维相同(-15)`); }

    if(cfg.iplink==='必须联动' && !ipSugg){ score -= 5; reasonParts.push('未匹配腾讯IP(-5)'); }
    if(cfg.iplink==='原创' && ipSugg){ /* 不影响 */ }
    if(ipSugg) reasonParts.push(`可联动 ${ipSugg}(+)`);

    score = Math.max(50, Math.min(100, score));

    proposals.push({
      title, summary, genre, knowledge, value, emotion,
      hit: hit?.name || '',
      transfer: hit?.transfer?.split(/[；;]/)[0] || '',
      collision, collisionWith,
      score: Math.round(score),
      reason: reasonParts.join(' · '),
      dataBoosts, dataWarns,
      ipSugg
    });
    usedSig.add(sig);
  }

  proposals.sort((a,b)=>b.score-a.score);

  document.getElementById('proposalResults').innerHTML = `
    <div style="margin:20px 0 10px;font-size:13px;color:var(--text-2)">已生成 ${proposals.length} 个候选选题，按优先级排序：</div>
    ${proposals.map((p,i)=>`
      <div class="proposal-card">
        <div class="proposal-rank">${i+1}</div>
        <div class="proposal-title">${p.title}${p.dataBoosts.length?`<span class="proposal-data-tag">↑ 数据加持</span>`:''}${p.ipSugg?`<span class="proposal-data-tag">💡 ${p.ipSugg}</span>`:''}</div>
        <div class="proposal-summary">${p.summary}</div>
        <div class="proposal-tags">
          <span class="tag tag-genre">${p.genre}</span>
          <span class="tag tag-sport">${p.knowledge}</span>
          <span class="tag tag-value">${p.value}</span>
          <span class="tag tag-emotion">${p.emotion}</span>
        </div>
        <div class="proposal-grid" style="margin-top:14px">
          <div class="proposal-section">
            <h5>对标爆款</h5>
            <p>${p.hit?'《'+p.hit+'》':'-'}${p.transfer?' · '+p.transfer:''}</p>
          </div>
          <div class="proposal-section">
            <h5>建议联动IP</h5>
            <p>${p.ipSugg||'<span style="color:var(--text-3)">建议保持原创</span>'}</p>
          </div>
        </div>
        ${p.collision?`<div class="proposal-warning">⚠ 撞题预警：与现有剧本《${p.collisionWith?.name}》四维标签相同，建议调整方向</div>`:''}
        <div class="score-bar">
          <span class="score-bar-label">优先级评分</span>
          <div class="score-bar-bar"><div class="score-bar-fill" style="width:${p.score}%"></div></div>
          <span class="score-bar-num">${p.score}</span>
        </div>
        <div style="margin-top:8px;font-size:12px;color:var(--text-3)">评分依据：${p.reason}</div>
      </div>
    `).join('')}
  `;
  document.getElementById('proposalResults').scrollIntoView({behavior:'smooth',block:'start'});
}

function renderAnalytics(){
  const onlineScripts = state.scripts.filter(s=>s.status==='已上线' && s.uvTotal);
  const n = onlineScripts.length;
  document.getElementById('an-online-count').textContent = n;

  if(n===0){
    document.getElementById('an-total-uv').textContent = '-';
    document.getElementById('an-avg-uv').textContent = '-';
    document.getElementById('an-ip-rate').textContent = '-';
    document.getElementById('autoInsights').innerHTML = '<div style="color:var(--text-3);padding:20px;text-align:center">还没有已上线剧本数据</div>';
    return;
  }

  const totalUV = onlineScripts.reduce((a,s)=>a+s.uvTotal,0);
  const avgUV = totalUV/n;
  document.getElementById('an-total-uv').textContent = fmtNum(totalUV);
  document.getElementById('an-avg-uv').textContent = fmtNum(Math.round(avgUV));

  const linkedOnline = onlineScripts.filter(s=>s.linkStatus==='已联动').length;
  document.getElementById('an-ip-rate').textContent = ((linkedOnline/n)*100).toFixed(0)+'%';

  drawAnUVChart('chart-an-genre', 'genre', '#185FA5', onlineScripts);
  drawAnUVChart('chart-an-knowledge', 'knowledge', '#534AB7', onlineScripts);
  drawAnUVChart('chart-an-value', 'value', '#D4537E', onlineScripts);
  drawAnUVChart('chart-an-emotion', 'emotion', '#BA7517', onlineScripts);
  drawPlatformChart(onlineScripts);
  renderDataTable(onlineScripts);
  renderAutoInsights(onlineScripts);
}

function drawAnUVChart(id, dim, color, onlineScripts){
  const ctx = document.getElementById(id);
  if(!ctx) return;
  if(charts[id]) charts[id].destroy();
  const dimData = {};
  window.DIM_OPTIONS[dim].forEach(opt=>{
    const matches = onlineScripts.filter(s=>{
      if(dim==='emotion') return (s.emotion||[]).includes(opt);
      return s[dim]===opt;
    });
    if(matches.length){
      dimData[opt] = {
        avg: matches.reduce((a,s)=>a+s.uvTotal,0)/matches.length,
        count: matches.length
      };
    }
  });
  const entries = Object.entries(dimData).sort((a,b)=>b[1].avg-a[1].avg);
  const labels = entries.map(x=>x[0]);
  const data = entries.map(x=>Math.round(x[1].avg/10000));
  const counts = entries.map(x=>x[1].count);
  const maxV = Math.max(...data);
  charts[id] = new Chart(ctx, {
    type:'bar',
    data:{ labels, datasets:[{
      label:'平均UV(万)', data,
      backgroundColor:data.map(v=>v>=maxV*0.7?'#1D9E75':v>=maxV*0.4?color:'#BA7517'),
      borderRadius:6, maxBarThickness:32
    }] },
    options:{
      responsive:true, maintainAspectRatio:false, indexAxis:'y',
      plugins:{
        legend:{display:false},
        tooltip:{
          backgroundColor:'#1F1E1B',
          callbacks:{
            label:(c)=>`平均UV ${c.parsed.x}万（${counts[c.dataIndex]}部）`
          }
        }
      },
      scales:{
        x:{ beginAtZero:true, ticks:{font:{size:11},color:'#888780',callback:v=>v+'万'}, grid:{color:'rgba(0,0,0,0.05)'} },
        y:{ grid:{display:false}, ticks:{font:{size:11},color:'#5F5E5A'} }
      }
    }
  });
  ctx.parentElement.style.height = (Math.max(180, entries.length*36 + 40))+'px';
}

function drawPlatformChart(scripts){
  const id = 'chart-an-platform';
  const ctx = document.getElementById(id);
  if(!ctx) return;
  if(charts[id]) charts[id].destroy();
  const sorted = scripts.slice().sort((a,b)=>b.uvTotal-a.uvTotal);
  const labels = sorted.map(s=>s.name);
  const hqhm = sorted.map(s=>Math.round((s.uvHQHM||0)/10000));
  const rtos = sorted.map(s=>Math.round((s.uvRtos||0)/10000));
  charts[id] = new Chart(ctx, {
    type:'bar',
    data:{ labels, datasets:[
      {label:'高通+华为+小米', data:hqhm, backgroundColor:'#378ADD', borderRadius:4},
      {label:'小天才Rtos', data:rtos, backgroundColor:'#D85A30', borderRadius:4}
    ]},
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{position:'top',labels:{font:{size:11},color:'#5F5E5A',boxWidth:14}},
        tooltip:{backgroundColor:'#1F1E1B', callbacks:{label:c=>c.dataset.label+' '+c.parsed.y+'万'}}
      },
      scales:{
        x:{ stacked:true, grid:{display:false}, ticks:{font:{size:11},color:'#5F5E5A',maxRotation:30,minRotation:30} },
        y:{ stacked:true, beginAtZero:true, ticks:{font:{size:11},color:'#888780',callback:v=>v+'万'}, grid:{color:'rgba(0,0,0,0.05)'} }
      }
    }
  });
  ctx.parentElement.style.height = '320px';
}

function renderDataTable(scripts){
  const ranked = scripts.slice().sort((a,b)=>b.uvTotal-a.uvTotal);
  const tbody = document.getElementById('scriptDataTable').querySelector('tbody');
  tbody.innerHTML = ranked.map(s=>{
    const score = calcCompositeScore(s, scripts);
    const tier = score>=75?'tier-A':score>=60?'tier-B':score>=45?'tier-C':'tier-D';
    return `<tr>
      <td><b>《${s.name}》</b></td>
      <td>${s.genre}</td>
      <td>${s.knowledge}</td>
      <td class="num">${fmtNum(s.uvHQHM)}</td>
      <td class="num">${fmtNum(s.uvRtos)}</td>
      <td class="num"><b>${fmtNum(s.uvTotal)}</b></td>
      <td class="num">${s.skipRate?s.skipRate+'%':'-'}</td>
      <td class="num ${tier}">${score}</td>
    </tr>`;
  }).join('');
}

function renderAutoInsights(onlineScripts){
  const insights = [];
  const dims = [{k:'genre',n:'题材'},{k:'knowledge',n:'知识点'},{k:'value',n:'价值观'}];

  dims.forEach(d=>{
    const grouped = {};
    window.DIM_OPTIONS[d.k].forEach(opt=>{
      const matches = onlineScripts.filter(s=>s[d.k]===opt);
      if(matches.length>=1){
        grouped[opt] = {avg:matches.reduce((a,s)=>a+s.uvTotal,0)/matches.length, count:matches.length};
      }
    });
    const entries = Object.entries(grouped).sort((a,b)=>b[1].avg-a[1].avg);
    if(entries.length<2) return;
    const best = entries[0], worst = entries[entries.length-1];
    const diff = best[1].avg - worst[1].avg;
    if(diff > 500000){
      insights.push({
        type:'good',
        text:`<b>${d.n}</b>维度上，<b>${best[0]}</b>类剧本平均UV ${fmtNum(Math.round(best[1].avg))}（${best[1].count}部），<b>${worst[0]}</b>类仅 ${fmtNum(Math.round(worst[1].avg))}（${worst[1].count}部）。新选题应优先考虑${best[0]}方向。`
      });
    }
  });

  const sorted = onlineScripts.slice().sort((a,b)=>b.uvTotal-a.uvTotal);
  if(sorted.length>=2){
    const champ = sorted[0];
    insights.push({
      type:'good',
      text:`UV冠军是<b>《${champ.name}》</b>（${fmtNum(champ.uvTotal)}），画像「${champ.genre}+${champ.knowledge}+${champ.value}」。这是经过数据验证的稳赢公式，可作为续作或同类衍生参考。`
    });
  }

  const linked = onlineScripts.filter(s=>s.linkStatus==='已联动');
  const unlinked = onlineScripts.filter(s=>s.linkStatus!=='已联动');
  if(linked.length && unlinked.length){
    const linkedAvg = linked.reduce((a,s)=>a+s.uvTotal,0)/linked.length;
    const unlinkedAvg = unlinked.reduce((a,s)=>a+s.uvTotal,0)/unlinked.length;
    if(linkedAvg > unlinkedAvg){
      const ratio = ((linkedAvg-unlinkedAvg)/unlinkedAvg*100).toFixed(0);
      insights.push({
        type:'good',
        text:`<b>已联动腾讯IP的剧本</b>平均UV ${fmtNum(Math.round(linkedAvg))}，比未联动剧本高 <b>${ratio}%</b>。IP联动是显著的UV助推器，建议未来更多剧本考虑联动腾讯系游戏。`
      });
    }
  }

  const platformGap = onlineScripts.map(s=>{
    const total = s.uvTotal;
    const rtos = s.uvRtos || 0;
    return {name:s.name, rtosRatio: rtos/total};
  });
  const avgRtosRatio = platformGap.reduce((a,x)=>a+x.rtosRatio,0)/platformGap.length;
  if(avgRtosRatio > 0.55){
    insights.push({
      type:'warn',
      text:`已上线剧本中，平均 <b>${(avgRtosRatio*100).toFixed(0)}% UV 来自小天才Rtos</b>。Rtos 是核心战场，新剧本设计需充分考虑 Rtos 用户偏好。`
    });
  }

  const skipScripts = onlineScripts.filter(s=>s.skipRate && s.skipRate > 15);
  if(skipScripts.length){
    insights.push({
      type:'warn',
      text:`<b>${skipScripts.length}部剧本跳过率超过15%</b>（${skipScripts.slice(0,3).map(s=>'《'+s.name+'》').join('、')}）。需要复盘单关卡设计，是否存在剧情拖沓或难度突兀的问题。`
    });
  }

  const passLow = onlineScripts.filter(s=>s.passRate && s.passRate < 50);
  if(passLow.length){
    insights.push({
      type:'warn',
      text:`<b>${passLow.length}部剧本通关率低于50%</b>（${passLow.slice(0,3).map(s=>'《'+s.name+'》').join('、')}），建议降低关卡难度。`
    });
  }

  const linkedRate = (linked.length/onlineScripts.length*100).toFixed(0);
  if(linked.length){
    insights.push({
      type:'good',
      text:`已上线剧本中 <b>${linked.length}/${onlineScripts.length} 部已联动腾讯IP（${linkedRate}%）</b>，覆盖：${[...new Set(linked.flatMap(s=>(s.ips||[]).filter(x=>x!=='原创无IP')))].join('、')}。这是向上汇报的核心数据点。`
    });
  }

  if(!insights.length){
    insights.push({type:'good', text:'数据样本较少，规律需要更多样本浮现。建议为更多剧本补全数据。'});
  }

  document.getElementById('autoInsights').innerHTML = insights.map(i=>`
    <div class="insight-item">
      <span class="insight-tag ${i.type}">${i.type==='good'?'机会':'预警'}</span>
      <div class="insight-text">${i.text}</div>
    </div>
  `).join('');
}

function closeModal(id){ document.getElementById(id).classList.add('hidden'); }
document.querySelectorAll('.modal').forEach(m=>{
  m.addEventListener('click', e=>{ if(e.target===m) m.classList.add('hidden'); });
});

function exportData(){
  const blob = new Blob([JSON.stringify(state, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `goose-curator-${new Date().toISOString().slice(0,10)}.json`;
  a.click(); URL.revokeObjectURL(url);
  showToast('已导出');
}
function importData(){ document.getElementById('fileInput').click(); }
document.getElementById('fileInput').addEventListener('change', e=>{
  const f = e.target.files[0]; if(!f) return;
  const r = new FileReader();
  r.onload = ev => {
    try{
      const data = JSON.parse(ev.target.result);
      if(data.scripts && data.hits){
        state = data; saveState();
        renderDashboard(); renderScripts(); renderHits();
        showToast('导入成功');
      } else { showToast('文件格式不正确'); }
    }catch(err){ showToast('文件解析失败'); }
  };
  r.readAsText(f);
  e.target.value = '';
});

renderDashboard();

// ============= 自动四维分析引擎 =============
const KEYWORD_MAP = {
  genre: {
    "古风武侠":["古风","江湖","武林","侠客","少侠","武术","汉字","门派","古代","朝代"],
    "校园日常":["校园","学校","班级","同学","老师","上学","教室","操场","课堂"],
    "体育竞技":["足球","篮球","球赛","球场","赛事","比赛","球队","球员","联赛","冠军赛","跑酷","赛跑"],
    "历史穿越":["商朝","周朝","秦","汉","唐","宋","明朝","清朝","历史","封神","王朝","古代历史"],
    "自然探索":["森林","海洋","山","植物","动物","花朵","草丛","河流","气候","天文"],
    "魔法奇幻":["魔法","魔药","咒语","巫师","学院","法术","精灵","公主","王国","魔杖","魔幻"],
    "冒险闯关":["冒险","闯关","碎片","世界","奖杯","守护","队友","海岛","沙漠","雨林","小岛","秘境"],
    "科幻未来":["太空","宇宙","星球","机器人","AI","未来","科技","空间站","外星","机甲","赛博"],
    "神话传说":["哪吒","山海经","神兽","白猿","狌狌","封神","神仙","妖怪","精怪","传说","神话","太乙"]
  },
  knowledge: {
    "体育类":["足球","篮球","跑步","跑酷","传球","射门","投篮","运球","赛跑","球类","格斗","武术","平衡"],
    "历史类":["商朝","周朝","秦","汉","唐","宋","明","清","封神","王朝","年号","史书","古代史"],
    "自然类":["植物","动物","气候","地理","海洋","天文","宇宙","山川","花鸟","生态"],
    "人文类":["汉字","语言","文化","传统","节日","艺术","礼仪","四大发明","造纸","指南针","火药"],
    "成长教育类":["成长","习惯","勇气","害羞","自卑","自信","情绪","友情","家庭","失忆","记忆"],
    "科技类":["魔法","魔药","元素","物理","摩擦","力学","音乐","节拍","音符","旋律","钢琴","AI","机器人","编程"],
    "生活技能类":["财商","时间管理","DIY","职业","救生","厨艺","急救"]
  },
  emotion: {
    "治愈温暖":["温暖","治愈","笑","和煦","温情","柔软","平静","美好","暖心"],
    "热血燃情":["热血","燃","拼搏","奋战","斗志","怒吼","冲锋","战斗","决战","胜利"],
    "欢乐搞笑":["搞笑","哈哈","逗","趣","好玩","幽默","调皮","捣蛋","笑话"],
    "萌系可爱":["萌","可爱","软萌","糯","奶","小可爱","萌宠","卡哇伊"],
    "温情亲情":["家人","妈妈","爸爸","哥哥","姐姐","妹妹","弟弟","奶奶","爷爷","亲情","家庭"],
    "神秘悬疑":["神秘","谜","真相","谜题","失忆","隐藏","秘密","幽影","暗影","未知","谜底"]
  },
  value: {
    "友谊协作":["朋友","队友","小队","团队","并肩","同伴","伙伴","合作","协作","信任"],
    "勇气突破":["勇气","勇敢","面对","冲锋","挑战","突破","直面","无畏"],
    "成长励志":["成长","蜕变","励志","奋斗","进步","坚强"],
    "家庭亲情":["妈妈","爸爸","哥哥","姐姐","妹妹","弟弟","家人","家庭","亲情","守护家人"],
    "智慧创造":["智慧","聪明","创造","创新","发明","想法","点子","脑筋","解谜"],
    "坚持自律":["坚持","咬牙","不放弃","自律","训练","刻苦","汗水","努力"],
    "责任担当":["责任","担当","守护","使命","承担","保护","义务"],
    "探索求知":["探索","好奇","求知","学习","发现","调查","研究","真相","揭开"],
    "包容多元":["包容","理解","接纳","不同","多元","差异","平等"]
  }
};

const IP_KEYWORD_MAP = {
  "和平精英":["盔仔","三级头","平底锅","信号源","守护者","空投","对讲机"],
  "天天酷跑":["天天酷跑","酷跑","跑酷"],
  "天天爱消除":["天天","萌乐团","萌萌星球","旋律钢琴","消除"],
  "我叫MT4":["米特","凯蒂","小白汪","极光小镇","MT"],
  "NBA2KOL2":["篮球","NBA","2KOL","球仔","三分","投篮"],
  "FC足球世界":["FC","绿茵","世纪杯","FC笔记"],
  "王者荣耀":["王者","荣耀","峡谷","召唤师"],
  "QQ飞车":["飞车","赛道","赛车手"],
  "穿越火线":["CF","穿越火线","战场","枪战"],
  "英雄联盟手游":["LOL","英雄联盟","召唤师峡谷"],
  "元梦之星":["元梦","派对"],
  "火影忍者手游":["火影","忍者","木叶","查克拉"]
};

function analyzeText(text){
  const result = {};
  ['genre','knowledge','value'].forEach(dim=>{
    const scores = {};
    Object.entries(KEYWORD_MAP[dim]).forEach(([opt, kws])=>{
      let s = 0;
      kws.forEach(kw=>{
        const regex = new RegExp(kw, 'g');
        const matches = text.match(regex);
        if(matches) s += matches.length;
      });
      if(s>0) scores[opt] = s;
    });
    const sorted = Object.entries(scores).sort((a,b)=>b[1]-a[1]);
    result[dim] = sorted[0] ? sorted[0][0] : window.DIM_OPTIONS[dim][0];
    result[dim+'_score'] = sorted[0] ? sorted[0][1] : 0;
    result[dim+'_alts'] = sorted.slice(1,3).map(x=>x[0]);
  });
  const emoScores = {};
  Object.entries(KEYWORD_MAP.emotion).forEach(([opt, kws])=>{
    let s = 0;
    kws.forEach(kw=>{
      const regex = new RegExp(kw,'g');
      const matches = text.match(regex);
      if(matches) s += matches.length;
    });
    if(s>0) emoScores[opt] = s;
  });
  const emoSorted = Object.entries(emoScores).sort((a,b)=>b[1]-a[1]);
  result.emotion = emoSorted.slice(0,3).map(x=>x[0]);
  if(!result.emotion.length) result.emotion = ['治愈温暖'];
  result.emotion_score = emoSorted[0]?.[1] || 0;

  const subKws = KEYWORD_MAP.knowledge[result.knowledge] || [];
  const subTags = subKws.filter(kw=>text.includes(kw));
  result.knowledgeSub = subTags.slice(0,5).join('、');

  const ipScores = {};
  Object.entries(IP_KEYWORD_MAP).forEach(([ip, kws])=>{
    let s = 0;
    kws.forEach(kw=>{ if(text.includes(kw)) s++; });
    if(s>0) ipScores[ip] = s;
  });
  const ipSorted = Object.entries(ipScores).sort((a,b)=>b[1]-a[1]);
  result.suggestedIP = ipSorted[0] ? ipSorted[0][0] : null;
  result.suggestedIPAlts = ipSorted.slice(1,3).map(x=>x[0]);

  const cleaned = text.replace(/\s+/g,' ').trim();
  result.summary = cleaned.length > 80 ? cleaned.substring(0,80) + '…' : cleaned;

  const totalScore = result.genre_score + result.knowledge_score + result.value_score + result.emotion_score;
  result.confidence = totalScore >= 8 ? '高' : totalScore >= 4 ? '中' : '低';

  return result;
}

function openImportModal(){
  document.getElementById('importModal').classList.remove('hidden');
  switchImportTab('paste');
}

function switchImportTab(tab){
  document.querySelectorAll('.import-tab').forEach(t=>t.classList.toggle('active', t.dataset.tab===tab));
  document.querySelectorAll('.import-tab-panel').forEach(p=>{
    p.classList.toggle('hidden', p.id !== 'import-panel-'+tab);
  });
}

let pendingAnalysis = null;

function analyzeAndPreview(){
  const name = document.getElementById('import-paste-name').value.trim();
  const content = document.getElementById('import-paste-content').value.trim();
  if(!name || !content){ showToast('请填写剧本名和内容'); return; }
  const r = analyzeText(content);
  pendingAnalysis = {name, content, ...r};
  const wrap = document.getElementById('import-paste-result');
  wrap.classList.remove('hidden');
  wrap.innerHTML = `
    <h4>⚡ 自动分析结果 <span class="hint">置信度：<b style="color:var(--primary)">${r.confidence}</b></span></h4>
    <div class="import-tag-row">
      <span class="tag tag-genre">${r.genre}</span>
      <span class="tag tag-sport">${r.knowledge}</span>
      <span class="tag tag-value">${r.value}</span>
      ${r.emotion.map(e=>`<span class="tag tag-emotion">${e}</span>`).join('')}
    </div>
    ${r.knowledgeSub?`<div style="font-size:12px;color:var(--text-2);margin-top:6px">知识点子标签：${r.knowledgeSub}</div>`:''}
    ${r.suggestedIP?`<div style="font-size:12px;margin-top:8px;padding:8px;background:var(--purple-soft);border-radius:6px;color:var(--purple)">💡 建议联动腾讯IP：<b>${r.suggestedIP}</b>${r.suggestedIPAlts.length?`（备选：${r.suggestedIPAlts.join('、')}）`:''}</div>`:''}
    <div style="font-size:12px;color:var(--text-2);margin-top:8px">摘要：${r.summary}</div>
    <div class="import-confidence">备选题材：${r.genre_alts.join('、')||'-'} · 备选知识点：${r.knowledge_alts.join('、')||'-'} · 备选价值观：${r.value_alts.join('、')||'-'}<br>分析依据为关键词命中数，建议核对后再确认导入</div>
  `;
  document.getElementById('confirmImportBtn').classList.remove('hidden');
}

function confirmImport(){
  if(!pendingAnalysis) return;
  const r = pendingAnalysis;
  state.scripts.push({
    id: nextId(state.scripts),
    name: r.name,
    summary: r.summary,
    status: '构思',
    level: '普通',
    genre: r.genre,
    knowledge: r.knowledge,
    knowledgeSub: r.knowledgeSub,
    emotion: r.emotion,
    value: r.value,
    linkStatus: r.suggestedIP ? '待评估' : '未联动',
    ips: r.suggestedIP ? [r.suggestedIP] : ['原创无IP']
  });
  saveState();
  pendingAnalysis = null;
  document.getElementById('import-paste-name').value = '';
  document.getElementById('import-paste-content').value = '';
  document.getElementById('import-paste-result').classList.add('hidden');
  document.getElementById('confirmImportBtn').classList.add('hidden');
  closeModal('importModal');
  renderScripts(); renderDashboard();
  showToast('已导入并自动打标，可去剧本库微调');
}

function batchImport(){
  const text = document.getElementById('import-batch-content').value.trim();
  if(!text){ showToast('请输入要导入的内容'); return; }
  const lines = text.split('\n').map(x=>x.trim()).filter(Boolean);
  const results = [];
  lines.forEach((line, idx)=>{
    try{
      const cols = line.split('|').map(x=>x.trim());
      if(cols.length < 3){ results.push({ok:false,name:line.substring(0,20),msg:'列数不足'}); return; }
      const [name, summary, status, uvHQHM, uvRtos, skipRate, passRate, linkStatus, ipsStr] = cols;
      if(!name){ results.push({ok:false,name:'第'+(idx+1)+'行',msg:'剧本名为空'}); return; }

      const explicitTags = {};
      const tagRegex = /\[(\w+):([^\]]+)\]/g;
      let m;
      while((m = tagRegex.exec(summary)) !== null){
        explicitTags[m[1]] = m[2].trim();
      }
      const cleanSummary = (summary||'').replace(tagRegex,'').trim();

      const ana = analyzeText(cleanSummary || name);
      const data = {
        id: nextId(state.scripts) + idx,
        name,
        summary: cleanSummary,
        status: status || '构思',
        level: '普通',
        genre: explicitTags['题材'] || ana.genre,
        knowledge: explicitTags['知识点'] || ana.knowledge,
        knowledgeSub: ana.knowledgeSub,
        emotion: explicitTags['情感'] ? explicitTags['情感'].split('/').map(x=>x.trim()).filter(Boolean).slice(0,3) : ana.emotion,
        value: explicitTags['价值观'] || ana.value,
        linkStatus: linkStatus || '未联动',
        ips: ipsStr ? ipsStr.split('/').map(x=>x.trim()).filter(Boolean) : (ana.suggestedIP ? [ana.suggestedIP] : ['原创无IP'])
      };
      if(status==='已上线'){
        data.uvHQHM = uvHQHM ? Number(uvHQHM) : null;
        data.uvRtos = uvRtos ? Number(uvRtos) : null;
        data.uvTotal = (data.uvHQHM||0) + (data.uvRtos||0) || null;
        data.skipRate = skipRate ? Number(skipRate) : null;
        data.passRate = passRate ? Number(passRate) : null;
      }
      state.scripts.push(data);
      results.push({ok:true,name,detail:`${data.genre}+${data.knowledge}+${data.value}`});
    }catch(e){
      results.push({ok:false,name:line.substring(0,20),msg:String(e).substring(0,40)});
    }
  });

  saveState();
  const wrap = document.getElementById('import-batch-result');
  wrap.classList.remove('hidden');
  const okCount = results.filter(x=>x.ok).length;
  const failCount = results.filter(x=>!x.ok).length;
  wrap.innerHTML = `
    <h4>批量导入结果：<span style="color:var(--teal)">成功 ${okCount}</span> · <span style="color:var(--red)">失败 ${failCount}</span></h4>
    ${results.map(r=>`
      <div class="import-batch-row ${r.ok?'ok':'fail'}">
        <span><b>${r.name}</b> · ${r.ok?r.detail:r.msg}</span>
        <span>${r.ok?'✓':'✗'}</span>
      </div>
    `).join('')}
  `;
  renderScripts(); renderDashboard();
  showToast(`已导入 ${okCount} 部`);
}

function parseFiles(){
  const files = document.getElementById('import-file-input').files;
  if(!files.length){ showToast('请选择文件'); return; }
  let processed = 0;
  const results = [];
  Array.from(files).forEach(f=>{
    const reader = new FileReader();
    reader.onload = e=>{
      const content = e.target.result;
      const name = f.name.replace(/\.(txt|md)$/i,'');
      const ana = analyzeText(content);
      state.scripts.push({
        id: nextId(state.scripts) + processed,
        name,
        summary: ana.summary,
        status: '构思',
        level: '普通',
        genre: ana.genre,
        knowledge: ana.knowledge,
        knowledgeSub: ana.knowledgeSub,
        emotion: ana.emotion,
        value: ana.value,
        linkStatus: ana.suggestedIP ? '待评估' : '未联动',
        ips: ana.suggestedIP ? [ana.suggestedIP] : ['原创无IP']
      });
      results.push({name, ana});
      processed++;
      if(processed === files.length){
        saveState();
        const wrap = document.getElementById('import-file-result');
        wrap.innerHTML = `
          <div class="import-result">
            <h4>✓ 已解析 ${processed} 个文件</h4>
            ${results.map(r=>`<div class="import-batch-row ok"><span><b>${r.name}</b> · ${r.ana.genre}+${r.ana.knowledge}+${r.ana.value} · ${r.ana.emotion.join('/')}</span><span>✓</span></div>`).join('')}
          </div>
        `;
        renderScripts(); renderDashboard();
        showToast(`已导入 ${processed} 部`);
      }
    };
    reader.readAsText(f, 'utf-8');
  });
}

// ============= 用户洞察 =============
function renderInsights(){
  const list = state.insights || [];
  document.getElementById('ki-count').textContent = list.length;
  const allTags = list.flatMap(x=>x.tags||[]);
  document.getElementById('ki-keywords').textContent = new Set(allTags).size;
  document.getElementById('ki-sources').textContent = new Set(list.map(x=>x.source)).size;
  document.getElementById('ki-latest').textContent = list.length ? list[list.length-1].source : '-';

  const tagCount = {};
  allTags.forEach(t=>{ tagCount[t] = (tagCount[t]||0)+1; });
  const sorted = Object.entries(tagCount).sort((a,b)=>b[1]-a[1]);

  document.getElementById('needsList').innerHTML = sorted.slice(0,10).map((x,i)=>`
    <div class="needs-item">
      <div class="needs-rank">${i+1}</div>
      <div class="needs-text">${x[0]}</div>
      <div class="needs-count">${x[1]} 次</div>
    </div>
  `).join('') || '<div style="color:var(--text-3);padding:30px;text-align:center;font-size:13px">还没录入用户反馈<br><span style="font-size:11px">点击右上角"录入反馈"开始</span></div>';

  const max = sorted[0]?.[1] || 1;
  document.getElementById('wordcloud').innerHTML = sorted.length ? sorted.map(x=>{
    const ratio = x[1]/max;
    const size = ratio>0.7?4:ratio>0.4?3:ratio>0.2?2:1;
    return `<span class="word size-${size}">${x[0]}</span>`;
  }).join('') : '<div style="color:var(--text-3);padding:40px">暂无关键词</div>';

  const recent = list.slice(-10).reverse();
  document.getElementById('insightList').innerHTML = recent.map(it=>`
    <div class="insight-row">
      <div class="insight-meta">${it.source}${it.relate?' · 关联《'+it.relate+'》':''}${it.date?' · '+it.date:''}</div>
      <div class="insight-content">${it.content}</div>
      ${(it.tags||[]).length?`<div class="insight-tags-row">${it.tags.map(t=>`<span class="tag">${t}</span>`).join('')}</div>`:''}
    </div>
  `).join('') || '<div style="color:var(--text-3);padding:30px;text-align:center;font-size:13px">暂无反馈</div>';
}

function openInsightModal(){
  document.getElementById('insightModal').classList.remove('hidden');
  document.getElementById('insight-content').value = '';
  document.getElementById('insight-tags').value = '';
  const sel = document.getElementById('insight-relate');
  sel.innerHTML = '<option value="">不关联</option>' + state.scripts.map(s=>`<option>${s.name}</option>`).join('');
}

function saveInsight(){
  const content = document.getElementById('insight-content').value.trim();
  if(!content){ showToast('请填写反馈内容'); return; }
  const source = document.getElementById('insight-source').value;
  const tagsStr = document.getElementById('insight-tags').value.trim();
  const tags = tagsStr ? tagsStr.split(/[,，]/).map(t=>t.trim()).filter(Boolean) : [];
  const relate = document.getElementById('insight-relate').value;
  const lines = content.split('\n').map(l=>l.trim()).filter(Boolean);
  if(!state.insights) state.insights = [];
  lines.forEach(line=>{
    state.insights.push({
      id: nextId(state.insights),
      source, content:line, tags, relate,
      date: new Date().toISOString().slice(0,10)
    });
  });
  saveState(); closeModal('insightModal'); renderInsights();
  showToast(`已添加 ${lines.length} 条`);
}
