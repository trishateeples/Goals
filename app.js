const STORAGE_KEY = 'daywell-water-v1';
const $ = (id) => document.getElementById(id);
const today = new Date();
const dateKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
let state = loadState();
let supabaseClient = null;
let activeUser = null;
let syncReady = false;
let syncTimer;
let syncBusy = false;
let syncAgain = false;
let toastTimer;

function loadState(){
  try {
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}');
    const rawDays=saved.days&&typeof saved.days==='object'?saved.days:{};
    if(!saved.days&&saved.date&&Array.isArray(saved.entries))rawDays[saved.date]=saved.entries;
    const days={};
    for(const [day,items] of Object.entries(rawDays)){
      days[day]=(Array.isArray(items)?items:[]).map((item,index)=>{
        if(typeof item==='number')return{id:`legacy-${day}-${index}`,amount:item,at:null};
        if(item&&Number(item.amount)>0)return{id:String(item.id||`legacy-${day}-${index}`),amount:Number(item.amount),at:item.at||null};
        return null;
      }).filter(Boolean);
    }
    return{goal:Number(saved.goal)||72,days,deletedEntryIds:Array.isArray(saved.deletedEntryIds)?saved.deletedEntryIds:[],goalUpdatedAt:saved.goalUpdatedAt||'1970-01-01T00:00:00.000Z'};
  } catch {return{goal:72,days:{},deletedEntryIds:[],goalUpdatedAt:'1970-01-01T00:00:00.000Z'};}
}
function persistLocal(){localStorage.setItem(STORAGE_KEY,JSON.stringify(state));}
function saveOwner(userId){localStorage.setItem(`${STORAGE_KEY}-owner`,userId);}
function entries(day=dateKey){return state.days[day]||[];}
function total(day=dateKey){return entries(day).reduce((sum,item)=>sum+item.amount,0);}
function visibleEntries(day){const deleted=new Set(state.deletedEntryIds);return(entries(day)||[]).filter(item=>!deleted.has(item.id));}
function mergeStates(a,b){
  const left=loadNormalize(a),right=loadNormalize(b),deleted=new Set([...left.deletedEntryIds,...right.deletedEntryIds]);
  const days={};
  for(const day of new Set([...Object.keys(left.days),...Object.keys(right.days)])){
    const items=new Map();
    for(const item of [...(left.days[day]||[]),...(right.days[day]||[])])if(!deleted.has(item.id))items.set(item.id,item);
    days[day]=[...items.values()].sort((x,y)=>(x.at||'').localeCompare(y.at||''));
  }
  const leftGoalTime=Date.parse(left.goalUpdatedAt)||0,rightGoalTime=Date.parse(right.goalUpdatedAt)||0;
  return{goal:leftGoalTime>=rightGoalTime?left.goal:right.goal,goalUpdatedAt:leftGoalTime>=rightGoalTime?left.goalUpdatedAt:right.goalUpdatedAt,days,deletedEntryIds:[...deleted]};
}
function loadNormalize(source){
  const safe=source&&typeof source==='object'?source:{};
  const days={};
  for(const [day,items] of Object.entries(safe.days||{}))days[day]=(Array.isArray(items)?items:[]).filter(x=>x&&Number(x.amount)>0).map((x,i)=>({id:String(x.id||`legacy-${day}-${i}`),amount:Number(x.amount),at:x.at||null}));
  return{goal:Number(safe.goal)||72,goalUpdatedAt:safe.goalUpdatedAt||'1970-01-01T00:00:00.000Z',days,deletedEntryIds:Array.isArray(safe.deletedEntryIds)?safe.deletedEntryIds.map(String):[]};
}
function save(options={}){
  if(options.goalChanged)state.goalUpdatedAt=new Date().toISOString();
  persistLocal();render();
  if(activeUser&&syncReady)queueSync();
}
function weekDates(){return Array.from({length:7},(_,index)=>{const date=new Date(today);date.setDate(today.getDate()-6+index);return{key:`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`,label:date.toLocaleDateString(undefined,{weekday:'short'}),day:date.getDate()};});}
function render(){
  const amount=total(),goal=state.goal,pct=Math.min(100,Math.round(amount/goal*100));
  $('consumed').textContent=amount.toLocaleString();$('remaining').textContent=Math.max(0,goal-amount).toLocaleString();$('goal-inline').textContent=goal.toLocaleString();$('goal-label').textContent=goal.toLocaleString();
  $('ring-value').style.strokeDashoffset=String(483.8*(1-Math.min(amount/goal,1)));$('progress-wrap').setAttribute('aria-label',`${pct} percent of daily water goal complete`);
  $('today-log-count').textContent=entries().length;$('undo-button').disabled=entries().length===0;$('goal-input').value=goal;
  $('remaining').parentElement.nextElementSibling.textContent=amount>=goal?'daily goal reached':'left to reach your goal';
  $('week-days').innerHTML=weekDates().map(day=>{const dayTotal=total(day.key),dayPct=Math.min(100,Math.round(dayTotal/goal*100));const classes=`week-day${day.key===dateKey?' is-today':''}${dayTotal>=goal?' is-complete':''}`;return`<div class="${classes}" aria-label="${day.label} ${day.day}: ${dayTotal} of ${goal} ounces"><div class="week-bar"><span style="height:${dayPct}%"></span></div><strong>${dayTotal?dayTotal+' oz':'—'}</strong><span class="week-date">${day.label}<br>${day.day}</span></div>`;}).join('');
  const savedLabel=$('saved-label');if(savedLabel)savedLabel.textContent=activeUser?(navigator.onLine?'Synced to your account':'Offline · will sync when online'):'Saved on this device';
}
function showToast(message){const toast=$('toast');toast.textContent=message;toast.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('visible'),2000);}
function add(amount){state.days[dateKey]||=[];state.days[dateKey].push({id:crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`,amount,at:new Date().toISOString()});save();showToast(`${amount} oz added`);}
function showGoal(){$('goal-input').value=state.goal;$('goal-dialog').showModal();}
function showCustom(){$('custom-input').value='';$('custom-dialog').showModal();setTimeout(()=>$('custom-input').focus(),50);}
function queueSync(){clearTimeout(syncTimer);syncTimer=setTimeout(syncToCloud,600);}
async function syncToCloud(){
  if(!activeUser||!syncReady||!supabaseClient)return;
  if(syncBusy){syncAgain=true;return;}
  syncBusy=true;
  try{
    const{data:remote,error:readError}=await supabaseClient.from('daywell_state').select('state').eq('user_id',activeUser.id).maybeSingle();
    if(readError)throw readError;
    if(remote?.state)state=mergeStates(state,remote.state);
    persistLocal();render();
    const{error}=await supabaseClient.from('daywell_state').upsert({user_id:activeUser.id,state,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    if(error)throw error;
    const label=$('saved-label');if(label)label.textContent='Synced to your account';
  }catch(error){console.error('Daywell sync error',error);const label=$('saved-label');if(label)label.textContent=navigator.onLine?'Sync paused · will retry':'Offline · will sync when online';}
  finally{syncBusy=false;if(syncAgain){syncAgain=false;queueSync();}}
}
function setAuthMessage(message,isError=false){const box=$('auth-message');box.textContent=message;box.classList.toggle('error',isError);}
function showApp(user=null){activeUser=user;$('auth-screen').hidden=true;document.querySelector('.app-shell').hidden=false;$('sign-out').hidden=!user;render();}
function showLogin(){activeUser=null;syncReady=false;document.querySelector('.app-shell').hidden=true;$('auth-screen').hidden=false;$('sign-out').hidden=true;}
async function initializeAuth(){
  const config=window.DAYWELL_CONFIG||{};
  const ready=config.supabaseUrl&&config.supabasePublishableKey&&!config.supabaseUrl.includes('YOUR_')&&!config.supabasePublishableKey.includes('YOUR_');
  if(!ready||!window.supabase){$('login-email').disabled=true;$('login-submit').disabled=true;setAuthMessage('Email sign-in and syncing will be enabled after the Supabase setup step. You can use this browser for now.');showLogin();return;}
  supabaseClient=window.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey);
  $('login-form').addEventListener('submit',async event=>{
    event.preventDefault();const email=$('login-email').value.trim();if(!email)return;
    $('login-submit').disabled=true;setAuthMessage('Sending your sign-in link…');
    const{error}=await supabaseClient.auth.signInWithOtp({email,options:{emailRedirectTo:window.location.href.split('#')[0]}});
    $('login-submit').disabled=false;
    if(error)setAuthMessage(error.message,true);else setAuthMessage('Check your email and open the Daywell sign-in link on this device.');
  });
  const{data:{session},error}=await supabaseClient.auth.getSession();
  if(error)setAuthMessage(error.message,true);
  if(session)await openSession(session);
  else{showLogin();setAuthMessage('Sign in with your email to sync your progress across devices.');}
  supabaseClient.auth.onAuthStateChange((_event,nextSession)=>{setTimeout(()=>{if(nextSession?.user?.id!==activeUser?.id){if(nextSession)openSession(nextSession);else showLogin();}},0);});
}
async function openSession(session){
  activeUser=session.user;showApp(activeUser);setAuthMessage('');
  try{
    const{data,error}=await supabaseClient.from('daywell_state').select('state').eq('user_id',activeUser.id).maybeSingle();
    if(error)throw error;
    const previousOwner=localStorage.getItem(`${STORAGE_KEY}-owner`);
    if(previousOwner && previousOwner!==activeUser.id)state=data?.state?loadNormalize(data.state):{goal:72,goalUpdatedAt:new Date().toISOString(),days:{},deletedEntryIds:[]};
    else if(data?.state)state=mergeStates(state,data.state);
    saveOwner(activeUser.id);persistLocal();render();syncReady=true;queueSync();
  }catch(error){console.error('Daywell load error',error);syncReady=true;const label=$('saved-label');if(label)label.textContent='Offline · showing saved progress';}
}
$('today-label').textContent=today.toLocaleDateString(undefined,{weekday:'short',month:'long',day:'numeric'}).toUpperCase();
document.querySelectorAll('.amount-button').forEach(button=>button.addEventListener('click',()=>add(Number(button.dataset.amount))));
$('settings-button').addEventListener('click',showGoal);$('edit-goal-inline').addEventListener('click',showGoal);
$('goal-cancel').addEventListener('click',()=>$('goal-dialog').close());$('custom-cancel').addEventListener('click',()=>$('custom-dialog').close());
$('goal-form').addEventListener('submit',event=>{event.preventDefault();const goal=Math.floor(Number($('goal-input').value));if(!Number.isFinite(goal)||goal<1||goal>999){$('goal-input').focus();return;}state.goal=goal;save({goalChanged:true});$('goal-dialog').close();showToast('Daily goal updated');});
$('custom-button').addEventListener('click',showCustom);
$('custom-form').addEventListener('submit',event=>{event.preventDefault();const amount=Math.floor(Number($('custom-input').value));if(!Number.isFinite(amount)||amount<1||amount>999){$('custom-input').focus();return;}add(amount);$('custom-dialog').close();});
$('undo-button').addEventListener('click',()=>{const last=entries().at(-1);if(!last)return;state.deletedEntryIds.push(last.id);state.days[dateKey]=entries().filter(item=>item.id!==last.id);save();showToast(`${last.amount} oz entry undone`);});
$('continue-local').addEventListener('click',()=>{showApp(null);showToast('Using this browser only');});
$('sign-out').addEventListener('click',async()=>{if(supabaseClient&&activeUser)await supabaseClient.auth.signOut();else showLogin();});
let deferredInstallPrompt=null;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstallPrompt=event;$('install-app').hidden=false;});
$('install-app').addEventListener('click',async()=>{if(deferredInstallPrompt){deferredInstallPrompt.prompt();await deferredInstallPrompt.userChoice;deferredInstallPrompt=null;$('install-app').hidden=true;}else showToast('Use your browser menu and choose Install app or Add to Home Screen');});
window.addEventListener('online',()=>{if(activeUser&&syncReady)queueSync();render();});window.addEventListener('offline',render);
if('serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./service-worker.js').catch(error=>console.warn('Service worker registration failed',error));
render();initializeAuth();
