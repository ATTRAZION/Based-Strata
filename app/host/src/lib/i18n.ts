export const LANGUAGES=[{value:'en',label:'English'},{value:'zh',label:'中文（简体）'},{value:'ja',label:'日本語'},{value:'de',label:'Deutsch'},{value:'fr',label:'Français'},{value:'es',label:'Español'},{value:'ru',label:'Русский'},{value:'pt',label:'Português'},{value:'ko',label:'한국어'},{value:'he',label:'עברית'}] as const;
export type Language=typeof LANGUAGES[number]['value'];
const basaltCopy = [
 'Starting Basalt…', 'Stopping Basalt…', 'Loading model weights…', 'Ready. Model loads on the first message.',
 'Prepare Basalt', 'Stop Basalt', 'Configure Basalt', 'Apply Basalt settings', 'Save Basalt preset',
 'Basalt conversation context', 'Basalt drafting', '384K extends the model with YaRN.',
 'Apply the Basalt settings without loading weights, or load the model.', 'Basalt RAM reserve (MiB)',
 'Basalt VRAM reserve (MiB)', 'Unload after idle (seconds, 0 to disable)',
 // The same engine in the sidebar, the palette and the Monitor: these words come from the host's reading of /metrics.
 'Start Basalt', 'Basalt is already running.', 'Basalt is not running.', 'Brings the model engine this app owns up',
 'Loading model into memory', 'Generating response', 'The model rests in memory', 'The model is unloaded', 'The model this app runs by itself answers a chat that names no model',
  // The build's own name: Strata with Basalt underneath, written as one word wherever the app introduces itself.
  'BasedStrata', 'BasedStrata — open chat', 'Quit BasedStrata', 'Quit BasedStrata?', 'BasedStrata has stopped',
  'BasedStrata has stopped. You can close this tab. To use it again, start BasedStrata from its icon.',
  'BasedStrata could not be stopped from here. Run the app with --quit in a terminal, or try again.',
  'This stops the model and ends BasedStrata. Your chats and files stay as they are. Closing the browser tab alone would leave BasedStrata running.',
  'Set up BasedStrata', 'Welcome to BasedStrata', 'A quick tour of BasedStrata', 'Message BasedStrata', 'Message BasedStrata…',
  'Connect BasedStrata to an app', 'Notify me when BasedStrata needs an answer',
  'In Manual mode, shows a desktop notification when the assistant waits for your approval and BasedStrata is in the background.',
  // Settings > Engine: the read-only card that answers what the Basalt engine is and where its files live.
  'Open in Models', 'Engine version', 'System reserves', 'Idle unload', 'Queue',
  'Engine folder', 'Engine binary', 'Model file', 'Profile file', 'Run configuration',
  // The Models card now lists every package of the profile: the one that is chosen, and the rest to switch to.
  'File missing', 'Switching model…', 'Basalt model',
];
type Catalog=Record<string,string>;
const entities:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0'};
const decode=(text:string)=>text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(whole,key:string)=>key[0]==='#'?String.fromCodePoint(key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):parseInt(key.slice(1),10)):entities[key]??whole);
const escape=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
interface PatternEntry {id:string;slots:number[];pattern:RegExp;specificity:number}
/* English is the source text of every tr() call: when language === 'en', tr() needs no dictionary at all. The English reverse-index
   (en.json + *-en.json, grouped into one chunk) is fetched only when a non-English language is loaded. */
