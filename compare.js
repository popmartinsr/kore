'use strict';
const assets = {
  "api": [
    "tesseract.js@6.0.1/dist/tesseract.min.js",
    "sha256-EP/3hIQGd1nEMCigKnLXbQuQ6xcwK7I7WKnsVBC8kos="
  ],
  "worker": [
    "tesseract.js@6.0.1/dist/worker.min.js",
    "sha256-OGRVmQQyOcDrbbCKZQSpLc3CkiAFNfPpM5zXfERDuEI="
  ],
  "core": [
    "tesseract.js-core@6.1.2/tesseract-core-lstm.wasm.js",
    "sha256-d1o1328q4QDgJglEPmvVyvzQeYPdYXVFTKSkMqdzBoc="
  ],
  "english": [
    "@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz",
    "sha256-RbTLNGckrBd08cNvQvGCuIe82yjr5j5v/5CsQfP8/5E="
  ],
  "pdf": [
    "pdfjs-dist@5.4.624/legacy/build/pdf.min.mjs",
    "sha256-JGsIj0FDWWN+ZAN1Oh6BXKpL0g6cZFvkte9MifQFqvo="
  ],
  "pdfWorker": [
    "pdfjs-dist@5.4.624/legacy/build/pdf.worker.min.mjs",
    "sha256-iLKaZW7PCxBMLvG2IL4JnFI74qV/J/u4pCvaxrjJpMA="
  ]
};

