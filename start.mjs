import {languageFor} from './language.mjs';
import {mount as mountChinese} from './app.mjs';
import {mount as mountEnglish} from './en/app.mjs';

const shells=new Map(['zh','en'].map(lang=>[lang,document.querySelector('#shell-'+lang).content]));
let unmount;
async function show(language){
  if(unmount)await unmount();
  document.documentElement.lang=language==='zh'?'zh-Hant-TW':'en';
  document.body.replaceChildren(shells.get(language).cloneNode(true));
  const select=document.querySelector('#language');
  select.value=language;
  select.disabled=true;
  unmount=await (language==='zh'?mountChinese:mountEnglish)();
  select.disabled=false;
  select.addEventListener('change',async()=>{
    select.disabled=true;
    const next=select.value,url=new URL(location.href);
    localStorage.setItem('shiyanku-language',next);
    url.searchParams.set('lang',next);
    history.replaceState(null,'',url);
    await show(next);
  });
}
await show(languageFor(new URL(location.href).searchParams.get('lang'),localStorage.getItem('shiyanku-language'),navigator.language));