let english:Catalog|null=null;
let ids:Map<string,string>|null=null;
let patterns:PatternEntry[]|null=null;
let englishLoading:Promise<void>|null=null;
function ensureEnglish():Promise<void>{
 if(english)return Promise.resolve();
 englishLoading??=Promise.all([
  import('../locales/en.json').then(m=>m.default),
  import('../locales/tune-en.json').then(m=>m.default),
  import('../locales/tools-en.json').then(m=>m.default),
  import('../locales/fix-en.json').then(m=>m.default),
  import('../locales/gh-en.json').then(m=>m.default),
  import('../locales/ui-en.json').then(m=>m.default),
  import('../locales/engine-en.json').then(m=>m.default),
  import('../locales/pick-en.json').then(m=>m.default),
  import('../locales/df2-en.json').then(m=>m.default),
  import('../locales/upd-en.json').then(m=>m.default),
  import('../locales/r3-en.json').then(m=>m.default),
  import('../locales/pic-en.json').then(m=>m.default),
  import('../locales/gui-en.json').then(m=>m.default),
  import('../locales/sav-en.json').then(m=>m.default),
  import('../locales/net-en.json').then(m=>m.default),
  import('../locales/dmg-en.json').then(m=>m.default),
  import('../locales/guic-en.json').then(m=>m.default),
  import('../locales/fixa-en.json').then(m=>m.default),
  import('../locales/gtui-en.json').then(m=>m.default),
  import('../locales/files-en.json').then(m=>m.default),
 ]).then(([en,tune_en,tools_en,fix_en,gh_en,ui_en,engine_en,pick_en,df2_en,upd_en,r3_en,pic_en,gui_en,sav_en,net_en,dmg_en,guic_en,fixa_en,gtui_en,files_en])=>{
  const merged:Catalog={...en,...tune_en,...tools_en,...fix_en,...gh_en,...ui_en,...engine_en,...pick_en,...df2_en,...upd_en,...r3_en,...pic_en,...gui_en,...sav_en,...net_en,...dmg_en,...guic_en,...fixa_en,...gtui_en,...files_en,...Object.fromEntries(basaltCopy.map(text=>[text,text]))};
  english=merged;
  ids=new Map(Object.entries(merged).map(([id,value])=>[decode(value),id]));
  patterns=Object.entries(merged).filter(([,value])=>/\{\d+\}/.test(value)).map(([id,value])=>{
   const slots:number[]=[];let expression='',at=0;
   for(const match of value.matchAll(/\{(\d+)\}/g)){expression+=escape(value.slice(at,match.index))+'([\\s\\S]*?)';slots.push(Number(match[1]));at=match.index!+match[0].length;}
   expression+=escape(value.slice(at));
   return{id,slots,pattern:new RegExp('^'+expression+'$'),specificity:value.replace(/\{\d+\}/g,'').length};
  }).sort((a,b)=>b.specificity-a.specificity);
 },()=>{englishLoading=null;});
 return englishLoading;
}
const loaders:Record<Exclude<Language,'en'>,()=>Promise<{default:Catalog}>>={zh:()=>import('./catalog-zh'),ja:()=>import('./catalog-ja'),de:()=>import('./catalog-de'),fr:()=>import('./catalog-fr'),es:()=>import('./catalog-es'),ru:()=>import('./catalog-ru'),pt:()=>import('./catalog-pt'),ko:()=>import('./catalog-ko'),he:()=>import('./catalog-he')};
const catalogs:Partial<Record<Language,Catalog>>={};
const loading=new Map<Language,Promise<void>>();
export const catalogLoaded=(value:Language)=>value==='en'||(!!english&&!!catalogs[value]);
/** Fetch the strings of a language (once). Resolves when they are in; a failed fetch also resolves, the text then stays English and the next call tries again. */
export function loadCatalog(value:Language):Promise<void>{
 if(value==='en'||catalogLoaded(value))return Promise.resolve();
 let request=loading.get(value);
 if(!request){request=Promise.all([ensureEnglish(),loaders[value]().then(module=>{catalogs[value]=module.default;},()=>undefined)]).then(()=>undefined).finally(()=>{loading.delete(value);});loading.set(value,request);}
 return request;
}
let language:Language='en';
export const validLanguage=(value:unknown):value is Language=>LANGUAGES.some(item=>item.value===value);
export const currentLanguage=()=>language;
export const localeTag=()=>language==='zh'?'zh-CN':language;
/** Switch the language `tr` answers in. The strings of a language that is not loaded yet come in a moment later (English until then): wait on the result before drawing, or use `loadCatalog` first. */
export function setTranslationLanguage(value:Language):Promise<void>{language=value;return loadCatalog(value);}
/** Resolves when the current language's strings are in. */
export const translationsReady=()=>loadCatalog(language);
const localizedTemplateSlots:Record<string,number[]>={s1242:[0],s2473:[1,2],s0825:[0,1],s2455:[0],s2456:[0],s7400:[1]};

/** Translate interface copy only. Non-string React children pass through unchanged. */
export function tr<T>(value:T,values?:readonly unknown[]):T{
 if(typeof value!=='string')return value;
 if(language==='en'||!english||!ids||!catalogs[language]){
  if(!values)return decode(value) as T;
  const leading=value.match(/^\s*/)?.[0]??'',trailing=value.match(/\s*$/)?.[0]??'';
  const text=decode(value.trim()).replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
  return (leading+text+trailing) as T;
 }
 const leading=value.match(/^\s*/)?.[0]??'',trailing=value.match(/\s*$/)?.[0]??'',key=decode(value.trim());
 const dictionary=catalogs[language]??english;
 let id=ids.get(key),slots=values;
 if(!id&&patterns)for(const candidate of patterns){const match=candidate.pattern.exec(key);if(match){id=candidate.id;const found:unknown[]=[];candidate.slots.forEach((slot,index)=>{const captured=match[index+1];found[slot]=localizedTemplateSlots[candidate.id]?.includes(slot)?tr(captured):captured;});slots=found;break;}}
 let text=decode(id?(dictionary[id]??english[id]):key);
 if(slots)text=text.replace(/\{(\d+)\}/g,(_,index)=>String(slots![Number(index)]??''));
 if(!id&&!values)return decode(value) as T;
 return (leading+text+trailing) as T;
}