const el = id => document.getElementById(id);
const cards = () => Array.from(el('cards').children);
const say = message => { el('status').textContent = message; };
function add(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

// Fetch only versioned, integrity-checked reader assets. No document requests.
const resources = new Map();
async function asset(key) {
  if (resources.has(key)) return resources.get(key);
  const [path, integrity] = assets[key];
  const response = await fetch('https://cdn.jsdelivr.net/npm/' + path, {
    integrity, credentials: 'omit', signal: AbortSignal.timeout(45000)
  });
  if (!response.ok) throw Error('Reader unavailable');
  const data = await response.arrayBuffer();
  const value = URL.createObjectURL(new Blob([data], {type:'text/javascript'}));
  resources.set(key, value);
  return value;
}
let reader, pdf;
async function recognize(canvas) {
  if (!reader) {
    say('Loading the English text reader…');
    const [api, workerPath, core, data] = await Promise.all(
      ['api','worker','core','english'].map(asset));
    if (!window.Tesseract) await new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = reject;
      script.src = api;
      document.head.append(script);
    });
    // Serve the verified English model from memory inside the OCR worker.
    const boot = URL.createObjectURL(new Blob([
      'const read=self.fetch.bind(self);self.fetch=(url,opts)=>String(url).endsWith("eng.traineddata.gz")?read('+JSON.stringify(data)+'):read(url,opts);importScripts('+JSON.stringify(workerPath)+');'
    ], {type:'text/javascript'}));
    reader = await Tesseract.createWorker('eng', 1, {
      workerPath:boot, workerBlobURL:false, corePath:core+'#core.js', cacheMethod:'none',
      logger: event => {
        if (event.status === 'recognizing text') say('Reading text… '+Math.round(100*event.progress)+'%');
      }
    });
    URL.revokeObjectURL(boot);
  }
  const result = await reader.recognize(canvas);
  return result.data.text;
}
function surface(w,h,scale) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w*scale);
  canvas.height = Math.ceil(h*scale);
  const ctx = canvas.getContext('2d',{alpha:false});
  ctx.fillStyle = 'white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  return ctx;
}
async function photo(file) {
  const image = await createImageBitmap(file);
  try {
    const {width:w,height:h} = image;
    const ctx = surface(w,h,Math.min(2,2600/Math.max(w,h)));
    ctx.drawImage(image,0,0,ctx.canvas.width,ctx.canvas.height);
    return await recognize(ctx.canvas);
  } finally { image.close(); }
}
async function readPDF(file) {
  if (!pdf) {
    const [lib,worker] = await Promise.all(['pdf','pdfWorker'].map(asset));
    pdf = await import(lib);
    pdf.GlobalWorkerOptions.workerSrc = worker;
  }
  const task = pdf.getDocument({data:await file.arrayBuffer(), isEvalSupported:false, enableXfa:false});
  try {
    const doc = await task.promise;
    if (doc.numPages > 8) throw new RangeError();
    const pages = [];
    for (let n=1;n<=doc.numPages;n++) {
      say('Reading page '+n+' of '+doc.numPages+'…');
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let line = '', lastY;
      for (const part of content.items) {
        if (!part.str) continue;
        const y = part.transform[5];
        line += (Math.abs(y-lastY)>3 ? '\n':' ') + part.str;
        lastY = y;
      }
      if (line.trim().length<18) {
        const size = page.getViewport({scale:1});
        const view = page.getViewport({scale:Math.min(3,2500/Math.max(size.width,size.height))});
        const ctx = surface(view.width,view.height,1);
        await page.render({canvasContext:ctx,viewport:view}).promise;
        line = await recognize(ctx.canvas);
      }
      pages.push(line);
      page.cleanup();
    }
    return pages.join('\n');
  } finally { await task.destroy(); }
}
async function extract(file) {
  if (/\.pdf$/i.test(file.name) || file.type==='application/pdf') return readPDF(file);
  if (/\.(txt|csv)$/i.test(file.name)) {
    if (file.size>200000) throw new RangeError();
    return file.text();
  }
  if (/^image\/(png|jpeg|webp|heic|heif)$/i.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)) return photo(file);
  throw Error('Unsupported type');
}
// Normalize only explicit monetary signs. A label such as "Credit" alone
// does not tell us which sign the issuer intended.
function cents(value) {
  let amount=value.trim().replace(/−\s*/g,'-');
  if (amount.startsWith('(') && amount.endsWith(')')) {
    const inner=amount.slice(1,-1).trim();
    if (!/^(?:\$|\d)/.test(inner) || inner.includes('-')) return null;
    amount='-'+inner;
  }
  amount=amount.replace(/^\$\s*-\s*/,'-$');
  const m=amount.match(/^(-?)\$?\s*(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return (m[1] ? -1:1)*(Number(m[2].replaceAll(',',''))*100+Number((m[3]||'').padEnd(2,'0')));
}
// Capture the sign with the amount, even when it touches the label. Keep
// parenthesized counts such as "Filters (4)" out of the line items.
const amountEnd=/^(.+?)(?:[\s|,:;]+|(?=[−-]?\$|\())((?:\(\s*(?:\$\s*)?|−\s*(?:\$\s*)?|\$\s*[-−]\s*|-?\$\s*|-?)(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,9})(?:\.\d{1,2})?\s*\)?)$/;
// Separate holdbacks and earlier draws from charges for
// the work. Match whole labels so charges like "retention pond" survive.
function isProgressSettlement(label) {
  const name=label.replace(/^less\s*:?\s+/i,'')
    .replace(/\(?\s*\d{1,3}(?:\.\d+)?\s*%\s*\)?/g,' ').trim().replace(/\s+/g,' ');
  return /^(?:(?:total|current|prior|previous|accumulated|held|withheld)\s+)?(?:retainage|retention|holdback|hold back)(?:\s+(?:held|withheld|deducted|to date|amount|on work completed))?$/i.test(name)
    || /^(?:(?:prior|previous|total|current|previously paid)\s+)?progress payments?(?:\s+(?:received|applied|paid|made|to date|due))?$/i.test(name);
}
const documentId=/^[a-z]{1,8}[-\u2010\u2011\u2013]\d{1,12}(?:-[a-z0-9]{1,8})?$/i;
function isDocumentId(label,value) {
  if (documentId.test(value)) return true;
  // Compact IDs must agree with the heading. Keep NET30, ISO9001 and RFP Q1 for review.
  const compact=value.match(/^([a-z]{1,8})\d{1,12}(?:-[a-z0-9]{1,8})?$/i);
  if (!compact) return false;
  const prefix=compact[1].toLowerCase();
  if (/^(?:rfp|request)/i.test(label)) return ['r','rfp'].includes(prefix);
  if (/^invoice$/i.test(label)) return ['inv','invoice'].includes(prefix);
  if (/^bid$/i.test(label)) return ['b','bid'].includes(prefix);
  if (/^quot/i.test(label)) return ['q','qt','quote'].includes(prefix);
  return /^estimate$/i.test(label) ? prefix==='est' : prefix==='prop';
}
function documentKind(text) {
  // A reference can precede the actual title, even on the same OCR line.
  // After a reference, require a heading rather than a mention in the body.
  let sawReference=false;
  for (const match of text.matchAll(/\b(request[ \t]+for[ \t]+proposals?|rfp|invoice|bid|quote|estimate|proposal|quotation)\b/gi)) {
    const before=text.slice(Math.max(0,match.index-80),match.index);
    const after=text.slice(match.index+match[0].length);
    if (/^[ \t-]+ref(?:erence)?\b/i.test(after) ||
        /\bref(?:erence)?\.?[ \t]*(?:[:#-][ \t]*|to[ \t]+)$/i.test(before)) {
      sawReference=true;
      continue;
    }
    if (sawReference) {
      const lineStart=/(?:^|[\r\n])[ \t]*(?:(?:service|tax|final|commercial|sales|project)[ \t]+)?$/i.test(before);
      const numbered=/^[ \t]*(?:#|(?:no\.?|number)\b[.: \t#-]*)[ \t]*[a-z0-9]/i.test(after);
      const titleEnd=/^[ \t]*(?:$|[\r\n:–—-]|\(rfp\)|\d)/i.test(after);
      // Accept an unmarked ID only when it finishes a heading, e.g. INVOICE INV-101.
      const headingId=lineStart && after.match(/^[ \t]+(\S{1,30})[ \t]*(?:$|[\r\n])/);
      const hasId=headingId && isDocumentId(match[0],headingId[1]);
      if (!numbered && !(lineStart && (titleEnd || hasId))) continue;
    }
    if (/^invoice$/i.test(match[0])) return 'Invoice';
    return /^(?:rfp|request)/i.test(match[0]) ? 'RFP' : 'Bid';
  }
  return 'Other';
}
function parse(text) {
  const items=[], totals=new Set(), due=new Set();
  let settlement=false, progress=false, itemCents=0;
  let unclearSign=false;
  const kind=documentKind(text);
  for (let line of text.split(/\r?\n/)) {
    if (line.length>400) continue;
    line=line.replaceAll('"','').trim();
    if (/^\s*[^,]+,\d+,\d+(?:\.\d{1,2})?,\d+(?:\.\d{1,2})?$/.test(line)) {
      const fields=line.split(',');
      line=fields[0]+' | '+fields[3];
    }
    const match=line.match(amountEnd);
    if (!match) continue;
    if (match[2].startsWith('(') && !/[$.]/.test(match[2])) continue;
    const label=match[1].trim().replace(/\s+\d+\s+(?:x\s*)?\$?\d+(?:\.\d{2})?$/i,''), value=cents(match[2]);
    if (!/[a-z]/i.test(label)) continue;
    if(isProgressSettlement(label)) {
      progress=true;
      settlement=true;
      continue;
    }
    // Keep settlement entries separate from the price of the work.
    if (/^(?:less:?\s+)?(?:(?:prior|previous|previously|down|partial|total|amount|advance|customer)\s+){0,2}(?:paid|payments?|deposits?)(?:\s+(?:received|applied|made|paid|to date|on account|in full|amount|(?:and|&)\s+credits))?$/i.test(label)
        || /^(?:(?:previous|prior|remaining|outstanding|unpaid|opening|total|current|new)\s+)?balance(?:\s+(?:due|forward|remaining|owed|outstanding))?$/i.test(label)
        || /^(?:amount due|remaining amount due|amount outstanding)$/i.test(label)) {
      settlement=true;
      continue;
    }
    // A separated dash may be punctuation. Leave the sign to the reviewer.
    if (value===null || /[-−–—(]$/.test(label)) {
      unclearSign=true;
      continue;
    }
    const number=(value/100).toFixed(2);
    if (/^(?:(?:grand|invoice|quote|bid|estimate|proposal|contract|project)\s+)?total(?:\s+amount)?\s+due$/i.test(label)) due.add(number);
    else if (/^(?:(?:grand|invoice|quote|bid|estimate|proposal|contract|project)\s+)?total(?:\s+(?:amount|price|cost|usd))?$/i.test(label)) totals.add(number);
    else if (!/^(?:sub\s*total|balance|amount due|payment|paid|deposit|invoice|quote|estimate|bid|date|page|phone|order|po|account|customer|tax id|reference)\b/i.test(label)
        && /[$.]|[,|;]/.test(line)) {
      items.push(label.replaceAll('|',' ')+' | '+number);
      itemCents+=value;
    }
  }
  let total=totals.size===1 ? [...totals][0]:'';
  const [payable]=due;
  // Use a lone due amount only when the itemized charges corroborate it.
  if(!totals.size && due.size===1 && !settlement && items.length && cents(payable)===itemCents) total=payable;
  // A generic Total may already be net of retainage. Never add it back
  // automatically or compare a draw against the entire project.
  if(progress && (!items.length || cents(total)!==itemCents)) total='';
  const reviewBalance=settlement || due.size>1 || (due.size===1 && payable!==total);
  return {kind,unclearSign,reviewBalance,progress,total,items:items.join('\n')};
}
const assessments=new Map();
// Track the actual example cards even if someone edits their names or totals.
const examples=new WeakSet();
const sampleCards=()=>cards().filter(card=>examples.has(card));
const practice=document.createElement('div');
practice.hidden=true;
el('cards').before(practice);
const hint=add(practice,'p','');
hint.tabIndex=-1;
const startOwn=add(practice,'button','Start your own comparison');
startOwn.className='secondary';
function guideSample(message) {
  cards().forEach(card=>examples.add(card));
  hint.textContent=message+' Review the examples, tick the confirmation box and choose Compare documents.';
  practice.hidden=false;
  hint.focus();
}
function confirmSwitch() {
  return confirm('Replace the sample documents and discard your sample edits and questions? Cancel to keep reviewing the examples.');
}
function discardExamples() {
  for(const card of sampleCards()) card.remove();
  assessments.clear();
  refresh();
}
startOwn.onclick=()=>{
  if (!confirmSwitch()) return;
  discardExamples();
  el('errors').textContent='';
  say('Samples cleared. Add your documents to start a new comparison.');
  el('files').focus();
};
function invalidate() {
  el('report').hidden=true;
  el('results').replaceChildren();
  el('warning').textContent='';
  el('verified').checked=false;
}
// Only a reviewer's explicit selection should outlive a change in the file mix.
let chosenBaseId='';
const baseHint=document.createElement('p');
baseHint.id='base-hint';
baseHint.className='muted';
baseHint.hidden=true;
el('baseline').after(baseHint);
el('base').setAttribute('aria-describedby',baseHint.id);
function refresh() {
  invalidate();
  const list=cards(), base=el('base');
  const kinds=list.map(card=>card.querySelector('.kind').value);
  const bidIndex=kinds.indexOf('Bid');
  const oneBid=list.length>1 && bidIndex>=0 &&
    kinds.every((kind,i)=>i===bidIndex || kind==='Invoice');
  if (!list.some(card=>card.id===chosenBaseId)) chosenBaseId='';
  practice.hidden=!list.some(card=>examples.has(card));
  const needsChoice=list.length>1 && kinds.includes('Other') && !kinds.includes('RFP');
  base.required=needsChoice;
  base.replaceChildren();
  if (needsChoice) {
    const prompt=new Option('Choose a reference document','',false,true);
    prompt.disabled=true;
    base.add(prompt);
  }
  list.forEach((card,i)=>{
    const name=(i+1)+'. '+(card.querySelector('.name').value.trim() || 'Untitled');
    card.querySelector('h3').textContent=name;
    base.add(new Option(name+' ('+kinds[i]+')',card.id));
  });
  if (chosenBaseId) base.value=chosenBaseId;
  else if (oneBid) base.selectedIndex=bidIndex;
  el('review').hidden=!list.length;
  el('baseline').hidden=kinds.includes('RFP');
  baseHint.hidden=el('baseline').hidden || list.length<2;
  baseHint.textContent=needsChoice && !base.value
    ? 'A document is marked Other. Choose the original bid or another reference to compare prices.'
    : oneBid && base.selectedIndex===bidIndex
    ? 'Each invoice is compared separately with this bid. A plus sign means the invoice is higher.'
    : 'Select the reference document. A plus sign means the other document costs more than this one.';
  el('demo').disabled=!!list.length;
  el('sample').disabled=!!list.length;
  el('manual').disabled=list.length>=5;
}
// Keep the accepted text in memory only, scoped to its document card.
const reviewedSources=new WeakMap();
function sourceChanged(card) {
  return card.querySelector('.source').value!==reviewedSources.get(card);
}
function setupSourceReview(card) {
  const source=card.querySelector('.source');
  const reread=card.querySelector('.reread');
  const notice=document.createElement('p');
  notice.id=card.id+'-source-status';
  notice.className='flag';
  notice.setAttribute('role','status');
  reread.before(notice);
  const keep=add(card.querySelector('details'),'button','Keep current fields');
  keep.className='secondary keep-fields';
  keep.type='button';
  for(const control of [source,reread,keep]) control.setAttribute('aria-describedby',notice.id);

  function update() {
    const pending=sourceChanged(card);
    const wasPending=!keep.hidden;
    if(pending===wasPending) return;
    keep.hidden=!pending;
    notice.textContent=pending
      ? 'Text changed. Refresh the document type, service dates, totals, items and RFP requirements or keep your current fields. Bid excerpts use the edited text.'
      : '';
  }
  function accept() {
    reviewedSources.set(card,source.value);
    update();
    refresh();
    card.querySelector('.kind').focus();
  }
  reviewedSources.set(card,source.value);
  keep.hidden=true;
  source.oninput=update;
  keep.onclick=accept;
  reread.onclick=()=>{
    if (confirm('Rebuild the type, service dates, totals, line items and requirements from this text? This replaces any corrections in those fields.')) {
      fill(card);
      accept();
    }
  };
}
let sequence=0;
function insert(name,source) {
  const card=el('card').content.firstElementChild.cloneNode(true);
  card.id='doc-'+(++sequence);
  card.querySelector('.name').value=name.slice(0,120);
  card.querySelector('.source').value=source;
  card.querySelector('details').open=!source;
  card.querySelector('.kind').onchange=()=>{toggle(card); refresh();};
  card.querySelector('.plus').onclick=()=>{row(card).focus();invalidate();};
  setupSourceReview(card);
  setupPeriod(card);
  fill(card);
  card.querySelector('.remove').onclick=()=>{
    assessments.clear();
    const preview=card.querySelector('img');
    if(preview) URL.revokeObjectURL(preview.src);
    card.remove();
    refresh();
    say('Document removed.');
    el('files').focus();
  };
  el('cards').append(card);
  refresh();
  return card;
}
el('cards').oninput=refresh;
el('base').onchange=()=>{
  chosenBaseId=el('base').value;
  refresh();
};
el('manual').onclick=()=>{
  if (sampleCards().length) {
    if (!confirmSwitch()) return;
    discardExamples();
    el('errors').textContent='';
    say('Samples cleared. Enter your first document.');
  }
  insert('','').querySelector('.name').focus();
};
el('sample').onclick=()=>{
  insert('Sample bid','BID\nLabor $350.00\nParts $125.00\nTotal $475.00');
  insert('Sample invoice','INVOICE\nLabor $400.00\nParts $125.00\nDelivery $25.00\nTotal $550.00');
  say('Two samples added. Check the numbers below.');
  guideSample('Practice with the original $475 bid and $550 invoice. Which two charges explain the $75 difference?');
};
el('clear').onclick=()=>{
  if (!confirm('Clear all documents and results from this page?')) return;
  assessments.clear();
  for(const preview of el('cards').querySelectorAll('img')) URL.revokeObjectURL(preview.src);
  el('cards').replaceChildren();
  refresh();
  say('Documents cleared.');
  el('errors').textContent='';
  el('files').focus();
};
async function receive(files) {
  if (el('inputs').disabled || !files.length) return;
  const errors=el('errors');
  const replacing=sampleCards().length;
  if (files.length+cards().length-replacing>5) {
    errors.textContent='Choose fewer files. The limit is five documents including those already added.';
    return;
  }
  if (replacing && !confirmSwitch()) return;
  errors.textContent='';
  el('inputs').disabled=true;
  el('review').inert=true;
  el('report').inert=true;
  if (!replacing) invalidate();
  let added=0;
  try {
    for (const file of files) {
      say('Reading '+file.name+'…');
      if (!file.size || file.size>15*1024*1024) {
        add(errors,'p',file.name+': Choose a nonempty file up to 15 MB.');
        continue;
      }
      let timer;
      try {
        const text=await Promise.race([extract(file),new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Error('Timeout')),120000);
        })]);
        if (!text.trim() || text.length>200000) throw Error('Unreadable');
        const card=insert(file.name,text);
        // Keep the example report intact if none of the chosen files read.
        if (replacing && !added) discardExamples();
        if(/^image\/(?:png|jpeg|webp)$/i.test(file.type)) {
          const image=document.createElement('img');
          image.alt='Original '+file.name;
          image.src=URL.createObjectURL(file);
          image.loading='lazy';
          card.querySelector('summary').after(image);
        }
        added++;
      } catch (error) {

        add(errors,'p',file.name+': Could not read this file. Check your internet connection, try a clearer image or an unlocked PDF of up to 8 pages, or enter the details manually.');
      } finally { clearTimeout(timer); }
    }
  } finally {
    if (reader) reader.terminate();
    reader=null;
    el('inputs').disabled=false;
    el('review').inert=false;
    el('report').inert=false;
    const status=replacing ? (added?'Samples cleared. ':'Samples kept. ') : '';
    say(status+added+' of '+files.length+' added. '+(added?'Review each document below.':''));
  }
}



el('files').onchange=el('photo').onchange=event=>{
  const files=Array.from(event.target.files);
  event.target.value='';
  receive(files);
};
document.addEventListener('paste',event=>{
  if (event.clipboardData?.files.length) {
    event.preventDefault();
    receive(Array.from(event.clipboardData.files));
  }
});
for (const action of ['dragover','dragleave','drop']) document.addEventListener(action,event=>{
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  el('drop').classList.toggle('active',action==='dragover');
  if (action==='drop') receive(Array.from(event.dataTransfer.files));
});
function row(card,name='',price='') {
  const line=add(card.querySelector('.rows'),'div','');
  line.className='line';
  const item=add(add(line,'label','Item'),'input','');
  item.value=name;
  item.maxLength=160;
  const amount=add(add(line,'label','Amount ($)'),'input','');
  amount.inputMode='decimal';
  amount.value=price;
  const remove=add(line,'button','×');
  remove.setAttribute('aria-label','Remove line item');
  remove.onclick=()=>{line.remove();invalidate();card.querySelector('.plus').focus();};
  return item;
}
function setupPeriod(card) {
  const box=document.createElement('div');
  box.className='service-period';
  card.querySelector('.prices').before(box);
  add(box,'p','Optional · Check the service or billing period on each invoice to find matching charges on overlapping dates. Include both days. Imported slash dates use US month/day/year.').className='muted';
  const grid=add(box,'div','');
  grid.className='grid';
  for(const side of ['start','end']) {
    const field=add(add(grid,'label','Period '+side),'input','');
    field.type='date';
    field.className='period-'+side;
  }
}
// Only suggest one explicitly labeled range. Never substitute issue or due dates.
function suggestedPeriod(text) {
  const ranges=text.split(/\r?\n/).map(line=>line.trim()).filter(line=>/^(?:service|billing)\s+period\b/i.test(line));
  if(ranges.length!==1) return [];
  const range=ranges[0].match(/^(?:service|billing)\s+period\s*:?\s*([\d/-]{8,10})\s*(?:to|through|[-–—])\s*([\d/-]{8,10})$/i);
  if(!range) return [];
  const dates=range.slice(1).map(value=>{
    const us=value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const iso=us ? us[3]+'-'+us[1].padStart(2,'0')+'-'+us[2].padStart(2,'0') : value;
    if(!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(iso)) return '';
    const date=new Date(iso+'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? iso : '';
  });
  return dates[0] && dates[1] && dates[0]<=dates[1] ? dates : [];
}
function toggle(card) {
  const rfp=card.querySelector('.kind').value==='RFP';
  card.querySelector('.service-period').hidden=card.querySelector('.kind').value!=='Invoice';
  card.querySelector('.requirements').hidden=!rfp;
  const note=card.querySelector('.balance-warning');
  if(note) note.hidden=rfp;
  card.querySelector('.price').hidden=card.querySelector('.prices').hidden=rfp;
}
function sentences(text) {
  return text.split(/\n|(?<=[.!?])\s+/).map(s=>s.trim().replace(/^(?:[-•*]|\d+[.)])\s+/,'')).filter(Boolean);
}
function fill(card) {
  const text=card.querySelector('.source').value;
  const info=parse(text);
  card.querySelector('.sign-warning')?.remove();
  if (info.unclearSign) {
    const warning=document.createElement('p');
    warning.className='flag sign-warning';
    warning.textContent='An amount with an unclear sign was skipped. Check the original and enter any missing charge or credit manually. Use -50.00 for a $50 credit.';
    card.querySelector('details').after(warning);
  }
  card.querySelector('.kind').value=info.kind;
  const [start='',end='']=suggestedPeriod(text);
  card.querySelector('.period-start').value=start;
  card.querySelector('.period-end').value=end;
  const total=card.querySelector('.total');
  total.value=info.total;
  card.querySelector('.balance-warning')?.remove();
  total.removeAttribute('aria-describedby');
  if(info.reviewBalance) {
    const note=document.createElement('p');
    note.id=card.id+'-balance';
    note.className='flag balance-warning';
    note.textContent=info.progress
      ? 'Retainage or a progress payment was left out of the charges. Check the original and enter the price before these deductions in Full total. Compare the same scope and billing period.'
      : 'Check the original for the full price before payments. Enter that price in Full total. A remaining balance may be lower.';
    card.querySelector('.grid').before(note);
    total.setAttribute('aria-describedby',note.id);
  }
  card.querySelector('.rows').replaceChildren();
  if(info.items) for(const line of info.items.split('\n').slice(0,100)) row(card,...line.split(' | '));
  // PDF extraction and OCR can put a heading and the first clause on one line.
  // Drop only the heading, leaving the original source intact for review.
  const lines=sentences(text);
  // Ignore leading ID metadata only if it ends in a standalone numbered RFP title.
  let first=0;
  while (first<lines.length) {
    const ref=lines[first].match(/^(quote|proposal|bid|invoice|estimate|quotation|rfp)\s+ref(?:erence)?\s*:\s*(\S+)$/i);
    if (!ref || !isDocumentId(ref[1],ref[2])) break;
    first++;
  }
  const title=lines[first]?.match(/^(?:rfp|request\s+for\s+proposals?)\s+(\S+)$/i);
  const clauses=lines.slice(title && isDocumentId('rfp',title[1]) ? first+1 : 0)
    .map(s=>s.replace(/^(?:request\s+for\s+proposals?(?:\s*\(rfp\))?|rfp)(?:\s+requirements)?\s*(?:[:–—-]\s*|\.?$)/i,''))
    .filter(s=>(s.length>4 || /[a-z]{2}/i.test(s)) && !/^requirements\s*[:.]?$/i.test(s));
  card.querySelector('.requirements textarea').value=clauses.slice(0,100).join('\n');
  if (clauses.length>100 || info.items.split('\n').length>100) {
    add(el('errors'),'p','Only the first 100 candidate lines were imported. Check the source and split long documents.');
  }
  toggle(card);
}
el('demo').onclick=()=>{
  insert('Sample RFP','REQUEST FOR PROPOSAL\nInclude 12 maintenance visits per year.\nProvide a 24 month parts warranty.\nInclude after-hours emergency service.');
  insert('Sample bid A','BID\n12 maintenance visits per year included.\n24 month parts warranty included.\nAfter-hours emergency service excluded.\nTotal $4800.00');
  insert('Sample bid B','BID\n12 maintenance visits per year included.\n12 month parts warranty included.\nTotal $4250.00');
  say('Sample RFP and two bids added.');
  guideSample('Practice with the sample RFP. Compare the warranty lengths and check whether both bids include emergency service. Matching words alone cannot confirm coverage.');
};
const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const money=n=>usd.format(n/100);
const delta=n=>n===0?'No change':(n>0?'+':'−')+money(Math.abs(n));
function read(card,i,rfpMode) {
  const get=selector=>card.querySelector(selector).value.trim();
  const name=get('.name'),kind=get('.kind');
  const title=(i+1)+'. '+name+' ('+kind+')';
  if (!name) throw Error('Enter a name for document '+(i+1)+'.');
  const notes=get('.notes');
  if(kind==='RFP') {
    const clauses=get('.requirements textarea').split('\n').map(s=>s.trim()).filter(Boolean);
    if(!clauses.length || clauses.length>100) throw Error('Enter 1–100 RFP requirements, one per line.');
    return {title,kind,clauses,notes};
  }
  if(rfpMode && kind!=='Bid') throw Error('For an RFP review, select one RFP and mark each proposal as Bid.');
  const total=cents(get('.total'));
  if(total===null && (!rfpMode || get('.total'))) throw Error(title+' — check the full total. Use a value like 1250.00.');
  const items=new Map();
  const changeCharges=[];
  let period;
  if(kind==='Invoice') {
    const start=card.querySelector('.period-start'),end=card.querySelector('.period-end');
    if(start.value || end.value || start.validity.badInput || end.validity.badInput) {
      const invalid=[start,end].find(input=>!input.validity.valid || input.value.length!==10);
      if(invalid || start.value>end.value) {
        (invalid||end).focus();
        throw Error(title+' — enter both service dates in order or clear both to skip the overlap check.');
      }
      period={start:start.value,end:end.value,charges:new Map()};
    }
  }
  let sum=0;
  for(const line of card.querySelectorAll('.line')) {
    const [label,amount]=Array.from(line.querySelectorAll('input'),field=>field.value.trim());
    if(!label && !amount) continue;
    const price=cents(amount);
    if(!label || price===null) throw Error(title+' — complete or remove the unfinished line item.');
    // Match individual reviewed charges before identical labels are summed.
    if(kind==='Invoice' && price>0) {
      const ref=label.match(/^(?:(?:approved|pending|proposed|unapproved)\s+)?(?:change[\s‐‑–—-]*order|co)\s*(?:#|no\.?|number)\s*(\d{1,9})(?:\s*:?\s+(?:approved|pending|proposed|unapproved))?$/i);
      if(ref && Number(ref[1])>0) changeCharges.push({number:Number(ref[1]),price});
    }
    const key=label.toLowerCase().replace(/\s+/g,' ');
    if(period && price>0 && !changeOrderStatus(label) && !/^(?:(?:sales|local|state) )?tax(?:es)?\b/.test(key))
      period.charges.set(price+':'+key,{label,price});
    const prior=items.get(key);
    items.set(key,{label,price:(prior?.price||0)+price,count:(prior?.count||0)+1});
    sum+=price;
  }
  return {title,kind,total,items,sum,notes,changeCharges,period,source:get('.source')};
}
function reviewServiceOverlap(parent,docs) {
  const dated=docs.filter(d=>d.period);
  let box;
  for(const [index,a] of dated.entries()) for(const b of dated.slice(index+1)) {
    const start=a.period.start>b.period.start?a.period.start:b.period.start;
    const end=a.period.end<b.period.end?a.period.end:b.period.end;
    if(start>end) continue;
    const matches=[...a.period.charges].filter(([key])=>b.period.charges.has(key));
    if(!matches.length) continue;
    if(!box) {
      box=add(parent,'section','');
      box.className='out service-overlap';
      add(box,'h3','Check matching charges in overlapping periods');
      add(box,'p','The item names and amounts match. Check the vendor, property and work tickets before deciding whether the same work was billed twice. Totals are unchanged.');
    }
    add(box,'h4',a.title+' and '+b.title);
    add(box,'p','Shared dates · '+(start===end?start:start+' through '+end));
    const list=add(box,'ul','');
    for(const [,item] of matches) add(list,'li',item.label+' · '+money(item.price));
  }
  if(box) add(box,'p','Ask the vendor “Which visits or work orders support each charge during the shared dates?”');
}
function reviewRepeatedCharges(parent,docs) {
  const groups=new Map();
  for(const doc of docs) {
    for(const {number,price} of doc.changeCharges) {
      const key=number+':'+price;
      if(!groups.has(key)) groups.set(key,{number,price,invoices:new Set()});
      groups.get(key).invoices.add(doc.title);
    }
  }
  const repeated=[...groups.values()].filter(group=>group.invoices.size>1);
  if(!repeated.length) return;
  const box=add(parent,'section','');
  box.className='out repeated-charges';
  add(box,'h3','Check for repeated change orders');
  add(box,'p','These invoice lines share an order number and amount. Check the vendor, project and billing periods before treating a match as a duplicate. Totals are unchanged.');
  const list=add(box,'ul','');
  for(const {number,price,invoices} of repeated) {
    const row=add(list,'li','');
    add(row,'strong','Change order #'+number+' · '+money(price));
    add(row,'div',[...invoices].join(' · '));
  }
  add(box,'p','Ask the vendor “Is this a new charge, a progress installment or an amount carried forward? Which work and dates does it cover?”');
}
// Use only the reviewed line label. An approval on another line may
// belong to a different order. Keep the quoted totals and deltas intact.
function changeOrderStatus(label) {
  const name=label.toLowerCase().replace(/[‐‑–—-]/g,' ').replace(/\s+/g,' ').trim()
    .replace(/\bco\s*#\s*(?=\d)/g,'change order #')
    .replace(/\bno\.?\s*(?=\d)/g,'#');
  if(!/\bchange ?orders?\b/.test(name)) return '';
  if(/\b(?:unapproved|unauthori[sz]ed|not|no approval|never|rejected|declined|denied|void(?:ed)?|cancelled|canceled|disputed|revoked)\b/.test(name))
    return 'Check for a restriction or denial';
  if(/\b(?:proposed|proposal|pending|draft|awaiting|requested|request|estimate|optional|unsigned|conditional|subject to|tbd)\b/.test(name))
    return 'Check pending or conditional wording';
  // Only label straightforward status statements, never infer from a signature or number.
  if(/^(?:approved change ?orders?(?:\s*#?\s*\d+)?|change ?orders?(?:\s*#?\s*\d+)?\s*:?\s+approved)$/.test(name))
    return 'Labeled approved';
  return 'Approval unclear';
}
function reviewChangeOrders(parent,items) {
  const changes=[];
  for(const item of items.values()) {
    const status=changeOrderStatus(item.label);
    if(status) changes.push({...item,status});
  }
  if(!changes.length) return;
  const box=add(parent,'div','');
  box.className='out change-orders';
  add(box,'h4','Review change orders');
  add(box,'p','Check each label against the written approval, scope and price. KORe has not verified authorization or changed the totals.');
  const list=add(box,'ul','');
  for(const {label,price,count,status} of changes) {
    const li=add(list,'li',label+' · '+money(price)+(count>1?' ('+count+' lines)':'')+' · ');
    const prompt=add(li,'span',status);
    if(status!=='Labeled approved') prompt.className='flag';
  }
  if(changes.some(c=>c.status!=='Labeled approved'))
    add(box,'p','Ask the vendor “Which changes are included in this total, and can you provide the written approval for each?”');
}
function summary(parent,d) {
  add(parent,'h3',d.title);
  if(d.kind!=='RFP') {
    add(parent,'strong',d.total===null?'No price entered':money(d.total));
    if(d.period) add(parent,'p','Invoice coverage · '+d.period.start+' through '+d.period.end);
    if(d.items.size && d.total!==null && d.sum!==d.total)
      add(parent,'p','Check arithmetic. Entered lines total '+money(d.sum)+', a difference of '+delta(d.sum-d.total)+' from the stated total.').className='flag';
    if(!d.items.size) add(parent,'p','No itemized charges entered.');
    reviewChangeOrders(parent,d.items);
  }
  if(d.notes) add(parent,'p',d.notes);
}
function priceTable(parent,base,d) {
  const diff=d.total-base.total;
  add(parent,'p',delta(diff)+' vs. '+base.title+(base.total>0 && diff?' ('+(100*diff/base.total).toFixed(1)+'%)':'')).className='out';
  const keys=new Set([...base.items.keys(),...d.items.keys()]);
  if(!keys.size) return;
  const table=add(parent,'table','');
  const head=add(add(table,'thead',''),'tr','');
  for(const name of ['Item','Baseline','Compared','Change']) add(head,'th',name).scope='col';
  const body=add(table,'tbody','');
  for(const key of keys) {
    const a=base.items.get(key), b=d.items.get(key);
    const tr=add(body,'tr','');
    add(tr,'th',(a||b).label).scope='row';
    for(const v of [a,b]) add(tr,'td',v?money(v.price)+(v.count>1?' ('+v.count+' lines)':''):'Unlisted');
    add(tr,'td',a&&b?delta(b.price-a.price):a?'Check omission':'Check addition');
  }
}
// Rank excerpts by shared words. Never infer compliance from a keyword match.
function words(s) {
  return new Set((s.toLowerCase().match(/[a-z]{3,}/g)||[])
    .filter(w=>!['must','shall','the','and','for','with','are','will','include','included','provide','required','all','bid','from','per'].includes(w))
    .map(w=>w.replace(/s$/,'')));
}
// Keep a duration with its unit and source line. A hotline's hours cannot
// supply a missing warranty term. Do not infer equivalent contract periods.
function durations(text) {
  const units = {
    min:'minute', minute:'minute', hr:'hour', hour:'hour', day:'day',
    wk:'week', week:'week', mo:'month', month:'month', yr:'year', year:'year'
  };
  const pattern = /\b(\d+(?:\.\d+)?)\s*[-‐‑–]?\s*(?:(business|calendar|working)\s+)?(minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?)\b/gi;
  return Array.from(text.matchAll(pattern), ([,amount,qualifier,unit])=>{
    const n=Number(amount);
    const label=units[unit.toLowerCase().replace(/s$/,'')];
    return n+' '+(qualifier ? qualifier.toLowerCase()+' ':'')+label+(n===1?'':'s');
  });
}
function durationWarning(requirement,hits) {
  const expected=durations(requirement);
  if (!expected.length) return '';
  const lead=durations(hits[0].line);
  const missing=expected.filter(term=>!lead.includes(term));
  if (!missing.length) return '';
  const found=lead.length ? 'Closest bid line mentions '+lead.join(', ')+'.' :
    'No duration found in the closest bid line.';
  return 'Duration to verify. RFP specifies '+missing.join(', ')+'. '+found+
    ' Confirm the term and units with the bidder.';
}
// Compare service counts and frequencies in the closest excerpt. A warranty or a
// separate sentence with the same number is not evidence of the schedule.
function serviceSchedule(text) {
  // Keep billing and reporting periods separate from the service itself.
  // "12 monthly visits" does not mean 12 visits per month. Compare the
  // frequency there and leave the total to the separate number check.
  const modifiers=/(?:(?:routine|scheduled|preventive|preventative|maintenance|service|site|safety|onsite|on-site|hvac|fire|alarm|system|sprinkler)\s+){0,3}/;
  const prefix=/(?:(?<![\w.$,/-])(\d{1,6})\s+|(?<![\w-])(daily|weekly|monthly|quarterly|annual|yearly)\s+)?/;
  const service=/(visit|inspection)s?\b/;
  const suffix=/(?:\s*(?:(?:per\s+|each\s+|every\s+|a\s+|\/\s*)(day|week|month|quarter|year)\b|(daily|weekly|monthly|quarterly|annually|yearly)\b(?!\s+(?:billing|payments?|fees?|invoices?|reports?)\b)))?/;
  const pattern=new RegExp([/\b/,prefix,modifiers,service,suffix].map(r=>r.source).join(''),'g');
  const periods={daily:'day',weekly:'week',monthly:'month',quarterly:'quarter',annual:'year',annually:'year',yearly:'year'};
  const schedules=[];
  for(const [,count,before,unit,period,after] of text.toLowerCase().matchAll(pattern)) {
    const cycle=period||periods[after||before];
    if(!count && !cycle) continue;
    const n=count ? Number(count) : null;
    const label=n===null ? unit+'s every '+cycle : n+' '+unit+(n===1?'':'s')+(cycle?' per '+cycle:'');
    schedules.push({n,unit,cycle,label});
  }
  return schedules;
}
function scheduleWarning(requirement,line) {
  const expected=serviceSchedule(requirement);
  if(!expected.length) return '';
  const offered=serviceSchedule(line);
  const missing=expected.filter(a=>!offered.some(b=>a.unit===b.unit && (a.n===null ? b.n!==0 : a.n===b.n) && (!a.cycle || a.cycle===b.cycle)));
  if(!missing.length) return '';
  const found=offered.length ? 'Closest bid line mentions '+offered.map(b=>b.label).join(', ')+'.' :
    'No clear visit or inspection schedule found in the closest bid line.';
  return 'Schedule to verify. RFP requests '+missing.map(a=>a.label).join(', ')+'. '+found;
}
// OCR can drop bullet marks. Carry scope only across a bounded run of
// short, adjacent list items, never across prices, prose or reviewer notes.
function plainScopeItem(item) {
  if (item.length>100 || item.split(/\s+/).length>10 || /[$:=!?]|[.!?]\s|\d+\.\d{2}\b/.test(item)) return false;
  return !/\b(?:includes?|included|including|provides?|provided|covers?|covered|shall|will|must|is|are|we|our|pricing|subtotal|total|payment|approved|accepted|quoted|proposal|contract|terms|conditions|inclusions?|summar(?:y|ies)|schedule of|scope of work)\b/i.test(item);
}
// Owner-supplied work can still include installation. Ask who pays for
// each part instead of treating a shared term as a compliance decision.
const ownerHeading=/^(?:by (?:the )?owner|owner[\s‐‑–-]+(?:furnished|supplied|provided|installed)(?: items| materials| equipment)?)\s*[:–—-]?$/i;
function ownerScope(line) {
  if (ownerHeading.test(line.split('\n',1)[0])) return true;
  if (/\bowner[\s‐‑–-]+(?:furnished|supplied|provided|installed)\b/i.test(line)) return true;
  if (/\bowner\s+(?:shall|will|must|to)\s+(?:furnish|supply|provide|install|pay for)\b/i.test(line)) return true;
  const scope=line.replace(/\b(?:approved|reviewed|accepted|authorized|inspected|requested|selected|signed|verified)\s+by\s+(?:the\s+)?owner\b/gi,'');
  return /\bby\s+(?:the\s+)?owner(?=\s*(?:$|[.,;:()–—-]))/i.test(scope);
}
const limitedHeading=/^(?:labou?r|install(?:ation)?|materials?|supply|equipment|furnish)[\s‐‑–-]+only\s*[:–—-]?$/i;
function limitedScope(line) {
  // "Labor and materials only" and "install only after approval" do
  // not establish a split between supply and installation.
  for (const match of line.matchAll(/\b(?:labou?r|install(?:ation)?|materials?|supply|equipment|furnish)[\s‐‑–-]+only\b/gi)) {
    if (/(?:\b(?:and|or|plus|not)|[&+/])\s*$/i.test(line.slice(0,match.index))) continue;
    if (/^\s+(?:after|before|when|if|upon|once|during|where|as|by|on|with|warranty)\b/i.test(line.slice(match.index+match[0].length))) continue;
    return true;
  }
  return false;
}
function bidLines(text) {
  const result=[];
  let heading='', started=false, plainCount=0;
  let rows=text.split(/\r?\n/).map(line=>line.trim());
  const bullet=/^(?:[-•*–—▪]|\d+[.)]|[a-z][.)])\s+/i;
  // A scan can double-space a numbered list and lose the middle marker.
  // Only bridge one short row between matching, two-apart item numbers.
  // Keep the original source intact and let the normal scope checks run.
  for(let i=0;i+4<rows.length;i++) {
    if(rows[i+1] || rows[i+3] || !rows[i+2] || !plainScopeItem(rows[i+2]) || bullet.test(rows[i+2])) continue;
    const left=rows[i].match(/^(\d{1,3})([.)])\s+(.+)$/);
    const right=rows[i+4].match(/^(\d{1,3})([.)])\s+(.+)$/);
    if(left && right && left[2]===right[2] && Number(right[1])===Number(left[1])+2 &&
        plainScopeItem(left[3]) && plainScopeItem(right[3])) {
      rows[i+1]=rows[i+3]=null;
    }
  }
  rows=rows.filter(row=>row!==null);
  for (const [index,line] of rows.entries()) {
    const item=line.replace(bullet,'');
    if (ownerHeading.test(item) || limitedHeading.test(item) || /^(?:(?:scope|bid|work|specific|general)\s+)?(?:exclusions?|excluded (?:work|items|services|scope)|not included|by others)\s*[:–—-]?$/i.test(item)) {
      heading=item;
      plainCount=0;
      started=false;
      continue;
    }
    if (!line && heading && !started) continue;
    const boundary=!line || /:$/.test(item) ||
      /^(?:inclusions?|include[ds]?|included (?:work|items|services|scope)|scope(?: of work)?|pricing|price|terms(?: and conditions)?|notes?|assumptions|clarifications|alternates?|options?|(?:grand )?total|payment terms|proposal|bid)\s*[:–—-]?$/i.test(item) ||
      /^(?:total|subtotal|price|tax)\s*[:$0-9]/i.test(item);
    const marked=bullet.test(line);
    const plain=heading && !marked && plainScopeItem(item);
    // A scan may lose a single marker between two marked exclusions.
    // Require adjacent list items so an isolated line cannot extend the section.
    const gap=plain && started && !plainCount && bullet.test(rows[index-1]) &&
      bullet.test(rows[index+1] || '') && plainScopeItem(rows[index+1].replace(bullet,'')) &&
      !/^(?:warranty|service|general|base|additional|other|project|work|technical|commercial|special)\s+(?:details|items|requirements|information|scope|services|work|specifications|warranty|provisions)$/i.test(item);
    if (boundary || (started && !marked && ((!plainCount && !gap) || !plain || plainCount>=12))) heading='';
    if (heading) {
      // Mark omitted lines when citing a later item in a clarification.
      const separator=started ? '\n[…]\n' : '\n';
      result.push({line:heading+separator+item,terms:words(item),underHeading:true});
      plainCount=plain ? plainCount+1 : 0;
      started=true;
    } else {
      for (const part of sentences(line)) result.push({line:part,terms:words(part)});
    }
  }
  return result;
}
function evidence(requirement,lines) {
  const keys=words(requirement);
  // A shared verb such as "supply" alone cannot tie a limitation to an item.
  const items=[...keys].filter(w=>!/^(?:labou?r|install(?:ation)?|material|supply|equipment|furnish|only|work|price|cost)$/.test(w));
  const hits=lines.map(({line,terms,underHeading,limited})=>{
    const score=[...keys].filter(w=>terms.has(w)).length;
    if(limited && items.length && !items.some(w=>terms.has(w))) return {score:0};
    return {line,score,underHeading,limited};
  }).filter(hit=>hit.score>0).sort((a,b)=>b.score-a.score);
  if(!hits.length) return ['No matching wording found. Check the complete bid.', 'Ask the bidder to identify where this requirement is covered.'];
  const top=hits.slice(0,3);
  const headingMatch=top.find(hit=>hit.underHeading);
  const closest=top.map(hit=>hit.line);
  const quote=closest.join('\n');
  // A scope exception can rank below repeated promises. Keep it separate so
  // its figures cannot satisfy a quantity or duration in the primary matches.
  const exclusion=/\b(?:excludes?|excluded|excluding|exclusions?|not (?:included|covered|provided|part of)|outside (?:the )?scope|by others|billed separately|at (?:an )?(?:extra|additional) cost)\b/i;
  const exceptions=new Set();
  for (const hit of hits.slice(3)) {
    if (hit.score<Math.min(2,keys.size) || closest.includes(hit.line)) continue;
    if (hit.limited || hit.underHeading || exclusion.test(hit.line) || ownerScope(hit.line)) exceptions.add(hit.line);
  }
  const extra=[...exceptions].slice(0,2);
  const displayed=extra.length ? quote+'\n\nOther possible exceptions\n'+extra.join('\n') : quote;
  const flags=[];
  const owner=[...closest,...extra].find(ownerScope);
  const limit=items.length ? hits.find(hit=>hit.limited && (closest.includes(hit.line) || extra.includes(hit.line)))?.line : undefined;
  if(limit) flags.push('Possible partial scope. Check whether the price covers both materials and installation.');
  if(owner) flags.push('Possible owner responsibility. Confirm who supplies the item or performs the work and who pays for it.');
  if(headingMatch || extra.length || exclusion.test(quote) || /\b(?:no|not|optional|except|unless|additional|extra|tbd|allowance|subject to)\b/i.test(quote)) flags.push('Possible exclusion or condition. Confirm what the price covers.');
  if(exceptions.size>extra.length) flags.push('More possible exceptions found. Review the full bid.');
  const schedule=scheduleWarning(requirement,hits[0].line);
  if(schedule) flags.push(schedule);
  const duration=durationWarning(requirement,hits);
  if(duration) flags.push(duration);
  const numbers=s=>s.replaceAll(',','').match(/\d+(?:\.\d+)?/g)||[];
  if(numbers(requirement).some(n=>!numbers(quote).includes(n))) flags.push('Number differs or is missing. Confirm quantity, term and units.');
  if(hits[0].score<keys.size) flags.push('Partial wording match. Check the remaining details.');
  return [displayed,flags.join(' ')||'Check context, units and terms before marking covered.',owner || limit || headingMatch?.line || extra[0],schedule,limit];
}
function reviewBid(parent,base,d) {
  const area=add(parent,'article','');
  summary(area,d);
  const count=add(area,'p','');
  count.setAttribute('aria-live','polite');
  const states=['Needs review','Covered','Discrepancy','Clarify','Missing'];
  function tally() {
    const values=Array.from(area.querySelectorAll('select'),s=>s.value);
    count.textContent=states.map(s=>s+' '+values.filter(v=>v===s).length).join(' · ');
  }
  const indexed=bidLines(d.source).concat(bidLines(d.notes));
  for(const hit of indexed) hit.limited=limitedScope(hit.line);
  base.clauses.forEach((req,i)=>{
    const panel=add(area,'div','');
    panel.className='clause';
    add(panel,'strong',(i+1)+'. '+req);
    const [quote,flag,exception,schedule,limit]=evidence(req,indexed);
    add(panel,'p',quote);
    add(panel,'p',flag).className='flag';
    const decision=add(add(panel,'label','Your assessment'),'select','');
    for(const state of states) decision.add(new Option(state,state));
    const note=add(add(panel,'label','Evidence or question for the bidder'),'textarea','');
    const ask=add(panel,'button','Draft a clarification question');
    ask.className='secondary';
    ask.onclick=()=>{
      const question=exception && exception.length<=250
        ? 'For “'+req+'” your bid also states “'+exception+'” '+(ownerScope(exception)
          ? 'What must the owner supply, do or pay for? What does your price include, and what would you charge to cover the remaining scope?'
          : 'Please clarify what is included and quote any additional cost.')
        : schedule ? 'Regarding “'+req+'” — '+schedule+' How many visits or inspections does your price include, how often do they occur, and what would it cost to meet the requested schedule?'
        : 'For “'+req+'” please identify the bid section, confirm what is included in your price, and list any exceptions or additional costs.';
      const draft=limit ? question+' Please separate materials and installation costs, identify who provides each, and quote any missing work.' : question;
      if(!note.value.includes(draft)) note.value+=(note.value?'\n':'')+draft;
      if(decision.value==='Needs review') decision.value='Clarify';
      note.oninput();
      note.focus();
    };
    const key=JSON.stringify([base.id,d.id,i,req,quote]);
    const saved=assessments.get(key);
    if(saved) { decision.value=saved.state; note.value=saved.note; }
    const paper=add(panel,'p','');
    paper.className='paper';
    decision.onchange=note.oninput=()=>{
      assessments.set(key,{state:decision.value,note:note.value});
      tally();
      paper.textContent=decision.value+' — '+note.value;
    };
    paper.textContent=decision.value+' — '+note.value;
  });
  tally();
}
el('compare').onclick=()=>{
  const list=cards(), results=el('results');
  el('warning').textContent='';
  try {
    if(list.length<2) throw Error('Add at least two documents above.');
    const pending=list.find(sourceChanged);
    if(pending) {
      invalidate();
      pending.querySelector('details').open=true;
      pending.querySelector('.reread').focus();
      throw Error('Document '+(list.indexOf(pending)+1)+' has edited text. Refresh or keep its fields, then review again.');
    }
    const reference=el('base');
    if(reference.required && !reference.value) {
      reference.focus();
      throw Error('Choose a reference document under Compare against before reviewing the totals.');
    }
    if(!el('verified').checked) throw Error('Review the details and check the confirmation box first.');
    const rfpMode=el('baseline').hidden;
    const docs=list.map((c,i)=>({...read(c,i,rfpMode),id:c.id}));
    const base=rfpMode?docs.find(d=>d.kind==='RFP'):docs.find(d=>d.id===reference.value);
    if(rfpMode && docs.filter(d=>d.kind==='RFP').length!==1) throw Error('Use one RFP at a time.');
    results.replaceChildren();
    if(!rfpMode) {
      reviewRepeatedCharges(results,docs);
      reviewServiceOverlap(results,docs);
    }
    summary(results,base);
    if(rfpMode) add(results,'p','Suggested excerpts use shared words from the source text and notes. Check the entire bid for exceptions. Your assessments and questions appear in the printed report.').className='out';
    if(rfpMode) {
      const bids=docs.filter(d=>d!==base);
      const priced=bids.filter(d=>d.total!==null);
      const lowest=Math.min(...priced.map(d=>d.total));
      add(results,'h3','Bid overview');
      for (const d of bids) {
        const description=d.total===null?'Price not provided':money(d.total)+
          (priced.length>1 && d.total>lowest?' ('+money(d.total-lowest)+' above lowest entered bid)':'');
        add(results,'p',d.title+' · '+description);
      }
      add(results,'p','Compare scope and exclusions before choosing a price.');
    }
    for(const d of docs) if(d!==base) {
      if(rfpMode) reviewBid(results,base,d);
      else {
        const block=add(results,'article','');
        summary(block,d);
        priceTable(block,base,d);
      }
    }
    el('report').hidden=false;
    el('report').focus();
    el('report').scrollIntoView();
  } catch(error) { el('warning').textContent=error.message; }
};
el('print').onclick=()=>window.print();

